import type {
  EvolutionProposal,
  KnowledgeEntry,
  KnowledgeSourceType,
  SpecialistMode,
  UserFeedbackRecord,
} from './types';

export const SOURCE_TYPE_META: Record<
  KnowledgeSourceType,
  { label: string; shortLabel: string; group: 'internet' | 'books' | 'feedback' | 'ai' }
> = {
  web: { label: 'Internet Research', shortLabel: 'Web', group: 'internet' },
  url: { label: 'Web Article / URL', shortLabel: 'URL', group: 'internet' },
  book: { label: 'Book', shortLabel: 'Book', group: 'books' },
  pdf: { label: 'PDF Book / Doc', shortLabel: 'PDF', group: 'books' },
  paper: { label: 'Research Paper', shortLabel: 'Paper', group: 'books' },
  article: { label: 'Technical Doc / Notes', shortLabel: 'Doc', group: 'books' },
  user_feedback: { label: 'User Feedback', shortLabel: 'Feedback', group: 'feedback' },
  ai_synthesis: { label: 'AI Synthesis', shortLabel: 'AI', group: 'ai' },
};

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'into',
  'have',
  'will',
  'your',
  'about',
  'what',
  'when',
  'where',
  'which',
  'their',
  'there',
  'been',
  'were',
  'also',
  'more',
  'most',
  'some',
  'such',
  'than',
  'then',
  'they',
  'them',
  'here',
  'how',
  'can',
  'use',
  'using',
  'used',
  'should',
  'would',
  'could',
  'make',
  'need',
  'just',
  'like',
]);

/**
 * Extracts normalized searchable keywords from free text.
 */
export function tokenizeSearchText(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9_+#.-]+/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^[.-]+|[.-]+$/g, ''))
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  return Array.from(new Set(words));
}

/**
 * Deterministic relevance score for retrieving the most useful learned knowledge
 * entries (books, web research, papers, user feedback, AI synthesis) for a prompt.
 */
export function scoreKnowledgeRelevance(
  entry: KnowledgeEntry,
  query: string,
  specialistMode?: SpecialistMode
): number {
  if (!entry.enabled) return -1;

  const tokens = tokenizeSearchText(query);
  const titleLower = entry.title.toLowerCase();
  const summaryLower = entry.summary.toLowerCase();
  const takeawaysLower = entry.keyTakeaways.join(' ').toLowerCase();
  const tagsLower = entry.tags.map((t) => t.toLowerCase());

  let score = 0;

  // Domain match boost
  if (specialistMode && entry.domain === specialistMode) {
    score += 3;
  } else if (entry.domain === 'general') {
    score += 1;
  }

  // User feedback & corrections carry strong behavioral priority
  if (entry.sourceType === 'user_feedback') {
    score += 2.5;
  }

  for (const tok of tokens) {
    if (titleLower.includes(tok)) score += 3.5;
    if (tagsLower.some((tag) => tag.includes(tok) || tok.includes(tag))) score += 3;
    if (takeawaysLower.includes(tok)) score += 2;
    if (summaryLower.includes(tok)) score += 1.2;
  }

  // Confidence tie-breaker (0..1 -> 0..1.5)
  score += Math.max(0, Math.min(1, entry.confidence)) * 1.5;

  return Math.round(score * 100) / 100;
}

/**
 * Selects the top enabled knowledge items most relevant to the current turn.
 */
export function selectRelevantKnowledge(
  entries: KnowledgeEntry[],
  query: string,
  specialistMode?: SpecialistMode,
  limit = 5
): KnowledgeEntry[] {
  const safeLimit = Math.max(0, Math.min(12, Math.floor(limit)));
  if (safeLimit === 0) return [];

  const scored = entries
    .filter((e) => e.enabled)
    .map((entry) => ({
      entry,
      score: scoreKnowledgeRelevance(entry, query, specialistMode),
    }))
    .filter((item) => item.score > 1.5)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.entry.updatedAt.localeCompare(a.entry.updatedAt);
    });

  return scored.slice(0, safeLimit).map((item) => item.entry);
}

/**
 * Builds the live self-learned system instruction block injected into
 * Dhiyami Assistant and specialized AI Agent runs.
 */
export function buildLearnedContextBlock(params: {
  relevantKnowledge: KnowledgeEntry[];
  appliedCoreDirectives: EvolutionProposal[];
  maxChars?: number;
}): string {
  const maxChars = params.maxChars ?? 3200;
  const sections: string[] = [];

  const activeDirectives = params.appliedCoreDirectives.filter(
    (e) => e.status === 'applied' && e.targetType === 'core_directive'
  );

  if (activeDirectives.length > 0) {
    const latest = activeDirectives
      .slice()
      .sort((a, b) => (b.appliedAt ?? b.createdAt).localeCompare(a.appliedAt ?? a.createdAt))[0];
    sections.push(
      `SELF-EVOLVED CORE DIRECTIVE (${latest.versionTag} — ${latest.title}):\n${latest.proposedContent.trim()}`
    );
  }

  if (params.relevantKnowledge.length > 0) {
    const lines = params.relevantKnowledge.map((entry) => {
      const sourceLabel = SOURCE_TYPE_META[entry.sourceType]?.shortLabel ?? entry.sourceType;
      const authorSuffix = entry.author ? ` by ${entry.author}` : '';
      const bullets = entry.keyTakeaways.slice(0, 3).map((k) => `  - ${k}`).join('\n');
      return `[${sourceLabel}] ${entry.title}${authorSuffix}: ${entry.summary}${bullets ? `\n${bullets}` : ''}`;
    });
    sections.push(
      `LEARNED KNOWLEDGE & USER CORRECTIONS (apply silently where relevant; cite sources when helpful):\n${lines.join('\n')}`
    );
  }

  const combined = sections.join('\n\n');
  if (combined.length <= maxChars) return combined;
  return `${combined.slice(0, maxChars).trim()}\n…(truncated to stay concise)`;
}

export interface EvolutionStats {
  totalKnowledge: number;
  activeKnowledge: number;
  byGroup: {
    internet: number;
    books: number;
    feedback: number;
    ai: number;
  };
  totalFeedback: number;
  positiveFeedback: number;
  negativeFeedback: number;
  corrections: number;
  satisfactionPct: number;
  pendingProposals: number;
  appliedEvolutions: number;
  versionTag: string;
}

/**
 * Aggregates live self-learning metrics and computes Dhiyami's evolution version tag.
 */
export function computeEvolutionStats(
  entries: KnowledgeEntry[],
  feedback: UserFeedbackRecord[],
  evolutions: EvolutionProposal[]
): EvolutionStats {
  const byGroup = { internet: 0, books: 0, feedback: 0, ai: 0 };
  let activeKnowledge = 0;

  for (const e of entries) {
    if (e.enabled) activeKnowledge += 1;
    const grp = SOURCE_TYPE_META[e.sourceType]?.group ?? 'ai';
    byGroup[grp] += 1;
  }

  let positiveFeedback = 0;
  let negativeFeedback = 0;
  let corrections = 0;
  for (const f of feedback) {
    if (f.rating === 'up') positiveFeedback += 1;
    else if (f.rating === 'down') negativeFeedback += 1;
    else corrections += 1;
  }

  const sentimentTotal = positiveFeedback + negativeFeedback;
  const satisfactionPct =
    sentimentTotal > 0 ? Math.round((positiveFeedback / sentimentTotal) * 100) : 100;

  const pendingProposals = evolutions.filter((ev) => ev.status === 'pending').length;
  const appliedEvolutions = evolutions.filter((ev) => ev.status === 'applied').length;
  const versionTag = `v1.${appliedEvolutions}`;

  return {
    totalKnowledge: entries.length,
    activeKnowledge,
    byGroup,
    totalFeedback: feedback.length,
    positiveFeedback,
    negativeFeedback,
    corrections,
    satisfactionPct,
    pendingProposals,
    appliedEvolutions,
    versionTag,
  };
}

export interface DiffLine {
  type: 'same' | 'added' | 'removed';
  text: string;
}

/**
 * Computes a clean, readable line-based diff for reviewing self-modification proposals
 * before applying them to Dhiyami's core directives or agent prompts.
 */
export function computeLineDiff(beforeText: string, afterText: string): DiffLine[] {
  const before = beforeText.replace(/\r\n/g, '\n').split('\n');
  const after = afterText.replace(/\r\n/g, '\n').split('\n');

  const n = before.length;
  const m = after.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));

  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (before[i] === after[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const diff: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (before[i] === after[j]) {
      diff.push({ type: 'same', text: before[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      diff.push({ type: 'removed', text: before[i] });
      i++;
    } else {
      diff.push({ type: 'added', text: after[j] });
      j++;
    }
  }
  while (i < n) {
    diff.push({ type: 'removed', text: before[i++] });
  }
  while (j < m) {
    diff.push({ type: 'added', text: after[j++] });
  }
  return diff;
}

/**
 * Safely strips HTML tags, scripts, and styles to extract readable text from fetched web pages.
 */
export function extractReadableTextFromHtml(html: string, maxChars = 16000): string {
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(br|p|div|li|h[1-6]|tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (cleaned.length <= maxChars) return cleaned;
  return cleaned.slice(0, maxChars).trim();
}

export interface CurriculumItem {
  topic: string;
  domain: SpecialistMode | 'general';
  mode: 'web' | 'ai_synthesis';
}

export const DEFAULT_IDLE_CURRICULUM: CurriculumItem[] = [
  {
    topic: 'Indirect prompt injection defense patterns for tool-using AI agents',
    domain: 'cybersecurity',
    mode: 'web',
  },
  {
    topic: 'Zero-Trust service mesh identity, mTLS rotation, and least-privilege policies',
    domain: 'cybersecurity',
    mode: 'ai_synthesis',
  },
  {
    topic: 'Latest transformer KV-cache quantization and speculative decoding benchmarks',
    domain: 'ai_ml',
    mode: 'web',
  },
  {
    topic: 'RAG evaluation metrics: faithfulness, context recall, and hallucination detection',
    domain: 'ai_ml',
    mode: 'ai_synthesis',
  },
  {
    topic: 'Modern TypeScript concurrency, backpressure, and idempotent retry architectures',
    domain: 'coder',
    mode: 'ai_synthesis',
  },
  {
    topic: 'Supply-chain security hardening: SBOM, lockfile integrity, and CI/CD attestation',
    domain: 'cybersecurity',
    mode: 'web',
  },
  {
    topic: 'Observability and SLO error-budget patterns for reliable production APIs',
    domain: 'operations',
    mode: 'ai_synthesis',
  },
  {
    topic: 'Structured output schemas and deterministic validation for LLM tool pipelines',
    domain: 'coder',
    mode: 'web',
  },
  {
    topic: 'Memory safety, SSRF prevention, and defense-in-depth reverse proxy hardening',
    domain: 'cybersecurity',
    mode: 'ai_synthesis',
  },
  {
    topic: 'Fine-tuning vs LoRA vs RAG decision frameworks for enterprise AI assistants',
    domain: 'ai_ml',
    mode: 'web',
  },
];

/**
 * Infers the best domain bucket from free-text topic keywords.
 */
export function inferDomainFromTopic(topic: string): SpecialistMode | 'general' {
  const t = topic.toLowerCase();
  if (/\b(security|cyber|owasp|firewall|zero[- ]?trust|xss|sqli|ssrf|cve|cvss|threat|soc|siem|mtls|sbom|injection|auth|pentest|hardening)\b/.test(t)) {
    return 'cybersecurity';
  }
  if (/\b(ai|ml|llm|transformer|rag|eval|quantization|gpu|vram|lora|fine[- ]?tun|neural|embedding|inference|diffusion|agent)\b/.test(t)) {
    return 'ai_ml';
  }
  if (/\b(code|typescript|python|rust|go|api|database|sql|architecture|debug|test|concurrency|algorithm|react|node|cache|docker|kubernetes)\b/.test(t)) {
    return 'coder';
  }
  if (/\b(ops|operations|slo|workflow|incident|executive|brief|productivity|automation|monitoring|on[- ]?call)\b/.test(t)) {
    return 'operations';
  }
  return 'general';
}

/**
 * Picks the next free-time study topic for Dhiyami.
 * Prioritizes custom queued topics first (FIFO), then selects the freshest uncovered
 * curriculum topic while alternating web research and AI synthesis.
 */
export function pickNextIdleTopic(params: {
  queuedTopics: string[];
  existingKnowledge: KnowledgeEntry[];
  completedHistoryCount: number;
  recentTopics?: string[];
}): { topic: string; domain: SpecialistMode | 'general'; mode: 'web' | 'ai_synthesis'; fromQueue: boolean } {
  const cleanedQueue = params.queuedTopics.map((t) => t.trim()).filter(Boolean);
  const preferredMode: 'web' | 'ai_synthesis' =
    params.completedHistoryCount % 2 === 0 ? 'web' : 'ai_synthesis';

  if (cleanedQueue.length > 0) {
    const topic = cleanedQueue[0];
    return {
      topic,
      domain: inferDomainFromTopic(topic),
      mode: preferredMode,
      fromQueue: true,
    };
  }

  const recentSet = new Set((params.recentTopics ?? []).map((t) => t.trim().toLowerCase()));
  const existingHaystack = params.existingKnowledge
    .map((k) => `${k.title} ${k.sourceRef ?? ''} ${k.tags.join(' ')}`.toLowerCase())
    .join(' ');

  const uncovered = DEFAULT_IDLE_CURRICULUM.filter((item) => {
    const lowerTopic = item.topic.toLowerCase();
    if (recentSet.has(lowerTopic)) return false;
    const tokens = tokenizeSearchText(item.topic);
    const hits = tokens.filter((tok) => tok.length >= 4 && existingHaystack.includes(tok)).length;
    return hits < Math.min(3, Math.ceil(tokens.length * 0.45));
  });

  const pool = uncovered.length > 0 ? uncovered : DEFAULT_IDLE_CURRICULUM;
  const idx = params.completedHistoryCount % pool.length;
  const chosen = pool[idx];

  return {
    topic: chosen.topic,
    domain: chosen.domain,
    mode: chosen.mode ?? preferredMode,
    fromQueue: false,
  };
}

/**
 * Counts how many autonomous learning cycles ran on the same UTC calendar day as `nowMs`.
 */
export function countCyclesToday(
  history: Array<{ completedAt: string }>,
  nowMs: number
): number {
  const todayIso = new Date(nowMs).toISOString().slice(0, 10);
  return history.filter((item) => item.completedAt.slice(0, 10) === todayIso).length;
}

/**
 * Deterministic scheduler gate deciding whether Dhiyami should launch a free-time
 * auto-learning cycle right now.
 */
export function shouldRunIdleCycle(params: {
  enabled: boolean;
  isRunning: boolean;
  geminiConfigured: boolean;
  lastActivityMs: number;
  lastCycleMs?: number;
  idleMinutes: number;
  intervalMinutes: number;
  cyclesToday: number;
  maxDailyCycles: number;
  nowMs: number;
}): { run: boolean; reason: string; nextEligibleAt?: string } {
  if (!params.enabled) {
    return { run: false, reason: 'Idle auto-learning is paused.' };
  }
  if (!params.geminiConfigured) {
    return { run: false, reason: 'API key is not configured.' };
  }
  if (params.isRunning) {
    return { run: false, reason: 'An auto-learning cycle is already running.' };
  }
  if (params.cyclesToday >= params.maxDailyCycles) {
    return { run: false, reason: `Daily cap reached (${params.cyclesToday}/${params.maxDailyCycles}).` };
  }

  const idleThresholdMs = Math.max(1, params.idleMinutes) * 60_000;
  const intervalMs = Math.max(1, params.intervalMinutes) * 60_000;
  const idleDoneAt = params.lastActivityMs + idleThresholdMs;
  const cooldownDoneAt = params.lastCycleMs ? params.lastCycleMs + intervalMs : 0;
  const nextEligibleMs = Math.max(idleDoneAt, cooldownDoneAt);

  if (params.nowMs < idleDoneAt) {
    return {
      run: false,
      reason: 'Waiting for idle window.',
      nextEligibleAt: new Date(nextEligibleMs).toISOString(),
    };
  }
  if (params.lastCycleMs && params.nowMs < cooldownDoneAt) {
    return {
      run: false,
      reason: 'Cooling down after last study cycle.',
      nextEligibleAt: new Date(nextEligibleMs).toISOString(),
    };
  }

  return { run: true, reason: 'Ready to auto-learn.' };
}
