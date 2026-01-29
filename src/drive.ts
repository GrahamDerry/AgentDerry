import { google } from 'googleapis';
import { OAuth2Client } from 'google-auth-library';
import fs from 'fs';
import path from 'path';

// Path to store tokens
const TOKEN_PATH = path.join(process.cwd(), 'data', 'google_tokens.json');

// Scopes needed for Drive access
const SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
];

// Singleton OAuth client
let oauth2Client: OAuth2Client | null = null;

/**
 * File metadata from Google Drive
 */
export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
}

/**
 * File content result
 */
export interface FileContent {
  file: DriveFile;
  text: string;
  truncated?: boolean;
  truncationNote?: string;
}

// Supported file extensions
const TXT_EXTENSIONS = ['.txt'];
const RTF_EXTENSIONS = ['.rtf'];
const CSV_EXTENSIONS = ['.csv'];

/**
 * Initialize the OAuth2 client
 */
export function getOAuth2Client(): OAuth2Client {
  if (oauth2Client) return oauth2Client;

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI;

  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error('Google OAuth credentials not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI');
  }

  oauth2Client = new google.auth.OAuth2(clientId, clientSecret, redirectUri);

  // Try to load existing tokens
  if (fs.existsSync(TOKEN_PATH)) {
    try {
      const tokens = JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf-8'));
      oauth2Client.setCredentials(tokens);
      console.log('Loaded existing Google OAuth tokens');
    } catch (error) {
      console.error('Error loading Google tokens:', error);
    }
  }

  return oauth2Client;
}

/**
 * Get the OAuth authorization URL
 */
export function getAuthUrl(): string {
  const client = getOAuth2Client();
  return client.generateAuthUrl({
    access_type: 'offline',
    scope: SCOPES,
    prompt: 'consent',
  });
}

/**
 * Exchange authorization code for tokens
 */
export async function handleOAuthCallback(code: string): Promise<void> {
  const client = getOAuth2Client();
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);
  
  // Save tokens to disk
  const dataDir = path.dirname(TOKEN_PATH);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  fs.writeFileSync(TOKEN_PATH, JSON.stringify(tokens, null, 2));
  console.log('Google OAuth tokens saved');
}

/**
 * Check if we have valid Google Drive credentials
 */
export function hasValidCredentials(): boolean {
  try {
    const client = getOAuth2Client();
    const credentials = client.credentials;
    return !!(credentials && (credentials.access_token || credentials.refresh_token));
  } catch {
    return false;
  }
}

/**
 * Revoke Google credentials and delete token file
 */
export async function revokeCredentials(): Promise<void> {
  try {
    const client = getOAuth2Client();
    if (client.credentials.access_token) {
      await client.revokeCredentials();
    }
  } catch (error) {
    console.error('Error revoking credentials:', error);
  }
  
  // Delete token file
  if (fs.existsSync(TOKEN_PATH)) {
    fs.unlinkSync(TOKEN_PATH);
  }
  
  // Reset the client
  oauth2Client = null;
}

/**
 * List files in a Google Drive folder
 */
export async function listFolderFiles(folderId: string): Promise<DriveFile[]> {
  const client = getOAuth2Client();
  const drive = google.drive({ version: 'v3', auth: client });

  const files: DriveFile[] = [];
  let pageToken: string | undefined;

  do {
    const response = await drive.files.list({
      q: `'${folderId}' in parents and trashed=false`,
      fields: 'nextPageToken, files(id, name, mimeType, modifiedTime, size)',
      pageToken,
      pageSize: 100,
    });

    if (response.data.files) {
      for (const file of response.data.files) {
        if (file.id && file.name && file.mimeType) {
          files.push({
            id: file.id,
            name: file.name,
            mimeType: file.mimeType,
            modifiedTime: file.modifiedTime || undefined,
            size: file.size || undefined,
          });
        }
      }
    }

    pageToken = response.data.nextPageToken || undefined;
  } while (pageToken);

  return files;
}

/**
 * Check if a file is supported for indexing
 * Only supports: .txt, .rtf, .csv
 */
export function isSupportedFile(file: DriveFile): boolean {
  const lowerName = file.name.toLowerCase();
  
  // Check file extensions
  if (TXT_EXTENSIONS.some(ext => lowerName.endsWith(ext))) return true;
  if (RTF_EXTENSIONS.some(ext => lowerName.endsWith(ext))) return true;
  if (CSV_EXTENSIONS.some(ext => lowerName.endsWith(ext))) return true;
  
  // Also accept by MIME type
  if (file.mimeType === 'text/plain') return true;
  if (file.mimeType === 'text/csv') return true;
  if (file.mimeType === 'application/rtf' || file.mimeType === 'text/rtf') return true;

  return false;
}

/**
 * Get the reason why a file is skipped
 */
export function getSkipReason(file: DriveFile): string {
  const mimeType = file.mimeType;
  const lowerName = file.name.toLowerCase();
  
  if (mimeType === 'application/pdf' || lowerName.endsWith('.pdf')) {
    return 'PDF files are not supported';
  }
  if (mimeType.startsWith('image/')) {
    return 'Image files are not supported';
  }
  if (mimeType.startsWith('video/')) {
    return 'Video files are not supported';
  }
  if (mimeType.startsWith('audio/')) {
    return 'Audio files are not supported';
  }
  if (mimeType === 'application/vnd.google-apps.folder') {
    return 'Nested folders are not supported';
  }
  if (mimeType === 'application/vnd.google-apps.document') {
    return 'Google Docs are not supported - export as .txt or .rtf';
  }
  if (mimeType === 'application/vnd.google-apps.spreadsheet') {
    return 'Google Sheets are not supported - export as .csv';
  }
  if (lowerName.endsWith('.docx') || lowerName.endsWith('.doc')) {
    return 'Word documents are not supported - export as .txt or .rtf';
  }
  if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
    return 'Excel files are not supported - export as .csv';
  }
  
  return `Unsupported file type (only .txt, .rtf, .csv are supported)`;
}

/**
 * Download a file's content
 */
export async function getFileContent(
  file: DriveFile,
  maxChars: number = 250000,
  maxRows: number = 500
): Promise<FileContent> {
  const client = getOAuth2Client();
  const drive = google.drive({ version: 'v3', auth: client });
  
  let text: string;
  let truncated = false;
  let truncationNote: string | undefined;

  const lowerName = file.name.toLowerCase();
  const isRtf = RTF_EXTENSIONS.some(ext => lowerName.endsWith(ext)) || 
                file.mimeType === 'application/rtf' || 
                file.mimeType === 'text/rtf';
  const isCsv = CSV_EXTENSIONS.some(ext => lowerName.endsWith(ext)) || 
                file.mimeType === 'text/csv';

  // Download file content
  const response = await drive.files.get({
    fileId: file.id,
    alt: 'media',
  }, {
    responseType: 'text',
  });
  
  const rawContent = response.data as string;

  // Process based on file type
  if (isRtf) {
    text = parseRtfToText(rawContent, file.name);
  } else if (isCsv) {
    text = processCsvText(rawContent, file.name, maxRows);
    if (text.includes('[TRUNCATED]')) {
      truncated = true;
      truncationNote = `CSV truncated to ${maxRows} rows`;
    }
  } else {
    // Plain text
    text = `File: ${file.name}\n\n${rawContent}`;
  }

  // Apply character limit
  if (text.length > maxChars) {
    text = text.substring(0, maxChars);
    truncated = true;
    truncationNote = `File truncated to ${maxChars} characters`;
  }

  return {
    file,
    text,
    truncated,
    truncationNote,
  };
}

/**
 * Process CSV text with row limits
 */
function processCsvText(csvText: string, fileName: string, maxRows: number): string {
  const lines = csvText.split('\n');
  let result = `File: ${fileName}\n\n`;
  
  if (lines.length > maxRows) {
    result += lines.slice(0, maxRows).join('\n');
    result += `\n\n[TRUNCATED: Showing first ${maxRows} of ${lines.length} rows]`;
  } else {
    result += csvText;
  }
  
  return result;
}

/**
 * Parse RTF file to plain text
 */
function parseRtfToText(rtfContent: string, fileName: string): string {
  try {
    let output = '';
    let groupDepth = 0;
    let skipGroup = 0;
    let i = 0;
    
    // Groups to skip (metadata, fonts, colors, etc.)
    const skipDestinations = [
      'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object',
      'header', 'footer', 'headerl', 'headerr', 'headerf', 'footerl',
      'footerr', 'footerf', 'footnote', 'annotation', 'atnid', 'field',
      'fldinst', 'datafield', 'xe', 'tc', 'rxe'
    ];
    
    while (i < rtfContent.length) {
      const char = rtfContent[i];
      
      if (char === '{') {
        groupDepth++;
        i++;
        
        if (rtfContent[i] === '\\' && rtfContent[i + 1] === '*') {
          skipGroup = groupDepth;
          i += 2;
        } else if (rtfContent[i] === '\\') {
          let j = i + 1;
          let word = '';
          while (j < rtfContent.length && /[a-z]/i.test(rtfContent[j])) {
            word += rtfContent[j];
            j++;
          }
          if (skipDestinations.includes(word.toLowerCase())) {
            skipGroup = groupDepth;
          }
        }
        continue;
      }
      
      if (char === '}') {
        if (groupDepth === skipGroup) {
          skipGroup = 0;
        }
        groupDepth--;
        i++;
        continue;
      }
      
      if (skipGroup > 0) {
        i++;
        continue;
      }
      
      if (char === '\\') {
        i++;
        if (i >= rtfContent.length) break;
        
        const nextChar = rtfContent[i];
        
        if (nextChar === '\\' || nextChar === '{' || nextChar === '}') {
          output += nextChar;
          i++;
          continue;
        }
        
        if (nextChar === "'") {
          i++;
          const hex = rtfContent.substring(i, i + 2);
          const charCode = parseInt(hex, 16);
          if (!isNaN(charCode)) {
            output += String.fromCharCode(charCode);
          }
          i += 2;
          continue;
        }
        
        if (nextChar === 'u') {
          i++;
          let numStr = '';
          while (i < rtfContent.length && /[-0-9]/.test(rtfContent[i])) {
            numStr += rtfContent[i];
            i++;
          }
          const num = parseInt(numStr, 10);
          if (!isNaN(num)) {
            const codePoint = num < 0 ? num + 65536 : num;
            output += String.fromCodePoint(codePoint);
          }
          if (rtfContent[i] === '?') i++;
          continue;
        }
        
        let controlWord = '';
        while (i < rtfContent.length && /[a-z]/i.test(rtfContent[i])) {
          controlWord += rtfContent[i];
          i++;
        }
        
        while (i < rtfContent.length && /[-0-9]/.test(rtfContent[i])) {
          i++;
        }
        
        if (rtfContent[i] === ' ') {
          i++;
        }
        
        const word = controlWord.toLowerCase();
        if (word === 'par' || word === 'line') {
          output += '\n';
        } else if (word === 'tab') {
          output += '\t';
        } else if (word === 'emdash') {
          output += '\u2014';
        } else if (word === 'endash') {
          output += '\u2013';
        } else if (word === 'bullet') {
          output += '\u2022';
        } else if (word === 'lquote') {
          output += '\u2018';
        } else if (word === 'rquote') {
          output += '\u2019';
        } else if (word === 'ldblquote') {
          output += '\u201C';
        } else if (word === 'rdblquote') {
          output += '\u201D';
        }
        
        continue;
      }
      
      if (char === '\r' || char === '\n') {
        i++;
        continue;
      }
      
      output += char;
      i++;
    }
    
    const result = output
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    
    return `File: ${fileName}\n\n${result}`;
  } catch (error) {
    console.error(`Error parsing RTF file ${fileName}:`, error);
    const fallback = rtfContent
      .replace(/\{\\rtf1[\s\S]*?\\viewkind/g, '')
      .replace(/\\[a-z]+\d*\s?/gi, '')
      .replace(/[{}]/g, '')
      .trim();
    return `File: ${fileName}\n\n${fallback}`;
  }
}
