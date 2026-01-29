import * as db from './db.js';
import * as openai from './openai.js';

/**
 * Retrieved chunk with similarity score
 */
export interface RetrievedChunk {
  id: string;
  fileName: string;
  chunkIndex: number;
  text: string;
  similarity: number;
  parentId?: string | null;
}

/**
 * Parent chunk with aggregated similarity from its children
 */
export interface RetrievedParentChunk {
  id: string;
  fileName: string;
  chunkIndex: number;
  text: string;
  maxChildSimilarity: number;  // Best match among children
  matchedChildCount: number;   // How many children matched
}

/**
 * Compute cosine similarity between two vectors
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) {
    throw new Error('Vectors must have the same length');
  }
  
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  
  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  
  const denominator = Math.sqrt(normA) * Math.sqrt(normB);
  if (denominator === 0) return 0;
  
  return dotProduct / denominator;
}

/**
 * Retrieve the most relevant chunks for a query
 * Uses parent-child retrieval: searches fine-grained child chunks,
 * but returns their parent chunks for better context
 */
export async function retrieveChunks(
  sessionId: string,
  query: string,
  topK: number = 6
): Promise<RetrievedChunk[]> {
  // Generate embedding for the query
  const queryEmbedding = await openai.generateEmbedding(query);
  
  // Get child chunks with embeddings (these are what we search)
  let chunks = db.getSessionChildChunksWithEmbeddings(sessionId);
  
  // Fallback to all chunks if no child chunks found (for backward compatibility)
  if (chunks.length === 0) {
    chunks = db.getSessionChunksWithEmbeddings(sessionId);
  }
  
  if (chunks.length === 0) {
    console.log(`No chunks found for session ${sessionId}`);
    return [];
  }
  
  // Calculate similarity scores for child chunks
  const scoredChildren: RetrievedChunk[] = [];
  
  for (const chunk of chunks) {
    if (!chunk.embedding_json) continue;
    
    try {
      const embedding = JSON.parse(chunk.embedding_json) as number[];
      const similarity = cosineSimilarity(queryEmbedding, embedding);
      
      scoredChildren.push({
        id: chunk.id,
        fileName: chunk.file_name,
        chunkIndex: chunk.chunk_index,
        text: chunk.text,
        similarity,
        parentId: chunk.parent_id,
      });
    } catch (error) {
      console.error(`Error parsing embedding for chunk ${chunk.id}:`, error);
    }
  }
  
  // Sort by similarity (descending) and take top K children
  scoredChildren.sort((a, b) => b.similarity - a.similarity);
  const topChildren = scoredChildren.slice(0, topK * 2); // Get more children to ensure good parent coverage
  
  console.log(`Retrieved ${topChildren.length} child chunks for query: "${query.substring(0, 50)}..."`);
  if (topChildren.length > 0) {
    console.log(`  Top similarity scores: ${topChildren.map(c => c.similarity.toFixed(3)).join(', ')}`);
  }
  
  // If we have parent-child structure, expand to parents
  const parentIds = [...new Set(topChildren.filter(c => c.parentId).map(c => c.parentId!))];
  
  if (parentIds.length > 0) {
    // Aggregate child scores by parent
    const parentScores = new Map<string, { maxSim: number; count: number }>();
    for (const child of topChildren) {
      if (!child.parentId) continue;
      const existing = parentScores.get(child.parentId);
      if (existing) {
        existing.maxSim = Math.max(existing.maxSim, child.similarity);
        existing.count++;
      } else {
        parentScores.set(child.parentId, { maxSim: child.similarity, count: 1 });
      }
    }
    
    // Fetch parent chunks and sort by aggregated score
    const parents = db.getParentChunksByIds(parentIds);
    const scoredParents = parents.map(parent => {
      const scores = parentScores.get(parent.id) || { maxSim: 0, count: 0 };
      return {
        id: parent.id,
        fileName: parent.file_name,
        chunkIndex: parent.chunk_index,
        text: parent.text,
        similarity: scores.maxSim,
        parentId: null,
      } as RetrievedChunk;
    });
    
    // Sort parents by their best child's similarity
    scoredParents.sort((a, b) => b.similarity - a.similarity);
    const topParents = scoredParents.slice(0, topK);
    
    console.log(`  Expanded to ${topParents.length} parent chunks for context`);
    
    return topParents;
  }
  
  // Fallback: return child chunks directly if no parent structure
  return topChildren.slice(0, topK);
}

/**
 * Simple relevance threshold for filtering chunks
 */
export function filterByRelevance(
  chunks: RetrievedChunk[],
  minSimilarity: number = 0.3
): RetrievedChunk[] {
  return chunks.filter(chunk => chunk.similarity >= minSimilarity);
}


