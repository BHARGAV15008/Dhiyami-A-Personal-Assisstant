import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export type KnowledgeSourceType = 'google' | 'url' | 'book' | 'document' | 'cross-ai';

export interface KnowledgeCitation {
  url: string;
  title?: string;
}

export interface KnowledgeQuizItem {
  question: string;
  expectedAnswer: string;
}

export interface KnowledgeBlueprint {
  objective: string;
  principles: string[];
  pitfalls: string[];
  steps: string[];
  codeOrConfig: string;
  verificationChecklist: string[];
}

export interface KnowledgeSource {
  id: string;
  type: KnowledgeSourceType;
  title: string;
  domain: string;
  origin: string; // URL, book author/title, query, or AI model names
  summary: string;
  concepts: string[];
  tags: string[];
  citations: KnowledgeCitation[];
  blueprint: KnowledgeBlueprint;
  quiz: KnowledgeQuizItem[];
  wordCount: number;
  chunkCount: number;
  masteryScore: number; // 0..100
  verifiedCount: number;
  implementedCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeChunk {
  id: string;
  sourceId: string;
  title: string;
  domain: string;
  sourceType: KnowledgeSourceType;
  heading?: string;
  text: string;
  tokens: string[];
  wordCount: number;
  createdAt: string;
}

export interface RankedChunk {
  chunk: KnowledgeChunk;
  source?: KnowledgeSource;
  score: number;
  matchedTerms: string[];
}

export interface DomainMastery {
  domain: string;
  sources: number;
  concepts: number;
  verifiedCount: number;
  implementedCount: number;
  masteryScore: number;
}

interface PersistedKnowledge {
  version: 1;
  autoInject: boolean;
  sources: KnowledgeSource[];
  chunks: KnowledgeChunk[];
  implementationLog: Array<{
    id: string;
    goal: string;
    domain: string;
    sourceIds: string[];
    createdAt: string;
  }>;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'her', 'was', 'one', 'our',
  'out', 'day', 'get', 'has', 'him', 'his', 'how', 'man', 'new', 'now', 'old', 'see', 'two', 'way',
  'who', 'boy', 'did', 'its', 'let', 'put', 'say', 'she', 'too', 'use', 'with', 'from', 'that', 'this',
  'have', 'they', 'will', 'would', 'about', 'there', 'their', 'what', 'when', 'where', 'which',
  'while', 'your', 'into', 'more', 'some', 'than', 'then', 'them', 'these', 'those', 'only', 'also',
  'just', 'like', 'been', 'make', 'very', 'could', 'should', 'using', 'used', 'each', 'most', 'many',
  'such', 'over', 'after', 'before', 'between', 'through', 'during', 'does', 'done', 'being', 'well',
]);

export const MAX_SOURCES = 60;
export const MAX_CHUNKS = 1800;
export const MAX_RAW_TEXT_CHARS = 250_000;

export function tokenize(input: string): string[] {
  return String(input || '')
    .toLowerCase()
    .replace(/[^a-z0-9_+#.-]+/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && tok.length <= 40 && !STOP_WORDS.has(tok));
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
    });
}

/**
 * Converts HTML into clean readable text while preserving paragraph breaks and headings.
 */
export function extractReadableText(raw: string, contentType = ''): { title: string; text: string } {
  const looksHtml = /html|xml/i.test(contentType) || /<\s*(html|body|article|main|div|p|h1|h2)\b/i.test(raw);
  if (!looksHtml) {
    const clean = raw.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_RAW_TEXT_CHARS);
    const firstLine = clean.split('\n')[0]?.replace(/^#+\s*/, '').trim() || '';
    return { title: firstLine.slice(0, 120), text: clean };
  }

  const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 140) : '';

  const stripped = raw
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|canvas|iframe|nav|footer|aside|header)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, lvl, inner) => `\n\n${'#'.repeat(Number(lvl))} ${inner.replace(/<[^>]+>/g, ' ')}\n\n`)
    .replace(/<(br|hr)\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|section|article|blockquote|pre)>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ');

  const text = decodeHtmlEntities(stripped)
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_RAW_TEXT_CHARS);

  return { title, text };
}

/**
 * Splits books, articles, web pages, and notes into overlapping, heading-aware chunks.
 */
export function chunkText(
  text: string,
  options: { targetWords?: number; overlapWords?: number; maxChunks?: number } = {},
): Array<{ heading?: string; text: string; wordCount: number }> {
  const targetWords = options.targetWords ?? 220;
  const overlapWords = options.overlapWords ?? 35;
  const maxChunks = options.maxChunks ?? 80;

  const clean = String(text || '').replace(/\r\n/g, '\n').trim().slice(0, MAX_RAW_TEXT_CHARS);
  if (!clean) return [];

  const paragraphs = clean
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: Array<{ heading?: string; text: string; wordCount: number }> = [];
  let currentHeading: string | undefined;
  let buffer: string[] = [];
  let bufferWords = 0;

  const flush = () => {
    if (!buffer.length) return;
    const joined = buffer.join('\n\n').trim();
    const wc = joined.split(/\s+/).filter(Boolean).length;
    if (wc >= 6 || chunks.length === 0) {
      chunks.push({ heading: currentHeading, text: joined, wordCount: wc });
    }
    if (overlapWords > 0) {
      const words = joined.split(/\s+/).filter(Boolean);
      const tail = words.slice(Math.max(0, words.length - overlapWords)).join(' ');
      buffer = tail ? [tail] : [];
      bufferWords = tail ? Math.min(overlapWords, words.length) : 0;
    } else {
      buffer = [];
      bufferWords = 0;
    }
  };

  for (const para of paragraphs) {
    if (chunks.length >= maxChunks) break;
    const headingMatch = para.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      if (bufferWords >= 60) flush();
      currentHeading = headingMatch[1].trim().slice(0, 120);
      continue;
    }

    const words = para.split(/\s+/).filter(Boolean);
    if (words.length > targetWords * 1.4) {
      // Split very long paragraph into word slices
      for (let i = 0; i < words.length && chunks.length < maxChunks; i += Math.max(1, targetWords - overlapWords)) {
        const slice = words.slice(i, i + targetWords).join(' ');
        if (bufferWords > 0) flush();
        chunks.push({
          heading: currentHeading,
          text: slice,
          wordCount: slice.split(/\s+/).filter(Boolean).length,
        });
      }
      buffer = [];
      bufferWords = 0;
      continue;
    }

    if (bufferWords + words.length > targetWords && bufferWords > 0) {
      flush();
    }
    if (chunks.length >= maxChunks) break;
    buffer.push(para);
    bufferWords += words.length;
  }

  if (chunks.length < maxChunks) flush();
  return chunks.slice(0, maxChunks);
}

/**
 * Genuine BM25 lexical ranking over indexed chunks with title/concept/domain boosting.
 */
export function rankChunks(
  query: string,
  chunks: KnowledgeChunk[],
  sourcesById: Map<string, KnowledgeSource>,
  topK = 8,
): RankedChunk[] {
  const qTokens = Array.from(new Set(tokenize(query)));
  if (!chunks.length || !qTokens.length) return [];

  const N = chunks.length;
  const avgDl = Math.max(1, chunks.reduce((s, c) => s + Math.max(1, c.tokens.length), 0) / N);
  const k1 = 1.4;
  const b = 0.72;

  const docFreq = new Map<string, number>();
  for (const term of qTokens) {
    let df = 0;
    for (const c of chunks) {
      if (c.tokens.includes(term)) df += 1;
    }
    docFreq.set(term, df);
  }

  const scored: RankedChunk[] = [];
  for (const chunk of chunks) {
    const tfMap = new Map<string, number>();
    for (const tok of chunk.tokens) {
      tfMap.set(tok, (tfMap.get(tok) || 0) + 1);
    }

    const src = sourcesById.get(chunk.sourceId);
    const metaTokens = new Set([
      ...tokenize(chunk.title),
      ...tokenize(chunk.domain),
      ...tokenize(chunk.heading || ''),
      ...tokenize((src?.concepts || []).join(' ')),
      ...tokenize((src?.tags || []).join(' ')),
    ]);

    let score = 0;
    const matchedTerms: string[] = [];
    const dl = Math.max(1, chunk.tokens.length);

    for (const term of qTokens) {
      const tf = tfMap.get(term) || 0;
      const df = docFreq.get(term) || 0;
      if (tf > 0) {
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        const denom = tf + k1 * (1 - b + b * (dl / avgDl));
        score += idf * ((tf * (k1 + 1)) / denom);
        matchedTerms.push(term);
      }
      if (metaTokens.has(term)) {
        score += 0.9;
        if (!matchedTerms.includes(term)) matchedTerms.push(term);
      }
    }

    if (score > 0) {
      // Slight mastery boost so verified & implemented playbooks rank ahead of raw unverified notes.
      const masteryBoost = 1 + ((src?.masteryScore || 0) / 100) * 0.28;
      scored.push({
        chunk,
        source: src,
        score: Number((score * masteryBoost).toFixed(3)),
        matchedTerms,
      });
    }
  }

  return scored.sort((a, bItem) => bItem.score - a.score).slice(0, topK);
}

/**
 * Computes a deterministic mastery score (0..100) reflecting depth, citations, verification, and implementation.
 */
export function computeSourceMastery(source: {
  wordCount: number;
  concepts: string[];
  citations: KnowledgeCitation[];
  blueprint: KnowledgeBlueprint;
  verifiedCount: number;
  implementedCount: number;
}): number {
  const depthScore = Math.min(25, Math.round(source.wordCount / 80));
  const conceptScore = Math.min(20, source.concepts.length * 4);
  const citationScore = Math.min(12, source.citations.length * 4);
  const blueprintScore =
    (source.blueprint.principles.length ? 6 : 0) +
    (source.blueprint.steps.length ? 8 : 0) +
    (source.blueprint.codeOrConfig.trim() ? 5 : 0) +
    (source.blueprint.verificationChecklist.length ? 4 : 0);
  const verifyScore = Math.min(10, source.verifiedCount * 5);
  const implScore = Math.min(10, source.implementedCount * 5);
  return Math.min(100, Math.max(10, depthScore + conceptScore + citationScore + blueprintScore + verifyScore + implScore));
}

export function computeDomainMastery(sources: KnowledgeSource[]): DomainMastery[] {
  const byDomain = new Map<string, KnowledgeSource[]>();
  for (const s of sources) {
    const key = (s.domain || 'General').trim() || 'General';
    const arr = byDomain.get(key) || [];
    arr.push(s);
    byDomain.set(key, arr);
  }
  return Array.from(byDomain.entries())
    .map(([domain, list]) => {
      const conceptSet = new Set<string>();
      let verifiedCount = 0;
      let implementedCount = 0;
      let scoreSum = 0;
      for (const s of list) {
        s.concepts.forEach((c) => conceptSet.add(c.toLowerCase()));
        verifiedCount += s.verifiedCount;
        implementedCount += s.implementedCount;
        scoreSum += s.masteryScore;
      }
      const diversityBonus = Math.min(12, new Set(list.map((s) => s.type)).size * 4);
      return {
        domain,
        sources: list.length,
        concepts: conceptSet.size,
        verifiedCount,
        implementedCount,
        masteryScore: Math.min(100, Math.round(scoreSum / list.length + diversityBonus)),
      };
    })
    .sort((a, b) => b.masteryScore - a.masteryScore);
}

/**
 * Formats relevant learned chunks & blueprints into a concise system-context block for Dhiyami's live brain.
 */
export function buildLearnedContext(
  query: string,
  store: KnowledgeStore,
  maxItems = 4,
): { context: string; usedSources: Array<{ id: string; title: string; type: KnowledgeSourceType }> } {
  if (!store.isAutoInjectEnabled() || !query.trim()) {
    return { context: '', usedSources: [] };
  }
  const ranked = store.search(query, maxItems);
  if (!ranked.length) return { context: '', usedSources: [] };

  const seen = new Set<string>();
  const usedSources: Array<{ id: string; title: string; type: KnowledgeSourceType }> = [];
  const lines: string[] = [
    'LEARNED KNOWLEDGE CONTEXT (from Dhiyami Self-Learning Lab — cite source title when applying):',
  ];

  for (const item of ranked) {
    const src = item.source;
    const title = src?.title || item.chunk.title;
    if (src && !seen.has(src.id)) {
      seen.add(src.id);
      usedSources.push({ id: src.id, title: src.title, type: src.type });
      if (src.blueprint.principles.length) {
        lines.push(`- [${src.type.toUpperCase()}] ${title} (mastery ${src.masteryScore}%): Principles: ${src.blueprint.principles.slice(0, 3).join(' | ')}`);
      }
    }
    lines.push(`  Excerpt: ${item.chunk.text.slice(0, 420)}`);
  }

  return { context: lines.join('\n'), usedSources };
}

export class KnowledgeStore {
  private data: PersistedKnowledge;
  private readonly filePath: string | null;

  constructor(filePath: string | null = path.join(process.cwd(), 'data', 'knowledge-base.json')) {
    this.filePath = filePath;
    this.data = {
      version: 1,
      autoInject: true,
      sources: [],
      chunks: [],
      implementationLog: [],
    };
    this.load();
  }

  private load() {
    if (!this.filePath) return;
    try {
      if (!fs.existsSync(this.filePath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<PersistedKnowledge>;
      if (parsed && Array.isArray(parsed.sources) && Array.isArray(parsed.chunks)) {
        this.data = {
          version: 1,
          autoInject: parsed.autoInject !== false,
          sources: parsed.sources.slice(0, MAX_SOURCES),
          chunks: parsed.chunks.slice(0, MAX_CHUNKS),
          implementationLog: Array.isArray(parsed.implementationLog) ? parsed.implementationLog.slice(0, 50) : [],
        };
      }
    } catch {
      // Keep clean default store if file is unreadable
    }
  }

  private save() {
    if (!this.filePath) return;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, this.filePath);
    } catch {
      // Non-fatal in read-only runtimes
    }
  }

  isAutoInjectEnabled(): boolean {
    return this.data.autoInject;
  }

  setAutoInject(enabled: boolean): boolean {
    this.data.autoInject = enabled;
    this.save();
    return this.data.autoInject;
  }

  addSource(input: {
    type: KnowledgeSourceType;
    title: string;
    domain: string;
    origin: string;
    rawText: string;
    summary: string;
    concepts: string[];
    tags?: string[];
    citations?: KnowledgeCitation[];
    blueprint: KnowledgeBlueprint;
    quiz?: KnowledgeQuizItem[];
  }): KnowledgeSource {
    const id = `kb-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const now = new Date().toISOString();
    const rawChunks = chunkText(input.rawText);
    const wordCount = input.rawText.split(/\s+/).filter(Boolean).length;

    const citations = (input.citations || []).filter((c) => c.url && /^https?:\/\//i.test(c.url)).slice(0, 20);
    const concepts = Array.from(new Set(input.concepts.map((c) => c.trim()).filter(Boolean))).slice(0, 20);
    const tags = Array.from(new Set((input.tags || []).map((t) => t.trim().toLowerCase()).filter(Boolean))).slice(0, 12);

    const source: KnowledgeSource = {
      id,
      type: input.type,
      title: input.title.trim().slice(0, 160) || 'Untitled Study',
      domain: input.domain.trim().slice(0, 60) || 'General',
      origin: input.origin.trim().slice(0, 300),
      summary: input.summary.trim().slice(0, 2000),
      concepts,
      tags,
      citations,
      blueprint: {
        objective: input.blueprint.objective.trim().slice(0, 400),
        principles: input.blueprint.principles.map((x) => x.trim()).filter(Boolean).slice(0, 10),
        pitfalls: input.blueprint.pitfalls.map((x) => x.trim()).filter(Boolean).slice(0, 10),
        steps: input.blueprint.steps.map((x) => x.trim()).filter(Boolean).slice(0, 14),
        codeOrConfig: input.blueprint.codeOrConfig.trim().slice(0, 6000),
        verificationChecklist: input.blueprint.verificationChecklist.map((x) => x.trim()).filter(Boolean).slice(0, 10),
      },
      quiz: (input.quiz || []).slice(0, 5),
      wordCount,
      chunkCount: rawChunks.length,
      masteryScore: 0,
      verifiedCount: 0,
      implementedCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    source.masteryScore = computeSourceMastery(source);

    const newChunks: KnowledgeChunk[] = rawChunks.map((c, idx) => ({
      id: `${id}-c${idx}`,
      sourceId: id,
      title: source.title,
      domain: source.domain,
      sourceType: source.type,
      heading: c.heading,
      text: c.text,
      tokens: tokenize(`${c.heading || ''} ${c.text}`),
      wordCount: c.wordCount,
      createdAt: now,
    }));

    this.data.sources.unshift(source);
    if (this.data.sources.length > MAX_SOURCES) {
      const removed = this.data.sources.splice(MAX_SOURCES);
      const removedIds = new Set(removed.map((r) => r.id));
      this.data.chunks = this.data.chunks.filter((c) => !removedIds.has(c.sourceId));
    }

    this.data.chunks = [...newChunks, ...this.data.chunks].slice(0, MAX_CHUNKS);
    this.save();
    return source;
  }

  getSource(id: string): KnowledgeSource | undefined {
    return this.data.sources.find((s) => s.id === id);
  }

  deleteSource(id: string): boolean {
    const before = this.data.sources.length;
    this.data.sources = this.data.sources.filter((s) => s.id !== id);
    this.data.chunks = this.data.chunks.filter((c) => c.sourceId !== id);
    if (this.data.sources.length !== before) {
      this.save();
      return true;
    }
    return false;
  }

  markVerified(id: string): KnowledgeSource | undefined {
    const src = this.getSource(id);
    if (!src) return undefined;
    src.verifiedCount += 1;
    src.masteryScore = computeSourceMastery(src);
    src.updatedAt = new Date().toISOString();
    this.save();
    return src;
  }

  recordImplementation(goal: string, domain: string, sourceIds: string[]) {
    this.data.implementationLog.unshift({
      id: `imp-${Date.now().toString(36)}`,
      goal: goal.slice(0, 240),
      domain: domain.slice(0, 60) || 'General',
      sourceIds: sourceIds.slice(0, 12),
      createdAt: new Date().toISOString(),
    });
    if (this.data.implementationLog.length > 50) this.data.implementationLog.pop();
    for (const id of sourceIds) {
      const src = this.getSource(id);
      if (src) {
        src.implementedCount += 1;
        src.masteryScore = computeSourceMastery(src);
        src.updatedAt = new Date().toISOString();
      }
    }
    this.save();
  }

  search(query: string, topK = 8, sourceIds?: string[]): RankedChunk[] {
    const sourceMap = new Map(this.data.sources.map((s) => [s.id, s]));
    const pool = sourceIds?.length
      ? this.data.chunks.filter((c) => sourceIds.includes(c.sourceId))
      : this.data.chunks;
    return rankChunks(query, pool, sourceMap, topK);
  }

  overview() {
    const domains = computeDomainMastery(this.data.sources);
    const totalWords = this.data.sources.reduce((s, x) => s + x.wordCount, 0);
    const avgMastery = this.data.sources.length
      ? Math.round(this.data.sources.reduce((s, x) => s + x.masteryScore, 0) / this.data.sources.length)
      : 0;
    const totalVerified = this.data.sources.reduce((s, x) => s + x.verifiedCount, 0);
    const totalImplemented = this.data.sources.reduce((s, x) => s + x.implementedCount, 0);
    return {
      autoInject: this.data.autoInject,
      stats: {
        sources: this.data.sources.length,
        chunks: this.data.chunks.length,
        domains: domains.length,
        totalWords,
        avgMastery,
        totalVerified,
        totalImplemented,
      },
      domains,
      sources: this.data.sources,
      implementationLog: this.data.implementationLog.slice(0, 15),
    };
  }
}
