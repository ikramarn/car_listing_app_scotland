/**
 * Unit tests for the batch upload pipeline.
 * Task 10.3 — Requirements: 5.1, 5.5, 5.6, 5.9
 */

import { uploadPhotos, setS3Client } from '../services/media.service';

// ── Mock pg pool ──────────────────────────────────────────────────────────────
const mockQuery = jest.fn();
jest.mock('../db', () => ({
  pool: {
    query: (...args: unknown[]) => mockQuery(...args),
  },
}));

// ── Mock sharp ────────────────────────────────────────────────────────────────
jest.mock('sharp', () => {
  const sharpInstance = {
    resize: jest.fn().mockReturnThis(),
    toFormat: jest.fn().mockReturnThis(),
    toBuffer: jest.fn().mockResolvedValue(Buffer.from('thumbnail-bytes')),
  };
  return jest.fn(() => sharpInstance);
});

// ── Mock uuid ─────────────────────────────────────────────────────────────────
jest.mock('uuid', () => ({
  v4: jest.fn(() => 'test-uuid-1234'),
}));

// ── Helper buffers ────────────────────────────────────────────────────────────

function jpegBuffer(): Buffer {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x01, 0x02, 0x03]);
}

function pngBuffer(): Buffer {
  return Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
}

function invalidBuffer(): Buffer {
  return Buffer.from('this is not an image');
}

// ── Mock S3 client ────────────────────────────────────────────────────────────

const mockSend = jest.fn().mockResolvedValue({});

beforeAll(() => {
  setS3Client({ send: mockSend } as never);
  process.env['CDN_BASE_URL'] = 'https://cdn.example.com';
  process.env['S3_BUCKET'] = 'test-bucket';
});

beforeEach(() => {
  jest.clearAllMocks();
  mockSend.mockResolvedValue({});
});

// ── DB mock helpers ───────────────────────────────────────────────────────────

function mockPhotoCount(count: number) {
  mockQuery.mockResolvedValueOnce({ rows: [{ count: String(count) }] });
}

function mockPhotoInsert(photoId = 'photo-uuid-001') {
  mockQuery.mockResolvedValueOnce({
    rows: [{
      id: photoId,
      listing_id: 'listing-001',
      storage_key: 'listings/listing-001/test-uuid-1234.jpg',
      cdn_url: 'https://cdn.example.com/listings/listing-001/test-uuid-1234.jpg',
      thumb_url: 'https://cdn.example.com/listings/listing-001/thumbs/test-uuid-1234.jpg',
      position: 0,
      created_at: new Date().toISOString(),
    }],
  });
}

// ── Tests ──────────────────────────────────────────────────────────────────────

describe('uploadPhotos()', () => {
  describe('successful uploads', () => {
    it('accepts a valid JPEG file and returns success result', async () => {
      mockPhotoCount(0);
      mockPhotoInsert();

      const results = await uploadPhotos('listing-001', [
        { originalname: 'car.jpg', buffer: jpegBuffer(), size: 1024 },
      ]);

      expect(results).toHaveLength(1);
      expect(results[0]!.success).toBe(true);
      if (results[0]!.success) {
        expect(results[0]!.photo.listingId).toBe('listing-001');
        expect(results[0]!.photo.cdnUrl).toContain('https://cdn.example.com');
      }
    });

    it('accepts a valid PNG file', async () => {
      mockPhotoCount(0);
      mockPhotoInsert();

      const results = await uploadPhotos('listing-001', [
        { originalname: 'photo.png', buffer: pngBuffer(), size: 2048 },
      ]);

      expect(results[0]!.success).toBe(true);
    });

    it('uploads both original and thumbnail to S3', async () => {
      mockPhotoCount(0);
      mockPhotoInsert();

      await uploadPhotos('listing-001', [
        { originalname: 'car.jpg', buffer: jpegBuffer(), size: 1024 },
      ]);

      // Two S3 PutObject calls: one for original, one for thumbnail
      expect(mockSend).toHaveBeenCalledTimes(2);
    });
  });

  describe('validation failures', () => {
    it('rejects a file exceeding 10 MB', async () => {
      const results = await uploadPhotos('listing-001', [
        { originalname: 'huge.jpg', buffer: jpegBuffer(), size: 10 * 1024 * 1024 + 1 },
      ]);

      expect(results[0]!.success).toBe(false);
      if (!results[0]!.success) {
        expect(results[0]!.statusCode).toBe(413);
        expect(results[0]!.error).toMatch(/10 MB/);
      }
    });

    it('rejects a file with invalid magic bytes (e.g. plain text)', async () => {
      mockPhotoCount(0);

      const results = await uploadPhotos('listing-001', [
        { originalname: 'doc.txt', buffer: invalidBuffer(), size: 100 },
      ]);

      expect(results[0]!.success).toBe(false);
      if (!results[0]!.success) {
        expect(results[0]!.statusCode).toBe(415);
        expect(results[0]!.error).toMatch(/jpeg, png, webp/i);
      }
    });

    it('rejects a file that would exceed the 20-photo limit', async () => {
      // size check first (no DB), format check (no DB), then count check
      mockPhotoCount(20); // DB query: already at limit → 20 + 1 = 21 > 20 → reject

      const results = await uploadPhotos('listing-001', [
        { originalname: 'extra.jpg', buffer: jpegBuffer(), size: 1024 },
      ]);

      expect(results[0]!.success).toBe(false);
      if (!results[0]!.success) {
        expect(results[0]!.statusCode).toBe(422);
        expect(results[0]!.error).toMatch(/PHOTO_LIMIT_EXCEEDED|Photo limit exceeded/i);
      }
    });
  });

  describe('batch partial success (Property 13)', () => {
    it('processes each file independently — valid files succeed, invalid files fail', async () => {
      // For each valid file: count query + insert
      mockPhotoCount(0);
      mockPhotoInsert('photo-1');
      mockPhotoCount(1);
      mockPhotoInsert('photo-2');

      const results = await uploadPhotos('listing-001', [
        { originalname: 'good1.jpg', buffer: jpegBuffer(), size: 1024 },
        { originalname: 'bad.txt', buffer: invalidBuffer(), size: 100 },
        { originalname: 'good2.png', buffer: pngBuffer(), size: 2048 },
      ]);

      expect(results).toHaveLength(3);
      expect(results[0]!.success).toBe(true);
      expect(results[1]!.success).toBe(false);
      expect(results[2]!.success).toBe(true);
    });

    it('returns correct filename in each result', async () => {
      mockPhotoCount(0);
      mockPhotoInsert();

      const results = await uploadPhotos('listing-001', [
        { originalname: 'mycar.jpg', buffer: jpegBuffer(), size: 512 },
        { originalname: 'broken.bmp', buffer: invalidBuffer(), size: 200 },
      ]);

      expect(results[0]!.filename).toBe('mycar.jpg');
      expect(results[1]!.filename).toBe('broken.bmp');
    });
  });

  describe('photo count tracking across batch', () => {
    it('tracks in-batch successes when checking count for subsequent files', async () => {
      // Start at 19 photos — second file in batch should be rejected
      mockPhotoCount(19); // for first file
      mockPhotoInsert('photo-20');
      mockPhotoCount(19); // for second file (re-queried; in-batch counter = 1 → total would be 21)

      const results = await uploadPhotos('listing-001', [
        { originalname: 'file1.jpg', buffer: jpegBuffer(), size: 1024 },
        { originalname: 'file2.jpg', buffer: jpegBuffer(), size: 1024 },
      ]);

      expect(results[0]!.success).toBe(true);
      expect(results[1]!.success).toBe(false);
      if (!results[1]!.success) {
        expect(results[1]!.statusCode).toBe(422);
      }
    });
  });
});
