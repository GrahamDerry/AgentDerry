import { Router, Request, Response } from 'express';
import path from 'path';
import * as db from '../db.js';
import { requireTeacherAuth } from '../auth.js';

const router = Router();

// Teacher dashboard page
router.get('/teacher', requireTeacherAuth, (_req: Request, res: Response) => {
  res.sendFile(path.join(process.cwd(), 'src/views/teacher.html'));
});

// Student session page
router.get('/s/:sessionId', (req: Request, res: Response) => {
  const { sessionId } = req.params;
  
  const session = db.getSession(sessionId);
  if (!session) {
    return res.status(404).send(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Session Not Found</title>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>
          body { 
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            display: flex;
            justify-content: center;
            align-items: center;
            min-height: 100vh;
            margin: 0;
            background: #1a1a2e;
            color: #fff;
          }
          .container {
            text-align: center;
            padding: 2rem;
          }
          h1 { color: #ff6b6b; }
        </style>
      </head>
      <body>
        <div class="container">
          <h1>Session Not Found</h1>
          <p>This session doesn't exist or the link is invalid.</p>
        </div>
      </body>
      </html>
    `);
  }

  res.sendFile(path.join(process.cwd(), 'src/views/student.html'));
});

// Health check endpoint
router.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

export default router;


