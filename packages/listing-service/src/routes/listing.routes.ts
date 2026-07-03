import { Router } from 'express';
import {
  createListingController,
  getListingController,
  updateListingController,
  deleteListingController,
  markSoldController,
  dvlaLookupController,
  searchListingsController,
  likeListingController,
  unlikeListingController,
  getSavedListingsController,
} from '../controllers/listing.controller';

const router = Router();

/**
 * GET /listings
 * Search / browse active listings (public).
 * MUST be defined before /dvla/:reg and /:id to avoid route collisions.
 * Requirements: 6.1–6.7
 */
router.get('/', searchListingsController);

/**
 * GET /listings/saved
 * User's saved/liked listings (authenticated).
 * MUST be defined before /:id to avoid route collision.
 * Requirements: 9.5, 9.6
 */
router.get('/saved', getSavedListingsController);

/**
 * GET /listings/dvla/:reg
 * DVLA vehicle lookup by registration number.
 * MUST be defined before /:id to avoid route collision.
 * Requirements: 4.1, 4.3, 4.4, 4.5, 4.6, 4.7
 */
router.get('/dvla/:reg', dvlaLookupController);

/**
 * POST /listings
 * Create a new vehicle listing.
 * Requirements: 3.1, 3.4, 3.5, 3.7, 3.8, 11.3, 11.4
 */
router.post('/', createListingController);

/**
 * GET /listings/:id
 * Retrieve a single listing by id.
 * Requirements: 7.1, 7.2, 7.3, 7.4
 */
router.get('/:id', getListingController);

/**
 * PATCH /listings/:id
 * Edit an existing listing.
 * Requirements: 8.1, 8.2, 8.3
 */
router.patch('/:id', updateListingController);

/**
 * DELETE /listings/:id
 * Soft-delete a listing.
 * Requirements: 8.7, 8.8
 */
router.delete('/:id', deleteListingController);

/**
 * POST /listings/:id/sold
 * Mark a listing as sold.
 * Requirements: 8.5, 8.6, 8.9
 */
router.post('/:id/sold', markSoldController);

/**
 * POST /listings/:id/like
 * Save (like) a listing for the authenticated user.
 * Requirements: 9.1, 9.2, 9.7
 */
router.post('/:id/like', likeListingController);

/**
 * DELETE /listings/:id/like
 * Remove a saved listing (unlike) for the authenticated user.
 * Requirements: 9.3, 9.4
 */
router.delete('/:id/like', unlikeListingController);

export { router as listingRouter };
