import 'dotenv/config';
import http from 'http';
import { app } from './app';
import { WsHandler } from './ws/ws.handler';
import { PushService } from './services/push.service';
import { pool } from './db';

const PORT = parseInt(process.env['PORT'] ?? '3004', 10);

const server = http.createServer(app);

// Initialize WebSocket handler
const pushService = new PushService(pool);
const wsHandler = new WsHandler(server, pushService);

server.listen(PORT, () => {
  console.log(`[chat-service] Listening on port ${PORT}`);
  console.log(`[chat-service] WebSocket available at ws://localhost:${PORT}/chat/ws`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('[chat-service] SIGTERM received, shutting down...');
  wsHandler.close();
  server.close(() => {
    pool.end().then(() => process.exit(0));
  });
});

export { server, wsHandler };
