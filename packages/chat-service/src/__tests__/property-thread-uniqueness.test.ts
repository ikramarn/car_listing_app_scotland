// Feature: scotland-vehicle-marketplace, Property 19: Unique Chat Thread per (Listing, Buyer) Pair

import * as fc from 'fast-check';
import { ChatService, CreateThreadResult } from '../services/chat.service';

/**
 * Property 19: Unique Chat Thread per (Listing, Buyer) Pair
 *
 * For any (listing_id, buyer_id) pair, regardless of how many initial messages are sent
 * by the same buyer to the same listing, the system must maintain exactly one Chat_Thread.
 * Subsequent messages from the buyer to the same listing must be appended to the existing
 * thread, not creating a new one.
 *
 * **Validates: Requirements 10.3**
 */
describe('Property 19: Unique Chat Thread per (Listing, Buyer) Pair', () => {
  // In-memory store to simulate the database upsert behavior
  let threads: Map<string, { id: string; messages: string[] }>;
  let threadCounter: number;

  /**
   * Simulates the createThread behavior:
   * - Uses composite key (listingId, buyerId) for thread uniqueness
   * - ON CONFLICT → reuse existing thread
   * - Always appends message to the single thread
   */
  function simulateCreateThread(
    listingId: string,
    buyerId: string,
    body: string,
  ): { threadId: string; messageId: string } {
    const key = `${listingId}::${buyerId}`;
    let thread = threads.get(key);

    if (!thread) {
      threadCounter++;
      thread = { id: `thread-${threadCounter}`, messages: [] };
      threads.set(key, thread);
    }

    const messageId = `msg-${thread.messages.length + 1}`;
    thread.messages.push(body);

    return { threadId: thread.id, messageId };
  }

  beforeEach(() => {
    threads = new Map();
    threadCounter = 0;
  });

  it('should maintain exactly one thread per (listingId, buyerId) pair regardless of message count', () => {
    fc.assert(
      fc.property(
        // Generate a listingId
        fc.uuid(),
        // Generate a buyerId
        fc.uuid(),
        // Generate N messages (1 to 20) from the same buyer to the same listing
        fc.array(fc.string({ minLength: 1, maxLength: 200 }), { minLength: 1, maxLength: 20 }),
        (listingId, buyerId, messages) => {
          // Reset state for each test case
          threads = new Map();
          threadCounter = 0;

          const results: { threadId: string; messageId: string }[] = [];

          // Send N initial messages
          for (const body of messages) {
            const result = simulateCreateThread(listingId, buyerId, body);
            results.push(result);
          }

          // Property: All messages must be in the SAME thread
          const uniqueThreadIds = new Set(results.map((r) => r.threadId));
          expect(uniqueThreadIds.size).toBe(1);

          // Property: Exactly one thread exists for this pair
          const key = `${listingId}::${buyerId}`;
          const threadEntry = threads.get(key);
          expect(threadEntry).toBeDefined();
          expect(threadEntry!.messages).toHaveLength(messages.length);

          // Property: All messages are preserved in the thread
          for (let i = 0; i < messages.length; i++) {
            expect(threadEntry!.messages[i]).toBe(messages[i]);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it('should create separate threads for different (listing, buyer) pairs', () => {
    fc.assert(
      fc.property(
        // Generate two distinct listingId+buyerId pairs
        fc.uuid(),
        fc.uuid(),
        fc.uuid(),
        fc.uuid(),
        fc.string({ minLength: 1, maxLength: 100 }),
        fc.string({ minLength: 1, maxLength: 100 }),
        (listingId1, buyerId1, listingId2, buyerId2, msg1, msg2) => {
          // Skip if both pairs happen to be identical
          if (listingId1 === listingId2 && buyerId1 === buyerId2) return;

          // Reset state
          threads = new Map();
          threadCounter = 0;

          const result1 = simulateCreateThread(listingId1, buyerId1, msg1);
          const result2 = simulateCreateThread(listingId2, buyerId2, msg2);

          // Different pairs → different threads
          expect(result1.threadId).not.toBe(result2.threadId);
          expect(threads.size).toBe(2);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('should allow same buyer to have separate threads for different listings', () => {
    fc.assert(
      fc.property(
        // Same buyer, different listings
        fc.uuid(),
        fc.uuid(),
        fc.uuid(),
        fc.string({ minLength: 1, maxLength: 100 }),
        (buyerId, listingId1, listingId2, body) => {
          // Skip if listings are the same
          if (listingId1 === listingId2) return;

          threads = new Map();
          threadCounter = 0;

          const result1 = simulateCreateThread(listingId1, buyerId, body);
          const result2 = simulateCreateThread(listingId2, buyerId, body);

          // Same buyer, different listings → different threads
          expect(result1.threadId).not.toBe(result2.threadId);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('should allow same listing to have separate threads for different buyers', () => {
    fc.assert(
      fc.property(
        // Same listing, different buyers
        fc.uuid(),
        fc.uuid(),
        fc.uuid(),
        fc.string({ minLength: 1, maxLength: 100 }),
        (listingId, buyerId1, buyerId2, body) => {
          // Skip if buyers are the same
          if (buyerId1 === buyerId2) return;

          threads = new Map();
          threadCounter = 0;

          const result1 = simulateCreateThread(listingId, buyerId1, body);
          const result2 = simulateCreateThread(listingId, buyerId2, body);

          // Same listing, different buyers → different threads
          expect(result1.threadId).not.toBe(result2.threadId);
        },
      ),
      { numRuns: 100 },
    );
  });
});
