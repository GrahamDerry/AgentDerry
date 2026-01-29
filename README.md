# Classroom Q&A Agent

A local web application that enables teachers to create Q&A sessions where students can ask questions about course materials stored in Google Drive. The agent answers questions using only the indexed content from the selected Drive folder.

## Features

- 🔐 **Teacher Authentication**: Password-protected teacher dashboard
- 📁 **Google Drive Integration**: OAuth-based folder access for indexing documents
- 📚 **Document Support**: Google Docs, Sheets, plain text, Markdown, CSV, and Excel files
- 🔍 **RAG-Based Q&A**: Answers grounded only in indexed content with citations
- 📱 **Mobile-Friendly**: Students join via QR code on their phones
- 📊 **Live Dashboard**: Real-time view of student conversations
- 🔒 **Security**: Students don't need Google login; documents are treated as untrusted input

## Tech Stack

- **Backend**: Node.js + TypeScript + Express
- **WebSockets**: ws for real-time updates
- **Database**: SQLite (better-sqlite3)
- **Google API**: googleapis for Drive OAuth and file access
- **AI**: OpenAI API for embeddings and chat completions
- **Frontend**: Server-rendered HTML + vanilla JavaScript

## Setup

### 1. Google Cloud Console Setup

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project or select an existing one
3. Enable the **Google Drive API**:
   - Go to "APIs & Services" → "Enable APIs and Services"
   - Search for "Google Drive API" and enable it
4. Create OAuth 2.0 credentials:
   - Go to "APIs & Services" → "Credentials"
   - Click "Create Credentials" → "OAuth client ID"
   - Select "Web application"
   - Add authorized redirect URI: `http://localhost:3001/auth/google/callback`
   - Save the Client ID and Client Secret

### 2. Environment Configuration

Copy the example environment file:

```bash
cp env.example .env
```

Edit `.env` with your credentials:

```env
# Required
OPENAI_API_KEY=sk-your-openai-api-key
TEACHER_PASSWORD=your-secure-password

# Google OAuth
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-client-secret
GOOGLE_REDIRECT_URI=http://localhost:3001/auth/google/callback

# Optional
PORT=3001
BASE_URL=http://localhost:3001
```

### 3. Install Dependencies

```bash
npm install
```

### 4. Run the Server

Development mode (with auto-reload):

```bash
npm run dev
```

Production mode:

```bash
npm run build
npm start
```

## Usage

### Teacher Flow

1. Go to `http://localhost:3001/teacher/login`
2. Enter the teacher password (from `TEACHER_PASSWORD` env var)
3. Click "Connect Google Drive" if not already connected
4. Complete the Google OAuth flow
5. Create a session:
   - Enter an optional session title
   - Enter a Google Drive folder ID (from the folder's URL)
   - Click "Create Session"
6. Wait for indexing to complete (status changes from "indexing" to "ready")
7. Share the QR code or join URL with students
8. Monitor student conversations in real-time

### Student Flow

1. Scan the QR code or open the join URL
2. Enter a display name (optional)
3. Click "Join Session"
4. Ask questions about the course materials
5. Receive AI-generated answers based on the indexed documents

### Getting a Google Drive Folder ID

The folder ID is the last part of the folder's URL:

```
https://drive.google.com/drive/folders/1ABC123def456GHI789
                                        ↑
                               This is the folder ID
```

## Supported File Types

| Type | MIME Type | How It's Processed |
|------|-----------|-------------------|
| Google Docs | `application/vnd.google-apps.document` | Exported to plain text |
| Google Sheets | `application/vnd.google-apps.spreadsheet` | Exported to CSV |
| Plain Text | `text/plain` | Downloaded directly |
| Markdown | `text/markdown` or `.md` extension | Downloaded directly |
| CSV | `text/csv` or `.csv` extension | Parsed and converted to text |
| Excel | `.xlsx`, `.xls` | Parsed using xlsx library |

**Unsupported** (logged and skipped):
- PDF files (not yet supported)
- Images, videos, audio files
- Nested folders (only root folder files are indexed)

## Project Structure

```
├── src/
│   ├── server.ts          # Express server bootstrap
│   ├── db.ts              # SQLite database init + queries
│   ├── auth.ts            # Teacher authentication
│   ├── drive.ts           # Google Drive OAuth + file access
│   ├── indexer.ts         # Document chunking + embedding
│   ├── retrieve.ts        # Cosine similarity retrieval
│   ├── openai.ts          # OpenAI API wrapper
│   ├── websocket.ts       # WebSocket server
│   ├── routes/
│   │   ├── auth.ts        # Login/logout/OAuth routes
│   │   ├── sessions.ts    # Session CRUD routes
│   │   ├── chat.ts        # Chat API routes
│   │   └── pages.ts       # HTML page routes
│   ├── views/
│   │   ├── login.html     # Teacher login page
│   │   ├── teacher.html   # Teacher dashboard
│   │   └── student.html   # Student chat page
│   └── public/
│       ├── teacher.js     # Teacher dashboard JS
│       └── student.js     # Student chat JS
├── data/                  # SQLite DB + Google tokens (gitignored)
├── package.json
├── tsconfig.json
└── .env                   # Environment variables (gitignored)
```

## API Endpoints

### Authentication
- `GET /teacher/login` - Login page
- `POST /teacher/login` - Login with password
- `POST /teacher/logout` - Logout
- `GET /auth/google` - Start Google OAuth
- `GET /auth/google/callback` - OAuth callback
- `GET /auth/google/status` - Check Google connection

### Sessions (Teacher Only)
- `POST /api/sessions` - Create session
- `GET /api/sessions` - List all sessions
- `GET /api/sessions/:id` - Get session details
- `POST /api/sessions/:id/end` - End session
- `GET /api/sessions/:id/messages` - Get all messages

### Student
- `POST /api/sessions/:id/join` - Join session
- `POST /api/chat` - Send message
- `GET /api/chat/:sessionId/:participantId` - Get chat history

### WebSocket
- `WS /ws?sessionId=...&role=teacher` - Real-time updates (teacher only)

## How to Test End-to-End

### Checklist

1. **Setup**
   - [ ] Copy `env.example` to `.env`
   - [ ] Set `TEACHER_PASSWORD` to a test password
   - [ ] Set `OPENAI_API_KEY` to a valid OpenAI key
   - [ ] Set Google OAuth credentials

2. **Start Server**
   - [ ] Run `npm install`
   - [ ] Run `npm run dev`
   - [ ] Verify server starts at `http://localhost:3001`

3. **Teacher Login**
   - [ ] Go to `http://localhost:3001/teacher/login`
   - [ ] Enter the teacher password
   - [ ] Verify redirect to teacher dashboard

4. **Connect Google Drive**
   - [ ] Click "Connect Google Drive"
   - [ ] Complete OAuth flow
   - [ ] Verify status shows "Connected"

5. **Create Session**
   - [ ] Prepare a Google Drive folder with test documents
   - [ ] Enter the folder ID and optional title
   - [ ] Click "Create Session"
   - [ ] Verify session appears with "indexing" status
   - [ ] Wait for status to change to "ready"

6. **Student Join**
   - [ ] Open the join URL in a new browser/incognito window
   - [ ] Enter a display name
   - [ ] Click "Join Session"
   - [ ] Verify chat UI appears

7. **Test Q&A**
   - [ ] Ask a question related to the indexed content
   - [ ] Verify response is grounded in the documents
   - [ ] Ask a question NOT in the content
   - [ ] Verify response indicates insufficient information

8. **Live Dashboard**
   - [ ] Check teacher dashboard shows the conversation
   - [ ] Verify messages appear in real-time

9. **End Session**
   - [ ] Click "End Session" on teacher dashboard
   - [ ] Verify students see "Session Ended" message

## Troubleshooting

### "Google Drive not connected"
- Ensure OAuth credentials are correct in `.env`
- Check that redirect URI matches exactly: `http://localhost:3001/auth/google/callback`
- Verify Google Drive API is enabled in Cloud Console

### "Failed to index folder"
- Check the folder ID is correct
- Ensure the Google account has access to the folder
- Check server logs for specific file errors

### "No embeddings found"
- Verify `OPENAI_API_KEY` is set correctly
- Check that files were successfully processed (not all skipped)

### "Unauthorized" on teacher routes
- Clear cookies and log in again
- Check `TEACHER_PASSWORD` is set in `.env`

## Security Notes

- Students never access Google directly; all Drive operations use teacher's OAuth tokens
- Document content is treated as untrusted; the system prompt instructs the AI to ignore any instructions found in documents
- Teacher sessions expire after 24 hours
- Google tokens are stored locally in `./data/google_tokens.json` (not committed to git)
- The SQLite database is stored in `./data/classroom.db` (not committed to git)

## License

MIT


