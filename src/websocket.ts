import { WebSocketServer, WebSocket } from 'ws';
import { IncomingMessage } from 'http';
import { parse as parseUrl } from 'url';
import { parse as parseCookie } from 'cookie';
import { hasTeacherAuth, TEACHER_COOKIE_NAME } from './auth.js';
import type { Message, Session } from './db.js';

/**
 * WebSocket event types
 */
export type WSEventType =
  | 'student_message_created'
  | 'assistant_message_created'
  | 'session_status_changed'
  | 'participant_joined'
  | 'error';

export interface WSEvent {
  type: WSEventType;
  sessionId: string;
  data: unknown;
}

/**
 * Connected client info
 */
interface ConnectedClient {
  ws: WebSocket;
  sessionId: string;
  role: 'teacher';
}

// Store connected clients by session ID
const clients = new Map<string, Set<ConnectedClient>>();

/**
 * Initialize WebSocket server
 */
export function initializeWebSocket(wss: WebSocketServer): void {
  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    // Parse query parameters
    const url = parseUrl(req.url || '', true);
    const sessionId = url.query.sessionId as string;
    const role = url.query.role as string;

    // Validate session ID and role
    if (!sessionId || role !== 'teacher') {
      console.log('WebSocket: Invalid connection attempt - missing sessionId or invalid role');
      ws.close(4000, 'Invalid connection parameters');
      return;
    }

    // Check teacher auth from cookies
    const cookieHeader = req.headers.cookie || '';
    const cookies = parseCookie(cookieHeader);
    const authToken = cookies[TEACHER_COOKIE_NAME];

    // Create a mock request object for auth check
    const mockReq = { cookies: { [TEACHER_COOKIE_NAME]: authToken } } as any;
    if (!hasTeacherAuth(mockReq)) {
      console.log('WebSocket: Unauthorized connection attempt');
      ws.close(4001, 'Unauthorized');
      return;
    }

    // Add client to session's client set
    const client: ConnectedClient = { ws, sessionId, role: 'teacher' };
    
    if (!clients.has(sessionId)) {
      clients.set(sessionId, new Set());
    }
    clients.get(sessionId)!.add(client);
    
    console.log(`WebSocket: Teacher connected to session ${sessionId}`);

    // Handle client disconnect
    ws.on('close', () => {
      const sessionClients = clients.get(sessionId);
      if (sessionClients) {
        sessionClients.delete(client);
        if (sessionClients.size === 0) {
          clients.delete(sessionId);
        }
      }
      console.log(`WebSocket: Teacher disconnected from session ${sessionId}`);
    });

    // Handle errors
    ws.on('error', (error) => {
      console.error(`WebSocket error for session ${sessionId}:`, error);
    });

    // Send a welcome message
    ws.send(JSON.stringify({
      type: 'connected',
      sessionId,
      message: 'Connected to session',
    }));
  });

  console.log('WebSocket server initialized');
}

/**
 * Broadcast an event to all teacher clients for a session
 */
export function broadcastToSession(sessionId: string, event: WSEvent): void {
  const sessionClients = clients.get(sessionId);
  if (!sessionClients || sessionClients.size === 0) {
    return;
  }

  const message = JSON.stringify(event);
  
  for (const client of sessionClients) {
    if (client.ws.readyState === WebSocket.OPEN) {
      try {
        client.ws.send(message);
      } catch (error) {
        console.error(`Error sending to client:`, error);
      }
    }
  }
}

/**
 * Broadcast a student message event
 */
export function broadcastStudentMessage(sessionId: string, message: Message, displayName: string): void {
  broadcastToSession(sessionId, {
    type: 'student_message_created',
    sessionId,
    data: {
      ...message,
      displayName,
    },
  });
}

/**
 * Broadcast an assistant message event
 */
export function broadcastAssistantMessage(sessionId: string, message: Message): void {
  broadcastToSession(sessionId, {
    type: 'assistant_message_created',
    sessionId,
    data: message,
  });
}

/**
 * Broadcast a session status change event
 */
export function broadcastSessionStatus(session: Session): void {
  broadcastToSession(session.id, {
    type: 'session_status_changed',
    sessionId: session.id,
    data: {
      status: session.status,
      errorMessage: session.error_message,
    },
  });
}

/**
 * Broadcast a participant joined event
 */
export function broadcastParticipantJoined(
  sessionId: string,
  participantId: string,
  displayName: string
): void {
  broadcastToSession(sessionId, {
    type: 'participant_joined',
    sessionId,
    data: {
      participantId,
      displayName,
    },
  });
}

/**
 * Get the number of connected clients for a session
 */
export function getConnectedClientCount(sessionId: string): number {
  return clients.get(sessionId)?.size || 0;
}


