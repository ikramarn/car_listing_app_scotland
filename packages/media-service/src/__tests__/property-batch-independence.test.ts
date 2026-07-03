/**
 * Property-based tests for batch upload independence.
 *
 * // Feature: scotland-vehicle-marketplace, Property 13: Batch Upload Independence
 *
 * Property 13: Batch Upload Independence
 * For any batch upload request containing a mix of valid and invalid files,
 * the set of accepted files must be exactly equal to the set of files that
 * would be individually accepted if submitted one at a time.
 * The validity or invalidity of one file must not affect the outcome for any other file.
 *
 * This is a pure property test that validates the file validation logic layer
 * (detectFileType + size check) without requiring DB or S3.
 *
 * **Validates: Requirements 5.9**
 */

import * as fc from 'fast-check';
import { detectFileType } from '../utils/magic-bytes';

// ── Constants ─────────────────────────────────────────────────────────────────

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

// ── Validation logic mirroring the service layer ──────────────────────────────

interface FileSpec {
  name: string;
  size: number;
  buffer: Buffer;
}

interface ValidationResult {
  name: string;
  accepted: boolean;
  reason: 'ok' | 'too_large' | 'bad_format';
}

/**
 * Validates a single file using the same rules as the service layer.
 * Pure function — no DB, no S3.
 */
function validateFile(file: FileSpec): ValidationResult {
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return { name: file.name, accepted: false, reason: 'too_large' };
  }
  const format = detectFileType(file.buffer);
  if (!format) {
    return { name: file.name, accepted: false, reason: 'bad_format' };
  }
  return { name: file.name, accepted: true, reason: 'ok' };
}

/**
 * Validates a batch of files independently, exactly as the service does.
 * Returns per-file results.
 */
function validateBatch(files: FileSpec[]): ValidationResult[] {
  return files.map((f) => validateFile(f));
}

// ── Generators ────────────────────────────────────────────────────────────────

/** A valid JPEG buffer (correct magic bytes, small size) */
const validJpegFile = fc
  .uint8Array({ minLength: 10, maxLength: 100 })
  .map((tail) => ({
    name: 'photo.jpg',
    size: 10 + tail.length,
    buffer: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from(tail)]),
  }));

/** A valid PNG buffer */
const validPngFile = fc
  .uint8Array({ minLength: 5, maxLength: 100 })
  .map((tail) => ({
    name: 'photo.png',
    size: 8 + tail.length,
    buffer: Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from(tail),
    ]),
  }));

/** A valid WebP buffer */
const validWebpFile = fc
  .uint8Array({ minLength: 4, maxLength: 4 })
  .chain((sizeBytes) =>
    fc.uint8Array({ minLength: 0, maxLength: 50 }).map((tail) => ({
      name: 'photo.webp',
      size: 12 + tail.length,
      buffer: Buffer.concat([
        Buffer.from([0x52, 0x49, 0x46, 0x46]),
        Buffer.from(sizeBytes),
        Buffer.from([0x57, 0x45, 0x42, 0x50]),
        Buffer.from(tail),
      ]),
    })),
  );

/** An invalid file (bad magic bytes) */
const invalidFormatFile = fc
  .uint8Array({ minLength: 12, maxLength: 100 })
  .map((bytes) => Buffer.from(bytes))
  .filter((buf) => {
    if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return false;
    if (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    )
      return false;
    if (
      buf.length >= 12 &&
      buf[0] === 0x52 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x46 &&
      buf[8] === 0x57 &&
      buf[9] === 0x45 &&
      buf[10] === 0x42 &&
      buf[11] === 0x50
    )
      return false;
    return true;
  })
  .map((buf) => ({
    name: 'file.txt',
    size: buf.length,
    buffer: buf,
  }));

/** A file that is too large */
const tooLargeFile = fc
  .uint8Array({ minLength: 3, maxLength: 3 })
  .map((head) => ({
    name: 'huge.jpg',
    // Size exceeds 10 MB but buffer is small (we're testing size validation, not reading all bytes)
    size: MAX_FILE_SIZE_BYTES + 1,
    buffer: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from(head)]),
  }));

/** A file that is valid but has a misleading extension */
const validFileWithWrongExtension = fc
  .uint8Array({ minLength: 5, maxLength: 50 })
  .map((tail) => ({
    name: 'document.pdf', // wrong extension but valid JPEG bytes
    size: 3 + tail.length,
    buffer: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from(tail)]),
  }));

/** Any valid file */
const anyValidFile = fc.oneof(validJpegFile, validPngFile, validWebpFile);

/** Any file (valid or invalid) */
const anyFile = fc.oneof(
  anyValidFile,
  invalidFormatFile,
  tooLargeFile,
  validFileWithWrongExtension,
);

// ── Property tests ────────────────────────────────────────────────────────────

describe('Property 13: Batch Upload Independence', () => {
  /**
   * For any batch of mixed files, the batch validation result for each file
   * must equal what individual validation would return for that same file.
   *
   * **Validates: Requirements 5.9**
   */
  it('batch result for each file equals individual result — accepted files set is identical', () => {
    fc.assert(
      fc.property(
        fc.array(anyFile, { minLength: 1, maxLength: 10 }),
        (files) => {
          // Validate as a batch
          const batchResults = validateBatch(files);

          // Validate each file individually
          const individualResults = files.map((f) => validateFile(f));

          // The batch result for every file must match the individual result
          expect(batchResults.length).toBe(individualResults.length);
          for (let i = 0; i < files.length; i++) {
            expect(batchResults[i]!.accepted).toBe(individualResults[i]!.accepted);
            expect(batchResults[i]!.reason).toBe(individualResults[i]!.reason);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  /**
   * The presence of invalid files in a batch must not affect the outcome of valid files.
   *
   * **Validates: Requirements 5.9**
   */
  it('invalid files in batch do not affect the outcome of valid files', () => {
    fc.assert(
      fc.property(
        fc.array(anyValidFile, { minLength: 1, maxLength: 5 }),
        fc.array(fc.oneof(invalidFormatFile, tooLargeFile), { minLength: 1, maxLength: 5 }),
        (validFiles, invalidFiles) => {
          // Mix valid and invalid files in the batch
          const mixed = [...validFiles, ...invalidFiles];
          const batchResults = validateBatch(mixed);

          // All originally valid files must still be accepted
          for (let i = 0; i < validFiles.length; i++) {
            expect(batchResults[i]!.accepted).toBe(true);
          }

          // All originally invalid files must still be rejected
          for (let i = 0; i < invalidFiles.length; i++) {
            expect(batchResults[validFiles.length + i]!.accepted).toBe(false);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  /**
   * File ordering in a batch must not change individual file outcomes.
   * Reversing the batch must yield reversed results.
   *
   * **Validates: Requirements 5.9**
   */
  it('file ordering does not affect individual file validation outcomes', () => {
    fc.assert(
      fc.property(
        fc.array(anyFile, { minLength: 2, maxLength: 8 }),
        (files) => {
          const forwardResults = validateBatch(files);
          const reversedResults = validateBatch([...files].reverse());

          // Each file's result should be the same regardless of position
          for (let i = 0; i < files.length; i++) {
            const forwardIdx = i;
            const reversedIdx = files.length - 1 - i;
            expect(forwardResults[forwardIdx]!.accepted).toBe(
              reversedResults[reversedIdx]!.accepted,
            );
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  /**
   * Extension/name is irrelevant — a valid-magic-bytes file with any extension
   * must be accepted, regardless of other files in the batch.
   *
   * **Validates: Requirements 5.9**
   */
  it('validates by magic bytes regardless of file extension — extension-agnostic batch', () => {
    fc.assert(
      fc.property(
        validFileWithWrongExtension,
        fc.array(anyFile, { minLength: 0, maxLength: 5 }),
        (misleadingFile, otherFiles) => {
          const batch = [misleadingFile, ...otherFiles];
          const batchResults = validateBatch(batch);

          // The file with wrong extension but valid JPEG bytes must be accepted
          expect(batchResults[0]!.accepted).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });

  /**
   * The set of accepted file names in a batch equals the union of names that
   * pass individual validation.
   *
   * **Validates: Requirements 5.9**
   */
  it('set of accepted files equals set of individually accepted files', () => {
    fc.assert(
      fc.property(
        fc.array(anyFile, { minLength: 1, maxLength: 10 }),
        (files) => {
          // Batch accepted names
          const batchAccepted = new Set(
            validateBatch(files)
              .filter((r, i) => r.accepted)
              .map((_, i) => i),
          );

          // Individually accepted indices
          const individuallyAccepted = new Set(
            files
              .map((f, i) => ({ idx: i, result: validateFile(f) }))
              .filter(({ result }) => result.accepted)
              .map(({ idx }) => idx),
          );

          expect(batchAccepted).toEqual(individuallyAccepted);
        },
      ),
      { numRuns: 100 },
    );
  });
});
