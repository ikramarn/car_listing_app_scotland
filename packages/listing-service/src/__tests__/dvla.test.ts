/**
 * Unit tests for the DVLA lookup endpoint.
 *
 * Covers:
 *  - Valid reg + DVLA success → 200 with mapped fields
 *  - DVLA 404 → 404 VEHICLE_NOT_FOUND
 *  - Timeout → 504 DVLA_TIMEOUT
 *  - Invalid reg format → 422 INVALID_REGISTRATION_NUMBER
 *  - Cached response returned without calling axios
 *
 * Requirements: 4.1, 4.3, 4.4, 4.5, 4.6, 4.7
 */

import request from 'supertest';
import axios from 'axios';
import { app } from '../app';

// ── Mocks ─────────────────────────────────────────────────────────────────────

jest.mock('axios');
const mockedAxiosPost = jest.fn();
(axios as jest.Mocked<typeof axios>).post = mockedAxiosPost;

// Mock redis module
const mockGet = jest.fn();
const mockSet = jest.fn();
jest.mock('../redis', () => ({
  getRedisClient: () => ({
    get: mockGet,
    set: mockSet,
    on: jest.fn(),
  }),
}));

// ── Helpers ───────────────────────────────────────────────────────────────────

/** A valid current-format registration */
const VALID_REG = 'AB12CDE';

/** A typical DVLA API raw response */
const DVLA_RAW_RESPONSE = {
  make: 'FORD',
  yearOfManufacture: 2012,
  fuelType: 'PETROL',
  engineCapacity: 1596,
  colour: 'BLUE',
  taxStatus: 'Taxed',
  motExpiryDate: '2025-06-01',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockedAxiosPost.mockReset();
  // Default: Redis cache miss
  mockGet.mockResolvedValue(null);
  mockSet.mockResolvedValue('OK');
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('GET /listings/dvla/:reg', () => {
  describe('valid registration + DVLA success', () => {
    it('returns 200 with mapped vehicle fields and dvlaVerified: true', async () => {
      mockedAxiosPost.mockResolvedValue({ data: DVLA_RAW_RESPONSE });
      jest.spyOn(axios, 'isAxiosError').mockReturnValue(false);

      const res = await request(app).get(`/listings/dvla/${VALID_REG}`);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        make: 'FORD',
        yearOfManufacture: 2012,
        fuelType: 'PETROL',
        engineCapacity: 1596,
        colour: 'BLUE',
        taxStatus: 'Taxed',
        motExpiryDate: '2025-06-01',
        dvlaVerified: true,
      });
    });

    it('calls the DVLA API with the normalised (uppercase, no spaces) registration', async () => {
      mockedAxiosPost.mockResolvedValue({ data: DVLA_RAW_RESPONSE });
      jest.spyOn(axios, 'isAxiosError').mockReturnValue(false);

      // Send with lowercase and spaces (URL-encoded space = %20)
      await request(app).get('/listings/dvla/ab12%20cde');

      expect(mockedAxiosPost).toHaveBeenCalledWith(
        expect.stringContaining('vehicle-enquiry'),
        { registrationNumber: 'AB12CDE' },
        expect.objectContaining({ timeout: 5000 }),
      );
    });

    it('caches the result in Redis after a successful DVLA call', async () => {
      mockedAxiosPost.mockResolvedValue({ data: DVLA_RAW_RESPONSE });
      jest.spyOn(axios, 'isAxiosError').mockReturnValue(false);

      await request(app).get(`/listings/dvla/${VALID_REG}`);

      expect(mockSet).toHaveBeenCalledWith(
        `dvla:${VALID_REG}`,
        expect.any(String),
        'EX',
        3600,
      );
    });
  });

  describe('DVLA 404 — vehicle not found', () => {
    it('returns 404 VEHICLE_NOT_FOUND when DVLA responds with 404', async () => {
      const err = Object.assign(new Error('Not Found'), {
        response: { status: 404 },
      });
      mockedAxiosPost.mockRejectedValue(err);
      jest.spyOn(axios, 'isAxiosError').mockReturnValue(true);

      const res = await request(app).get(`/listings/dvla/${VALID_REG}`);

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('VEHICLE_NOT_FOUND');
    });
  });

  describe('DVLA timeout', () => {
    it('returns 504 DVLA_TIMEOUT when axios throws ECONNABORTED', async () => {
      const err = Object.assign(new Error('timeout'), {
        code: 'ECONNABORTED',
      });
      mockedAxiosPost.mockRejectedValue(err);
      jest.spyOn(axios, 'isAxiosError').mockReturnValue(true);

      const res = await request(app).get(`/listings/dvla/${VALID_REG}`);

      expect(res.status).toBe(504);
      expect(res.body.error).toBe('DVLA_TIMEOUT');
    });

    it('returns 504 DVLA_TIMEOUT on any unexpected DVLA error', async () => {
      const err = Object.assign(new Error('Internal Server Error'), {
        response: { status: 500 },
      });
      mockedAxiosPost.mockRejectedValue(err);
      jest.spyOn(axios, 'isAxiosError').mockReturnValue(true);

      const res = await request(app).get(`/listings/dvla/${VALID_REG}`);

      expect(res.status).toBe(504);
      expect(res.body.error).toBe('DVLA_TIMEOUT');
    });
  });

  describe('invalid registration format', () => {
    it('returns 422 INVALID_REGISTRATION_NUMBER without calling axios', async () => {
      const res = await request(app).get('/listings/dvla/NOT-VALID-REG');

      expect(res.status).toBe(422);
      expect(res.body.error).toBe('INVALID_REGISTRATION_NUMBER');
      expect(mockedAxiosPost).not.toHaveBeenCalled();
    });

    it('rejects a digits-only string as invalid', async () => {
      const res = await request(app).get('/listings/dvla/12345678');

      expect(res.status).toBe(422);
      expect(res.body.error).toBe('INVALID_REGISTRATION_NUMBER');
      expect(mockedAxiosPost).not.toHaveBeenCalled();
    });
  });

  describe('Redis cache hit', () => {
    it('returns cached data without calling the DVLA API', async () => {
      const cached = {
        make: 'VAUXHALL',
        yearOfManufacture: 2015,
        dvlaVerified: true,
      };
      mockGet.mockResolvedValue(JSON.stringify(cached));

      const res = await request(app).get(`/listings/dvla/${VALID_REG}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual(cached);
      expect(mockedAxiosPost).not.toHaveBeenCalled();
    });
  });
});
