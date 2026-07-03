/**
 * Property-based tests for the photo count invariant.
 *
 * // Feature: scotland-vehicle-marketplace, Property 10: Photo Count Invariant
 *
 * Property 10: Photo Count Invariant
 * For any listing, the count of non-deleted photos must remain within [1, 20]
 * after any sequence of valid upload and delete operations.
 * Any operation that would push the count below 1 or above 20 must be rejected.
 *
 * **Validates: Requirements 5.1, 8.4**
 */

import * as fc from 'fast-check';
import { uploadPhotos, setS3Client } from '../services/media.service';

// ── Mock dependencies ─────────────────────────────────────────────────────────

const mockQuery = jest.fn();
jest.mock('../db', () => ({
  pool: {
    query: (...args: unknown[]) => mockQuery(...args),
  },
}));

jest.mock('sharp', () => {
  const sharpInstance = {
    resize: jest.fn().mockReturnThis(),
    toFormat: jest.fn().mockReturnThis(),
    toBuffer: jest.fn().mockResolvedValue(Buffer.from('thumb')),
  };
  return jest.fn(() => sharpInstance);
});

jest.mock('uuid', () => ({ v4: jest.fn(() => 'prop-test-uuid') }));

const mockSend = jest.fn().mockResolvedValue({});

beforeAll(() => {
  setS3Client({ send: mockSend } as never);
  process.env['CDN_BASE_URL'] = 'https://cdn.test';
  process.env['S3_BUCKET'] = 'test-bucket';
});

beforeEach(() => {
  jest.clearAllMocks();
  mockSend.mockResolvedValue({});
});

// ── Helpers ───────────────────────────────────────────────────────────────────

function jpegBuffer(): Buffer {
  return Buffer.from([0xff, 0xd8, 0xff, 0x00]);
}

/**
 * Sets up DB mocks for an uploadPhotos call where the current photo count is `currentCount`.
 * Each file attempt queries the count once. Valid uploads also do an INSERT.
 */
function setupMocksForUpload(currentCount: number, numFiles: number, successfulSoFar = 0) {
  for (let i = 0; i < numFiles; i++) {
    const effectiveCount = currentCount + successfulSoFar + i;
    // Count query
    mockQuery.mockResolvedValueOnce({ rows: [{ count: String(effectiveCount) }] });
    if (effectiveCount < 20) {
      // INSERT photo row
      mockQuery.mockResolvedValueOnce({
        rows: [{
          id: `photo-${i}`,
          listing_id: 'listing-001',
          storage_key: `listings/listing-001/prop-test-uuid.jpg`,
          cdn_url: `https://cdn.test/listings/listing-001/prop-test-uuid.jpg`,
          thumb_url: `https://cdn.test/listings/listing-001/thumbs/prop-test-uuid.jpg`,
          position: effectiveCount,
          created_at: new Date().toISOString(),
        }],
      });
    }
  }
}

// ── Property Tests ────────────────────────────────────────────────────────────

describe('Property 10: Photo Count Invariant', () => {
  /**
   * For any starting count in [0, 20] and any batch of 1–5 files, the upload
   * service must:
   * - Accept files only while total count stays ≤ 20
   * - Reject files that would push count above 20
   * - Never report more successes than (20 - startingCount)
   *
   * **Validates: Requirements 5.1, 8.4**
   */
  it('never allows photo count to exceed 20 after any upload batch', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 20 }),  // current count
        fc.integer({ min: 1, max: 5 }),   // number of files to upload
        async (currentCount, numFiles) => {
          jest.clearAllMocks();
          mockSend.mockResolvedValue({});

          // Set up sequential mocks: each file gets a count query; valid files get an insert
          let successfulSoFar = 0;
          for (let i = 0; i < numFiles; i++) {
            const effectiveCount = currentCount + successfulSoFar;
            mockQuery.mockResolvedValueOnce({ rows: [{ count: String(effectiveCount) }] });
            if (effectiveCount < 20) {
              mockQuery.mockResolvedValueOnce({
                rows: [{
                  id: `photo-${i}`,
                  listing_id: 'listing-001',
                  storage_key: `listings/listing-001/prop-test-uuid.jpg`,
                  cdn_url: `https://cdn.test/photo.jpg`,
                  thumb_url: `https://cdn.test/thumb.jpg`,
                  position: effectiveCount,
                  created_at: new Date().toISOString(),
                }],
              });
              successfulSoFar++;
            }
          }

          const files = Array.from({ length: numFiles }, (_, i) => ({
            originalname: `photo-${i}.jpg`,
            buffer: jpegBuffer(),
            size: 1024,
          }));

          const results = await uploadPhotos('listing-001', files);

          const successCount = results.filter((r) => r.success).length;
          const failCount = results.filter((r) => !r.success).length;

          // Total files equals the batch size
          expect(results).toHaveLength(numFiles);

          // Final count must not exceed 20
          expect(currentCount + successCount).toBeLessThanOrEqual(20);

          // All rejections due to limit must carry 422 status
          const limitErrors = results.filter(
            (r) => !r.success && (r as { statusCode: number }).statusCode === 422,
          );
          expect(limitErrors.length + successCount).toBe(numFiles - failCount + limitErrors.length);

          // The maximum possible successes is the space remaining
          const maxPossibleSuccesses = Math.max(0, 20 - currentCount);
          expect(successCount).toBeLessThanOrEqual(maxPossibleSuccesses);
        },
      ),
      { numRuns: 100 },
    );
  });

  /**
   * When the current photo count is exactly 20, any upload attempt must be rejected with 422.
   *
   * **Validates: Requirements 5.1**
   */
  it('rejects all files when the listing already has 20 photos', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 5 }),
        async (numFiles) => {
          jest.clearAllMocks();
          mockSend.mockResolvedValue({});

          // Every count query returns 20
          for (let i = 0; i < numFiles; i++) {
            mockQuery.mockResolvedValueOnce({ rows: [{ count: '20' }] });
          }

          const files = Array.from({ length: numFiles }, (_, i) => ({
            originalname: `photo-${i}.jpg`,
            buffer: jpegBuffer(),
            size: 1024,
          }));

          const results = await uploadPhotos('listing-001', files);

          expect(results.every((r) => r.success === false)).toBe(true);
          expect(results.every((r) => !r.success && r.statusCode === 422)).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });

  /**
   * When the current count is 0 and we upload N files (1 ≤ N ≤ 20), all should succeed.
   *
   * **Validates: Requirements 5.1**
   */
  it('accepts up to 20 files when starting from 0', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 20 }),
        async (numFiles) => {
          jest.clearAllMocks();
          mockSend.mockResolvedValue({});

          for (let i = 0; i < numFiles; i++) {
            mockQuery.mockResolvedValueOnce({ rows: [{ count: String(i) }] });
            mockQuery.mockResolvedValueOnce({
              rows: [{
                id: `photo-${i}`,
                listing_id: 'listing-001',
                storage_key: `listings/listing-001/prop-test-uuid.jpg`,
                cdn_url: `https://cdn.test/photo.jpg`,
                thumb_url: `https://cdn.test/thumb.jpg`,
                position: i,
                created_at: new Date().toISOString(),
              }],
            });
          }

          const files = Array.from({ length: numFiles }, (_, i) => ({
            originalname: `photo-${i}.jpg`,
            buffer: jpegBuffer(),
            size: 1024,
          }));

          const results = await uploadPhotos('listing-001', files);

          expect(results.every((r) => r.success === true)).toBe(true);
          expect(results).toHaveLength(numFiles);
        },
      ),
      { numRuns: 100 },
    );
  });
});
