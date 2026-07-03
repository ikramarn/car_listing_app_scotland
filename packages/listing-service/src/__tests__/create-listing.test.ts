/**
 * Unit tests for POST /listings
 *
 * Strategy:
 *  - Mock the pg pool (db.ts) so no real database connection is needed
 *  - Exercise createListingController() via the Express app using supertest
 *  - Cover: happy path, General_User cap, field validation, postcode validation,
 *    registration number validation
 *
 * Requirements: 3.1, 3.4, 3.5, 3.7, 3.8, 11.3, 11.4, 12.1, 12.2
 */

import request from 'supertest';
import { app } from '../app';

// ── Mock pg pool ──────────────────────────────────────────────────────────────
const mockQuery = jest.fn();
jest.mock('../db', () => ({
  pool: {
    query: (...args: unknown[]) => mockQuery(...args),
  },
}));

// ── Constants ─────────────────────────────────────────────────────────────────

const TRADER_HEADERS = {
  'X-User-ID': 'user-trader-uuid',
  'X-Account-Type': 'trader',
};

const GENERAL_HEADERS = {
  'X-User-ID': 'user-general-uuid',
  'X-Account-Type': 'general',
};

const VALID_BODY = {
  asking_price: 5000,
  contact_phone: '07123456789',
  condition: 'good',
  postcode: 'EH1 1AA',
  description: 'A lovely car in good condition.',
};

// ── Mock helpers ──────────────────────────────────────────────────────────────

/**
 * Mocks the happy path for a Trader (no cap check):
 *  1st call → INSERT listings → returns { id }
 */
function setupTraderInsertMock(listingId = 'listing-uuid-001') {
  mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [{ id: listingId }] });
}

/**
 * Mocks the happy path for a General_User (cap check passes, then INSERT):
 *  1st call → SELECT COUNT(*) → 0 active listings
 *  2nd call → INSERT listings → returns { id }
 */
function setupGeneralUserHappyMock(listingId = 'listing-uuid-002') {
  mockQuery
    .mockResolvedValueOnce({ rowCount: 1, rows: [{ count: '0' }] }) // cap check
    .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: listingId }] }); // INSERT
}

/**
 * Mocks the cap-exceeded scenario for a General_User:
 *  1st call → SELECT COUNT(*) → 1 active listing
 */
function setupGeneralUserCapExceededMock() {
  mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [{ count: '1' }] });
}

// ── Test suites ───────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();
});

// =============================================================================
// Happy path
// =============================================================================

describe('POST /listings — happy path', () => {
  it('returns 201 with listingId for a Trader with valid fields', async () => {
    setupTraderInsertMock('new-listing-id');

    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send(VALID_BODY);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ listingId: 'new-listing-id' });
  });

  it('returns 201 with listingId for a General_User with 0 active listings', async () => {
    setupGeneralUserHappyMock('gen-listing-id');

    const res = await request(app)
      .post('/listings')
      .set(GENERAL_HEADERS)
      .send(VALID_BODY);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ listingId: 'gen-listing-id' });
  });

  it('echoes back the X-Correlation-ID header', async () => {
    setupTraderInsertMock();

    const res = await request(app)
      .post('/listings')
      .set({ ...TRADER_HEADERS, 'X-Correlation-ID': 'trace-123' })
      .send(VALID_BODY);

    expect(res.headers['x-correlation-id']).toBe('trace-123');
  });

  it('accepts an optional valid registration number (current format)', async () => {
    setupTraderInsertMock();

    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, registration_number: 'AB12 CDE' });

    expect(res.status).toBe(201);
  });

  it('accepts an optional valid registration number (legacy format)', async () => {
    setupTraderInsertMock();

    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, registration_number: 'ABC123' });

    expect(res.status).toBe(201);
  });

  it('accepts a listing without a registration number', async () => {
    setupTraderInsertMock();

    const { registration_number: _, ...bodyWithoutReg } = { ...VALID_BODY, registration_number: undefined };
    void _;

    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send(bodyWithoutReg);

    expect(res.status).toBe(201);
  });

  it('accepts description of exactly 2000 characters', async () => {
    setupTraderInsertMock();

    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, description: 'a'.repeat(2000) });

    expect(res.status).toBe(201);
  });

  it('accepts listing without description (optional field)', async () => {
    setupTraderInsertMock();
    const { description: _, ...bodyWithoutDesc } = VALID_BODY;
    void _;

    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send(bodyWithoutDesc);

    expect(res.status).toBe(201);
  });
});

// =============================================================================
// General_User active listing cap (Req 3.4, 11.4)
// =============================================================================

describe('POST /listings — General_User listing cap', () => {
  it('returns 403 LISTING_LIMIT_REACHED when General_User already has 1 active listing', async () => {
    setupGeneralUserCapExceededMock();

    const res = await request(app)
      .post('/listings')
      .set(GENERAL_HEADERS)
      .send(VALID_BODY);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('LISTING_LIMIT_REACHED');
  });

  it('does NOT enforce the cap for Trader accounts', async () => {
    setupTraderInsertMock();

    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send(VALID_BODY);

    // Cap query should NOT have been called for traders
    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(201);
  });
});

// =============================================================================
// asking_price validation (Req 3.1)
// =============================================================================

describe('POST /listings — asking_price validation', () => {
  it('returns 422 VALIDATION_ERROR for missing asking_price', async () => {
    const { asking_price: _, ...body } = { ...VALID_BODY, asking_price: undefined };
    void _;

    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send(body);

    expect(res.status).toBe(422);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(res.body.field).toBe('asking_price');
  });

  it('returns 422 for asking_price of 0', async () => {
    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, asking_price: 0 });

    expect(res.status).toBe(422);
    expect(res.body.field).toBe('asking_price');
  });

  it('returns 422 for asking_price below 0.01', async () => {
    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, asking_price: 0.001 });

    expect(res.status).toBe(422);
    expect(res.body.field).toBe('asking_price');
  });

  it('accepts asking_price of exactly 0.01', async () => {
    setupTraderInsertMock();

    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, asking_price: 0.01 });

    expect(res.status).toBe(201);
  });

  it('accepts asking_price of exactly 999999999.99', async () => {
    setupTraderInsertMock();

    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, asking_price: 999_999_999.99 });

    expect(res.status).toBe(201);
  });

  it('returns 422 for asking_price above 999999999.99', async () => {
    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, asking_price: 1_000_000_000 });

    expect(res.status).toBe(422);
    expect(res.body.field).toBe('asking_price');
  });

  it('returns 422 for non-numeric asking_price', async () => {
    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, asking_price: 'free' });

    expect(res.status).toBe(422);
    expect(res.body.field).toBe('asking_price');
  });
});

// =============================================================================
// contact_phone validation (Req 3.1)
// =============================================================================

describe('POST /listings — contact_phone validation', () => {
  it('returns 422 for missing contact_phone', async () => {
    const { contact_phone: _, ...body } = { ...VALID_BODY, contact_phone: undefined };
    void _;

    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send(body);

    expect(res.status).toBe(422);
    expect(res.body.field).toBe('contact_phone');
  });

  it('accepts 11-digit UK mobile number', async () => {
    setupTraderInsertMock();

    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, contact_phone: '07123456789' });

    expect(res.status).toBe(201);
  });

  it('accepts 10-digit number', async () => {
    setupTraderInsertMock();

    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, contact_phone: '0123456789' });

    expect(res.status).toBe(201);
  });

  it('accepts +44 prefixed 10-digit number', async () => {
    setupTraderInsertMock();

    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, contact_phone: '+447123456789' });

    expect(res.status).toBe(201);
  });

  it('returns 422 for 9-digit number (too short)', async () => {
    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, contact_phone: '071234567' });

    expect(res.status).toBe(422);
    expect(res.body.field).toBe('contact_phone');
  });

  it('returns 422 for 12-digit number without +44 (too long)', async () => {
    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, contact_phone: '071234567890' });

    expect(res.status).toBe(422);
    expect(res.body.field).toBe('contact_phone');
  });

  it('returns 422 for phone containing letters', async () => {
    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, contact_phone: 'not-a-number' });

    expect(res.status).toBe(422);
    expect(res.body.field).toBe('contact_phone');
  });
});

// =============================================================================
// condition validation (Req 3.1)
// =============================================================================

describe('POST /listings — condition validation', () => {
  it('returns 422 for missing condition', async () => {
    const { condition: _, ...body } = { ...VALID_BODY, condition: undefined };
    void _;

    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send(body);

    expect(res.status).toBe(422);
    expect(res.body.field).toBe('condition');
  });

  it.each(['excellent', 'good', 'fair', 'poor'])('accepts condition "%s"', async (cond) => {
    setupTraderInsertMock();

    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, condition: cond });

    expect(res.status).toBe(201);
  });

  it('returns 422 for invalid condition "mint"', async () => {
    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, condition: 'mint' });

    expect(res.status).toBe(422);
    expect(res.body.field).toBe('condition');
  });

  it('returns 422 for condition "GOOD" (wrong case)', async () => {
    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, condition: 'GOOD' });

    expect(res.status).toBe(422);
    expect(res.body.field).toBe('condition');
  });
});

// =============================================================================
// postcode validation (Req 12.1, 12.2)
// =============================================================================

describe('POST /listings — postcode validation', () => {
  it('returns 422 NON_SCOTTISH_POSTCODE for English postcode', async () => {
    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, postcode: 'SW1A 1AA' });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe('NON_SCOTTISH_POSTCODE');
  });

  it('returns 422 NON_SCOTTISH_POSTCODE for GU postcode (not Scottish)', async () => {
    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, postcode: 'GU1 1AA' });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe('NON_SCOTTISH_POSTCODE');
  });

  it.each([
    'AB10 1AA', // Grampian
    'EH1 1AA',  // Edinburgh
    'G1 1AA',   // Glasgow (G + digit)
    'KA1 1AA',  // Kilmarnock
    'IV1 1AA',  // Inverness
    'ZE1 1AA',  // Shetland
    'PA1 1AA',  // Paisley
    'DD1 1AA',  // Dundee
    'DG1 1AA',  // Dumfries
    'FK1 1AA',  // Falkirk
    'HS1 1AA',  // Outer Hebrides
    'KW1 1AA',  // Caithness
    'KY1 1AA',  // Kirkcaldy
    'ML1 1AA',  // Motherwell
    'PH1 1AA',  // Perth
    'TD1 1AA',  // Galashiels
  ])('accepts Scottish postcode "%s"', async (postcode) => {
    setupTraderInsertMock();

    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, postcode });

    expect(res.status).toBe(201);
  });
});

// =============================================================================
// description validation (Req 3.6, 3.7)
// =============================================================================

describe('POST /listings — description validation', () => {
  it('returns 422 for description exceeding 2000 characters', async () => {
    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, description: 'x'.repeat(2001) });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(res.body.field).toBe('description');
  });
});

// =============================================================================
// registration_number validation (Req 4.1, 4.2)
// =============================================================================

describe('POST /listings — registration_number validation', () => {
  it('returns 422 INVALID_REGISTRATION_NUMBER for an invalid reg format', async () => {
    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, registration_number: '!!!INVALID!!!' });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe('INVALID_REGISTRATION_NUMBER');
  });

  it('accepts current format AB12 CDE', async () => {
    setupTraderInsertMock();

    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, registration_number: 'AB12 CDE' });

    expect(res.status).toBe(201);
  });

  it('accepts current format without space AB12CDE', async () => {
    setupTraderInsertMock();

    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, registration_number: 'AB12CDE' });

    expect(res.status).toBe(201);
  });

  it('accepts legacy format ABC123', async () => {
    setupTraderInsertMock();

    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, registration_number: 'ABC123' });

    expect(res.status).toBe(201);
  });

  it('accepts legacy format A1', async () => {
    setupTraderInsertMock();

    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, registration_number: 'A1' });

    expect(res.status).toBe(201);
  });
});

// =============================================================================
// Missing identity headers
// =============================================================================

describe('POST /listings — missing identity headers', () => {
  it('returns 401 when X-User-ID header is absent', async () => {
    const res = await request(app)
      .post('/listings')
      .set({ 'X-Account-Type': 'trader' })
      .send(VALID_BODY);

    expect(res.status).toBe(401);
  });

  it('returns 401 when X-Account-Type header is absent', async () => {
    const res = await request(app)
      .post('/listings')
      .set({ 'X-User-ID': 'some-uuid' })
      .send(VALID_BODY);

    expect(res.status).toBe(401);
  });
});

// =============================================================================
// Error response format
// =============================================================================

describe('POST /listings — error response format', () => {
  it('includes correlationId in validation error responses', async () => {
    const res = await request(app)
      .post('/listings')
      .set({ ...TRADER_HEADERS, 'X-Correlation-ID': 'trace-xyz' })
      .send({ ...VALID_BODY, condition: 'invalid' });

    expect(res.body.correlationId).toBe('trace-xyz');
  });

  it('422 response includes the field name that failed', async () => {
    const res = await request(app)
      .post('/listings')
      .set(TRADER_HEADERS)
      .send({ ...VALID_BODY, asking_price: -1 });

    expect(res.body).toMatchObject({
      error: 'VALIDATION_ERROR',
      field: 'asking_price',
      message: expect.any(String),
    });
  });
});
