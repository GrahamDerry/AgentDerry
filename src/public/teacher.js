// Teacher Dashboard JavaScript

// State
let sessions = [];
let selectedSessionId = null;
let ws = null;
let pollInterval = null;

// DOM Elements
const googleStatus = document.getElementById('googleStatus');
const googleDot = document.getElementById('googleDot');
const googleText = document.getElementById('googleText');
const googleBtn = document.getElementById('googleBtn');
const logoutBtn = document.getElementById('logoutBtn');
const createForm = document.getElementById('createForm');
const sessionList = document.getElementById('sessionList');
const emptyState = document.getElementById('emptyState');
const sessionDetail = document.getElementById('sessionDetail');
const detailTitle = document.getElementById('detailTitle');
const detailStatus = document.getElementById('detailStatus');
const statParticipants = document.getElementById('statParticipants');
const statMessages = document.getElementById('statMessages');
const statChunks = document.getElementById('statChunks');
const qrCode = document.getElementById('qrCode');
const joinUrl = document.getElementById('joinUrl');
const copyUrlBtn = document.getElementById('copyUrlBtn');
const endSessionBtn = document.getElementById('endSessionBtn');
const messageList = document.getElementById('messageList');

// Initialize
document.addEventListener('DOMContentLoaded', init);

async function init() {
  await checkGoogleStatus();
  await loadSessions();
  setupEventListeners();
  startPolling();
}

// Google Drive Status
async function checkGoogleStatus() {
  try {
    const response = await fetch('/auth/google/status');
    const data = await response.json();
    
    if (data.connected) {
      googleDot.classList.remove('disconnected');
      googleDot.classList.add('connected');
      googleText.textContent = 'Google: Connected';
      googleBtn.style.display = 'none';
    } else {
      googleDot.classList.remove('connected');
      googleDot.classList.add('disconnected');
      googleText.textContent = 'Google: Not Connected';
      googleBtn.style.display = 'block';
      googleBtn.textContent = 'Connect Google Drive';
    }
  } catch (error) {
    console.error('Error checking Google status:', error);
    googleText.textContent = 'Google: Error';
  }
}

// Event Listeners
function setupEventListeners() {
  // Google Connect
  googleBtn.addEventListener('click', () => {
    window.location.href = '/auth/google';
  });

  // Logout
  logoutBtn.addEventListener('click', async () => {
    try {
      await fetch('/teacher/logout', { method: 'POST' });
      window.location.href = '/teacher/login';
    } catch (error) {
      console.error('Logout error:', error);
    }
  });

  // Create Session
  createForm.addEventListener('submit', handleCreateSession);

  // Copy URL
  copyUrlBtn.addEventListener('click', () => {
    const url = joinUrl.textContent;
    navigator.clipboard.writeText(url).then(() => {
      copyUrlBtn.textContent = 'Copied!';
      setTimeout(() => {
        copyUrlBtn.textContent = 'Copy Link';
      }, 2000);
    });
  });

  // End Session
  endSessionBtn.addEventListener('click', handleEndSession);
}

// Load Sessions
async function loadSessions() {
  try {
    const response = await fetch('/api/sessions');
    if (!response.ok) throw new Error('Failed to load sessions');
    
    sessions = await response.json();
    renderSessionList();
  } catch (error) {
    console.error('Error loading sessions:', error);
  }
}

// Render Session List
function renderSessionList() {
  if (sessions.length === 0) {
    sessionList.innerHTML = `
      <div style="text-align: center; padding: 2rem; color: var(--text-secondary);">
        <p>No sessions yet</p>
        <p style="font-size: 0.8rem; margin-top: 0.5rem;">Create your first session above</p>
      </div>
    `;
    return;
  }

  sessionList.innerHTML = sessions.map(session => `
    <div class="session-item ${session.id === selectedSessionId ? 'active' : ''}" 
         data-id="${session.id}" 
         onclick="selectSession('${session.id}')">
      <div class="session-title">
        ${session.title || 'Untitled Session'}
        <span class="session-status status-${session.status}">${session.status}</span>
      </div>
      <div class="session-meta">
        <span>👥 ${session.stats?.participantCount || 0}</span>
        <span>💬 ${session.stats?.messageCount || 0}</span>
        <span>${formatDate(session.created_at)}</span>
      </div>
    </div>
  `).join('');
}

// Select Session
async function selectSession(sessionId) {
  selectedSessionId = sessionId;
  renderSessionList();
  
  emptyState.style.display = 'none';
  sessionDetail.classList.add('visible');
  
  await loadSessionDetail(sessionId);
  connectWebSocket(sessionId);
}

// Load Session Detail
async function loadSessionDetail(sessionId) {
  try {
    const response = await fetch(`/api/sessions/${sessionId}`);
    if (!response.ok) throw new Error('Failed to load session');
    
    const session = await response.json();
    
    // Update UI
    detailTitle.textContent = session.title || 'Untitled Session';
    detailStatus.innerHTML = `<span class="session-status status-${session.status}">${session.status}</span>`;
    
    statParticipants.textContent = session.stats.participantCount;
    statMessages.textContent = session.stats.messageCount;
    statChunks.textContent = session.stats.chunkCount;
    
    joinUrl.textContent = session.joinUrl;
    
    // Generate QR code
    await generateQRCode(session.joinUrl);
    
    // Load messages
    await loadMessages(sessionId);
    
    // Update end button visibility
    endSessionBtn.style.display = session.status === 'ended' ? 'none' : 'block';
    
  } catch (error) {
    console.error('Error loading session detail:', error);
  }
}

// Generate QR Code using the qrcode library
async function generateQRCode(url) {
  try {
    // Use a simple QR code generation service or library
    const QRCode = window.QRCode || await loadQRCodeLibrary();
    
    // Create a canvas element
    const canvas = document.createElement('canvas');
    QRCode.toCanvas(canvas, url, {
      width: 150,
      margin: 1,
      color: {
        dark: '#000000',
        light: '#ffffff'
      }
    }, (error) => {
      if (error) {
        console.error('QR Code error:', error);
        // Fallback to external service
        qrCode.src = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(url)}`;
      } else {
        qrCode.src = canvas.toDataURL();
      }
    });
  } catch (error) {
    // Fallback to external QR service
    qrCode.src = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(url)}`;
  }
}

// Load QR Code Library
function loadQRCodeLibrary() {
  return new Promise((resolve, reject) => {
    if (window.QRCode) {
      resolve(window.QRCode);
      return;
    }
    
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/qrcode@1.5.3/build/qrcode.min.js';
    script.onload = () => resolve(window.QRCode);
    script.onerror = reject;
    document.head.appendChild(script);
  });
}

// Load Messages
async function loadMessages(sessionId) {
  try {
    const response = await fetch(`/api/sessions/${sessionId}/messages`);
    if (!response.ok) throw new Error('Failed to load messages');
    
    const messages = await response.json();
    renderMessages(messages);
  } catch (error) {
    console.error('Error loading messages:', error);
  }
}

// Render Messages
function renderMessages(messages) {
  if (messages.length === 0) {
    messageList.innerHTML = `
      <div class="no-messages">No messages yet. Students will appear here when they start chatting.</div>
    `;
    return;
  }

  messageList.innerHTML = messages.map(msg => `
    <div class="message">
      <div class="message-header">
        <span class="message-author ${msg.role}">${msg.role === 'user' ? '👤 ' + (msg.displayName || 'Student') : '🤖 Assistant'}</span>
        <span class="message-time">${formatTime(msg.created_at)}</span>
      </div>
      <div class="message-content">${msg.role === 'assistant' ? renderMarkdown(msg.content) : escapeHtml(msg.content)}</div>
    </div>
  `).join('');

  // Scroll to bottom
  messageList.scrollTop = messageList.scrollHeight;
}

// Add Message to UI
function addMessage(message, displayName) {
  const noMessages = messageList.querySelector('.no-messages');
  if (noMessages) {
    noMessages.remove();
  }

  const msgDiv = document.createElement('div');
  msgDiv.className = 'message';
  msgDiv.innerHTML = `
    <div class="message-header">
      <span class="message-author ${message.role}">${message.role === 'user' ? '👤 ' + (displayName || 'Student') : '🤖 Assistant'}</span>
      <span class="message-time">${formatTime(message.created_at)}</span>
    </div>
    <div class="message-content">${message.role === 'assistant' ? renderMarkdown(message.content) : escapeHtml(message.content)}</div>
  `;
  
  messageList.appendChild(msgDiv);
  messageList.scrollTop = messageList.scrollHeight;
}

// WebSocket Connection
function connectWebSocket(sessionId) {
  // Close existing connection
  if (ws) {
    ws.close();
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${window.location.host}/ws?sessionId=${sessionId}&role=teacher`;
  
  ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    console.log('WebSocket connected');
  };

  ws.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      handleWebSocketMessage(data);
    } catch (error) {
      console.error('WebSocket message error:', error);
    }
  };

  ws.onclose = () => {
    console.log('WebSocket disconnected');
    // Reconnect after delay if still viewing same session
    setTimeout(() => {
      if (selectedSessionId === sessionId) {
        connectWebSocket(sessionId);
      }
    }, 3000);
  };

  ws.onerror = (error) => {
    console.error('WebSocket error:', error);
  };
}

// Handle WebSocket Messages
function handleWebSocketMessage(data) {
  switch (data.type) {
    case 'student_message_created':
      addMessage(data.data, data.data.displayName);
      updateStats();
      break;
    
    case 'assistant_message_created':
      addMessage(data.data);
      updateStats();
      break;
    
    case 'session_status_changed':
      if (selectedSessionId === data.sessionId) {
        loadSessionDetail(data.sessionId);
      }
      loadSessions();
      break;
    
    case 'participant_joined':
      updateStats();
      break;
  }
}

// Update Stats
async function updateStats() {
  if (!selectedSessionId) return;
  
  try {
    const response = await fetch(`/api/sessions/${selectedSessionId}`);
    if (response.ok) {
      const session = await response.json();
      statParticipants.textContent = session.stats.participantCount;
      statMessages.textContent = session.stats.messageCount;
    }
  } catch (error) {
    console.error('Error updating stats:', error);
  }
}

// Create Session
async function handleCreateSession(e) {
  e.preventDefault();
  
  const folderId = document.getElementById('folderId').value.trim();
  const title = document.getElementById('sessionTitle').value.trim();
  const createBtn = document.getElementById('createBtn');

  if (!folderId) {
    alert('Please enter a Google Drive Folder ID');
    return;
  }

  createBtn.disabled = true;
  createBtn.innerHTML = '<span>Creating...</span>';

  try {
    const response = await fetch('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folderId, title: title || undefined }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to create session');
    }

    const data = await response.json();
    
    // Clear form
    document.getElementById('folderId').value = '';
    document.getElementById('sessionTitle').value = '';
    
    // Reload sessions and select new one
    await loadSessions();
    selectSession(data.sessionId);
    
  } catch (error) {
    alert(error.message);
  } finally {
    createBtn.disabled = false;
    createBtn.innerHTML = '<span>Create Session</span>';
  }
}

// End Session
async function handleEndSession() {
  if (!selectedSessionId) return;
  
  if (!confirm('Are you sure you want to end this session? Students will no longer be able to ask questions.')) {
    return;
  }

  try {
    const response = await fetch(`/api/sessions/${selectedSessionId}/end`, {
      method: 'POST',
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to end session');
    }

    await loadSessions();
    await loadSessionDetail(selectedSessionId);
    
  } catch (error) {
    alert(error.message);
  }
}

// Polling for status updates
function startPolling() {
  pollInterval = setInterval(async () => {
    if (selectedSessionId) {
      // Check if session status changed (for indexing progress)
      const session = sessions.find(s => s.id === selectedSessionId);
      if (session && session.status === 'indexing') {
        await loadSessionDetail(selectedSessionId);
        await loadSessions();
      }
    }
  }, 5000);
}

// Utility Functions
function formatDate(dateString) {
  const date = new Date(dateString);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatTime(dateString) {
  const date = new Date(dateString);
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/**
 * Render markdown-like formatting to HTML
 * Handles: **bold**, *italic*, numbered lists, bullet points, newlines
 */
function renderMarkdown(text) {
  // First escape HTML to prevent XSS
  let html = escapeHtml(text);
  
  // Bold: **text** or __text__
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/__(.+?)__/g, '<strong>$1</strong>');
  
  // Italic: *text* or _text_ (but not inside words)
  html = html.replace(/(?<!\w)\*([^*]+?)\*(?!\w)/g, '<em>$1</em>');
  html = html.replace(/(?<!\w)_([^_]+?)_(?!\w)/g, '<em>$1</em>');
  
  // Handle line breaks and lists
  const lines = html.split('\n');
  const processedLines = [];
  let inList = false;
  let listType = null;
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    
    // Numbered list item (1. 2. etc.)
    const numberedMatch = trimmed.match(/^(\d+)\.\s+(.+)$/);
    // Bullet list item (- or *)
    const bulletMatch = trimmed.match(/^[-*]\s+(.+)$/);
    
    if (numberedMatch) {
      if (!inList || listType !== 'ol') {
        if (inList) processedLines.push(listType === 'ol' ? '</ol>' : '</ul>');
        processedLines.push('<ol>');
        inList = true;
        listType = 'ol';
      }
      processedLines.push(`<li>${numberedMatch[2]}</li>`);
    } else if (bulletMatch) {
      if (!inList || listType !== 'ul') {
        if (inList) processedLines.push(listType === 'ol' ? '</ol>' : '</ul>');
        processedLines.push('<ul>');
        inList = true;
        listType = 'ul';
      }
      processedLines.push(`<li>${bulletMatch[1]}</li>`);
    } else {
      if (inList) {
        processedLines.push(listType === 'ol' ? '</ol>' : '</ul>');
        inList = false;
        listType = null;
      }
      // Regular line - add break if not empty
      if (trimmed || i < lines.length - 1) {
        processedLines.push(line + (i < lines.length - 1 ? '<br>' : ''));
      }
    }
  }
  
  // Close any open list
  if (inList) {
    processedLines.push(listType === 'ol' ? '</ol>' : '</ul>');
  }
  
  return processedLines.join('\n');
}

// Make selectSession available globally
window.selectSession = selectSession;


