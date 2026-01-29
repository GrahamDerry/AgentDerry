import { v4 as uuidv4 } from 'uuid';
import * as db from './db.js';
import * as drive from './drive.js';
import * as openai from './openai.js';

// Chunking configuration - Parent-Child hierarchy
const PARENT_CHUNK_SIZE = 1500; // Parent chunks for context (larger)
const PARENT_OVERLAP = 200; // Overlap between parent chunks
const CHILD_CHUNK_SIZE = 400; // Child chunks for precise retrieval (smaller)
const CHILD_OVERLAP = 50; // Small overlap between child chunks

// Cost control limits
const MAX_FILE_CHARS = 250000; // Max characters per file before truncation
const MAX_SPREADSHEET_ROWS = 500; // Max rows per spreadsheet/CSV

/**
 * Event types for indexing progress
 */
export type IndexingEventType = 
  | 'file_started'
  | 'file_completed'
  | 'file_failed'
  | 'file_skipped'
  | 'embedding_progress'
  | 'indexing_completed'
  | 'indexing_failed';

export interface IndexingEvent {
  type: IndexingEventType;
  sessionId: string;
  fileName?: string;
  fileId?: string;
  message?: string;
  progress?: {
    current: number;
    total: number;
  };
}

/**
 * Callback for indexing progress events
 */
export type IndexingCallback = (event: IndexingEvent) => void;

/**
 * Start indexing a folder for a session
 * This runs asynchronously and updates the session status
 */
export async function indexFolder(
  sessionId: string,
  folderId: string,
  onEvent?: IndexingCallback
): Promise<void> {
  console.log(`Starting indexing for session ${sessionId}, folder ${folderId}`);
  
  try {
    // List files in the folder
    const files = await drive.listFolderFiles(folderId);
    console.log(`Found ${files.length} files in folder`);

    let indexedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    // Process each file
    for (const file of files) {
      // Create file record
      const fileRecordId = uuidv4();
      db.createFileRecord(
        fileRecordId,
        sessionId,
        file.id,
        file.name,
        file.mimeType,
        file.modifiedTime,
        file.size ? parseInt(file.size) : undefined
      );

      // Check if file type is supported
      if (!drive.isSupportedFile(file)) {
        const skipReason = drive.getSkipReason(file);
        console.log(`Skipping file "${file.name}": ${skipReason}`);
        db.updateFileStatus(fileRecordId, 'skipped', skipReason);
        skippedCount++;
        
        onEvent?.({
          type: 'file_skipped',
          sessionId,
          fileName: file.name,
          fileId: file.id,
          message: skipReason,
        });
        continue;
      }

      onEvent?.({
        type: 'file_started',
        sessionId,
        fileName: file.name,
        fileId: file.id,
      });

      try {
        // Get file content
        console.log(`Processing file: ${file.name} (${file.mimeType})`);
        const content = await drive.getFileContent(file, MAX_FILE_CHARS, MAX_SPREADSHEET_ROWS);
        
        if (content.truncated && content.truncationNote) {
          console.log(`  Note: ${content.truncationNote}`);
        }

        // Create parent chunks (larger, for context)
        const parentChunks = chunkTextWithConfig(content.text, PARENT_CHUNK_SIZE, PARENT_OVERLAP);
        console.log(`  Created ${parentChunks.length} parent chunks`);

        // Create parent and child chunk records
        const childChunkRecords: { id: string; text: string }[] = [];
        let totalChildChunks = 0;

        for (let parentIndex = 0; parentIndex < parentChunks.length; parentIndex++) {
          const parentText = parentChunks[parentIndex];
          const parentId = uuidv4();
          
          // Store parent chunk (no embedding - just for context)
          db.createChunk(parentId, sessionId, file.id, file.name, parentIndex, parentText);

          // Create child chunks from this parent (smaller, for precise retrieval)
          const childChunks = chunkTextWithConfig(parentText, CHILD_CHUNK_SIZE, CHILD_OVERLAP);
          
          for (let childIndex = 0; childIndex < childChunks.length; childIndex++) {
            const childId = uuidv4();
            const globalChildIndex = totalChildChunks + childIndex;
            
            // Store child chunk linked to parent
            db.createChunk(childId, sessionId, file.id, file.name, globalChildIndex, childChunks[childIndex], parentId);
            childChunkRecords.push({ id: childId, text: childChunks[childIndex] });
          }
          
          totalChildChunks += childChunks.length;
        }

        console.log(`  Created ${totalChildChunks} child chunks for retrieval`);

        // Generate embeddings only for child chunks (these are what we search)
        if (childChunkRecords.length > 0) {
          console.log(`  Generating embeddings for ${childChunkRecords.length} child chunks...`);
          
          const embeddings = await openai.generateEmbeddings(
            childChunkRecords.map(c => c.text)
          );

          // Store embeddings on child chunks
          for (let i = 0; i < childChunkRecords.length; i++) {
            db.updateChunkEmbedding(childChunkRecords[i].id, embeddings[i]);
          }
          
          console.log(`  Embeddings stored`);
        }

        db.updateFileStatus(fileRecordId, 'indexed');
        indexedCount++;

        onEvent?.({
          type: 'file_completed',
          sessionId,
          fileName: file.name,
          fileId: file.id,
          message: `Created ${parentChunks.length} parents, ${totalChildChunks} children`,
        });

      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        console.error(`  Error processing file "${file.name}": ${errorMessage}`);
        db.updateFileStatus(fileRecordId, 'failed', errorMessage);
        failedCount++;

        onEvent?.({
          type: 'file_failed',
          sessionId,
          fileName: file.name,
          fileId: file.id,
          message: errorMessage,
        });
        
        // Continue with other files even if one fails
        continue;
      }
    }

    // Update session status
    const totalChunks = db.getSessionStats(sessionId).chunkCount;
    console.log(`Indexing complete: ${indexedCount} indexed, ${skippedCount} skipped, ${failedCount} failed, ${totalChunks} total chunks`);
    
    if (indexedCount === 0 && failedCount === files.length) {
      db.updateSessionStatus(sessionId, 'failed', 'All files failed to process');
      onEvent?.({
        type: 'indexing_failed',
        sessionId,
        message: 'All files failed to process',
      });
    } else {
      db.updateSessionStatus(sessionId, 'ready');
      onEvent?.({
        type: 'indexing_completed',
        sessionId,
        message: `Indexed ${indexedCount} files with ${totalChunks} chunks`,
      });
    }

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error(`Indexing failed for session ${sessionId}: ${errorMessage}`);
    db.updateSessionStatus(sessionId, 'failed', errorMessage);
    
    onEvent?.({
      type: 'indexing_failed',
      sessionId,
      message: errorMessage,
    });
  }
}

/**
 * Split text into chunks with configurable size and overlap
 */
export function chunkTextWithConfig(
  text: string,
  chunkSize: number,
  chunkOverlap: number
): string[] {
  if (!text || text.trim().length === 0) {
    return [];
  }

  const chunks: string[] = [];
  
  // First, split by paragraphs (double newlines)
  const paragraphs = text.split(/\n\s*\n/).filter(p => p.trim().length > 0);
  
  let currentChunk = '';
  
  for (const paragraph of paragraphs) {
    const trimmedParagraph = paragraph.trim();
    
    // If adding this paragraph would exceed chunk size
    if (currentChunk.length + trimmedParagraph.length + 2 > chunkSize) {
      // If current chunk has content, save it
      if (currentChunk.length > 0) {
        chunks.push(currentChunk.trim());
        
        // Start new chunk with overlap from the end of the previous chunk
        const overlap = getOverlapText(currentChunk, chunkOverlap);
        currentChunk = overlap ? overlap + '\n\n' + trimmedParagraph : trimmedParagraph;
      } else {
        // Paragraph is too long, need to split it
        const subChunks = splitLongTextWithConfig(trimmedParagraph, chunkSize, chunkOverlap);
        for (let i = 0; i < subChunks.length - 1; i++) {
          chunks.push(subChunks[i].trim());
        }
        currentChunk = subChunks[subChunks.length - 1];
      }
    } else {
      // Add paragraph to current chunk
      if (currentChunk.length > 0) {
        currentChunk += '\n\n' + trimmedParagraph;
      } else {
        currentChunk = trimmedParagraph;
      }
    }
  }
  
  // Add the last chunk if it has content
  if (currentChunk.trim().length > 0) {
    chunks.push(currentChunk.trim());
  }
  
  return chunks;
}

/**
 * Legacy function for backwards compatibility - uses parent chunk settings
 */
export function chunkText(text: string): string[] {
  return chunkTextWithConfig(text, PARENT_CHUNK_SIZE, PARENT_OVERLAP);
}

/**
 * Get overlap text from the end of a chunk
 */
function getOverlapText(text: string, overlapSize: number): string {
  if (text.length <= overlapSize) {
    return text;
  }
  
  // Try to break at a word boundary
  const endPortion = text.slice(-overlapSize - 50);
  const spaceIndex = endPortion.indexOf(' ');
  
  if (spaceIndex !== -1 && spaceIndex < 50) {
    return endPortion.slice(spaceIndex + 1);
  }
  
  return text.slice(-overlapSize);
}

/**
 * Split a long text that doesn't have paragraph breaks (configurable)
 */
function splitLongTextWithConfig(
  text: string,
  chunkSize: number,
  chunkOverlap: number
): string[] {
  const chunks: string[] = [];
  let start = 0;
  
  while (start < text.length) {
    let end = start + chunkSize;
    
    if (end >= text.length) {
      chunks.push(text.slice(start));
      break;
    }
    
    // Try to break at a sentence boundary
    const searchStart = Math.max(0, start + chunkSize - 100);
    const searchEnd = Math.min(text.length, start + chunkSize + 100);
    const searchRegion = text.slice(searchStart, searchEnd);
    const sentenceEnd = searchRegion.search(/[.!?]\s/);
    
    if (sentenceEnd !== -1) {
      end = searchStart + sentenceEnd + 2;
    } else {
      // Try to break at a word boundary
      const spaceIndex = text.lastIndexOf(' ', end);
      if (spaceIndex > start + chunkSize / 2) {
        end = spaceIndex;
      }
    }
    
    chunks.push(text.slice(start, end));
    
    // Start next chunk with overlap
    start = end - chunkOverlap;
    if (start < 0) start = 0;
  }
  
  return chunks;
}

/**
 * Legacy function - split long text with parent chunk settings
 */
function splitLongText(text: string): string[] {
  return splitLongTextWithConfig(text, PARENT_CHUNK_SIZE, PARENT_OVERLAP);
}


