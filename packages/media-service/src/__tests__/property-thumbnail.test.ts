/**
 * Property-based tests for thumbnail dimension invariant.
 *
 * // Feature: scotland-vehicle-marketplace, Property 12: Thumbnail Dimension Invariant
 *
 * Property 12: Thumbnail Dimension Invariant
 * For any successfully uploaded and processed photo, the generated thumbnail must
 * have dimensions of exactly 400 pixels wide by 300 pixels tall, regardless of the
 * original image's dimensions, aspect ratio, or format.
 *
 * Uses real sharp (NOT mocked) to test the actual image processing logic.
 *
 * **Validates: Requirements 5.5**
 */

import * as fc from 'fast-check';
import sharp from 'sharp';
import { generateThumbnail } from '../services/media.service';

// ── Do NOT mock sharp in this test file ──────────────────────────────────────

/**
 * Creates a minimal valid JPEG buffer of the given dimensions using sharp.
 * Uses a solid-colour image for speed.
 */
async function createTestJpeg(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 128, g: 128, b: 128 },
    },
  })
    .toFormat('jpeg')
    .toBuffer();
}

/**
 * Creates a minimal valid PNG buffer of the given dimensions using sharp.
 */
async function createTestPng(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 100, g: 150, b: 200 },
    },
  })
    .toFormat('png')
    .toBuffer();
}

// ── Property tests ────────────────────────────────────────────────────────────

describe('Property 12: Thumbnail Dimension Invariant', () => {
  /**
   * For JPEG images of arbitrary dimensions (1×1 to 500×500),
   * the generated thumbnail must always be exactly 400×300 pixels.
   *
   * **Validates: Requirements 5.5**
   */
  it('always produces a 400×300 thumbnail from JPEG images of any dimension', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 500 }),
        fc.integer({ min: 1, max: 500 }),
        async (width, height) => {
          const source = await createTestJpeg(width, height);
          const thumbnail = await generateThumbnail(source);

          const metadata = await sharp(thumbnail).metadata();
          expect(metadata.width).toBe(400);
          expect(metadata.height).toBe(300);
        },
      ),
      { numRuns: 100 },
    );
  }, 120_000);

  /**
   * For PNG images of arbitrary dimensions (1×1 to 500×500),
   * the generated thumbnail must always be exactly 400×300 pixels.
   *
   * **Validates: Requirements 5.5**
   */
  it('always produces a 400×300 thumbnail from PNG images of any dimension', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 500 }),
        fc.integer({ min: 1, max: 500 }),
        async (width, height) => {
          const source = await createTestPng(width, height);
          const thumbnail = await generateThumbnail(source);

          const metadata = await sharp(thumbnail).metadata();
          expect(metadata.width).toBe(400);
          expect(metadata.height).toBe(300);
        },
      ),
      { numRuns: 100 },
    );
  }, 120_000);

  /**
   * The thumbnail output must always be a JPEG (regardless of input format).
   *
   * **Validates: Requirements 5.5**
   */
  it('always outputs a JPEG thumbnail regardless of input format', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 200 }),
        fc.integer({ min: 1, max: 200 }),
        fc.boolean(),
        async (width, height, usePng) => {
          const source = usePng
            ? await createTestPng(width, height)
            : await createTestJpeg(width, height);
          const thumbnail = await generateThumbnail(source);

          const metadata = await sharp(thumbnail).metadata();
          expect(metadata.format).toBe('jpeg');
        },
      ),
      { numRuns: 100 },
    );
  }, 120_000);

  /**
   * Landscape, portrait, and square aspect ratios all produce exactly 400×300.
   *
   * **Validates: Requirements 5.5**
   */
  it('handles extreme aspect ratios — very wide, very tall, and square', async () => {
    const testCases = [
      { width: 2000, height: 1, label: 'extreme landscape' },
      { width: 1, height: 2000, label: 'extreme portrait' },
      { width: 300, height: 300, label: 'square' },
      { width: 400, height: 300, label: 'exact match dimensions' },
      { width: 1, height: 1, label: '1×1 pixel' },
    ];

    for (const { width, height, label } of testCases) {
      const source = await createTestJpeg(width, height);
      const thumbnail = await generateThumbnail(source);
      const metadata = await sharp(thumbnail).metadata();

      expect(metadata.width).toBe(400);
      expect(metadata.height).toBe(300);
      // Ensure we can verify the label in failure messages
      expect(`${label}: ${metadata.width}×${metadata.height}`).toBe(`${label}: 400×300`);
    }
  });
});
