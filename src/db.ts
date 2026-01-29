import Database, { Database as DatabaseType } from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

// Types
export interface Session {
  id: string;
  title: string | null;
  folder_id: string;
  status: 'indexing' | 'ready' | 'failed' | 'ended';
  error_message: string | null;
  created_at: string;
  ended_at: string | null;
}

export interface Participant {
  id: string;
  session_id: string;
  display_name: string;
  created_at: string;
}

export interface Message {
  id: string;
  session_id: string;
  participant_id: string | null;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
  metadata_json: string | null;
}

export interface Chunk {
  id: string;
  session_id: string;
  file_id: string;
  file_name: string;
  chunk_index: number;
  text: string;
  embedding_json: string | null;
  parent_id: string | null;  // For child chunks, points to parent chunk
  created_at: string;
}

export interface FileRecord {
  id: string;
  session_id: string;
  file_id: string;
  file_name: string;
  mime_type: string;
  modified_time: string | null;
  size: number | null;
  status: 'pending' | 'indexed' | 'failed' | 'skipped';
  error_message: string | null;
  created_at: string;
}

// Ensure data directory exists
const dataDir = path.join(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

// Initialize database
const dbPath = path.join(dataDir, 'classroom.db');
export const db: DatabaseType = new Database(dbPath);

// Enable WAL mode for better performance
db.pragma('journal_mode = WAL');

// Initialize schema
export function initializeDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      title TEXT,
      folder_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'indexing',
      error_message TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      ended_at TEXT
    );

    CREATE TABLE IF NOT EXISTS participants (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      display_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (session_id) REFERENCES sessions(id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      participant_id TEXT,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      metadata_json TEXT,
      FOREIGN KEY (session_id) REFERENCES sessions(id),
      FOREIGN KEY (participant_id) REFERENCES participants(id)
    );

    CREATE TABLE IF NOT EXISTS chunks (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      file_id TEXT NOT NULL,
      file_name TEXT NOT NULL,
      chunk_index INTEGER NOT NULL,
      text TEXT NOT NULL,
      embedding_json TEXT,
      parent_id TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (session_id) REFERENCES sessions(id),
      FOREIGN KEY (parent_id) REFERENCES chunks(id)
    );

    CREATE TABLE IF NOT EXISTS files (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      file_id TEXT NOT NULL,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      modified_time TEXT,
      size INTEGER,
      status TEXT NOT NULL DEFAULT 'pending',
      error_message TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (session_id) REFERENCES sessions(id)
    );

    CREATE INDEX IF NOT EXISTS idx_participants_session ON participants(session_id);
    CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id);
    CREATE INDEX IF NOT EXISTS idx_messages_participant ON messages(participant_id);
    CREATE INDEX IF NOT EXISTS idx_chunks_session ON chunks(session_id);
    CREATE INDEX IF NOT EXISTS idx_files_session ON files(session_id);
  `);

  // Migration: Add parent_id column if it doesn't exist (for existing databases)
  try {
    db.exec('ALTER TABLE chunks ADD COLUMN parent_id TEXT');
    console.log('Added parent_id column to chunks table');
  } catch (error) {
    // Column already exists, ignore
  }

  // Create index on parent_id after ensuring the column exists
  try {
    db.exec('CREATE INDEX IF NOT EXISTS idx_chunks_parent ON chunks(parent_id)');
  } catch (error) {
    // Index might already exist
  }

  console.log('Database initialized');
}

// Session queries
export function createSession(id: string, folderId: string, title?: string): Session {
  const stmt = db.prepare(`
    INSERT INTO sessions (id, folder_id, title, status)
    VALUES (?, ?, ?, 'indexing')
  `);
  stmt.run(id, folderId, title || null);
  return getSession(id)!;
}

export function getSession(id: string): Session | undefined {
  const stmt = db.prepare('SELECT * FROM sessions WHERE id = ?');
  return stmt.get(id) as Session | undefined;
}

export function getAllSessions(): Session[] {
  const stmt = db.prepare('SELECT * FROM sessions ORDER BY created_at DESC');
  return stmt.all() as Session[];
}

export function updateSessionStatus(
  id: string,
  status: Session['status'],
  errorMessage?: string
): void {
  if (status === 'ended') {
    const stmt = db.prepare(`
      UPDATE sessions 
      SET status = ?, error_message = ?, ended_at = datetime('now')
      WHERE id = ?
    `);
    stmt.run(status, errorMessage || null, id);
  } else {
    const stmt = db.prepare(`
      UPDATE sessions SET status = ?, error_message = ? WHERE id = ?
    `);
    stmt.run(status, errorMessage || null, id);
  }
}

export function getSessionStats(sessionId: string): {
  participantCount: number;
  messageCount: number;
  chunkCount: number;
} {
  const participantCount = db
    .prepare('SELECT COUNT(*) as count FROM participants WHERE session_id = ?')
    .get(sessionId) as { count: number };
  const messageCount = db
    .prepare('SELECT COUNT(*) as count FROM messages WHERE session_id = ?')
    .get(sessionId) as { count: number };
  const chunkCount = db
    .prepare('SELECT COUNT(*) as count FROM chunks WHERE session_id = ?')
    .get(sessionId) as { count: number };

  return {
    participantCount: participantCount.count,
    messageCount: messageCount.count,
    chunkCount: chunkCount.count,
  };
}

// Participant queries
export function createParticipant(
  id: string,
  sessionId: string,
  displayName: string
): Participant {
  const stmt = db.prepare(`
    INSERT INTO participants (id, session_id, display_name)
    VALUES (?, ?, ?)
  `);
  stmt.run(id, sessionId, displayName);
  return getParticipant(id)!;
}

export function getParticipant(id: string): Participant | undefined {
  const stmt = db.prepare('SELECT * FROM participants WHERE id = ?');
  return stmt.get(id) as Participant | undefined;
}

export function getSessionParticipants(sessionId: string): Participant[] {
  const stmt = db.prepare('SELECT * FROM participants WHERE session_id = ?');
  return stmt.all(sessionId) as Participant[];
}

export function getParticipantCount(sessionId: string): number {
  const result = db
    .prepare('SELECT COUNT(*) as count FROM participants WHERE session_id = ?')
    .get(sessionId) as { count: number };
  return result.count;
}

// Message queries
export function createMessage(
  id: string,
  sessionId: string,
  participantId: string | null,
  role: 'user' | 'assistant',
  content: string,
  metadata?: object
): Message {
  const stmt = db.prepare(`
    INSERT INTO messages (id, session_id, participant_id, role, content, metadata_json)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  stmt.run(id, sessionId, participantId, role, content, metadata ? JSON.stringify(metadata) : null);
  return getMessage(id)!;
}

export function getMessage(id: string): Message | undefined {
  const stmt = db.prepare('SELECT * FROM messages WHERE id = ?');
  return stmt.get(id) as Message | undefined;
}

export function getSessionMessages(
  sessionId: string,
  participantId?: string
): Message[] {
  if (participantId) {
    const stmt = db.prepare(`
      SELECT * FROM messages 
      WHERE session_id = ? AND participant_id = ?
      ORDER BY created_at ASC
    `);
    return stmt.all(sessionId, participantId) as Message[];
  }
  const stmt = db.prepare(`
    SELECT * FROM messages WHERE session_id = ? ORDER BY created_at ASC
  `);
  return stmt.all(sessionId) as Message[];
}

// Chunk queries
export function createChunk(
  id: string,
  sessionId: string,
  fileId: string,
  fileName: string,
  chunkIndex: number,
  text: string,
  parentId?: string
): Chunk {
  const stmt = db.prepare(`
    INSERT INTO chunks (id, session_id, file_id, file_name, chunk_index, text, parent_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(id, sessionId, fileId, fileName, chunkIndex, text, parentId || null);
  return getChunk(id)!;
}

export function getChunk(id: string): Chunk | undefined {
  const stmt = db.prepare('SELECT * FROM chunks WHERE id = ?');
  return stmt.get(id) as Chunk | undefined;
}

export function updateChunkEmbedding(id: string, embedding: number[]): void {
  const stmt = db.prepare('UPDATE chunks SET embedding_json = ? WHERE id = ?');
  stmt.run(JSON.stringify(embedding), id);
}

export function getSessionChunks(sessionId: string): Chunk[] {
  const stmt = db.prepare('SELECT * FROM chunks WHERE session_id = ?');
  return stmt.all(sessionId) as Chunk[];
}

export function getSessionChunksWithEmbeddings(sessionId: string): Chunk[] {
  const stmt = db.prepare(`
    SELECT * FROM chunks 
    WHERE session_id = ? AND embedding_json IS NOT NULL
  `);
  return stmt.all(sessionId) as Chunk[];
}

// Get only child chunks (with embeddings) for searching
export function getSessionChildChunksWithEmbeddings(sessionId: string): Chunk[] {
  const stmt = db.prepare(`
    SELECT * FROM chunks 
    WHERE session_id = ? AND embedding_json IS NOT NULL AND parent_id IS NOT NULL
  `);
  return stmt.all(sessionId) as Chunk[];
}

// Get parent chunks (no parent_id means it's a parent)
export function getSessionParentChunks(sessionId: string): Chunk[] {
  const stmt = db.prepare(`
    SELECT * FROM chunks 
    WHERE session_id = ? AND parent_id IS NULL
  `);
  return stmt.all(sessionId) as Chunk[];
}

// Get parent chunk by ID
export function getParentChunk(parentId: string): Chunk | undefined {
  const stmt = db.prepare('SELECT * FROM chunks WHERE id = ?');
  return stmt.get(parentId) as Chunk | undefined;
}

// Get multiple parent chunks by IDs
export function getParentChunksByIds(parentIds: string[]): Chunk[] {
  if (parentIds.length === 0) return [];
  const placeholders = parentIds.map(() => '?').join(',');
  const stmt = db.prepare(`SELECT * FROM chunks WHERE id IN (${placeholders})`);
  return stmt.all(...parentIds) as Chunk[];
}

// Get total content size for a session (for small document detection)
export function getSessionTotalContentSize(sessionId: string): number {
  const result = db
    .prepare('SELECT SUM(LENGTH(text)) as total FROM chunks WHERE session_id = ? AND parent_id IS NULL')
    .get(sessionId) as { total: number | null };
  return result.total || 0;
}

// Get all parent chunks (full document content) for a session
export function getAllParentChunksText(sessionId: string): { fileName: string; text: string }[] {
  const stmt = db.prepare(`
    SELECT file_name as fileName, text FROM chunks 
    WHERE session_id = ? AND parent_id IS NULL
    ORDER BY file_name, chunk_index
  `);
  return stmt.all(sessionId) as { fileName: string; text: string }[];
}

// File queries
export function createFileRecord(
  id: string,
  sessionId: string,
  fileId: string,
  fileName: string,
  mimeType: string,
  modifiedTime?: string,
  size?: number
): FileRecord {
  const stmt = db.prepare(`
    INSERT INTO files (id, session_id, file_id, file_name, mime_type, modified_time, size)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(id, sessionId, fileId, fileName, mimeType, modifiedTime || null, size || null);
  return getFileRecord(id)!;
}

export function getFileRecord(id: string): FileRecord | undefined {
  const stmt = db.prepare('SELECT * FROM files WHERE id = ?');
  return stmt.get(id) as FileRecord | undefined;
}

export function updateFileStatus(
  id: string,
  status: FileRecord['status'],
  errorMessage?: string
): void {
  const stmt = db.prepare('UPDATE files SET status = ?, error_message = ? WHERE id = ?');
  stmt.run(status, errorMessage || null, id);
}

export function getSessionFiles(sessionId: string): FileRecord[] {
  const stmt = db.prepare('SELECT * FROM files WHERE session_id = ?');
  return stmt.all(sessionId) as FileRecord[];
}

