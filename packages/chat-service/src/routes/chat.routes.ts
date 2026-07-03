import { Router } from 'express';
import { ChatController } from '../controllers/chat.controller';
import { ChatService } from '../services/chat.service';
import { PushService } from '../services/push.service';
import { pool } from '../db';

const chatService = new ChatService(pool);
const pushService = new PushService(pool);
const chatController = new ChatController(chatService, pushService);

const chatRouter = Router();

// Thread operations
chatRouter.post('/threads', chatController.createThread);
chatRouter.get('/threads', chatController.getThreads);
chatRouter.get('/threads/:threadId/messages', chatController.getMessages);
chatRouter.post('/threads/:threadId/messages', chatController.sendMessage);

// Internal endpoint for listing deletion → thread closure
chatRouter.post('/internal/close-threads', chatController.closeThreadsForListing);

export { chatRouter };
