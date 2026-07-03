import { Request, Response, NextFunction } from 'express';
import { ChatService } from '../services/chat.service';
import { PushService } from '../services/push.service';
import { ApiError } from '../errors/ApiError';

const MAX_MESSAGE_LENGTH = 2000;

export class ChatController {
  constructor(
    private chatService: ChatService,
    private pushService: PushService,
  ) {}

  /**
   * POST /chat/threads
   * Create a new thread or send first message to an existing thread for a listing+buyer pair.
   */
  createThread = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.headers['x-user-id'] as string;
      if (!userId) {
        res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing X-User-ID header' });
        return;
      }

      const { listingId, body } = req.body;

      if (!listingId || typeof listingId !== 'string') {
        throw ApiError.validationError('listingId is required', 'listingId');
      }

      if (!body || typeof body !== 'string') {
        throw ApiError.validationError('body is required', 'body');
      }

      if (body.length > MAX_MESSAGE_LENGTH) {
        throw ApiError.messageTooLong();
      }

      const result = await this.chatService.createThread(listingId, userId, body);

      // Fire-and-forget push notification to listing owner
      const listingOwner = await this.chatService.getListingOwner(listingId);
      if (listingOwner && listingOwner !== userId) {
        const preview = body.length > 100 ? body.substring(0, 100) : body;
        this.pushService.sendPushNotification({
          recipientId: listingOwner,
          title: 'New message',
          body: preview,
        }).catch(() => {}); // silent discard
      }

      res.status(201).json({
        threadId: result.threadId,
        messageId: result.messageId,
      });
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'type' in err) {
        const typedErr = err as { type: string };
        if (typedErr.type === 'THREAD_CLOSED') {
          next(ApiError.threadClosed());
          return;
        }
      }
      next(err);
    }
  };

  /**
   * POST /chat/threads/:threadId/messages
   * Send a subsequent message in an existing thread.
   */
  sendMessage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.headers['x-user-id'] as string;
      if (!userId) {
        res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing X-User-ID header' });
        return;
      }

      const { threadId } = req.params;
      const { body } = req.body;

      if (!body || typeof body !== 'string') {
        throw ApiError.validationError('body is required', 'body');
      }

      if (body.length > MAX_MESSAGE_LENGTH) {
        throw ApiError.messageTooLong();
      }

      // Check thread exists and determine participation
      const thread = await this.chatService.getThread(threadId);
      if (!thread) {
        throw ApiError.threadNotFound();
      }

      // Determine if requester is a participant (buyer or listing owner)
      const listingOwner = await this.chatService.getListingOwner(thread.listing_id);
      const isParticipant = thread.buyer_id === userId || listingOwner === userId;

      const result = await this.chatService.sendMessage(
        threadId,
        userId,
        body,
        isParticipant,
      );

      // Fire-and-forget push notification to the other participant
      const recipientId = thread.buyer_id === userId ? listingOwner : thread.buyer_id;
      if (recipientId) {
        const preview = body.length > 100 ? body.substring(0, 100) : body;
        this.pushService.sendPushNotification({
          recipientId,
          title: 'New message',
          body: preview,
        }).catch(() => {}); // silent discard
      }

      res.status(201).json({ messageId: result.messageId });
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'type' in err) {
        const typedErr = err as { type: string };
        switch (typedErr.type) {
          case 'THREAD_NOT_FOUND':
            next(ApiError.threadNotFound());
            return;
          case 'THREAD_CLOSED':
            next(ApiError.threadClosed());
            return;
          case 'FORBIDDEN':
            next(ApiError.forbidden());
            return;
        }
      }
      next(err);
    }
  };

  /**
   * GET /chat/threads
   * List all threads for the authenticated user.
   */
  getThreads = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.headers['x-user-id'] as string;
      if (!userId) {
        res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing X-User-ID header' });
        return;
      }

      const page = Math.max(1, parseInt(req.query['page'] as string, 10) || 1);

      // In a real system, we'd query the listing_service or a local lookup for owner's listings.
      // For now, pass empty array — threads where user is buyer will still be found.
      // The ownerListingIds would come from a denormalized table or internal RPC.
      const ownerListingIds: string[] = [];

      // Try to fetch listing IDs owned by this user from local reference table
      try {
        const listingsResult = await this.chatService['pool'].query<{ listing_id: string }>(
          'SELECT listing_id FROM listing_owners WHERE user_id = $1',
          [userId],
        );
        ownerListingIds.push(...listingsResult.rows.map((r) => r.listing_id));
      } catch {
        // Table may not exist — proceed with buyer-only threads
      }

      const { threads, total } = await this.chatService.getThreads(userId, ownerListingIds, page);

      res.status(200).json({
        threads: threads.map((t) => ({
          id: t.id,
          listingId: t.listing_id,
          buyerId: t.buyer_id,
          status: t.status,
          createdAt: t.created_at,
          updatedAt: t.updated_at,
        })),
        total,
        page,
        pageSize: 20,
      });
    } catch (err) {
      next(err);
    }
  };

  /**
   * GET /chat/threads/:threadId/messages
   * Get paginated messages for a thread.
   */
  getMessages = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.headers['x-user-id'] as string;
      if (!userId) {
        res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing X-User-ID header' });
        return;
      }

      const { threadId } = req.params;
      const page = Math.max(1, parseInt(req.query['page'] as string, 10) || 1);

      // Check thread and determine participation
      const thread = await this.chatService.getThread(threadId);
      if (!thread) {
        throw ApiError.threadNotFound();
      }

      const listingOwner = await this.chatService.getListingOwner(thread.listing_id);
      const isParticipant = thread.buyer_id === userId || listingOwner === userId;

      const { messages, total } = await this.chatService.getMessages(
        threadId,
        userId,
        isParticipant,
        page,
      );

      res.status(200).json({
        messages: messages.map((m) => ({
          id: m.id,
          threadId: m.thread_id,
          senderId: m.sender_id,
          body: m.body,
          createdAt: m.created_at,
        })),
        total,
        page,
        pageSize: 50,
      });
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'type' in err) {
        const typedErr = err as { type: string };
        switch (typedErr.type) {
          case 'THREAD_NOT_FOUND':
            next(ApiError.threadNotFound());
            return;
          case 'FORBIDDEN':
            next(ApiError.forbidden());
            return;
        }
      }
      next(err);
    }
  };

  /**
   * POST /chat/internal/close-threads
   * Internal endpoint called by Listing_Service on listing deletion.
   */
  closeThreadsForListing = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { listingId } = req.body;

      if (!listingId || typeof listingId !== 'string') {
        throw ApiError.validationError('listingId is required', 'listingId');
      }

      const closedCount = await this.chatService.closeThreadsForListing(listingId);

      res.status(200).json({ closed: closedCount });
    } catch (err) {
      next(err);
    }
  };
}
