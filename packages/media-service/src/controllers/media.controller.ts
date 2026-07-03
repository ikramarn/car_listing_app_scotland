import { Request, Response, NextFunction } from 'express';
import { uploadPhotos, deletePhoto, UploadFile } from '../services/media.service';
import { ApiError } from '../errors/ApiError';

type RequestWithUser = Request & { correlationId: string };

/**
 * POST /media/listings/:id/photos
 *
 * Accepts multipart/form-data with field `photos` (up to 20 files).
 * The API Gateway places the authenticated user's ID in `X-User-ID` header.
 *
 * Returns 207 Multi-Status with per-file results:
 * { results: [{ filename, success, photo? } | { filename, success: false, error }] }
 *
 * Requirements: 5.1, 5.5, 5.6, 5.9
 */
export async function uploadPhotosController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const listingId = req.params['id'];
    if (!listingId) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Listing ID is required');
    }

    // Collect uploaded files from multer
    const rawFiles = req.files as Express.Multer.File[] | undefined;
    if (!rawFiles || rawFiles.length === 0) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'No files provided' });
      return;
    }

    const files: UploadFile[] = rawFiles.map((f) => ({
      originalname: f.originalname,
      buffer: f.buffer,
      size: f.size,
    }));

    const results = await uploadPhotos(listingId, files);

    res.status(207).json({ results });
  } catch (err) {
    next(err);
  }
}

/**
 * DELETE /media/photos/:photoId
 *
 * Soft-deletes the photo, verifying the requester owns the associated listing.
 * The API Gateway places the authenticated user's ID in `X-User-ID` header.
 *
 * Returns 200 { message: "Photo deleted" }
 *
 * Requirements: 5.7
 */
export async function deletePhotoController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const photoId = req.params['photoId'];
    if (!photoId) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Photo ID is required');
    }

    // Trust X-User-ID set by the API Gateway after JWT validation
    const requestingUserId = req.headers['x-user-id'] as string | undefined;
    if (!requestingUserId) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Authentication required');
    }

    void (req as RequestWithUser).correlationId;

    await deletePhoto(photoId, requestingUserId);

    res.status(200).json({ message: 'Photo deleted' });
  } catch (err) {
    next(err);
  }
}
