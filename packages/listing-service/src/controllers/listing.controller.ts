import { Request, Response, NextFunction } from 'express';
import {
  createListing,
  getListing,
  updateListing,
  deleteListing,
  markSold,
  searchListings,
  likeListing,
  unlikeListing,
  getSavedListings,
  type SearchParams,
} from '../services/listing.service';
import { lookupDVLA } from '../services/dvla.service';
import { validateUKRegistration } from '../validators/registration.validator';
import { ApiError } from '../errors/ApiError';
import type { CreateListingDto } from '@svm/shared';

type RequestWithCorrelationId = Request & { correlationId: string };

/**
 * POST /listings
 *
 * Creates a new vehicle listing for the authenticated user.
 * The API Gateway validates the JWT and forwards user identity via headers:
 *   - X-User-ID      → userId
 *   - X-Account-Type → accountType
 *
 * Returns 201 { listingId } on success.
 *
 * Requirements: 3.1, 3.4, 3.5, 3.7, 3.8, 11.3, 11.4
 */
export async function createListingController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = req.headers['x-user-id'];
    const accountType = req.headers['x-account-type'];

    if (typeof userId !== 'string' || userId.trim().length === 0) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Missing X-User-ID header');
    }

    if (typeof accountType !== 'string' || accountType.trim().length === 0) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Missing X-Account-Type header');
    }

    const dto: CreateListingDto = {
      registrationNumber: req.body.registration_number,
      make: req.body.make,
      model: req.body.model,
      year: req.body.year,
      fuelType: req.body.fuel_type,
      engineSizeCc: req.body.engine_size_cc,
      colour: req.body.colour,
      motExpiry: req.body.mot_expiry,
      taxStatus: req.body.tax_status,
      condition: req.body.condition,
      askingPrice: req.body.asking_price,
      contactPhone: req.body.contact_phone,
      postcode: req.body.postcode,
      description: req.body.description,
    };

    const result = await createListing(userId.trim(), accountType.trim(), dto);

    const correlationId = (req as RequestWithCorrelationId).correlationId;
    res.status(201).json({ listingId: result.listingId, correlationId });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /listings/:id
 *
 * Returns full listing payload.
 * - Active listings: visible to everyone
 * - Non-active: 404 unless requester is the owner
 * - Increments view counter per unique session key (X-Session-Key header), excluding owner
 *
 * Requirements: 7.1, 7.2, 7.3, 7.4
 */
export async function getListingController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const listingId = req.params['id']!;
    const rawUserId = req.headers['x-user-id'];
    const requesterId = typeof rawUserId === 'string' && rawUserId.trim().length > 0
      ? rawUserId.trim()
      : null;
    const sessionKey = typeof req.headers['x-session-key'] === 'string' && req.headers['x-session-key'].trim().length > 0
      ? req.headers['x-session-key'].trim()
      : null;

    const listing = await getListing(listingId, requesterId, sessionKey);

    res.status(200).json(listing);
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /listings/:id
 *
 * Partially updates a listing.
 * - Requester must be the owner → else 403
 * - status must be 'active' → else 409 LISTING_NOT_EDITABLE
 * - Validates editable fields: description, asking_price, condition, contact_phone
 *
 * Requirements: 8.1, 8.2, 8.3
 */
export async function updateListingController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const listingId = req.params['id']!;
    const rawUserId = req.headers['x-user-id'];

    if (typeof rawUserId !== 'string' || rawUserId.trim().length === 0) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Missing X-User-ID header');
    }

    const updated = await updateListing(listingId, rawUserId.trim(), {
      description: req.body.description,
      asking_price: req.body.asking_price,
      condition: req.body.condition,
      contact_phone: req.body.contact_phone,
    });

    res.status(200).json(updated);
  } catch (err) {
    next(err);
  }
}

/**
 * DELETE /listings/:id
 *
 * Soft-deletes a listing (sets status = 'deleted').
 * - Requester must be the owner → else 403
 *
 * Requirements: 8.7, 8.8
 */
export async function deleteListingController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const listingId = req.params['id']!;
    const rawUserId = req.headers['x-user-id'];

    if (typeof rawUserId !== 'string' || rawUserId.trim().length === 0) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Missing X-User-ID header');
    }

    await deleteListing(listingId, rawUserId.trim());

    res.status(200).json({ message: 'Listing deleted' });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /listings/dvla/:reg
 *
 * Looks up vehicle data from the DVLA Vehicle Enquiry API by registration number.
 * - Validates reg format; rejects with 422 INVALID_REGISTRATION_NUMBER if invalid.
 * - Returns DVLA vehicle data with dvlaVerified: true on success.
 * - 404 VEHICLE_NOT_FOUND if DVLA reports the vehicle does not exist.
 * - 504 DVLA_TIMEOUT if DVLA times out or is otherwise unavailable.
 *
 * Requirements: 4.1, 4.3, 4.4, 4.5, 4.6, 4.7
 */
export async function dvlaLookupController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const reg = req.params['reg']!;

    // Validate registration format before hitting the external API
    const regError = validateUKRegistration(reg);
    if (regError) {
      throw ApiError.invalidRegistrationNumber();
    }

    const data = await lookupDVLA(reg);
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

/**
 * POST /listings/:id/sold
 *
 * Marks a listing as sold (sets status = 'sold').
 * - Requester must be the owner → else 403
 *
 * Requirements: 8.5, 8.6, 8.9
 */
export async function markSoldController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const listingId = req.params['id']!;
    const rawUserId = req.headers['x-user-id'];

    if (typeof rawUserId !== 'string' || rawUserId.trim().length === 0) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Missing X-User-ID header');
    }

    await markSold(listingId, rawUserId.trim());

    res.status(200).json({ message: 'Listing marked as sold' });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /listings
 *
 * Public search/browse endpoint.
 * Accepts optional filter, sort, and pagination query parameters.
 *
 * Requirements: 6.1–6.7
 */
export async function searchListingsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const q = req.query as Record<string, string | undefined>;

    const params: SearchParams = {
      make: q['make'],
      model: q['model'],
      min_price: q['min_price'] !== undefined ? parseFloat(q['min_price']) : undefined,
      max_price: q['max_price'] !== undefined ? parseFloat(q['max_price']) : undefined,
      min_year: q['min_year'] !== undefined ? parseInt(q['min_year'], 10) : undefined,
      max_year: q['max_year'] !== undefined ? parseInt(q['max_year'], 10) : undefined,
      fuel_type: q['fuel_type'],
      condition: q['condition'],
      location: q['location'],
      sort: q['sort'] as SearchParams['sort'],
      page: q['page'] !== undefined ? parseInt(q['page'], 10) : 1,
    };

    const result = await searchListings(params);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

/**
 * POST /listings/:id/like
 *
 * Saves (likes) a listing for the authenticated user. Idempotent.
 * Returns 404 if the listing does not exist.
 *
 * Requirements: 9.1, 9.2, 9.7
 */
export async function likeListingController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const listingId = req.params['id']!;
    const rawUserId = req.headers['x-user-id'];

    if (typeof rawUserId !== 'string' || rawUserId.trim().length === 0) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Missing X-User-ID header');
    }

    await likeListing(rawUserId.trim(), listingId);
    res.status(200).json({ message: 'Listing saved' });
  } catch (err) {
    next(err);
  }
}

/**
 * DELETE /listings/:id/like
 *
 * Removes a saved listing for the authenticated user. Idempotent.
 *
 * Requirements: 9.3, 9.4
 */
export async function unlikeListingController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const listingId = req.params['id']!;
    const rawUserId = req.headers['x-user-id'];

    if (typeof rawUserId !== 'string' || rawUserId.trim().length === 0) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Missing X-User-ID header');
    }

    await unlikeListing(rawUserId.trim(), listingId);
    res.status(200).json({ message: 'Listing removed from saved' });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /listings/saved
 *
 * Returns the authenticated user's saved listings, ordered by save date.
 * MUST be registered before /:id to avoid route collision.
 *
 * Requirements: 9.5, 9.6
 */
export async function getSavedListingsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const rawUserId = req.headers['x-user-id'];

    if (typeof rawUserId !== 'string' || rawUserId.trim().length === 0) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Missing X-User-ID header');
    }

    const page = req.query['page'] !== undefined ? parseInt(req.query['page'] as string, 10) : 1;
    const result = await getSavedListings(rawUserId.trim(), page);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}
