import { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { PushService, PushPayload } from '../services/push.service';

interface AuthenticatedSocket extends WebSocket {
  userId?: string;
  isAlive?: boolean;
}

interface WsMessage {
  type: string;
  token?: string;
  [key: string]: unknown;
}

/**
 * WebSocket handler for real-time message delivery.
 * Clients connect to /chat/ws, authenticate with { type: 'auth', token: '<userId>' },
 * and receive new messages pushed in real-time.
 */
export class WsHandler {
  private wss: WebSocketServer;
  private clients: Map<string, Set<AuthenticatedSocket>> = new Map();
  private heartbeatInterval: ReturnType<typeof setInterval> | null = null;

  constructor(
    server: HttpServer,
    private pushService: PushService,
  ) {
    this.wss = new WebSocketServer({ server, path: '/chat/ws' });
    this.setupConnectionHandler();
    this.setupHeartbeat();
  }

  private setupConnectionHandler(): void {
    this.wss.on('connection', (ws: AuthenticatedSocket) => {
      ws.isAlive = true;

      ws.on('pong', () => {
        ws.isAlive = true;
      });

      ws.on('message', (data) => {
        try {
          const message: WsMessage = JSON.parse(data.toString());
          this.handleMessage(ws, message);
        } catch {
          ws.send(JSON.stringify({ type: 'error', message: 'Invalid message format' }));
        }
      });

      ws.on('close', () => {
        this.removeClient(ws);
      });

      // Send acknowledgment
      ws.send(JSON.stringify({ type: 'connected', message: 'WebSocket connected. Send auth message.' }));
    });
  }

  private handleMessage(ws: AuthenticatedSocket, message: WsMessage): void {
    switch (message.type) {
      case 'auth': {
        // Simplified auth: trust the token as user_id
        // In production, this would validate a JWT
        const userId = message.token;
        if (!userId || typeof userId !== 'string') {
          ws.send(JSON.stringify({ type: 'error', message: 'Invalid auth token' }));
          return;
        }
        ws.userId = userId;
        this.addClient(userId, ws);
        ws.send(JSON.stringify({ type: 'auth_ok', userId }));
        break;
      }
      default:
        ws.send(JSON.stringify({ type: 'error', message: `Unknown message type: ${message.type}` }));
    }
  }

  private addClient(userId: string, ws: AuthenticatedSocket): void {
    if (!this.clients.has(userId)) {
      this.clients.set(userId, new Set());
    }
    this.clients.get(userId)!.add(ws);
  }

  private removeClient(ws: AuthenticatedSocket): void {
    if (ws.userId) {
      const sockets = this.clients.get(ws.userId);
      if (sockets) {
        sockets.delete(ws);
        if (sockets.size === 0) {
          this.clients.delete(ws.userId);
        }
      }
    }
  }

  private setupHeartbeat(): void {
    this.heartbeatInterval = setInterval(() => {
      this.wss.clients.forEach((ws) => {
        const socket = ws as AuthenticatedSocket;
        if (socket.isAlive === false) {
          this.removeClient(socket);
          socket.terminate();
          return;
        }
        socket.isAlive = false;
        socket.ping();
      });
    }, 30_000);
  }

  /**
   * Deliver a message to a connected recipient via WebSocket.
   * If the recipient is not connected, dispatch push notification.
   * Returns true if delivered via WebSocket, false if push was dispatched.
   */
  async deliverMessage(
    recipientId: string,
    message: {
      threadId: string;
      messageId: string;
      senderId: string;
      senderDisplayName: string;
      body: string;
    },
  ): Promise<boolean> {
    const sockets = this.clients.get(recipientId);

    if (sockets && sockets.size > 0) {
      // Deliver via WebSocket to all connected sessions
      const payload = JSON.stringify({
        type: 'new_message',
        threadId: message.threadId,
        messageId: message.messageId,
        senderId: message.senderId,
        senderDisplayName: message.senderDisplayName,
        body: message.body,
        timestamp: new Date().toISOString(),
      });

      for (const socket of sockets) {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(payload);
        }
      }
      return true;
    }

    // Recipient not connected — dispatch push notification (fire-and-forget)
    const preview = message.body.length > 100 ? message.body.substring(0, 100) : message.body;
    const pushPayload: PushPayload = {
      recipientId,
      title: message.senderDisplayName,
      body: preview,
    };

    // Fire-and-forget; errors silently discarded
    this.pushService.sendPushNotification(pushPayload).catch(() => {});
    return false;
  }

  /**
   * Check if a user is currently connected via WebSocket.
   */
  isConnected(userId: string): boolean {
    const sockets = this.clients.get(userId);
    return sockets !== undefined && sockets.size > 0;
  }

  /**
   * Graceful shutdown.
   */
  close(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
    }
    this.wss.close();
  }
}
