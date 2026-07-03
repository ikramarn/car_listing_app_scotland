/**
 * Unit tests for photo deletion.
 * Task 10.7 — Requirements: 5.7
 */

import { deletePhoto, setS3Client } from '../services/media.service';
import { ApiError } from '../errors/ApiError';

// ── Mock pg pool ──────────────────────────────────────────────────────────────
const mockQuery = jest.fn();
jest.mock('../db', () => ({
  pool: {
    query: (...args: unknown[]) => mockQuery(...args),
  },
}));

// ── Mock S3 client ────────────────────────────────────────────────────────────
const mockSend = jest.fn().mockResolvedValue({});

beforeAll(() => {
  setS3Client({ send: mockSend } as never);
  process.env['S3_BUCKET'] = 'test-bucket';
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockSend.mockResolvedValue({});
});

afterEach(() => {
  jest.useRealTimers();
});

// ── Helper: mock photo+listing ownership query ────────────────────────────────

function mockPhotoFound(opts: {
  photoId?: string;
  storageKey?: string;
  listingUserId?: string;
  deletedAt?: Date | null;
} = {}) {
  mockQuery.mockResolvedValueOnce({
    rowCount: 1,
    rows: [{
      id: opts.photoId ?? 'photo-001',
      storage_key: opts.storageKey ?? 'listings/listing-001/file.jpg',
      deleted_at: opts.deletedAt ?? null,
      listing_user_id: opts.listingUserId ?? 'user-001',
    }],
  });
}

function mockPhotoNotFound() {
  mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] });
}

function mockSoftDelete() {
  mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [] });
}

// ── Tests ──────────────────────────────────────────────────────────────────────

describe('deletePhoto()', () => {
  describe('happy path', () => {
    it('soft-deletes a photo when the user owns the listing', async () => {
      mockPhotoFound({ listingUserId: 'user-001' });
      mockSoftDelete();

      await expect(deletePhoto('photo-001', 'user-001')).resolves.toBeUndefined();

      // Second query should be the UPDATE
      expect(mockQuery).toHaveBeenCalledTimes(2);
      const updateCall = mockQuery.mock.calls[1];
      expect(updateCall![0]).toMatch(/UPDATE photos SET deleted_at/);
    });

    it('schedules S3 deletion after 60 seconds', async () => {
      mockPhotoFound({ storageKey: 'listings/listing-001/abc.jpg', listingUserId: 'user-001' });
      mockSoftDelete();

      await deletePhoto('photo-001', 'user-001');

      // S3 should NOT be called immediately
      expect(mockSend).not.toHaveBeenCalled();

      // Advance time by 60 seconds
      await jest.runAllTimersAsync();

      // S3 DeleteObjectCommand should be called (for original + thumbnail)
      expect(mockSend).toHaveBeenCalled();
    });

    it('is idempotent — calling twice on already-deleted photo does not error', async () => {
      // First call: photo not yet deleted
      mockPhotoFound({ deletedAt: null, listingUserId: 'user-001' });
      mockSoftDelete();
      await deletePhoto('photo-001', 'user-001');

      // Second call: photo already deleted
      mockPhotoFound({ deletedAt: new Date(), listingUserId: 'user-001' });
      await expect(deletePhoto('photo-001', 'user-001')).resolves.toBeUndefined();
    });
  });

  describe('error cases', () => {
    it('throws 404 when photo does not exist', async () => {
      mockPhotoNotFound();

      await expect(deletePhoto('nonexistent-id', 'user-001')).rejects.toThrow(ApiError);
      await expect(deletePhoto('nonexistent-id-2', 'user-001')).rejects.toMatchObject({
        statusCode: 404,
        errorCode: 'NOT_FOUND',
      });

      // reset for the second assertion
      mockPhotoNotFound();
      try {
        await deletePhoto('nonexistent-id-2', 'user-001');
      } catch (err) {
        expect(err).toBeInstanceOf(ApiError);
        expect((err as ApiError).statusCode).toBe(404);
      }
    });

    it('throws 403 when user does not own the listing', async () => {
      mockPhotoFound({ listingUserId: 'owner-user', deletedAt: null });

      try {
        await deletePhoto('photo-001', 'different-user');
        fail('Should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(ApiError);
        expect((err as ApiError).statusCode).toBe(403);
        expect((err as ApiError).errorCode).toBe('FORBIDDEN');
      }
    });
  });
});
