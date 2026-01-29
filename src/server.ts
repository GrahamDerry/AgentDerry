import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import cookieParser from 'cookie-parser';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import path from 'path';
import os from 'os';

import { initializeDatabase } from './db.js';
import { initializeWebSocket } from './websocket.js';
import authRoutes from './routes/auth.js';
import sessionRoutes from './routes/sessions.js';
import chatRoutes from './routes/chat.js';
import pageRoutes from './routes/pages.js';

// Initialize database
initializeDatabase();

const app = express();
const PORT = process.env.PORT || 3001;

// Detect the computer's local network IP for QR codes
export function getLocalIP(): string {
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

// Get the network-accessible base URL
export function getNetworkBaseUrl(): string {
  // Allow override via environment variable
  if (process.env.BASE_URL) {
    return process.env.BASE_URL;
  }
  const localIP = getLocalIP();
  return `http://${localIP}:${PORT}`;
}

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Serve static files
app.use('/public', express.static(path.join(process.cwd(), 'src/public')));

// Routes
app.use(authRoutes);
app.use(sessionRoutes);
app.use(chatRoutes);
app.use(pageRoutes);

// Root redirect
app.get('/', (_req, res) => {
  res.redirect('/teacher');
});

// Connection info endpoint for QR code generation
app.get('/api/connection-info', (_req, res) => {
  const localIP = getLocalIP();
  const port = PORT;
  const baseUrl = getNetworkBaseUrl();
  
  res.json({
    baseUrl,
    ip: localIP,
    port,
  });
});

// Create HTTP server
const server = createServer(app);

// Create WebSocket server
const wss = new WebSocketServer({ server, path: '/ws' });
initializeWebSocket(wss);

// Start server
server.listen(PORT, () => {
  const networkUrl = getNetworkBaseUrl();
  console.log(`
╔════════════════════════════════════════════════════════════╗
║                                                            ║
║   Classroom Q&A Agent Server                               ║
║                                                            ║
║   Local:   http://localhost:${PORT}                          ║
║   Network: ${networkUrl.padEnd(45)}║
║                                                            ║
║   Teacher: ${networkUrl}/teacher                 
║                                                            ║
║   📱 Students can scan QR codes to join from mobile!       ║
║                                                            ║
╚════════════════════════════════════════════════════════════╝
  `);
  
  // Warn if env vars are missing
  if (!process.env.TEACHER_PASSWORD) {
    console.warn('⚠️  TEACHER_PASSWORD is not set. Teacher login will fail.');
  }
  if (!process.env.OPENAI_API_KEY) {
    console.warn('⚠️  OPENAI_API_KEY is not set. Chat will not work.');
  }
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    console.warn('⚠️  Google OAuth credentials not set. Drive integration will not work.');
  }
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received. Shutting down gracefully...');
  server.close(() => {
    console.log('Server closed.');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  console.log('SIGINT received. Shutting down gracefully...');
  server.close(() => {
    console.log('Server closed.');
    process.exit(0);
  });
});


