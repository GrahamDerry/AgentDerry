import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import * as db from '../db.js';
import { retrieveChunks, filterByRelevance } from '../retrieve.js';
import { generateChatResponse } from '../openai.js';
import { broadcastStudentMessage, broadcastAssistantMessage } from '../websocket.js';

const router = Router();

// Number of chunks to retrieve for RAG
const TOP_K_CHUNKS = 6;

// Minimum similarity threshold for relevance filtering
const MIN_SIMILARITY = 0.25;

// Threshold below which responses are considered "supplemented" (using general LLM knowledge)
const SUPPLEMENTED_THRESHOLD = 0.35;

// Small document threshold - if total content is under this, send the full document
// ~8000 chars ≈ 2000 tokens, well within GPT's context window
const SMALL_DOCUMENT_THRESHOLD = 8000;

// Handle student chat message
router.post('/api/chat', async (req: Request, res: Response) => {
  const { sessionId, participantId, message } = req.body;

  // Validate required fields
  if (!sessionId || !participantId || !message) {
    return res.status(400).json({ 
      error: 'Missing required fields: sessionId, participantId, and message are required' 
    });
  }

  // Check session exists and is active
  const session = db.getSession(sessionId);
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  if (session.status === 'ended') {
    return res.status(400).json({ error: 'Session has ended' });
  }

  if (session.status === 'indexing') {
    return res.status(400).json({ 
      error: 'Session is still being indexed. Please wait a moment and try again.' 
    });
  }

  if (session.status === 'failed') {
    return res.status(400).json({ 
      error: 'Session indexing failed. Please contact your teacher.' 
    });
  }

  // Check participant exists
  const participant = db.getParticipant(participantId);
  if (!participant) {
    return res.status(404).json({ error: 'Participant not found' });
  }

  if (participant.session_id !== sessionId) {
    return res.status(400).json({ error: 'Participant does not belong to this session' });
  }

  try {
    // Save the student message
    const studentMessageId = uuidv4();
    const studentMessage = db.createMessage(
      studentMessageId,
      sessionId,
      participantId,
      'user',
      message.trim()
    );

    // Broadcast to teachers
    broadcastStudentMessage(sessionId, studentMessage, participant.display_name);

    console.log(`Student "${participant.display_name}" asked: "${message.substring(0, 50)}..."`);

    // Check for small document mode
    const totalContentSize = db.getSessionTotalContentSize(sessionId);
    const useSmallDocMode = totalContentSize > 0 && totalContentSize < SMALL_DOCUMENT_THRESHOLD;

    let context: Array<{ id: string; fileName: string; chunkIndex: number; text: string }>;
    let isSupplemented = false;

    if (useSmallDocMode) {
      // SMALL DOCUMENT MODE: Send the full document(s) to GPT
      console.log(`📄 Small document mode (${totalContentSize} chars) - sending full document to GPT`);
      
      const allContent = db.getAllParentChunksText(sessionId);
      context = allContent.map((chunk, index) => ({
        id: `full-doc-${index}`,
        fileName: chunk.fileName,
        chunkIndex: 0,
        text: chunk.text,
      }));
      
      // In small doc mode, we're not supplemented - we have the full context
      isSupplemented = false;
    } else {
      // NORMAL MODE: Use RAG retrieval
      console.log(`📚 RAG mode (${totalContentSize} chars) - using chunk retrieval`);
      
      // Retrieve relevant chunks
      const retrievedChunks = await retrieveChunks(sessionId, message, TOP_K_CHUNKS);
      
      // Filter by relevance
      const relevantChunks = filterByRelevance(retrievedChunks, MIN_SIMILARITY);

      // Calculate if this response will be supplemented (using general LLM knowledge)
      const maxSimilarity = relevantChunks.length > 0 
        ? Math.max(...relevantChunks.map(c => c.similarity)) 
        : 0;
      isSupplemented = relevantChunks.length === 0 || maxSimilarity < SUPPLEMENTED_THRESHOLD;

      if (isSupplemented) {
        console.log(`Response will be supplemented (chunks: ${relevantChunks.length}, maxSimilarity: ${maxSimilarity.toFixed(3)})`);
      }

      // Convert to context format for OpenAI (may be empty if no relevant chunks)
      context = relevantChunks.map(chunk => ({
        id: chunk.id,
        fileName: chunk.fileName,
        chunkIndex: chunk.chunkIndex,
        text: chunk.text,
      }));
    }

    // Generate response (LLM will supplement if context is weak or empty)
    const response = await generateChatResponse(message, context);

    // Save assistant message with citations and supplemented flag in metadata
    const assistantMessageId = uuidv4();
    const assistantMessage = db.createMessage(
      assistantMessageId,
      sessionId,
      participantId,
      'assistant',
      response.answer,
      { 
        citations: response.citations,
        supplemented: isSupplemented 
      }
    );

    // Broadcast to teachers
    broadcastAssistantMessage(sessionId, assistantMessage);

    console.log(`Assistant responded to "${participant.display_name}"${isSupplemented ? ' (supplemented)' : ''}`);

    return res.json({
      answer: response.answer,
      citations: response.citations,
      supplemented: isSupplemented,
    });

  } catch (error) {
    console.error('Error processing chat message:', error);
    return res.status(500).json({ 
      error: 'Failed to process your question. Please try again.' 
    });
  }
});

// Get chat history for a participant (student can see their own messages)
router.get('/api/chat/:sessionId/:participantId', (req: Request, res: Response) => {
  const { sessionId, participantId } = req.params;

  const session = db.getSession(sessionId);
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  const participant = db.getParticipant(participantId);
  if (!participant || participant.session_id !== sessionId) {
    return res.status(404).json({ error: 'Participant not found' });
  }

  const messages = db.getSessionMessages(sessionId, participantId);

  // Parse metadata for each message
  const formattedMessages = messages.map(msg => ({
    id: msg.id,
    role: msg.role,
    content: msg.content,
    createdAt: msg.created_at,
    metadata: msg.metadata_json ? JSON.parse(msg.metadata_json) : null,
  }));

  return res.json(formattedMessages);
});

export default router;


