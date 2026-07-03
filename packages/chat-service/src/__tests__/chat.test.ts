import express, { Express } from 'express';
import request from 'supertest';
import { ChatService } from '../services/chat.service';
import { PushService } from '../services/push.service';
import { ChatController } from '../controllers/chat.controller';
import { correlationIdMiddleware } from '../middleware/correlationId.middleware';
import { errorMiddleware } from '../middleware/error.middleware';

// ── Mock setup ────────────────────────────────────────────────────────────────

const mockPool = {
  connect: jest.fn(),
  query: jest.fn(),
  end: jest.fn(),
} as any;

let chatService: ChatService;
let pushService: PushService;
let chatController: ChatController;
let app: Express;

beforeEach(() => {
  jest.clearAllMocks();

  chatService = new ChatService(mockPool);
  pushService = new PushService(mockPool);
  chatController = new ChatController(chatService, pushService);

  app = express();
  app.use(express.json());
  app.use(correlationIdMiddleware);

  app.post('/chat/threads', chatController.createThread);
  app.get('/chat/threads', chatController.getThreads);
  app.get('/chat/threads/:threadId/messages', chatController.getMessages);
  app.post('/chat/threads/:threadId/messages', chatController.sendMessage);
  app.post('/chat/internal/close-threads', chatController.closeThreadsForListing);

  app.use(errorMiddleware);
});

// ── POST /chat/threads ────────────────────────────────────────────────────────

describe('POST /chat/threads', () => {
  it('should return 401 when X-User-ID header is missing', async () => {
    const res = await request(app)
      .post('/chat/threads')
      .send({ listingId: 'listing-1', body: 'Hello!' });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHORIZED');
  });

  it('should return 422 when listingId is missing', async () => {
    const res = await request(app)
      .post('/chat/threads')
      .set('X-User-ID', 'user-1')
      .send({ body: 'Hello!' });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(res.body.field).toBe('listingId');
  });

  it('should return 422 when body is missing', async () => {
    const res = await request(app)
      .post('/chat/threads')
      .set('X-User-ID', 'user-1')
      .send({ listingId: 'listing-1' });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(res.body.field).toBe('body');
  });

  it('should return 422 MESSAGE_TOO_LONG when body exceeds 2000 chars', async () => {
    const longBody = 'a'.repeat(2001);
    const res = await request(app)
      .post('/chat/threads')
      .set('X-User-ID', 'user-1')
      .send({ listingId: 'listing-1', body: longBody });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe('MESSAGE_TOO_LONG');
  });

  it('should return 201 with threadId and messageId on success', async () => {
    jest.spyOn(chatService, 'createThread').mockResolvedValue({
      threadId: 'thread-123',
      messageId: 'msg-456',
    });
    jest.spyOn(chatService, 'getListingOwner').mockResolvedValue('owner-1');
    jest.spyOn(pushService, 'sendPushNotification').mockResolvedValue(undefined);

    const res = await request(app)
      .post('/chat/threads')
      .set('X-User-ID', 'user-1')
      .send({ listingId: 'listing-1', body: 'Hi there!' });

    expect(res.status).toBe(201);
    expect(res.body.threadId).toBe('thread-123');
    expect(res.body.messageId).toBe('msg-456');
  });

  it('should return 409 THREAD_CLOSED when thread is closed', async () => {
    jest.spyOn(chatService, 'createThread').mockRejectedValue({ type: 'THREAD_CLOSED' });

    const res = await request(app)
      .post('/chat/threads')
      .set('X-User-ID', 'user-1')
      .send({ listingId: 'listing-1', body: 'Hello' });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('THREAD_CLOSED');
  });

  it('should accept body of exactly 2000 chars', async () => {
    const exactBody = 'a'.repeat(2000);
    jest.spyOn(chatService, 'createThread').mockResolvedValue({
      threadId: 'thread-123',
      messageId: 'msg-456',
    });
    jest.spyOn(chatService, 'getListingOwner').mockResolvedValue(null);

    const res = await request(app)
      .post('/chat/threads')
      .set('X-User-ID', 'user-1')
      .send({ listingId: 'listing-1', body: exactBody });

    expect(res.status).toBe(201);
  });
});

// ── POST /chat/threads/:threadId/messages ─────────────────────────────────────

describe('POST /chat/threads/:threadId/messages', () => {
  it('should return 401 when X-User-ID header is missing', async () => {
    const res = await request(app)
      .post('/chat/threads/thread-1/messages')
      .send({ body: 'Hello!' });

    expect(res.status).toBe(401);
  });

  it('should return 422 when body is missing', async () => {
    jest.spyOn(chatService, 'getThread').mockResolvedValue(null);

    const res = await request(app)
      .post('/chat/threads/thread-1/messages')
      .set('X-User-ID', 'user-1')
      .send({});

    expect(res.status).toBe(422);
    expect(res.body.error).toBe('VALIDATION_ERROR');
  });

  it('should return 422 MESSAGE_TOO_LONG when body exceeds 2000 chars', async () => {
    const res = await request(app)
      .post('/chat/threads/thread-1/messages')
      .set('X-User-ID', 'user-1')
      .send({ body: 'x'.repeat(2001) });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe('MESSAGE_TOO_LONG');
  });

  it('should return 404 when thread does not exist', async () => {
    jest.spyOn(chatService, 'getThread').mockResolvedValue(null);

    const res = await request(app)
      .post('/chat/threads/nonexistent/messages')
      .set('X-User-ID', 'user-1')
      .send({ body: 'Hello' });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('THREAD_NOT_FOUND');
  });

  it('should return 403 FORBIDDEN when user is not a participant', async () => {
    jest.spyOn(chatService, 'getThread').mockResolvedValue({
      id: 'thread-1',
      listing_id: 'listing-1',
      buyer_id: 'buyer-1',
      status: 'open',
      created_at: new Date(),
      updated_at: new Date(),
    });
    jest.spyOn(chatService, 'getListingOwner').mockResolvedValue('owner-1');
    jest.spyOn(chatService, 'sendMessage').mockRejectedValue({ type: 'FORBIDDEN' });

    const res = await request(app)
      .post('/chat/threads/thread-1/messages')
      .set('X-User-ID', 'stranger')
      .send({ body: 'Hello' });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('FORBIDDEN');
  });

  it('should return 409 THREAD_CLOSED when thread is closed', async () => {
    jest.spyOn(chatService, 'getThread').mockResolvedValue({
      id: 'thread-1',
      listing_id: 'listing-1',
      buyer_id: 'user-1',
      status: 'open',
      created_at: new Date(),
      updated_at: new Date(),
    });
    jest.spyOn(chatService, 'getListingOwner').mockResolvedValue('owner-1');
    jest.spyOn(chatService, 'sendMessage').mockRejectedValue({ type: 'THREAD_CLOSED' });

    const res = await request(app)
      .post('/chat/threads/thread-1/messages')
      .set('X-User-ID', 'user-1')
      .send({ body: 'Hello' });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('THREAD_CLOSED');
  });

  it('should return 201 with messageId on success', async () => {
    jest.spyOn(chatService, 'getThread').mockResolvedValue({
      id: 'thread-1',
      listing_id: 'listing-1',
      buyer_id: 'user-1',
      status: 'open',
      created_at: new Date(),
      updated_at: new Date(),
    });
    jest.spyOn(chatService, 'getListingOwner').mockResolvedValue('owner-1');
    jest.spyOn(chatService, 'sendMessage').mockResolvedValue({ messageId: 'msg-789' });
    jest.spyOn(pushService, 'sendPushNotification').mockResolvedValue(undefined);

    const res = await request(app)
      .post('/chat/threads/thread-1/messages')
      .set('X-User-ID', 'user-1')
      .send({ body: 'Hello!' });

    expect(res.status).toBe(201);
    expect(res.body.messageId).toBe('msg-789');
  });
});

// ── GET /chat/threads ─────────────────────────────────────────────────────────

describe('GET /chat/threads', () => {
  it('should return 401 when X-User-ID header is missing', async () => {
    const res = await request(app).get('/chat/threads');
    expect(res.status).toBe(401);
  });

  it('should return paginated thread list', async () => {
    jest.spyOn(chatService, 'getThreads').mockResolvedValue({
      threads: [
        {
          id: 'thread-1',
          listing_id: 'listing-1',
          buyer_id: 'user-1',
          status: 'open',
          created_at: new Date('2024-01-01'),
          updated_at: new Date('2024-01-02'),
        },
      ],
      total: 1,
    });

    // Mock pool query for listing_owners (may throw since table doesn't exist in test)
    (mockPool.query as jest.Mock).mockRejectedValue(new Error('table not found'));

    const res = await request(app)
      .get('/chat/threads')
      .set('X-User-ID', 'user-1');

    expect(res.status).toBe(200);
    expect(res.body.threads).toHaveLength(1);
    expect(res.body.threads[0].id).toBe('thread-1');
    expect(res.body.total).toBe(1);
    expect(res.body.page).toBe(1);
    expect(res.body.pageSize).toBe(20);
  });

  it('should default page to 1', async () => {
    jest.spyOn(chatService, 'getThreads').mockResolvedValue({ threads: [], total: 0 });
    (mockPool.query as jest.Mock).mockRejectedValue(new Error('no table'));

    const res = await request(app)
      .get('/chat/threads')
      .set('X-User-ID', 'user-1');

    expect(res.status).toBe(200);
    expect(res.body.page).toBe(1);
  });
});

// ── GET /chat/threads/:threadId/messages ──────────────────────────────────────

describe('GET /chat/threads/:threadId/messages', () => {
  it('should return 401 when X-User-ID header is missing', async () => {
    const res = await request(app).get('/chat/threads/thread-1/messages');
    expect(res.status).toBe(401);
  });

  it('should return 404 when thread does not exist', async () => {
    jest.spyOn(chatService, 'getThread').mockResolvedValue(null);

    const res = await request(app)
      .get('/chat/threads/nonexistent/messages')
      .set('X-User-ID', 'user-1');

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('THREAD_NOT_FOUND');
  });

  it('should return 403 when user is not a participant', async () => {
    jest.spyOn(chatService, 'getThread').mockResolvedValue({
      id: 'thread-1',
      listing_id: 'listing-1',
      buyer_id: 'buyer-1',
      status: 'open',
      created_at: new Date(),
      updated_at: new Date(),
    });
    jest.spyOn(chatService, 'getListingOwner').mockResolvedValue('owner-1');
    jest.spyOn(chatService, 'getMessages').mockRejectedValue({ type: 'FORBIDDEN' });

    const res = await request(app)
      .get('/chat/threads/thread-1/messages')
      .set('X-User-ID', 'stranger');

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('FORBIDDEN');
  });

  it('should return paginated messages in chronological order', async () => {
    jest.spyOn(chatService, 'getThread').mockResolvedValue({
      id: 'thread-1',
      listing_id: 'listing-1',
      buyer_id: 'user-1',
      status: 'open',
      created_at: new Date(),
      updated_at: new Date(),
    });
    jest.spyOn(chatService, 'getListingOwner').mockResolvedValue('owner-1');
    jest.spyOn(chatService, 'getMessages').mockResolvedValue({
      messages: [
        {
          id: 'msg-1',
          thread_id: 'thread-1',
          sender_id: 'user-1',
          body: 'Hello',
          created_at: new Date('2024-01-01T10:00:00Z'),
        },
        {
          id: 'msg-2',
          thread_id: 'thread-1',
          sender_id: 'owner-1',
          body: 'Hi!',
          created_at: new Date('2024-01-01T10:01:00Z'),
        },
      ],
      total: 2,
    });

    const res = await request(app)
      .get('/chat/threads/thread-1/messages')
      .set('X-User-ID', 'user-1');

    expect(res.status).toBe(200);
    expect(res.body.messages).toHaveLength(2);
    expect(res.body.messages[0].id).toBe('msg-1');
    expect(res.body.messages[1].id).toBe('msg-2');
    expect(res.body.total).toBe(2);
    expect(res.body.pageSize).toBe(50);
  });
});

// ── POST /chat/internal/close-threads ─────────────────────────────────────────

describe('POST /chat/internal/close-threads', () => {
  it('should return 422 when listingId is missing', async () => {
    const res = await request(app)
      .post('/chat/internal/close-threads')
      .send({});

    expect(res.status).toBe(422);
    expect(res.body.error).toBe('VALIDATION_ERROR');
  });

  it('should close all threads for a listing and return count', async () => {
    jest.spyOn(chatService, 'closeThreadsForListing').mockResolvedValue(3);

    const res = await request(app)
      .post('/chat/internal/close-threads')
      .send({ listingId: 'listing-1' });

    expect(res.status).toBe(200);
    expect(res.body.closed).toBe(3);
  });

  it('should return 0 when no threads found for listing', async () => {
    jest.spyOn(chatService, 'closeThreadsForListing').mockResolvedValue(0);

    const res = await request(app)
      .post('/chat/internal/close-threads')
      .send({ listingId: 'no-threads-listing' });

    expect(res.status).toBe(200);
    expect(res.body.closed).toBe(0);
  });
});

// ── Push notification fire-and-forget behaviour ───────────────────────────────

describe('Push notification dispatch', () => {
  it('should not fail the request if push notification throws', async () => {
    jest.spyOn(chatService, 'createThread').mockResolvedValue({
      threadId: 'thread-1',
      messageId: 'msg-1',
    });
    jest.spyOn(chatService, 'getListingOwner').mockResolvedValue('owner-1');
    jest.spyOn(pushService, 'sendPushNotification').mockRejectedValue(new Error('FCM down'));

    const res = await request(app)
      .post('/chat/threads')
      .set('X-User-ID', 'user-1')
      .send({ listingId: 'listing-1', body: 'Hi!' });

    // Push failure is silently discarded
    expect(res.status).toBe(201);
  });
});

// ── Correlation ID ────────────────────────────────────────────────────────────

describe('Correlation ID', () => {
  it('should echo back X-Correlation-ID from request', async () => {
    jest.spyOn(chatService, 'getThreads').mockResolvedValue({ threads: [], total: 0 });
    (mockPool.query as jest.Mock).mockRejectedValue(new Error('no table'));

    const res = await request(app)
      .get('/chat/threads')
      .set('X-User-ID', 'user-1')
      .set('X-Correlation-ID', 'test-corr-id');

    expect(res.headers['x-correlation-id']).toBe('test-corr-id');
  });

  it('should generate a correlation ID when none is provided', async () => {
    jest.spyOn(chatService, 'getThreads').mockResolvedValue({ threads: [], total: 0 });
    (mockPool.query as jest.Mock).mockRejectedValue(new Error('no table'));

    const res = await request(app)
      .get('/chat/threads')
      .set('X-User-ID', 'user-1');

    expect(res.headers['x-correlation-id']).toBeDefined();
    expect(res.headers['x-correlation-id'].length).toBeGreaterThan(0);
  });
});
