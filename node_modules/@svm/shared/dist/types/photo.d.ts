/**
 * Photo entity — stored in listing_db (photos table),
 * written by Media_Service, read by Listing_Service.
 */
export interface Photo {
    /** UUID primary key */
    id: string;
    /** UUID of the parent listing */
    listingId: string;
    /** Object-storage key (path within the bucket) */
    storageKey: string;
    /** CDN-backed URL of the full-resolution image */
    cdnUrl: string;
    /** CDN-backed URL of the 400×300 JPEG thumbnail */
    thumbUrl: string;
    /** Display order position (0-based) */
    position: number;
    /** Soft-deletion timestamp; null when not deleted */
    deletedAt: Date | null;
    createdAt: Date;
}
/**
 * Per-file result returned in a 207 batch-upload response.
 */
export interface PhotoUploadResult {
    /** Original filename as supplied by the client */
    filename: string;
    success: boolean;
    /** Populated on success */
    photo?: Photo;
    /** Populated on failure */
    error?: string;
    /** HTTP-equivalent status code for this file */
    statusCode: number;
}
//# sourceMappingURL=photo.d.ts.map