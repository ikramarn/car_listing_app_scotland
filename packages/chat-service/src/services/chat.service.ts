import { Pool } from 'pg';
import { v4 as uuidv4 } from 'uuid';

export interface CreateThreadResult {
  threadId: string;
  messageId: string;
}

export interface SendMessageResult {
  messageId: string;
}

export interface ThreadRow {
  id: string;
  listing_id: string;
  buyer_id: string;
  status: 'open' | 'closed';
  created_at: Date;
  updated_at: Date;
}

export interface MessageRow {
  id: string;
  thread_id: string;
  sender_id: string;
  body: string;
  created_at: Date;
}

export class ChatService {
  constructor(private pool: Pool) {}

  /**
   * Create a new thread (or reuse existing) for a listing+buyer pair, and send the first message.
   * Uses UPSERT to guarantee uniqueness on (listing_id, buyer_id).
   */
  async createThread(listingId: string, buyerId: string, body: string): Promise<CreateThreadResult> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Upsert thread — ON CONFLICT updates updated_at so we get the existing row back
      const threadResult = await client.query<ThreadRow>(
        `INSERT INTO chat_threads (id, listing_id, buyer_id, status, created_at, updated_at)
         VALUES ($1, $2, $3, 'open', NOW(), NOW())
         ON CONFLICT (listing_id, buyer_id)
         DO UPDATE SET updated_at = NOW()
         RETURNING id, listing_id, buyer_id, status, created_at, updated_at`,
        [uuidv4(), listingId, buyerId],
      );

      const thread = threadResult.rows[0];

      if (thread.status === 'closed') {
        await client.query('ROLLBACK');
        throw { type: 'THREAD_CLOSED' } as const;
      }

      // Insert the message
      const messageId = uuidv4();
      await client.query(
        `INSERT INTO messages (id, thread_id, sender_id, body, created_at)
         VALUES ($1, $2, $3, $4, NOW())`,
        [messageId, thread.id, buyerId, body],
      );

      await client.query('COMMIT');

      return { threadId: thread.id, messageId };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Send a subsequent message in an existing thread.
   */
  async sendMessage(
    threadId: string,
    senderId: string,
    body: string,
    isParticipant: boolean,
  ): Promise<SendMessageResult> {
    // Fetch thread
    const threadResult = await this.pool.query<ThreadRow>(
      'SELECT id, listing_id, buyer_id, status FROM chat_threads WHERE id = $1',
      [threadId],
    );

    if (threadResult.rows.length === 0) {
      throw { type: 'THREAD_NOT_FOUND' } as const;
    }

    const thread = threadResult.rows[0];

    if (!isParticipant) {
      throw { type: 'FORBIDDEN' } as const;
    }

    if (thread.status === 'closed') {
      throw { type: 'THREAD_CLOSED' } as const;
    }

    // Insert message
    const messageId = uuidv4();
    await this.pool.query(
      `INSERT INTO messages (id, thread_id, sender_id, body, created_at) VALUES ($1, $2, $3, $4, NOW())`,
      [messageId, threadId, senderId, body],
    );

    // Update thread updated_at
    await this.pool.query(
      'UPDATE chat_threads SET updated_at = NOW() WHERE id = $1',
      [threadId],
    );

    return { messageId };
  }

  /**
   * Get all threads for a user (as buyer or as listing owner).
   * ownerListingIds: listing IDs owned by the user (to identify seller threads).
   */
  async getThreads(
    userId: string,
    ownerListingIds: string[],
    page: number,
    pageSize: number = 20,
  ): Promise<{ threads: ThreadRow[]; total: number }> {
    const offset = (page - 1) * pageSize;

    // User is either the buyer or the owner of the listing
    let query: string;
    let countQuery: string;
    let params: unknown[];
    let countParams: unknown[];

    if (ownerListingIds.length > 0) {
      query = `SELECT id, listing_id, buyer_id, status, created_at, updated_at
               FROM chat_threads
               WHERE buyer_id = $1 OR listing_id = ANY($2::uuid[])
               ORDER BY updated_at DESC
               LIMIT $3 OFFSET $4`;
      params = [userId, ownerListingIds, pageSize, offset];

      countQuery = `SELECT COUNT(*) as total FROM chat_threads
                    WHERE buyer_id = $1 OR listing_id = ANY($2::uuid[])`;
      countParams = [userId, ownerListingIds];
    } else {
      query = `SELECT id, listing_id, buyer_id, status, created_at, updated_at
               FROM chat_threads
               WHERE buyer_id = $1
               ORDER BY updated_at DESC
               LIMIT $2 OFFSET $3`;
      params = [userId, pageSize, offset];

      countQuery = `SELECT COUNT(*) as total FROM chat_threads WHERE buyer_id = $1`;
      countParams = [userId];
    }

    const [threadsResult, countResult] = await Promise.all([
      this.pool.query<ThreadRow>(query, params),
      this.pool.query<{ total: string }>(countQuery, countParams),
    ]);

    return {
      threads: threadsResult.rows,
      total: parseInt(countResult.rows[0].total, 10),
    };
  }

  /**
   * Get messages for a thread, paginated in chronological order.
   */
  async getMessages(
    threadId: string,
    userId: string,
    isParticipant: boolean,
    page: number,
    pageSize: number = 50,
  ): Promise<{ messages: MessageRow[]; total: number }> {
    // Check thread exists
    const threadResult = await this.pool.query<ThreadRow>(
      'SELECT id, buyer_id, listing_id FROM chat_threads WHERE id = $1',
      [threadId],
    );

    if (threadResult.rows.length === 0) {
      throw { type: 'THREAD_NOT_FOUND' } as const;
    }

    if (!isParticipant) {
      throw { type: 'FORBIDDEN' } as const;
    }

    const offset = (page - 1) * pageSize;

    const [messagesResult, countResult] = await Promise.all([
      this.pool.query<MessageRow>(
        `SELECT id, thread_id, sender_id, body, created_at
         FROM messages
         WHERE thread_id = $1
         ORDER BY created_at ASC
         LIMIT $2 OFFSET $3`,
        [threadId, pageSize, offset],
      ),
      this.pool.query<{ total: string }>(
        'SELECT COUNT(*) as total FROM messages WHERE thread_id = $1',
        [threadId],
      ),
    ]);

    return {
      messages: messagesResult.rows,
      total: parseInt(countResult.rows[0].total, 10),
    };
  }

  /**
   * Close all threads for a given listing (called when listing is deleted).
   */
  async closeThreadsForListing(listingId: string): Promise<number> {
    const result = await this.pool.query(
      `UPDATE chat_threads SET status = 'closed', updated_at = NOW()
       WHERE listing_id = $1 AND status = 'open'`,
      [listingId],
    );
    return result.rowCount ?? 0;
  }

  /**
   * Get a thread by its ID.
   */
  async getThread(threadId: string): Promise<ThreadRow | null> {
    const result = await this.pool.query<ThreadRow>(
      'SELECT id, listing_id, buyer_id, status, created_at, updated_at FROM chat_threads WHERE id = $1',
      [threadId],
    );
    return result.rows[0] ?? null;
  }

  /**
   * Get the owner of a listing. In a full system this would call listing_service
   * or read from a local cache/table. For now we query a listings reference table
   * or accept it as a parameter from the controller.
   */
  async getListingOwner(listingId: string): Promise<string | null> {
    // In the real system, this would be an internal RPC call to Listing_Service
    // or a denormalized lookup table. For now, we use a local reference.
    try {
      const result = await this.pool.query<{ user_id: string }>(
        'SELECT user_id FROM listing_owners WHERE listing_id = $1',
        [listingId],
      );
      return result.rows[0]?.user_id ?? null;
    } catch {
      // Table may not exist — return null to allow tests to provide owner via other means
      return null;
    }
  }
}
