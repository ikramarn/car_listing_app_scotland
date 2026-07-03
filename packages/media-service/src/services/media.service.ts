// Task 10.3 — POST /media/listings/:id/photos — batch upload pipeline
// Task 10.7 — DELETE /media/photos/:photoId — photo deletion
// Requirements: 5.1, 5.5, 5.6, 5.7, 5.9

import sharp from 'sharp';
import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { v4 as uuidv4 } from 'uuid';
import { pool } from '../db';
import { detectFileType, ImageFormat } from '../utils/magic-bytes';
import { ApiError } from '../errors/ApiError';

// ── Constants ─────────────────────────────────────────────────────────────────
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_PHOTOS_PER_LISTING = 20;
const THUMBNAIL_WIDTH = 400;
const THUMBNAIL_HEIGHT = 300;
const S3_PHYSICAL_REMOVAL_DELAY_MS = 60_000; // 60 seconds

// ── S3 client factory ─────────────────────────────────────────────────────────

let _s3Client: S3Client | null = null;

export function getS3Client(): S3Client {
  if (!_s3Client) {
    _s3Client = new S3Client({
      region: process.env['S3_REGION'] ?? 'eu-west-2',
      endpoint: process.env['S3_ENDPOINT'],
      forcePathStyle: !!process.env['S3_ENDPOINT'], // needed for localstack / minio
    });
  }
  return _s3Client;
}

/** Allows tests to inject a mock S3 client */
export function setS3Client(client: S3Client): void {
  _s3Client = client;
}

// ── Types ─────────────────────────────────────────────────────────────────────

export interface UploadFile {
  originalname: string;
  buffer: Buffer;
  size: number;
}

export interface PhotoRow {
  id: string;
  listingId: string;
  storageKey: string;
  cdnUrl: string;
  thumbUrl: string;
  position: number;
  createdAt: string;
}

export interface UploadResult {
  filename: string;
  success: true;
  photo: PhotoRow;
}

export interface UploadError {
  filename: string;
  success: false;
  error: string;
  statusCode: number;
}

export type FileResult = UploadResult | UploadError;

// ── Thumbnail generation ──────────────────────────────────────────────────────

/**
 * Generates a 400×300 JPEG thumbnail from an input buffer using sharp.
 * Uses 'cover' fit to ensure exact output dimensions regardless of source aspect ratio.
 *
 * Requirements: 5.5
 */
export async function generateThumbnail(buffer: Buffer): Promise<Buffer> {
  return sharp(buffer)
    .resize(THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT, { fit: 'cover' })
    .toFormat('jpeg')
    .toBuffer();
}

// ── S3 upload helper ──────────────────────────────────────────────────────────

async function uploadToS3(
  key: string,
  body: Buffer,
  contentType: string,
): Promise<void> {
  const bucket = process.env['S3_BUCKET'] ?? 'svm-photos';
  const s3 = getS3Client();
  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
    }),
  );
}

async function deleteFromS3(key: string): Promise<void> {
  const bucket = process.env['S3_BUCKET'] ?? 'svm-photos';
  const s3 = getS3Client();
  await s3.send(
    new DeleteObjectCommand({
      Bucket: bucket,
      Key: key,
    }),
  );
}

function buildCdnUrl(key: string): string {
  const base = (process.env['CDN_BASE_URL'] ?? '').replace(/\/$/, '');
  return `${base}/${key}`;
}

const FORMAT_CONTENT_TYPE: Record<ImageFormat, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

const FORMAT_EXT: Record<ImageFormat, string> = {
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
};

// ── Photo count query ─────────────────────────────────────────────────────────

/**
 * Returns the count of non-deleted photos for a listing.
 */
export async function getPhotoCount(listingId: string): Promise<number> {
  const result = await pool.query<{ count: string }>(
    `SELECT COUNT(*) AS count FROM photos WHERE listing_id = $1 AND deleted_at IS NULL`,
    [listingId],
  );
  return parseInt(result.rows[0]?.count ?? '0', 10);
}

// ── Core upload pipeline ──────────────────────────────────────────────────────

/**
 * Processes a batch of uploaded files for a listing.
 *
 * For each file:
 *  1. Validate size ≤ 10 MB
 *  2. Validate format via magic bytes (JPEG / PNG / WebP)
 *  3. Check that adding this file would not push total count > 20
 *  4. Generate 400×300 JPEG thumbnail
 *  5. Upload original + thumbnail to S3
 *  6. Insert photo row in listing_db
 *  7. Return per-file result
 *
 * Each file is processed independently; failures of one do not affect others.
 * Returns 207 Multi-Status semantics (caller receives the array; HTTP layer adds 207).
 *
 * Requirements: 5.1, 5.5, 5.6, 5.9
 */
export async function uploadPhotos(
  listingId: string,
  files: UploadFile[],
): Promise<FileResult[]> {
  const results: FileResult[] = [];

  // Track how many have been successfully uploaded so far in this batch
  let successfulInBatch = 0;

  for (const file of files) {
    // ── 1. Size check ────────────────────────────────────────────────────────
    if (file.size > MAX_FILE_SIZE_BYTES) {
      results.push({
        filename: file.originalname,
        success: false,
        error: `File exceeds the maximum allowed size of 10 MB`,
        statusCode: 413,
      });
      continue;
    }

    // ── 2. Magic-byte format check ───────────────────────────────────────────
    const format = detectFileType(file.buffer);
    if (!format) {
      results.push({
        filename: file.originalname,
        success: false,
        error: `File format not supported. Accepted formats: jpeg, png, webp`,
        statusCode: 415,
      });
      continue;
    }

    // ── 3. Photo count check ─────────────────────────────────────────────────
    const currentCount = await getPhotoCount(listingId);
    if (currentCount + successfulInBatch + 1 > MAX_PHOTOS_PER_LISTING) {
      results.push({
        filename: file.originalname,
        success: false,
        error: `Photo limit exceeded. Current count: ${currentCount + successfulInBatch}. Allowed range: 1–20`,
        statusCode: 422,
      });
      continue;
    }

    try {
      // ── 4. Generate thumbnail ──────────────────────────────────────────────
      const thumbnail = await generateThumbnail(file.buffer);

      // ── 5. Upload to S3 ────────────────────────────────────────────────────
      const fileId = uuidv4();
      const ext = FORMAT_EXT[format];
      const originalKey = `listings/${listingId}/${fileId}.${ext}`;
      const thumbKey = `listings/${listingId}/thumbs/${fileId}.jpg`;

      await uploadToS3(originalKey, file.buffer, FORMAT_CONTENT_TYPE[format]);
      await uploadToS3(thumbKey, thumbnail, 'image/jpeg');

      const cdnUrl = buildCdnUrl(originalKey);
      const thumbUrl = buildCdnUrl(thumbKey);

      // ── 6. Insert DB row ───────────────────────────────────────────────────
      const position = currentCount + successfulInBatch;
      const dbResult = await pool.query<{
        id: string;
        listing_id: string;
        storage_key: string;
        cdn_url: string;
        thumb_url: string;
        position: number;
        created_at: string;
      }>(
        `INSERT INTO photos (listing_id, storage_key, cdn_url, thumb_url, position)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, listing_id, storage_key, cdn_url, thumb_url, position, created_at`,
        [listingId, originalKey, cdnUrl, thumbUrl, position],
      );

      const row = dbResult.rows[0]!;
      successfulInBatch++;

      results.push({
        filename: file.originalname,
        success: true,
        photo: {
          id: row.id,
          listingId: row.listing_id,
          storageKey: row.storage_key,
          cdnUrl: row.cdn_url,
          thumbUrl: row.thumb_url,
          position: row.position,
          createdAt: row.created_at,
        },
      });
    } catch (err) {
      console.error('[media-service] Failed to process file', { filename: file.originalname, err });
      results.push({
        filename: file.originalname,
        success: false,
        error: 'Failed to process file due to an internal error',
        statusCode: 500,
      });
    }
  }

  return results;
}

// ── Photo deletion ────────────────────────────────────────────────────────────

/**
 * Soft-deletes a photo and schedules physical removal from S3 within 60 seconds.
 *
 * Steps:
 *  1. Query photo + listing ownership
 *  2. Verify requesting user owns the listing
 *  3. Soft-delete: set deleted_at = NOW()
 *  4. Schedule S3 physical removal within 60 s (setTimeout)
 *
 * Requirements: 5.7
 */
export async function deletePhoto(photoId: string, requestingUserId: string): Promise<void> {
  // ── 1. Fetch photo + listing owner ────────────────────────────────────────
  const result = await pool.query<{
    id: string;
    storage_key: string;
    deleted_at: Date | null;
    listing_user_id: string;
  }>(
    `SELECT p.id, p.storage_key, p.deleted_at, l.user_id AS listing_user_id
     FROM photos p
     JOIN listings l ON l.id = p.listing_id
     WHERE p.id = $1
     LIMIT 1`,
    [photoId],
  );

  if (!result.rowCount || result.rowCount === 0) {
    throw ApiError.notFound('Photo not found');
  }

  const photo = result.rows[0]!;

  // ── 2. Ownership check ────────────────────────────────────────────────────
  if (photo.listing_user_id !== requestingUserId) {
    throw ApiError.forbidden();
  }

  // Already deleted — idempotent
  if (photo.deleted_at !== null) {
    return;
  }

  // ── 3. Soft-delete ────────────────────────────────────────────────────────
  await pool.query(
    `UPDATE photos SET deleted_at = NOW() WHERE id = $1`,
    [photoId],
  );

  // ── 4. Schedule physical S3 removal within 60 seconds ────────────────────
  const storageKey = photo.storage_key;
  const bucket = process.env['S3_BUCKET'] ?? 'svm-photos';
  const thumbKey = storageKey.replace(/^(listings\/[^/]+\/)([^/]+)$/, '$1thumbs/$2').replace(/\.[^.]+$/, '.jpg');

  setTimeout(async () => {
    try {
      await deleteFromS3(storageKey);
    } catch (err) {
      console.error('[media-service] Failed to delete original from S3', { storageKey, bucket, err });
    }
    try {
      await deleteFromS3(thumbKey);
    } catch (err) {
      console.error('[media-service] Failed to delete thumbnail from S3', { thumbKey, bucket, err });
    }
  }, S3_PHYSICAL_REMOVAL_DELAY_MS);
}
