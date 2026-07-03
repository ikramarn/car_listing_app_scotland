/**
 * Unit tests for price-drop detection and notification dispatch.
 *
 * Strategy:
 *  - Mock the pg pool (db.ts) so no real database connection is needed
 *  - Mock the chat DB pool for device token queries
 *  - Test the drop threshold logic and notification dispatch
 *
 * Requirements: 15.2, 15.3, 15.4
 */

const mockQuery = jest.fn();
jest.mock('../db', () => ({
  pool: {
    query: (...args: unknown[]) => mockQuery(...args),
  },
}));

// Mock the chat DB pool
const mockChatQuery = jest.fn();
jest.mock('pg', () => ({
  Pool: jest.fn(() => ({
    query: (...args: unknown[]) => mockChatQuery(...args),
    on: jest.fn(),
  })),
}));

import { handlePriceUpdate, setChatDbPool } from '../services/price-drop.service';

// Create a mock chat pool
const mockChatPool = {
  query: mockChatQuery,
  on: jest.fn(),
  end: jest.fn(),
} as any;

beforeEach(() => {
  jest.clearAllMocks();
  setChatDbPool(mockChatPool);
});

describe('handlePriceUpdate', () => {
  describe('when price drops >= 5%', () => {
    it('inserts a price history row with notified_at set', async () => {
      // Last notified price: £100
      mockQuery
        .mockResolvedValueOnce({ rows: [{ asking_price: '100.00' }] }) // last notified
        .mockResolvedValueOnce({ rows: [] }) // INSERT price history
        .mockResolvedValueOnce({ rows: [] }) // SELECT likes
        ;

      await handlePriceUpdate('listing-1', 94); // 6% drop

      // The INSERT should include notified_at = NOW()
      const insertCall = mockQuery.mock.calls[1];
      const sql = (insertCall[0] as string).toLowerCase();
      expect(sql).toContain('listing_price_history');
      expect(sql).toContain('notified_at');
    });

    it('queries likes for the listing and sends notifications', async () => {
      // Last notified price: £200
      mockQuery
        .mockResolvedValueOnce({ rows: [{ asking_price: '200.00' }] }) // last notified
        .mockResolvedValueOnce({ rows: [] }) // INSERT price history
        .mockResolvedValueOnce({ rows: [{ user_id: 'user-1' }, { user_id: 'user-2' }] }) // likes
        .mockResolvedValueOnce({ rows: [{ make: 'Ford', model: 'Focus', year: 2020 }] }) // listing title
        ;

      // Device tokens for each user
      mockChatQuery
        .mockResolvedValueOnce({ rows: [{ token: 'tok-1', platform: 'ios' }] })
        .mockResolvedValueOnce({ rows: [{ token: 'tok-2', platform: 'android' }] });

      await handlePriceUpdate('listing-1', 180); // 10% drop

      // Should have queried likes
      const likesCall = mockQuery.mock.calls[2];
      expect((likesCall[0] as string).toLowerCase()).toContain('likes');

      // Should have queried device tokens for each user
      expect(mockChatQuery).toHaveBeenCalledTimes(2);
    });

    it('triggers at exactly 5% drop', async () => {
      // Last notified price: £100, new price: £95 (exactly 5% drop)
      mockQuery
        .mockResolvedValueOnce({ rows: [{ asking_price: '100.00' }] }) // last notified
        .mockResolvedValueOnce({ rows: [] }) // INSERT price history with notified_at
        .mockResolvedValueOnce({ rows: [] }) // likes (none)
        ;

      await handlePriceUpdate('listing-1', 95);

      // The INSERT should include notified_at
      const insertCall = mockQuery.mock.calls[1];
      const sql = (insertCall[0] as string).toLowerCase();
      expect(sql).toContain('notified_at');
    });
  });

  describe('when price drop < 5%', () => {
    it('inserts a price history row WITHOUT notified_at', async () => {
      // Last notified price: £100, new price: £96 (4% drop)
      mockQuery
        .mockResolvedValueOnce({ rows: [{ asking_price: '100.00' }] }) // last notified
        .mockResolvedValueOnce({ rows: [] }) // INSERT price history (tracking only)
        ;

      await handlePriceUpdate('listing-1', 96);

      // The INSERT should NOT include notified_at
      const insertCall = mockQuery.mock.calls[1];
      const sql = (insertCall[0] as string).toLowerCase();
      expect(sql).toContain('listing_price_history');
      expect(sql).not.toContain('notified_at');
    });

    it('does not query likes or send notifications', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [{ asking_price: '100.00' }] })
        .mockResolvedValueOnce({ rows: [] });

      await handlePriceUpdate('listing-1', 97); // 3% drop

      // Should only be 2 calls (get last price + insert history)
      expect(mockQuery).toHaveBeenCalledTimes(2);
      expect(mockChatQuery).not.toHaveBeenCalled();
    });
  });

  describe('when no previous notified price exists', () => {
    it('uses the listing original asking_price as baseline', async () => {
      // No notified price history
      mockQuery
        .mockResolvedValueOnce({ rows: [] }) // no notified price history
        .mockResolvedValueOnce({ rows: [{ asking_price: '200.00' }] }) // listing original price
        .mockResolvedValueOnce({ rows: [] }) // INSERT price history with notified_at
        .mockResolvedValueOnce({ rows: [] }) // likes
        ;

      await handlePriceUpdate('listing-1', 180); // 10% drop from original

      // Should insert with notified_at
      const insertCall = mockQuery.mock.calls[2];
      const sql = (insertCall[0] as string).toLowerCase();
      expect(sql).toContain('notified_at');
    });
  });

  describe('edge cases', () => {
    it('handles price increase gracefully (no notification)', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [{ asking_price: '100.00' }] })
        .mockResolvedValueOnce({ rows: [] }); // tracking-only insert

      await handlePriceUpdate('listing-1', 110); // Price increase

      expect(mockQuery).toHaveBeenCalledTimes(2);
      expect(mockChatQuery).not.toHaveBeenCalled();
    });

    it('silently discards push notification failures', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [{ asking_price: '100.00' }] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ user_id: 'user-1' }] })
        .mockResolvedValueOnce({ rows: [{ make: 'BMW', model: 'X5', year: 2021 }] });

      // Device token query throws
      mockChatQuery.mockRejectedValueOnce(new Error('Connection refused'));

      // Should not throw
      await expect(handlePriceUpdate('listing-1', 90)).resolves.not.toThrow();
    });

    it('does nothing if listing does not exist (no notified history, no listing)', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [] }) // no notified price history
        .mockResolvedValueOnce({ rows: [] }); // listing not found

      await handlePriceUpdate('nonexistent', 50);

      // Should only make 2 queries and return early
      expect(mockQuery).toHaveBeenCalledTimes(2);
    });
  });
});
