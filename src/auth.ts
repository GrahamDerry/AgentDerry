import { Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';

// In-memory session store for teacher auth
// Key: session token, Value: { createdAt: Date }
const teacherSessions = new Map<string, { createdAt: Date }>();

// Cookie name for teacher auth
export const TEACHER_COOKIE_NAME = 'teacher_auth';

// Session duration: 24 hours
const SESSION_DURATION_MS = 24 * 60 * 60 * 1000;

/**
 * Validates the teacher password and creates a session
 * @returns session token if valid, null if invalid
 */
export function authenticateTeacher(password: string): string | null {
  const correctPassword = process.env.TEACHER_PASSWORD;
  
  if (!correctPassword) {
    console.error('TEACHER_PASSWORD environment variable is not set');
    return null;
  }
  
  if (password !== correctPassword) {
    return null;
  }
  
  // Create a new session token
  const token = uuidv4();
  teacherSessions.set(token, { createdAt: new Date() });
  
  console.log(`Teacher session created: ${token.substring(0, 8)}...`);
  return token;
}

/**
 * Validates a teacher session token
 */
export function isValidTeacherSession(token: string | undefined): boolean {
  if (!token) return false;
  
  const session = teacherSessions.get(token);
  if (!session) return false;
  
  // Check if session has expired
  const now = new Date();
  if (now.getTime() - session.createdAt.getTime() > SESSION_DURATION_MS) {
    teacherSessions.delete(token);
    return false;
  }
  
  return true;
}

/**
 * Destroys a teacher session
 */
export function destroyTeacherSession(token: string): void {
  teacherSessions.delete(token);
  console.log(`Teacher session destroyed: ${token.substring(0, 8)}...`);
}

/**
 * Express middleware to require teacher authentication
 */
export function requireTeacherAuth(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const token = req.cookies?.[TEACHER_COOKIE_NAME];
  
  if (!isValidTeacherSession(token)) {
    // Check if it's an API request or page request
    if (req.path.startsWith('/api/')) {
      res.status(401).json({ error: 'Unauthorized - teacher login required' });
    } else {
      res.redirect('/teacher/login');
    }
    return;
  }
  
  next();
}

/**
 * Check if the request has valid teacher auth (for WebSocket upgrade)
 */
export function hasTeacherAuth(req: Request): boolean {
  const token = req.cookies?.[TEACHER_COOKIE_NAME];
  return isValidTeacherSession(token);
}

/**
 * Get the number of active teacher sessions (for debugging)
 */
export function getActiveSessionCount(): number {
  // Clean up expired sessions while counting
  const now = new Date();
  let count = 0;
  
  for (const [token, session] of teacherSessions.entries()) {
    if (now.getTime() - session.createdAt.getTime() > SESSION_DURATION_MS) {
      teacherSessions.delete(token);
    } else {
      count++;
    }
  }
  
  return count;
}


