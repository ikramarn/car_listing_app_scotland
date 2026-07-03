import { Router } from 'express';
import multer from 'multer';
import { uploadPhotosController, deletePhotoController } from '../controllers/media.controller';

const router = Router();

/**
 * Multer configuration:
 * - Store files in memory (buffer) so we can inspect magic bytes before persisting
 * - Accept up to 20 files per request under the `photos` field name
 * - Set a generous file size limit; per-file 10 MB enforcement is done in the service layer
 *   (multer's limits.fileSize is an early rejection, service-level is the authoritative check)
 */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: 20,
    fileSize: 10 * 1024 * 1024 + 1, // +1 byte so we receive the buffer and check in service
  },
});

/**
 * POST /media/listings/:id/photos
 * Batch upload photos for a listing.
 * Requires authentication (X-User-ID injected by API Gateway).
 */
router.post(
  '/listings/:id/photos',
  upload.array('photos', 20),
  uploadPhotosController,
);

/**
 * DELETE /media/photos/:photoId
 * Soft-delete a photo.
 * Requires authentication (X-User-ID injected by API Gateway).
 */
router.delete('/photos/:photoId', deletePhotoController);

export { router as mediaRouter };
