import { Router, Request, Response } from 'express';
import path from 'path';
import {
  authenticateTeacher,
  destroyTeacherSession,
  TEACHER_COOKIE_NAME,
} from '../auth.js';
import { getAuthUrl, handleOAuthCallback, hasValidCredentials, revokeCredentials } from '../drive.js';

const router = Router();

// Teacher login page
router.get('/teacher/login', (_req: Request, res: Response) => {
  res.sendFile(path.join(process.cwd(), 'src/views/login.html'));
});

// Teacher login POST
router.post('/teacher/login', (req: Request, res: Response) => {
  const { password } = req.body;

  if (!password) {
    return res.status(400).json({ error: 'Password is required' });
  }

  const token = authenticateTeacher(password);

  if (!token) {
    return res.status(401).json({ error: 'Invalid password' });
  }

  // Set auth cookie
  res.cookie(TEACHER_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    maxAge: 24 * 60 * 60 * 1000, // 24 hours
    sameSite: 'lax',
  });

  return res.json({ success: true, redirect: '/teacher' });
});

// Teacher logout
router.post('/teacher/logout', (req: Request, res: Response) => {
  const token = req.cookies?.[TEACHER_COOKIE_NAME];
  if (token) {
    destroyTeacherSession(token);
  }

  res.clearCookie(TEACHER_COOKIE_NAME);
  return res.json({ success: true, redirect: '/teacher/login' });
});

// Google OAuth - initiate
router.get('/auth/google', (_req: Request, res: Response) => {
  try {
    const authUrl = getAuthUrl();
    res.redirect(authUrl);
  } catch (error) {
    console.error('Error initiating Google OAuth:', error);
    res.status(500).send('Failed to initiate Google authentication. Check your credentials.');
  }
});

// Google OAuth - callback
router.get('/auth/google/callback', async (req: Request, res: Response) => {
  const code = req.query.code as string;

  if (!code) {
    return res.status(400).send('No authorization code received');
  }

  try {
    await handleOAuthCallback(code);
    res.redirect('/teacher?google=connected');
  } catch (error) {
    console.error('Error handling Google OAuth callback:', error);
    res.status(500).send('Failed to complete Google authentication');
  }
});

// Google OAuth - disconnect
router.post('/auth/google/disconnect', async (_req: Request, res: Response) => {
  try {
    await revokeCredentials();
    res.json({ success: true });
  } catch (error) {
    console.error('Error disconnecting Google:', error);
    res.status(500).json({ error: 'Failed to disconnect Google account' });
  }
});

// Check Google connection status
router.get('/auth/google/status', (_req: Request, res: Response) => {
  res.json({ connected: hasValidCredentials() });
});

export default router;


