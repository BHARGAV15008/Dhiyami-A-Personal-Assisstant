import { evaluateSafeMath } from './rules';

// ---------------------------------------------------------------------------
// 1. Knowledge Base (RAG) Chunker & BM25-inspired Keyword Search (from AURA)
// ---------------------------------------------------------------------------

export interface KbChunkLite {
  id: string;
  docId: string;
  filename: string;
  text: string;
  terms: string[];
}

export interface KbSearchResult {
  chunkId: string;
  docId: string;
  filename: string;
  excerpt: string;
  score: number;
  matchedTerms: string[];
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'are', 'was',
  'were', 'not', 'but', 'you', 'your', 'into', 'can', 'will', 'all', 'our',
  'has', 'had', 'been', 'they', 'their', 'what', 'when', 'where', 'how', 'why',
  'about', 'also', 'just', 'than', 'then', 'them', 'some', 'more', 'very',
]);

export function tokenizeText(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

export function chunkDocumentText(
  docId: string,
  filename: string,
  content: string,
  maxChars = 650,
  overlapChars = 90
): KbChunkLite[] {
  const normalized = (content || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const chunks: KbChunkLite[] = [];
  let cursor = 0;
  let index = 0;

  while (cursor < normalized.length && index < 60) {
    let end = Math.min(normalized.length, cursor + maxChars);
    if (end < normalized.length) {
      // Snap back to paragraph or sentence boundary when practical
      const breakIdx = Math.max(
        normalized.lastIndexOf('\n\n', end),
        normalized.lastIndexOf('. ', end),
        normalized.lastIndexOf('\n', end)
      );
      if (breakIdx > cursor + Math.floor(maxChars * 0.45)) {
        end = breakIdx + 1;
      }
    }
    const text = normalized.slice(cursor, end).trim();
    if (text.length > 0) {
      chunks.push({
        id: `${docId}#c${index}`,
        docId,
        filename,
        text,
        terms: Array.from(new Set(tokenizeText(text))).slice(0, 120),
      });
      index += 1;
    }
    if (end >= normalized.length) break;
    cursor = Math.max(end - overlapChars, cursor + 1);
  }

  return chunks;
}

export function searchKbChunks(
  query: string,
  chunks: KbChunkLite[],
  topK = 5
): KbSearchResult[] {
  const qTerms = Array.from(new Set(tokenizeText(query)));
  if (qTerms.length === 0 || chunks.length === 0) return [];

  const qLower = query.trim().toLowerCase();
  const scored: KbSearchResult[] = [];

  for (const chunk of chunks) {
    const textLower = chunk.text.toLowerCase();
    const matchedTerms: string[] = [];
    let score = 0;

    for (const term of qTerms) {
      if (textLower.includes(term)) {
        matchedTerms.push(term);
        // Count occurrences with diminishing returns (BM25-style TF saturation)
        const hits = textLower.split(term).length - 1;
        score += 1 + Math.min(3, Math.log1p(hits));
      }
    }

    if (chunk.filename.toLowerCase().includes(qLower) && qLower.length >= 3) {
      score += 2.2;
    } else if (qLower.length >= 5 && textLower.includes(qLower)) {
      score += 2.5;
    }

    if (score > 0) {
      const normalizedScore = Math.min(1, Number((score / (qTerms.length * 2.4 + 2)).toFixed(3)));
      scored.push({
        chunkId: chunk.id,
        docId: chunk.docId,
        filename: chunk.filename,
        excerpt: chunk.text.length > 280 ? `${chunk.text.slice(0, 277)}…` : chunk.text,
        score: normalizedScore,
        matchedTerms,
      });
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, topK);
}

// ---------------------------------------------------------------------------
// 2. Long-Term Memory Safety Blocklist & Auto-Extractor (from AURA)
// ---------------------------------------------------------------------------

const MEMORY_BLOCKLIST_PATTERNS: RegExp[] = [
  /\b(password|passwd|api[_-]?key|secret[_-]?key|bearer\s+[a-z0-9._-]+|sk-[a-z0-9]{10,}|token\s*[:=])/i,
  /\b(credit\s*card|cvv|cvc|iban|routing\s*number|upi\s*pin|card\s*number|\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4})\b/i,
  /\b(diagnosis|diagnosed\s+with|prescription|medical\s+record|hiv|diabetes|cancer|blood\s*pressure\s*reading)\b/i,
];

export function isBlockedMemoryContent(text: string): boolean {
  return MEMORY_BLOCKLIST_PATTERNS.some((re) => re.test(text || ''));
}

export interface MemoryProposalLite {
  category: 'preference' | 'fact' | 'goal' | 'routine' | 'person';
  content: string;
  confidence: number;
}

export function proposeMemoriesFromTurn(userMessage: string): MemoryProposalLite[] {
  const trimmed = (userMessage || '').trim();
  if (trimmed.length < 12) return [];
  const proposals: MemoryProposalLite[] = [];

  const rememberMatch = trimmed.match(/(?:remember(?:\s+that)?|note\s+that|don't\s+forget(?:\s+that)?)\s+(.+)/i);
  if (rememberMatch?.[1]) {
    const fact = rememberMatch[1].replace(/[.!?]+$/, '').trim();
    if (fact.length >= 4 && !isBlockedMemoryContent(fact)) {
      const category: MemoryProposalLite['category'] = /\b(prefer|like|love|hate|favourite|favorite)\b/i.test(fact)
        ? 'preference'
        : /\b(goal|want\s+to|plan\s+to|aim|target)\b/i.test(fact)
        ? 'goal'
        : /\b(every\s+day|morning|evening|routine|always)\b/i.test(fact)
        ? 'routine'
        : 'fact';
      proposals.push({ category, content: fact, confidence: 0.94 });
    }
  }

  const prefMatch = trimmed.match(/\b(i\s+(?:prefer|always\s+use|dislike)\s+[^.!?]{4,90})/i);
  if (prefMatch?.[1] && proposals.length === 0 && !isBlockedMemoryContent(prefMatch[1])) {
    proposals.push({
      category: 'preference',
      content: prefMatch[1].trim(),
      confidence: 0.85,
    });
  }

  const nameMatch = trimmed.match(/\b(?:my\s+name\s+is|call\s+me)\s+([A-Za-z][A-Za-z\s]{1,40})/i);
  if (nameMatch?.[1] && !isBlockedMemoryContent(nameMatch[1])) {
    proposals.push({
      category: 'person',
      content: `User prefers to be called ${nameMatch[1].trim()}`,
      confidence: 0.92,
    });
  }

  return proposals;
}

// ---------------------------------------------------------------------------
// 3. File Magic Signatures, Shannon Entropy & Dimensions (from AURA)
// ---------------------------------------------------------------------------

export function detectMagicSignature(buf: Uint8Array, filename = ''): string {
  const matchBytes = (arr: number[], offset = 0) =>
    buf.length >= offset + arr.length && arr.every((b, i) => buf[offset + i] === b);
  const ascii = (start: number, end: number) =>
    Array.from(buf.slice(start, Math.min(buf.length, end)))
      .map((b) => String.fromCharCode(b))
      .join('');

  if (matchBytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'PNG image (89 50 4E 47)';
  if (matchBytes([0xff, 0xd8, 0xff])) return 'JPEG image (FF D8 FF)';
  if (buf.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'WebP image (RIFF/WEBP)';
  if (buf.length >= 5 && ascii(0, 5) === '%PDF-') return `PDF document (${ascii(0, 8).replace(/[^\x20-\x7e]/g, '')})`;
  if (matchBytes([0x7f, 0x45, 0x4c, 0x46])) return 'ELF executable (7F 45 4C 46)';
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05)) {
    const lower = filename.toLowerCase();
    return lower.endsWith('.docx') ? 'DOCX / OpenXML archive (PK)' : 'ZIP archive (50 4B)';
  }
  if (buf.length >= 16 && ascii(0, 15) === 'SQLite format 3') return 'SQLite 3 database';
  if (buf.length >= 4 && ascii(0, 4) === 'GIF8') return 'GIF image (GIF8)';

  const head = ascii(0, Math.min(256, buf.length)).trimStart();
  if (head.startsWith('<svg')) return 'SVG vector graphic';
  if (head.startsWith('{') || head.startsWith('[')) return 'JSON structured text';

  let printable = 0;
  const sampleLen = Math.min(buf.length, 512);
  for (let i = 0; i < sampleLen; i++) {
    const b = buf[i];
    if ((b >= 32 && b <= 126) || b === 9 || b === 10 || b === 13) printable += 1;
  }
  if (sampleLen > 0 && printable / sampleLen >= 0.85) return 'UTF-8 / ASCII plain text';
  return 'Binary artifact';
}

export function computeByteStats(buf: Uint8Array): { entropy: number; histogram: number[] } {
  if (buf.length === 0) return { entropy: 0, histogram: new Array(16).fill(0) };
  const counts = new Uint32Array(256);
  const bins = new Array<number>(16).fill(0);
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    counts[b] += 1;
    bins[b >> 4] += 1;
  }
  let entropy = 0;
  for (let i = 0; i < 256; i++) {
    if (counts[i] === 0) continue;
    const p = counts[i] / buf.length;
    entropy -= p * Math.log2(p);
  }
  const maxBin = Math.max(...bins, 1);
  return {
    entropy: Number(entropy.toFixed(4)),
    histogram: bins.map((v) => Number((v / maxBin).toFixed(4))),
  };
}

export function parseImageDimensions(buf: Uint8Array): { width: number; height: number } | null {
  const readU32BE = (o: number) =>
    ((buf[o] << 24) >>> 0) + (buf[o + 1] << 16) + (buf[o + 2] << 8) + buf[o + 3];
  const readU16BE = (o: number) => (buf[o] << 8) + buf[o + 1];

  // PNG IHDR
  if (buf.length >= 24 && buf[12] === 0x49 && buf[13] === 0x48 && buf[14] === 0x44 && buf[15] === 0x52) {
    return { width: readU32BE(16), height: readU32BE(20) };
  }
  // JPEG SOF0/SOF2
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) break;
      const marker = buf[i + 1];
      const len = readU16BE(i + 2);
      if (marker === 0xc0 || marker === 0xc2) {
        return { height: readU16BE(i + 5), width: readU16BE(i + 7) };
      }
      if (len < 2) break;
      i += 2 + len;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// 4. Instant Zero-LLM Commands (built into Dhiyami)
// ---------------------------------------------------------------------------

export interface InstantCommandResult {
  matched: boolean;
  command: string;
  reply: string;
  navigateTo?: string;
}

export function runInstantCommand(rawInput: string): InstantCommandResult {
  const clean = (rawInput || '').trim().replace(/^\/+/, '');
  const lower = clean.toLowerCase();

  if (!clean) return { matched: false, command: '', reply: '' };

  if (/^(time|current time|what time is it|time now)$/i.test(clean)) {
    const now = new Date();
    return {
      matched: true,
      command: 'time',
      reply: `Current time: ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`,
    };
  }

  if (/^(date|today|today's date|what date is it)$/i.test(clean)) {
    const now = new Date();
    return {
      matched: true,
      command: 'date',
      reply: `Today is ${now.toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}`,
    };
  }

  const calcMatch = clean.match(/^(?:calc|calculate|math|eval)\s+(.+)$/i);
  if (calcMatch?.[1]) {
    try {
      const value = evaluateSafeMath(calcMatch[1].trim());
      return {
        matched: true,
        command: 'calc',
        reply: `${calcMatch[1].trim()} = ${value}`,
      };
    } catch (err) {
      return {
        matched: true,
        command: 'calc',
        reply: err instanceof Error ? err.message : 'Invalid math expression.',
      };
    }
  }

  if (lower === 'uuid') {
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `id-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
    return { matched: true, command: 'uuid', reply: id };
  }

  const gotoMatch = lower.match(/^(?:goto|open|go to)\s+(overview|assistant|agents|learning|security|knowledge|memory|vision|scanner|tools|workflows|tasks|logs)$/);
  if (gotoMatch?.[1]) {
    const target = gotoMatch[1];
    const mapped =
      target === 'memory'
        ? 'knowledge'
        : target === 'scanner'
        ? 'vision'
        : target;
    return {
      matched: true,
      command: 'navigate',
      reply: `Opening ${target}…`,
      navigateTo: mapped,
    };
  }

  return { matched: false, command: '', reply: '' };
}
