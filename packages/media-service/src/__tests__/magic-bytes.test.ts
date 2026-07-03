/**
 * Unit tests for magic-byte file format validation.
 * Task 10.1 — Requirements: 5.2, 5.3, 5.4
 */

import { detectFileType } from '../utils/magic-bytes';

describe('detectFileType()', () => {
  // ── JPEG ──────────────────────────────────────────────────────────────────

  it('detects a valid JPEG buffer', () => {
    const buf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
    expect(detectFileType(buf)).toBe('jpeg');
  });

  it('detects JPEG regardless of bytes after the magic header', () => {
    const buf = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x00, 0x00, 0x00]);
    expect(detectFileType(buf)).toBe('jpeg');
  });

  // ── PNG ───────────────────────────────────────────────────────────────────

  it('detects a valid PNG buffer', () => {
    const buf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    expect(detectFileType(buf)).toBe('png');
  });

  it('returns null for a buffer with only 7 bytes that would otherwise match PNG', () => {
    const buf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a]);
    // Only 7 bytes — PNG needs 8
    expect(detectFileType(buf)).toBeNull();
  });

  // ── WebP ──────────────────────────────────────────────────────────────────

  it('detects a valid WebP buffer', () => {
    // RIFF....WEBP
    const buf = Buffer.from([
      0x52, 0x49, 0x46, 0x46, // RIFF
      0x00, 0x00, 0x00, 0x00, // file size (irrelevant for detection)
      0x57, 0x45, 0x42, 0x50, // WEBP
    ]);
    expect(detectFileType(buf)).toBe('webp');
  });

  it('detects WebP with arbitrary bytes 4–7', () => {
    const buf = Buffer.from([
      0x52, 0x49, 0x46, 0x46,
      0xab, 0xcd, 0xef, 0x12,
      0x57, 0x45, 0x42, 0x50,
    ]);
    expect(detectFileType(buf)).toBe('webp');
  });

  // ── Rejection cases ────────────────────────────────────────────────────────

  it('returns null for an empty buffer', () => {
    expect(detectFileType(Buffer.alloc(0))).toBeNull();
  });

  it('returns null for a GIF buffer', () => {
    const buf = Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
    expect(detectFileType(buf)).toBeNull();
  });

  it('returns null for a PDF buffer', () => {
    const buf = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d]);
    expect(detectFileType(buf)).toBeNull();
  });

  it('returns null for an all-zeros buffer', () => {
    expect(detectFileType(Buffer.alloc(20, 0x00))).toBeNull();
  });

  it('returns null for a text buffer with a .jpg extension in name but wrong magic', () => {
    // The function only inspects bytes, not names — this should return null
    const buf = Buffer.from('This is plain text', 'utf8');
    expect(detectFileType(buf)).toBeNull();
  });

  it('returns null for a RIFF header without WEBP signature', () => {
    const buf = Buffer.from([
      0x52, 0x49, 0x46, 0x46,
      0x00, 0x00, 0x00, 0x00,
      0x41, 0x56, 0x49, 0x20, // AVI not WEBP
    ]);
    expect(detectFileType(buf)).toBeNull();
  });

  it('returns null for a buffer shorter than 3 bytes', () => {
    expect(detectFileType(Buffer.from([0xff, 0xd8]))).toBeNull();
  });
});
