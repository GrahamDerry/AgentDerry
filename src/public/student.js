// Student Chat JavaScript

// Get session ID from URL
const pathParts = window.location.pathname.split('/');
const sessionId = pathParts[pathParts.length - 1];

// State
let participantId = null;
let displayName = null;
let isLoading = false;

// DOM Elements
const joinScreen = document.getElementById('joinScreen');
const chatScreen = document.getElementById('chatScreen');
const joinForm = document.getElementById('joinForm');
const displayNameInput = document.getElementById('displayName');
const joinBtn = document.getElementById('joinBtn');
const userDisplay = document.getElementById('userDisplay');
const statusBadge = document.getElementById('statusBadge');
const messagesContainer = document.getElementById('messages');
const typingIndicator = document.getElementById('typingIndicator');
const messageInput = document.getElementById('messageInput');
const sendBtn = document.getElementById('sendBtn');
const endedOverlay = document.getElementById('endedOverlay');
const errorToast = document.getElementById('errorToast');

// Initialize
document.addEventListener('DOMContentLoaded', init);

function init() {
  // Check if already joined (using localStorage)
  const savedParticipant = localStorage.getItem(`participant_${sessionId}`);
  if (savedParticipant) {
    try {
      const data = JSON.parse(savedParticipant);
      participantId = data.participantId;
      displayName = data.displayName;
      showChatScreen();
      loadChatHistory();
    } catch (e) {
      localStorage.removeItem(`participant_${sessionId}`);
    }
  }

  setupEventListeners();
}

// Event Listeners
function setupEventListeners() {
  // Join Form
  joinForm.addEventListener('submit', handleJoin);

  // Send Message
  sendBtn.addEventListener('click', handleSendMessage);
  
  // Enter to send (Shift+Enter for new line)
  messageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  });

  // Auto-resize textarea
  messageInput.addEventListener('input', () => {
    messageInput.style.height = 'auto';
    messageInput.style.height = Math.min(messageInput.scrollHeight, 150) + 'px';
  });
}

// Join Session
async function handleJoin(e) {
  e.preventDefault();
  
  const name = displayNameInput.value.trim();
  
  joinBtn.disabled = true;
  joinBtn.textContent = 'Joining...';

  try {
    const response = await fetch(`/api/sessions/${sessionId}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: name || undefined }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to join session');
    }

    const data = await response.json();
    participantId = data.participantId;
    displayName = data.displayName;

    // Save to localStorage
    localStorage.setItem(`participant_${sessionId}`, JSON.stringify({
      participantId,
      displayName,
    }));

    showChatScreen();
    
  } catch (error) {
    showError(error.message);
    
    if (error.message.includes('ended')) {
      showSessionEnded();
    }
  } finally {
    joinBtn.disabled = false;
    joinBtn.textContent = 'Join Session';
  }
}

// Show Chat Screen
function showChatScreen() {
  joinScreen.classList.add('hidden');
  chatScreen.classList.add('visible');
  userDisplay.textContent = displayName;
  messageInput.focus();
}

// Load Chat History
async function loadChatHistory() {
  try {
    const response = await fetch(`/api/chat/${sessionId}/${participantId}`);
    if (!response.ok) throw new Error('Failed to load chat history');
    
    const messages = await response.json();
    
    if (messages.length > 0) {
      // Clear welcome message
      messagesContainer.innerHTML = '';
      
      // Render messages
      messages.forEach(msg => {
        const supplemented = msg.metadata?.supplemented || false;
        addMessageToUI(msg.content, msg.role, new Date(msg.createdAt), supplemented);
      });
    }
  } catch (error) {
    console.error('Error loading chat history:', error);
  }
}

// Send Message
async function handleSendMessage() {
  const message = messageInput.value.trim();
  
  if (!message || isLoading) return;

  isLoading = true;
  sendBtn.disabled = true;
  
  // Add user message to UI
  addMessageToUI(message, 'user');
  
  // Clear input
  messageInput.value = '';
  messageInput.style.height = 'auto';
  
  // Show typing indicator
  showTypingIndicator();

  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId,
        participantId,
        message,
      }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to send message');
    }

    const data = await response.json();
    
    // Hide typing indicator and show response
    hideTypingIndicator();
    addMessageToUI(data.answer, 'assistant', new Date(), data.supplemented);
    
  } catch (error) {
    hideTypingIndicator();
    showError(error.message);
    
    if (error.message.includes('ended')) {
      showSessionEnded();
    }
  } finally {
    isLoading = false;
    sendBtn.disabled = false;
    messageInput.focus();
  }
}

// Add Message to UI
function addMessageToUI(content, role, time = new Date(), supplemented = false) {
  // Remove welcome message if present
  const welcome = messagesContainer.querySelector('.welcome-message');
  if (welcome) {
    welcome.remove();
  }

  const messageDiv = document.createElement('div');
  messageDiv.className = `message message-${role}`;
  
  // Render content - use markdown for assistant, escape for user
  const renderedContent = role === 'assistant' ? renderMarkdown(content) : escapeHtml(content);
  
  // Build message HTML
  let messageHTML = `
    <div class="message-content">${renderedContent}</div>
    <div class="message-time">${formatTime(time)}</div>
  `;
  
  // Add supplemented disclaimer for assistant messages
  if (role === 'assistant' && supplemented) {
    messageHTML += `
      <div class="supplemented-disclaimer">
        This answer includes general educational context beyond the lesson materials.
      </div>
    `;
  }
  
  messageDiv.innerHTML = messageHTML;
  
  messagesContainer.appendChild(messageDiv);
  scrollToBottom();
}

// Typing Indicator
function showTypingIndicator() {
  typingIndicator.classList.add('visible');
  scrollToBottom();
}

function hideTypingIndicator() {
  typingIndicator.classList.remove('visible');
}

// Show Session Ended
function showSessionEnded() {
  endedOverlay.classList.add('visible');
  messageInput.disabled = true;
  sendBtn.disabled = true;
}

// Show Error Toast
function showError(message) {
  errorToast.textContent = message;
  errorToast.classList.add('visible');
  
  setTimeout(() => {
    errorToast.classList.remove('visible');
  }, 4000);
}

// Scroll to Bottom
function scrollToBottom() {
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

// Utility Functions
function formatTime(date) {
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

// Check session status periodically
setInterval(async () => {
  if (!participantId) return;
  
  try {
    // Try to get chat history - if it fails with "ended", show overlay
    const response = await fetch(`/api/chat/${sessionId}/${participantId}`);
    if (response.ok) {
      const data = await response.json();
      // Session is still active
    }
  } catch (error) {
    // Silently fail
  }
}, 30000);


