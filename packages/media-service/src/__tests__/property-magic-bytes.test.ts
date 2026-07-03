/**
 * Property-based tests for magic-byte file format validation.
 *
 * // Feature: scotland-vehicle-marketplace, Property 11: Photo Format Validation by Magic Bytes
 *
 * Property 11: Photo Format Validation by Magic Bytes
 * For any uploaded file, the accept/reject decision must be determined solely by
 * the file's leading magic bytes, without regard to file name or extension.
 *
 * **Validates: Requirements 5.2**
 */

import * as fc from 'fast-check';
import { detectFileType } from '../utils/magic-bytes';

// ── Magic byte constants ──────────────────────────────────────────────────────

const JPEG_MAGIC = [0xff, 0xd8, 0xff];
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const WEBP_RIFF = [0x52, 0x49, 0x46, 0x46];
const WEBP_SUFFIX = [0x57, 0x45, 0x42, 0x50];

// ── Generators ────────────────────────────────────────────────────────────────

/** A buffer starting with JPEG magic bytes (FF D8 FF) followed by arbitrary bytes */
const jpegBuffer = fc
  .uint8Array({ minLength: 0, maxLength: 100 })
  .map((tail) => Buffer.concat([Buffer.from(JPEG_MAGIC), Buffer.from(tail)]));

/** A buffer starting with PNG magic bytes followed by arbitrary bytes */
const pngBuffer = fc
  .uint8Array({ minLength: 0, maxLength: 100 })
  .map((tail) => Buffer.concat([Buffer.from(PNG_MAGIC), Buffer.from(tail)]));

/** A buffer with RIFF header + 4 arbitrary size bytes + WEBP signature */
const webpBuffer = fc
  .uint8Array({ minLength: 4, maxLength: 4 })
  .chain((sizeBytes) =>
    fc
      .uint8Array({ minLength: 0, maxLength: 100 })
      .map((tail) =>
        Buffer.concat([
          Buffer.from(WEBP_RIFF),
          Buffer.from(sizeBytes),
          Buffer.from(WEBP_SUFFIX),
          Buffer.from(tail),
        ]),
      ),
  );

/**
 * Buffers that do NOT start with any of the three recognised magic byte sequences.
 * We generate arbitrary byte arrays and filter out any that accidentally start with
 * a valid magic sequence.
 */
const invalidBuffer = fc
  .uint8Array({ minLength: 0, maxLength: 150 })
  .map((bytes) => Buffer.from(bytes))
  .filter((buf) => {
    // Exclude accidental valid JPEG
    if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return false;
    // Exclude accidental valid PNG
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
    // Exclude accidental valid WebP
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
  });

// ── Property tests ────────────────────────────────────────────────────────────

describe('Property 11: Photo Format Validation by Magic Bytes', () => {
  /**
   * For any buffer whose first 3+ bytes are FF D8 FF, detectFileType must return 'jpeg'.
   *
   * **Validates: Requirements 5.2**
   */
  it('accepts any buffer with JPEG magic bytes as jpeg', () => {
    fc.assert(
      fc.property(jpegBuffer, (buf) => {
        expect(detectFileType(buf)).toBe('jpeg');
      }),
      { numRuns: 100 },
    );
  });

  /**
   * For any buffer whose first 8 bytes are the PNG signature, detectFileType must return 'png'.
   *
   * **Validates: Requirements 5.2**
   */
  it('accepts any buffer with PNG magic bytes as png', () => {
    fc.assert(
      fc.property(pngBuffer, (buf) => {
        expect(detectFileType(buf)).toBe('png');
      }),
      { numRuns: 100 },
    );
  });

  /**
   * For any buffer starting with RIFF....WEBP, detectFileType must return 'webp'.
   *
   * **Validates: Requirements 5.2**
   */
  it('accepts any buffer with WebP magic bytes as webp', () => {
    fc.assert(
      fc.property(webpBuffer, (buf) => {
        expect(detectFileType(buf)).toBe('webp');
      }),
      { numRuns: 100 },
    );
  });

  /**
   * For any buffer that does NOT start with a recognised magic byte sequence,
   * detectFileType must return null — regardless of any extension or naming.
   *
   * **Validates: Requirements 5.2**
   */
  it('rejects any buffer without valid magic bytes (returns null)', () => {
    fc.assert(
      fc.property(invalidBuffer, (buf) => {
        expect(detectFileType(buf)).toBeNull();
      }),
      { numRuns: 100 },
    );
  });

  /**
   * The function is purely deterministic: calling it twice on the same buffer
   * always returns the same result.
   *
   * **Validates: Requirements 5.2**
   */
  it('is deterministic — same buffer always returns same result', () => {
    const allBuffers = fc.oneof(jpegBuffer, pngBuffer, webpBuffer, invalidBuffer);
    fc.assert(
      fc.property(allBuffers, (buf) => {
        const result1 = detectFileType(buf);
        const result2 = detectFileType(buf);
        expect(result1).toBe(result2);
      }),
      { numRuns: 100 },
    );
  });

  /**
   * The magic-byte check is independent of the trailing content.
   * Adding arbitrary bytes after valid magic bytes must not change the detected format.
   *
   * **Validates: Requirements 5.2**
   */
  it('ignores bytes after the magic header — format is determined by leading bytes only', () => {
    fc.assert(
      fc.property(
        fc.oneof(jpegBuffer, pngBuffer, webpBuffer),
        fc.uint8Array({ minLength: 0, maxLength: 200 }),
        (validMagicBuf, extraBytes) => {
          // Append arbitrary bytes — format detection must not change
          const extended = Buffer.concat([validMagicBuf, Buffer.from(extraBytes)]);
          expect(detectFileType(extended)).toBe(detectFileType(validMagicBuf));
        },
      ),
      { numRuns: 100 },
    );
  });
});
