import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import os from 'os';
import * as db from '../db.js';
import { requireTeacherAuth } from '../auth.js';
import { indexFolder, IndexingEvent } from '../indexer.js';
import { hasValidCredentials } from '../drive.js';
import { broadcastSessionStatus, broadcastParticipantJoined } from '../websocket.js';

const router = Router();

// Detect the computer's local network IP for QR codes
function getLocalIP(): string {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      // Skip internal/loopback and non-IPv4 addresses
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost'; // Fallback
}

// Get base URL for join links - uses network IP so mobile devices can connect
function getBaseUrl(): string {
  // Allow override via environment variable
  if (process.env.BASE_URL) {
    return process.env.BASE_URL;
  }
  const localIP = getLocalIP();
  const port = process.env.PORT || 3001;
  return `http://${localIP}:${port}`;
}

// Create a new session
router.post('/api/sessions', requireTeacherAuth, async (req: Request, res: Response) => {
  const { folderId, title } = req.body;

  if (!folderId) {
    return res.status(400).json({ error: 'folderId is required' });
  }

  if (!hasValidCredentials()) {
    return res.status(400).json({ error: 'Google Drive not connected. Please connect your Google account first.' });
  }

  // Create session
  const sessionId = uuidv4();
  const session = db.createSession(sessionId, folderId, title);
  
  const joinUrl = `${getBaseUrl()}/s/${sessionId}`;

  console.log(`Created session ${sessionId} for folder ${folderId}`);

  // Start indexing asynchronously
  const onIndexEvent = (event: IndexingEvent) => {
    // Broadcast status changes to connected teachers
    if (event.type === 'indexing_completed' || event.type === 'indexing_failed') {
      const updatedSession = db.getSession(sessionId);
      if (updatedSession) {
        broadcastSessionStatus(updatedSession);
      }
    }
  };

  // Don't await - let it run in background
  indexFolder(sessionId, folderId, onIndexEvent).catch(error => {
    console.error(`Background indexing failed for session ${sessionId}:`, error);
  });

  return res.status(201).json({
    sessionId,
    joinUrl,
    status: session.status,
  });
});

// Get all sessions
router.get('/api/sessions', requireTeacherAuth, (_req: Request, res: Response) => {
  const sessions = db.getAllSessions();
  
  // Add stats to each session
  const sessionsWithStats = sessions.map(session => ({
    ...session,
    stats: db.getSessionStats(session.id),
  }));

  return res.json(sessionsWithStats);
});

// Get a specific session
router.get('/api/sessions/:sessionId', requireTeacherAuth, (req: Request, res: Response) => {
  const { sessionId } = req.params;
  
  const session = db.getSession(sessionId);
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  const stats = db.getSessionStats(sessionId);
  const files = db.getSessionFiles(sessionId);
  const participants = db.getSessionParticipants(sessionId);

  return res.json({
    ...session,
    stats,
    files,
    participants,
    joinUrl: `${getBaseUrl()}/s/${sessionId}`,
  });
});

// End a session
router.post('/api/sessions/:sessionId/end', requireTeacherAuth, (req: Request, res: Response) => {
  const { sessionId } = req.params;
  
  const session = db.getSession(sessionId);
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  if (session.status === 'ended') {
    return res.status(400).json({ error: 'Session is already ended' });
  }

  db.updateSessionStatus(sessionId, 'ended');
  
  const updatedSession = db.getSession(sessionId)!;
  broadcastSessionStatus(updatedSession);

  console.log(`Session ${sessionId} ended`);
  return res.json({ success: true, session: updatedSession });
});

// Student join a session
router.post('/api/sessions/:sessionId/join', (req: Request, res: Response) => {
  const { sessionId } = req.params;
  const { displayName } = req.body;

  const session = db.getSession(sessionId);
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  if (session.status === 'ended') {
    return res.status(400).json({ error: 'Session has ended' });
  }

  if (session.status === 'failed') {
    return res.status(400).json({ error: 'Session indexing failed. Please contact your teacher.' });
  }

  if (session.status === 'indexing') {
    return res.status(400).json({ error: 'Session is still being set up. Please try again in a moment.' });
  }

  // Generate display name if not provided
  const participantCount = db.getParticipantCount(sessionId);
  const finalDisplayName = displayName?.trim() || `Student ${participantCount + 1}`;

  // Create participant
  const participantId = uuidv4();
  const participant = db.createParticipant(participantId, sessionId, finalDisplayName);

  // Broadcast to teachers
  broadcastParticipantJoined(sessionId, participantId, finalDisplayName);

  console.log(`Participant ${finalDisplayName} joined session ${sessionId}`);
  return res.status(201).json({
    participantId: participant.id,
    displayName: participant.display_name,
  });
});

// Get session messages (teacher only)
router.get('/api/sessions/:sessionId/messages', requireTeacherAuth, (req: Request, res: Response) => {
  const { sessionId } = req.params;
  const { participantId } = req.query;

  const session = db.getSession(sessionId);
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  const messages = db.getSessionMessages(
    sessionId, 
    participantId as string | undefined
  );

  // Enrich messages with participant display names
  const participants = db.getSessionParticipants(sessionId);
  const participantMap = new Map(participants.map(p => [p.id, p.display_name]));

  const enrichedMessages = messages.map(msg => ({
    ...msg,
    displayName: msg.participant_id ? participantMap.get(msg.participant_id) : null,
    metadata: msg.metadata_json ? JSON.parse(msg.metadata_json) : null,
  }));

  return res.json(enrichedMessages);
});

export default router;


