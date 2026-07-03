import axios from 'axios';
import { getRedisClient } from '../redis';
import { ApiError } from '../errors/ApiError';

/**
 * Data shape returned by the DVLA Vehicle Enquiry API and cached in Redis.
 */
export interface DVLAVehicleData {
  make?: string;
  model?: string;
  yearOfManufacture?: number;
  fuelType?: string;
  engineCapacity?: number;
  colour?: string;
  taxStatus?: string;
  motExpiryDate?: string;
  dvlaVerified: true;
}

/**
 * Raw response shape from the DVLA Vehicle Enquiry API.
 * Only the fields we care about are typed; additional fields are ignored.
 */
interface DVLARawResponse {
  make?: string;
  // DVLA does not return a model — listed for completeness in mapping
  yearOfManufacture?: number;
  fuelType?: string;
  engineCapacity?: number;
  colour?: string;
  taxStatus?: string;
  motExpiryDate?: string;
}

const DVLA_URL =
  'https://driver-vehicle-licensing.api.gov.uk/vehicle-enquiry/v1/vehicles';

const REDIS_TTL_SECONDS = 3600;

/**
 * Looks up vehicle data from the DVLA Vehicle Enquiry API.
 *
 * Steps:
 *  1. Normalise registration to uppercase, strip spaces.
 *  2. Check Redis cache (`dvla:{normalised}`) — return cached data if present.
 *  3. POST to DVLA API with 5-second timeout.
 *  4. DVLA 404 → throw ApiError 404 VEHICLE_NOT_FOUND.
 *  5. Timeout (ECONNABORTED) or any other error → throw ApiError 504 DVLA_TIMEOUT.
 *  6. Success → map fields, cache for 3600s, return with dvlaVerified: true.
 *
 * Requirements: 4.1, 4.3, 4.4, 4.5, 4.6, 4.7
 */
export async function lookupDVLA(reg: string): Promise<DVLAVehicleData> {
  // 1. Normalise
  const normalised = reg.toUpperCase().replace(/\s+/g, '');

  // 2. Check Redis cache
  const redis = getRedisClient();
  const cacheKey = `dvla:${normalised}`;

  try {
    const cached = await redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached) as DVLAVehicleData;
    }
  } catch {
    // Redis errors are non-fatal — proceed to DVLA API call
  }

  // 3. Call DVLA API
  let raw: DVLARawResponse;
  try {
    const response = await axios.post<DVLARawResponse>(
      DVLA_URL,
      { registrationNumber: normalised },
      {
        headers: {
          'x-api-key': process.env['DVLA_API_KEY'] ?? '',
          'Content-Type': 'application/json',
        },
        timeout: 5000,
      },
    );
    raw = response.data;
  } catch (err: unknown) {
    // 4. DVLA 404 → vehicle not found
    if (
      axios.isAxiosError(err) &&
      err.response?.status === 404
    ) {
      throw ApiError.vehicleNotFound();
    }

    // 5. Timeout (ECONNABORTED) or any other error → 504
    throw ApiError.dvlaTimeout();
  }

  // 6. Map response, cache, return
  const data: DVLAVehicleData = {
    dvlaVerified: true,
    ...(raw.make !== undefined && { make: raw.make }),
    ...(raw.yearOfManufacture !== undefined && { yearOfManufacture: raw.yearOfManufacture }),
    ...(raw.fuelType !== undefined && { fuelType: raw.fuelType }),
    ...(raw.engineCapacity !== undefined && { engineCapacity: raw.engineCapacity }),
    ...(raw.colour !== undefined && { colour: raw.colour }),
    ...(raw.taxStatus !== undefined && { taxStatus: raw.taxStatus }),
    ...(raw.motExpiryDate !== undefined && { motExpiryDate: raw.motExpiryDate }),
  };

  try {
    await redis.set(cacheKey, JSON.stringify(data), 'EX', REDIS_TTL_SECONDS);
  } catch {
    // Redis write failures are non-fatal
  }

  return data;
}
