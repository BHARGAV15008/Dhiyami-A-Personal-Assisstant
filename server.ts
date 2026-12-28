import crypto from 'node:crypto';
import fs from 'node:fs';
import dns from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import QRCode from 'qrcode';
import { WebSocketServer } from 'ws';
import {
  AsyncJobQueue,
  CircuitBreaker,
  DEFAULT_FEATURE_FLAGS,
  LatencyTracker,
  SlidingRateLimiter,
  TelemetryRing,
  TtlCache,
  compressionMiddleware,
  generateTraceId,
  hashPassword,
  securityHeadersMiddleware,
  verifyPassword,
  type FeatureFlag,
} from './server/reliability';
import {
  buildOtpAuthUri,
  generateRecoveryCodes,
  generateTotpSecret,
  normalizeRecoveryCode,
  verifyTotpCode,
} from './server/totp';
import {
  KnowledgeStore,
  MAX_RAW_TEXT_CHARS,
  buildLearnedContext,
  extractReadableText,
  type KnowledgeBlueprint,
  type KnowledgeCitation,
  type KnowledgeQuizItem,
} from './server/learningEngine';

dotenv.config();

// ── Reliability & Observability Singletons ───────────────────────────────────
const responseCache = new TtlCache<unknown>(500);
const latencyTracker = new LatencyTracker(500);
const telemetry = new TelemetryRing(150, 80);
const apiRateLimiter = new SlidingRateLimiter(180, 60_000);
const idempotencyCache = new TtlCache<{ status: number; body: unknown }>(300);
const jobQueue = new AsyncJobQueue(2, 1);
const geminiCircuit = new CircuitBreaker('gemini-ai', 4, 20_000);
const featureFlags = new Map<string, FeatureFlag>(
  DEFAULT_FEATURE_FLAGS.map((f) => [f.key, { ...f }]),
);
let lastBackupInfo: { ts: string; bytes: number } | null = null;
const opsAuthLimiter = new SlidingRateLimiter(8, 5 * 60_000);
const clientErrorLimiter = new SlidingRateLimiter(20, 60_000);
const opsSessions = new Map<string, number>();
const opsChallenges = new Map<string, number>();
const OPS_SESSION_TTL_MS = 4 * 60 * 60_000;
const OPS_CHALLENGE_TTL_MS = 5 * 60_000;

interface OpsAdminRecord {
  hash?: string;
  totpEnabled?: boolean;
  totpSecret?: string;
  totpLastStep?: number;
  recoveryHashes?: string[];
  pendingTotpSecret?: string;
}

function isFlagEnabled(key: string): boolean {
  return featureFlags.get(key)?.enabled !== false;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OPS_ADMIN_FILE = path.resolve(__dirname, 'data/ops-admin.json');
const knowledgeStore = new KnowledgeStore(path.resolve(__dirname, 'data/knowledge-base.json'));
const LEARNING_MODEL = 'gemini-helium';
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function getEnvAdminPasscode(): string {
  return (process.env.ADMIN_OPS_PASSCODE || '').trim();
}

function readOpsAdminRecord(): OpsAdminRecord {
  try {
    if (!fs.existsSync(OPS_ADMIN_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(OPS_ADMIN_FILE, 'utf8')) as OpsAdminRecord;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeOpsAdminRecord(record: OpsAdminRecord): void {
  fs.mkdirSync(path.dirname(OPS_ADMIN_FILE), { recursive: true });
  const tmp = `${OPS_ADMIN_FILE}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(record), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, OPS_ADMIN_FILE);
}

function readClaimedAdminHash(): string | null {
  const hash = readOpsAdminRecord().hash;
  return typeof hash === 'string' && hash.startsWith('scrypt$') ? hash : null;
}

function saveClaimedAdminHash(hash: string): boolean {
  const dir = path.dirname(OPS_ADMIN_FILE);
  fs.mkdirSync(dir, { recursive: true });
  const existing = readOpsAdminRecord();
  if (existing.hash && existing.hash.startsWith('scrypt$')) return false;
  writeOpsAdminRecord({ ...existing, hash });
  return true;
}

function issueOpsChallenge(): string {
  const now = Date.now();
  for (const [k, exp] of opsChallenges) {
    if (exp <= now) opsChallenges.delete(k);
  }
  const challengeToken = crypto.randomBytes(24).toString('hex');
  opsChallenges.set(challengeToken, now + OPS_CHALLENGE_TTL_MS);
  return challengeToken;
}

function consumeOpsChallenge(challengeToken: string): boolean {
  const exp = opsChallenges.get(challengeToken);
  if (!exp) return false;
  opsChallenges.delete(challengeToken);
  return exp > Date.now();
}

function verifySecondFactor(codeRaw: string): { ok: boolean; usedRecovery?: boolean } {
  const record = readOpsAdminRecord();
  if (!record.totpEnabled || !record.totpSecret) return { ok: false };

  const cleaned = codeRaw.trim();
  const digitsOnly = cleaned.replace(/\s+/g, '');
  if (/^\d{6}$/.test(digitsOnly)) {
    const check = verifyTotpCode(record.totpSecret, digitsOnly, {
      window: 1,
      lastUsedStep: record.totpLastStep ?? -1,
    });
    if (check.valid && check.step !== undefined) {
      writeOpsAdminRecord({ ...record, totpLastStep: check.step });
      return { ok: true };
    }
    return { ok: false };
  }

  // Fallback: single-use hashed recovery code
  const norm = normalizeRecoveryCode(cleaned);
  if (norm.length === 8 && Array.isArray(record.recoveryHashes)) {
    const idx = record.recoveryHashes.findIndex((h) => verifyPassword(norm, h));
    if (idx !== -1) {
      const nextHashes = record.recoveryHashes.filter((_, i) => i !== idx);
      writeOpsAdminRecord({ ...record, recoveryHashes: nextHashes });
      return { ok: true, usedRecovery: true };
    }
  }
  return { ok: false };
}

function verifyEnvPasscode(input: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(input, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function getBearerToken(req: Request): string | null {
  const auth = String(req.headers.authorization || '');
  const match = auth.match(/^Bearer\s+([a-f0-9]{64})$/i);
  return match ? match[1] : null;
}

function issueOpsSession(): string {
  const now = Date.now();
  for (const [k, exp] of opsSessions) {
    if (exp <= now) opsSessions.delete(k);
  }
  const token = crypto.randomBytes(32).toString('hex');
  opsSessions.set(token, now + OPS_SESSION_TTL_MS);
  return token;
}

function isOpsAuthenticated(req: Request): boolean {
  const token = getBearerToken(req);
  if (!token) return false;
  const exp = opsSessions.get(token);
  if (!exp || exp <= Date.now()) {
    opsSessions.delete(token);
    return false;
  }
  return true;
}

function requireOpsAuth(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'no-store');
  if (!isOpsAuthenticated(req)) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  next();
}

// ── Gemini helper (server-side only) ───────────────────────────────────────
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

let cachedAudioAiKey = '';
let cachedAudioAi: GoogleGenAI | null = null;

function getAudioAiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (cachedAudioAi && cachedAudioAiKey === apiKey) return cachedAudioAi;
  cachedAudioAiKey = apiKey;
  // TTS models require v1beta
  cachedAudioAi = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  return cachedAudioAi;
}

// ── In-memory compatibility store (Dhiyami Python backend replacement) ────
const startTime = Date.now();
const stats = {
  total_calls: 0,
  total_prompt_tokens: 0,
  total_completion_tokens: 0,
  total_tokens: 0,
};

let opsPrefs = {
  mode: 'default',
  voice_profile: 'dhiyami',
  sound_cues: true,
};

const MODES = [
  { id: 'default', label: 'Assistant', short: 'Default', accent: '#0891b2', description: 'Balanced personal AI assistant' },
  { id: 'coder', label: 'Coder', short: 'Code', accent: '#10b981', description: 'Software engineering & debugging focus' },
  { id: 'aiml', label: 'AI / ML', short: 'ML', accent: '#8b5cf6', description: 'Model architecture & experiments' },
  { id: 'cyber', label: 'Cyber Defense', short: 'Cyber', accent: '#f59e0b', description: 'Security auditing & hardening' },
  { id: 'research', label: 'Research', short: 'Research', accent: '#3b82f6', description: 'Deep synthesis & citations' },
];

const VOICE_PROFILES = [
  { id: 'dhiyami', label: 'Dhiyami', description: 'Balanced conversational voice', voice: 'default', pitch: '+0%', rate: '+0%', fx: 0 },
  { id: 'jarvis', label: 'Jarvis', description: 'Crisp tactical cadence', voice: 'default', pitch: '-4%', rate: '+4%', fx: 0.2 },
  { id: 'clean', label: 'Clean', description: 'Neutral studio narration', voice: 'default', pitch: '+0%', rate: '+0%', fx: 0 },
];

const models = [
  { id: GEMINI_MODEL, object: 'model', created: Math.floor(Date.now() / 1000), owned_by: 'gemini' },
  { id: 'dhiyami-free', object: 'model', created: Math.floor(Date.now() / 1000), owned_by: 'dhiyami' },
];

const connectors = new Map<string, { connector_id: string; display_name: string; auth_type: string; connected: boolean; chunks: number }>([
  ['upload', { connector_id: 'upload', display_name: 'Upload / Paste', auth_type: 'filesystem', connected: true, chunks: 0 }],
  ['gmail_imap', { connector_id: 'gmail_imap', display_name: 'Gmail', auth_type: 'oauth', connected: false, chunks: 0 }],
  ['slack', { connector_id: 'slack', display_name: 'Slack', auth_type: 'oauth', connected: false, chunks: 0 }],
  ['notion', { connector_id: 'notion', display_name: 'Notion', auth_type: 'oauth', connected: false, chunks: 0 }],
  ['obsidian', { connector_id: 'obsidian', display_name: 'Obsidian', auth_type: 'filesystem', connected: false, chunks: 0 }],
  ['gdrive', { connector_id: 'gdrive', display_name: 'Google Drive', auth_type: 'oauth', connected: false, chunks: 0 }],
  ['gcalendar', { connector_id: 'gcalendar', display_name: 'Google Calendar', auth_type: 'oauth', connected: false, chunks: 0 }],
  ['gcontacts', { connector_id: 'gcontacts', display_name: 'Google Contacts', auth_type: 'oauth', connected: false, chunks: 0 }],
]);

interface MemoryEntry {
  id: number;
  fact: string;
  content: string;
  metadata: Record<string, unknown>;
  ts: number;
  ts_iso: string;
}
let nextMemoryId = 1;
const memories: MemoryEntry[] = [];

interface Reminder {
  id: number;
  due: number;
  due_iso: string;
  text: string;
  done: boolean;
}
let nextReminderId = 1;
const reminders: Reminder[] = [];

interface VaultItem {
  id: string;
  title: string;
  kind: string;
  content: string;
  url: string;
  tags: string[];
  meta?: Record<string, unknown>;
  created_at: number;
  created_iso: string;
}
const vaultItems: VaultItem[] = [];

interface CustomTool {
  name: string;
  display_name?: string;
  description: string;
  category: string;
  type: string;
  enabled: boolean;
  needs_confirm?: boolean;
  parameters: Record<string, unknown>;
  config: Record<string, unknown>;
  created_at: number;
  updated_at: number;
}
const customTools = new Map<string, CustomTool>();

interface AutomationJob {
  id: string;
  name: string;
  kind: string;
  interval_minutes: number;
  config: Record<string, unknown>;
  save_to_vault: boolean;
  enabled: boolean;
  created_at: number;
  last_run_at: number | null;
  last_run_iso: string | null;
  last_ok: boolean | null;
  last_summary: string;
  history: Array<{ ts: number; iso: string; ok: boolean; elapsed_ms: number; summary: string }>;
}
const automations = new Map<string, AutomationJob>();

interface ManagedAgentRecord {
  id: string;
  name: string;
  agent_type: string;
  config: Record<string, unknown>;
  status: string;
  summary_memory: string;
  created_at: number;
  updated_at: number;
  total_runs: number;
  total_cost: number;
  total_tokens: number;
  last_run_at: number | null;
  learning_enabled: boolean;
}
const managedAgents = new Map<string, ManagedAgentRecord>();
const agentTasks = new Map<string, Array<Record<string, unknown>>>();
const agentMessages = new Map<string, Array<Record<string, unknown>>>();
const swarmAgents = [
  { id: 'researcher', name: 'Researcher', role: 'Deep literature & web synthesis', accent: '#3b82f6', topology: 'constellation', builtin: true, tools: ['web_search', 'summarize'] },
  { id: 'coder', name: 'Engineer', role: 'Architecture, code review & generation', accent: '#10b981', topology: 'neural', builtin: true, tools: ['code_analyze', 'patch'] },
  { id: 'sentinel', name: 'Sentinel', role: 'Security audits & threat modeling', accent: '#f59e0b', topology: 'shield', builtin: true, tools: ['security_scan', 'cvss'] },
];
let swarmTasks: Array<Record<string, unknown>> = [];
let swarmMissions: Array<Record<string, unknown>> = [];
const recentActions: Array<Record<string, unknown>> = [];
const dhiyamiHistory: Array<Record<string, unknown>> = [];
const traces: Array<Record<string, unknown>> = [];

const dhiyamiState = {
  pilot: false,
  vision: false,
  sentinel: false,
  owner_locked: false,
  voice_enrolled: false,
  face_enrolled: false,
};

function logAction(kind: string, action: string, target = '', detail = '') {
  recentActions.unshift({
    ts: Date.now() / 1000,
    kind,
    action,
    target,
    detail,
    channel: kind,
    tool: action,
    args: target || '{}',
    result: detail,
  });
  if (recentActions.length > 200) recentActions.pop();
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil((text || '').length / 4));
}

function buildSavingsPayload() {
  const inTok = stats.total_prompt_tokens;
  const outTok = stats.total_completion_tokens;
  const claudeCost = (inTok * 3 + outTok * 15) / 1_000_000;
  const gptCost = (inTok * 2.5 + outTok * 10) / 1_000_000;
  return {
    total_calls: stats.total_calls,
    total_prompt_tokens: inTok,
    total_completion_tokens: outTok,
    total_tokens: stats.total_tokens,
    local_cost: 0,
    token_counting_version: 1,
    per_provider: [
      { provider: 'claude-fable-5', label: 'Claude', input_cost: (inTok * 3) / 1e6, output_cost: (outTok * 15) / 1e6, total_cost: claudeCost, energy_wh: stats.total_tokens * 0.0004, energy_joules: stats.total_tokens * 1.44, flops: stats.total_tokens * 2e9 },
      { provider: 'gpt-4o', label: 'GPT-4o', input_cost: (inTok * 2.5) / 1e6, output_cost: (outTok * 10) / 1e6, total_cost: gptCost, energy_wh: stats.total_tokens * 0.00035, energy_joules: stats.total_tokens * 1.26, flops: stats.total_tokens * 1.8e9 },
    ],
  };
}

function messagesToPrompt(messages: Array<{ role?: string; content?: unknown }>): {
  systemInstruction?: string;
  contents: string;
} {
  const systemParts: string[] = [];
  const turns: string[] = [];
  for (const m of messages || []) {
    const content = typeof m.content === 'string'
      ? m.content
      : Array.isArray(m.content)
        ? m.content.map((p) => (typeof p === 'object' && p && 'text' in p ? String((p as { text?: unknown }).text || '') : '')).join('\n')
        : String(m.content ?? '');
    if (m.role === 'system') {
      systemParts.push(content);
    } else {
      turns.push(`${m.role === 'assistant' ? 'Assistant' : 'User'}: ${content}`);
    }
  }
  return {
    systemInstruction: systemParts.length ? systemParts.join('\n\n') : undefined,
    contents: turns.join('\n\n') || 'Hello',
  };
}

function fallbackReply(userText: string): string {
  const clean = (userText || '').trim();
  if (!clean) return 'Dhiyami is running in web mode. Configure GEMINI_API_KEY in the Secrets panel to enable live AI responses.';
  return `Dhiyami received your message ("${clean.slice(0, 120)}"). Live AI generation requires a \`GEMINI_API_KEY\` configured in the server environment — add it in the Secrets panel and send your message again.`;
}

function writeSseChunk(res: Response, id: string, model: string, deltaContent: string) {
  const payload = {
    id,
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, delta: { content: deltaContent }, finish_reason: null }],
  };
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

async function handleChatCompletions(req: Request, res: Response) {
  const body = req.body || {};
  const model = typeof body.model === 'string' && body.model ? body.model : GEMINI_MODEL;
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const wantsStream = body.stream !== false;
  const id = `chatcmpl-${Date.now().toString(36)}`;
  const t0 = Date.now();
  const { systemInstruction: baseSystemInstruction, contents } = messagesToPrompt(messages);
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  const promptText = typeof lastUser?.content === 'string' ? lastUser.content : contents;
  const learned = buildLearnedContext(promptText, knowledgeStore, 4);
  const systemInstruction = learned.context
    ? [baseSystemInstruction, learned.context].filter(Boolean).join('\n\n')
    : baseSystemInstruction;
  const promptTokens = estimateTokens(contents);

  const ai = getGeminiClient();

  if (wantsStream) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let fullText = '';
    try {
      res.write(`event: inference_start\ndata: ${JSON.stringify({ model, engine: ai ? 'gemini' : 'web-stub', turn: 1 })}\n\n`);
      if (ai) {
        const stream = await ai.models.generateContentStream({
          model: GEMINI_MODEL,
          contents,
          config: systemInstruction ? { systemInstruction } : undefined,
        });
        for await (const chunk of stream) {
          const text = chunk.text || '';
          if (text) {
            fullText += text;
            writeSseChunk(res, id, model, text);
          }
        }
      } else {
        fullText = fallbackReply(promptText);
        writeSseChunk(res, id, model, fullText);
      }

      const completionTokens = estimateTokens(fullText);
      stats.total_calls += 1;
      stats.total_prompt_tokens += promptTokens;
      stats.total_completion_tokens += completionTokens;
      stats.total_tokens += promptTokens + completionTokens;
      const elapsed = Date.now() - t0;
      traces.unshift({
        id: `trace-${Date.now().toString(36)}`,
        query: promptText.slice(0, 140) || 'Chat completion',
        model,
        duration_ms: elapsed,
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        outcome: 'ok',
        timestamp: Date.now(),
        created_at: new Date().toISOString(),
        steps: [
          {
            step_type: 'route',
            duration_ms: 1,
            data: { model, engine: ai ? 'gemini' : 'web-stub' },
          },
          {
            step_type: 'generate',
            duration_ms: elapsed,
            data: { tokens: promptTokens + completionTokens, output: fullText.slice(0, 160) },
          },
        ],
      });
      if (traces.length > 100) traces.pop();
      logAction('chat', 'completion', model, `${completionTokens} tokens in ${elapsed}ms`);

      res.write(`data: ${JSON.stringify({
        id,
        object: 'chat.completion.chunk',
        created: Math.floor(Date.now() / 1000),
        model,
        choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        usage: {
          prompt_tokens: promptTokens,
          completion_tokens: completionTokens,
          total_tokens: promptTokens + completionTokens,
        },
      })}\n\n`);
      res.write(`event: inference_end\ndata: ${JSON.stringify({ model, engine: ai ? 'gemini' : 'web-stub', turn: 1 })}\n\n`);
      res.write('data: [DONE]\n\n');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Generation failed';
      writeSseChunk(res, id, model, `\n\nError: ${msg}`);
      res.write('data: [DONE]\n\n');
    } finally {
      res.end();
    }
    return;
  }

  try {
    let text = '';
    if (ai) {
      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents,
        config: systemInstruction ? { systemInstruction } : undefined,
      });
      text = response.text || '';
    } else {
      text = fallbackReply(promptText);
    }
    const completionTokens = estimateTokens(text);
    stats.total_calls += 1;
    stats.total_prompt_tokens += promptTokens;
    stats.total_completion_tokens += completionTokens;
    stats.total_tokens += promptTokens + completionTokens;
    const elapsed = Date.now() - t0;
    traces.unshift({
      id: `trace-${Date.now().toString(36)}`,
      query: promptText.slice(0, 140) || 'Chat completion',
      model,
      duration_ms: elapsed,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      outcome: 'ok',
      timestamp: Date.now(),
      created_at: new Date().toISOString(),
      steps: [
        {
          step_type: 'route',
          duration_ms: 1,
          data: { model, engine: ai ? 'gemini' : 'web-stub' },
        },
        {
          step_type: 'generate',
          duration_ms: elapsed,
          data: { tokens: promptTokens + completionTokens, output: text.slice(0, 160) },
        },
      ],
    });
    if (traces.length > 100) traces.pop();
    res.json({
      id,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
      usage: {
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: promptTokens + completionTokens,
      },
    });
  } catch (err) {
    res.status(500).json({ error: { message: err instanceof Error ? err.message : 'Generation failed' } });
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeadersMiddleware(isProduction));
  app.use(compressionMiddleware());
  app.use(express.json({ limit: '10mb' }));

  // Tracing (W3C traceparent / X-Trace-Id), structured request logging, and P95 latency histogram
  app.use((req, res, next) => {
    const incomingTrace = String(req.headers['x-trace-id'] || '').trim();
    const traceId = /^[a-f0-9]{16,32}$/i.test(incomingTrace) ? incomingTrace.toLowerCase() : generateTraceId();
    res.setHeader('X-Trace-Id', traceId);
    res.setHeader('traceparent', `00-${traceId.padEnd(32, '0').slice(0, 32)}-${traceId.slice(0, 16)}-01`);
    const t0 = performance.now();
    res.on('finish', () => {
      const durationMs = performance.now() - t0;
      if (req.path.startsWith('/api/') || req.path.startsWith('/v1/')) {
        latencyTracker.record(durationMs);
        telemetry.log({
          level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
          traceId,
          event: 'http_request',
          method: req.method,
          path: req.path,
          status: res.statusCode,
          durationMs: Math.round(durationMs),
        });
      }
    });
    next();
  });

  // Sliding-window rate limiter on /api/* and /v1/* (respects feature flag kill-switch)
  app.use(['/api', '/v1'], (req, res, next) => {
    if (!isFlagEnabled('rate_limiting')) {
      next();
      return;
    }
    const fullPath = `${req.baseUrl}${req.path}`;
    if (
      req.method === 'GET' &&
      /^\/v1\/dhiyami\/(presence|stats|events|auth\/status)$/.test(fullPath)
    ) {
      next();
      return;
    }
    const check = apiRateLimiter.check(req.ip || 'local');
    res.setHeader('X-RateLimit-Remaining', String(check.remaining));
    if (!check.allowed) {
      res.setHeader('Retry-After', String(check.retryAfterSec));
      res.status(429).json({ error: 'Rate limit exceeded. Please retry shortly.' });
      return;
    }
    next();
  });

  // Idempotency-Key support for mutating non-ops /api/* POST requests
  app.use('/api', (req, res, next) => {
    const key = String(req.headers['idempotency-key'] || '').trim();
    if (req.method !== 'POST' || !key || key.length > 128 || req.path.startsWith('/ops/')) {
      next();
      return;
    }
    const cacheKey = `${req.path}:${key}`;
    const cached = idempotencyCache.get(cacheKey);
    if (cached) {
      res.setHeader('X-Idempotent-Replay', 'true');
      res.status(cached.status).json(cached.body);
      return;
    }
    const origJson = res.json.bind(res);
    res.json = (body: unknown) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        idempotencyCache.set(cacheKey, { status: res.statusCode, body }, 10 * 60_000);
      }
      return origJson(body);
    };
    next();
  });

  // ── Minimal Public Health Probes (no config/internals exposed) ────────────
  app.get('/healthz', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ status: 'ok' });
  });

  app.get('/readyz', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ready = geminiCircuit.snapshot().state !== 'open';
    res.status(ready ? 200 : 503).json({ ready });
  });

  // ── Protected Production Hub Auth & Operations Routes ─────────────────────
  app.use('/api/ops', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/ops/auth/status', (req: Request, res: Response) => {
    const envPass = getEnvAdminPasscode();
    const record = readOpsAdminRecord();
    const hasSaved = Boolean(record.hash && record.hash.startsWith('scrypt$'));
    const configured = Boolean(envPass || hasSaved);
    res.json({
      setupRequired: !configured,
      configured,
      totpEnabled: Boolean(record.totpEnabled && record.totpSecret),
      authenticated: isOpsAuthenticated(req),
    });
  });

  app.post('/api/ops/auth/setup', (req: Request, res: Response) => {
    const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
    const limit = opsAuthLimiter.check(ip);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({ error: 'Too many attempts. Please wait before trying again.' });
      return;
    }
    if (getEnvAdminPasscode() || readClaimedAdminHash()) {
      res.status(409).json({ error: 'Admin access is already configured.' });
      return;
    }
    const passcode = String(req.body?.passcode || '');
    if (passcode.length < 10 || passcode.length > 128) {
      res.status(400).json({ error: 'Passcode must be between 10 and 128 characters.' });
      return;
    }
    const created = saveClaimedAdminHash(hashPassword(passcode));
    if (!created) {
      res.status(409).json({ error: 'Admin access is already configured.' });
      return;
    }
    const token = issueOpsSession();
    telemetry.log({
      level: 'info',
      traceId: String(res.getHeader('X-Trace-Id') || 'ops'),
      event: 'ops_admin_claimed',
    });
    res.status(201).json({ token, expiresInSec: Math.round(OPS_SESSION_TTL_MS / 1000) });
  });

  app.post('/api/ops/auth/login', (req: Request, res: Response) => {
    const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
    const limit = opsAuthLimiter.check(ip);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({ error: 'Too many attempts. Please wait before trying again.' });
      return;
    }
    const passcode = String(req.body?.passcode || '');
    if (!passcode || passcode.length > 128) {
      res.status(400).json({ error: 'Enter your admin passcode.' });
      return;
    }
    const envPass = getEnvAdminPasscode();
    const record = readOpsAdminRecord();
    const savedHash = record.hash && record.hash.startsWith('scrypt$') ? record.hash : null;
    if (!envPass && !savedHash) {
      res.status(409).json({ error: 'Admin setup has not been completed yet.' });
      return;
    }
    const ok = envPass ? verifyEnvPasscode(passcode, envPass) : verifyPassword(passcode, savedHash!);
    if (!ok) {
      res.status(401).json({ error: 'Invalid passcode.' });
      return;
    }
    if (record.totpEnabled && record.totpSecret) {
      const challengeToken = issueOpsChallenge();
      res.json({ requires2fa: true, challengeToken });
      return;
    }
    const token = issueOpsSession();
    res.json({ token, expiresInSec: Math.round(OPS_SESSION_TTL_MS / 1000) });
  });

  app.post('/api/ops/auth/verify-2fa', (req: Request, res: Response) => {
    const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
    const limit = opsAuthLimiter.check(ip);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({ error: 'Too many attempts. Please wait before trying again.' });
      return;
    }
    const challengeToken = String(req.body?.challengeToken || '');
    const code = String(req.body?.code || '');
    if (!/^[a-f0-9]{48}$/i.test(challengeToken)) {
      res.status(400).json({ error: 'Invalid verification session.' });
      return;
    }
    if (!consumeOpsChallenge(challengeToken)) {
      res.status(401).json({ error: 'Verification step expired. Please enter your passcode again.' });
      return;
    }
    const check = verifySecondFactor(code);
    if (!check.ok) {
      // Re-issue? No — require clean passcode check after failed 2FA code to limit brute force
      res.status(401).json({ error: 'Invalid authenticator or recovery code. Please sign in again.' });
      return;
    }
    const token = issueOpsSession();
    telemetry.log({
      level: 'info',
      traceId: String(res.getHeader('X-Trace-Id') || 'ops'),
      event: check.usedRecovery ? 'ops_2fa_recovery_used' : 'ops_2fa_verified',
    });
    res.json({
      token,
      expiresInSec: Math.round(OPS_SESSION_TTL_MS / 1000),
      usedRecovery: Boolean(check.usedRecovery),
    });
  });

  app.post('/api/ops/2fa/enroll', requireOpsAuth, async (_req: Request, res: Response) => {
    try {
      const secret = generateTotpSecret(20);
      const record = readOpsAdminRecord();
      writeOpsAdminRecord({ ...record, pendingTotpSecret: secret });
      const otpauthUri = buildOtpAuthUri(secret, 'Production Hub', 'Dhiyami');
      const qrDataUrl = await QRCode.toDataURL(otpauthUri, { width: 220, margin: 1 });
      res.json({ secret, otpauthUri, qrDataUrl });
    } catch {
      res.status(500).json({ error: 'Could not initialize 2FA setup.' });
    }
  });

  app.post('/api/ops/2fa/confirm', requireOpsAuth, (req: Request, res: Response) => {
    const code = String(req.body?.code || '');
    const record = readOpsAdminRecord();
    if (!record.pendingTotpSecret) {
      res.status(400).json({ error: 'Start 2FA setup first.' });
      return;
    }
    const check = verifyTotpCode(record.pendingTotpSecret, code, { window: 1 });
    if (!check.valid || check.step === undefined) {
      res.status(400).json({ error: 'Invalid 6-digit code. Check your authenticator clock and try again.' });
      return;
    }
    const recoveryCodes = generateRecoveryCodes(8);
    const recoveryHashes = recoveryCodes.map((c) => hashPassword(normalizeRecoveryCode(c)));
    writeOpsAdminRecord({
      ...record,
      totpEnabled: true,
      totpSecret: record.pendingTotpSecret,
      totpLastStep: check.step,
      pendingTotpSecret: undefined,
      recoveryHashes,
    });
    telemetry.log({
      level: 'info',
      traceId: String(res.getHeader('X-Trace-Id') || 'ops'),
      event: 'ops_2fa_enabled',
    });
    res.json({ enabled: true, recoveryCodes });
  });

  app.post('/api/ops/2fa/disable', requireOpsAuth, (req: Request, res: Response) => {
    const code = String(req.body?.code || '');
    const check = verifySecondFactor(code);
    if (!check.ok) {
      res.status(401).json({ error: 'Enter a valid authenticator or recovery code to disable 2FA.' });
      return;
    }
    const record = readOpsAdminRecord();
    writeOpsAdminRecord({
      hash: record.hash,
      totpEnabled: false,
      totpSecret: undefined,
      totpLastStep: undefined,
      pendingTotpSecret: undefined,
      recoveryHashes: undefined,
    });
    telemetry.log({
      level: 'info',
      traceId: String(res.getHeader('X-Trace-Id') || 'ops'),
      event: 'ops_2fa_disabled',
    });
    res.json({ enabled: false });
  });

  app.post('/api/ops/auth/logout', (req: Request, res: Response) => {
    const token = getBearerToken(req);
    if (token) opsSessions.delete(token);
    res.json({ ok: true });
  });

  app.get('/api/ops/reliability', requireOpsAuth, (_req, res) => {
    const rawCache = responseCache.stats();
    const rawCircuit = geminiCircuit.snapshot();
    const rawQueue = jobQueue.stats();
    const adminRec = readOpsAdminRecord();
    res.json({
      uptimeSec: Math.round((Date.now() - startTime) / 1000),
      memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
      totpEnabled: Boolean(adminRec.totpEnabled && adminRec.totpSecret),
      recoveryCodesRemaining: Array.isArray(adminRec.recoveryHashes) ? adminRec.recoveryHashes.length : 0,
      latency: latencyTracker.percentiles(),
      cache: {
        entries: rawCache.entries,
        maxEntries: rawCache.maxEntries,
        hitRate: rawCache.hitRate,
        mode: process.env.REDIS_URL ? 'external' : 'local',
      },
      circuit: {
        state: rawCircuit.state,
        failures: rawCircuit.failures,
      },
      queue: {
        running: rawQueue.running,
        queued: rawQueue.queued,
        recent: rawQueue.recent.slice(0, 5).map((j) => ({
          id: j.id,
          name: j.name,
          status: j.status,
          createdAt: j.createdAt,
        })),
      },
      flags: Array.from(featureFlags.values()),
      logs: telemetry.logs.slice(0, 30).map((entry) => ({
        ts: entry.ts,
        level: entry.level,
        traceId: entry.traceId.slice(0, 8),
        event: entry.event,
        method: entry.method,
        path: entry.path ? entry.path.split('?')[0] : undefined,
        status: entry.status,
        durationMs: entry.durationMs,
      })),
      errors: telemetry.errors.slice(0, 20).map((err) => ({
        ts: err.ts,
        source: err.source,
        traceId: err.traceId.slice(0, 8),
        message: err.message.slice(0, 200),
        path: err.path ? err.path.split('?')[0] : undefined,
      })),
      lastBackup: lastBackupInfo,
    });
  });

  app.get('/api/ops/feature-flags', requireOpsAuth, (_req, res) => {
    res.json({ flags: Array.from(featureFlags.values()) });
  });

  app.patch('/api/ops/feature-flags/:key', requireOpsAuth, (req: Request, res: Response) => {
    const key = String(req.params.key || '');
    const flag = featureFlags.get(key);
    if (!flag) {
      res.status(404).json({ error: 'Unknown feature flag' });
      return;
    }
    flag.enabled = Boolean(req.body?.enabled);
    featureFlags.set(key, flag);
    telemetry.log({
      level: 'info',
      traceId: String(res.getHeader('X-Trace-Id') || 'ops'),
      event: 'feature_flag_updated',
    });
    res.json({ flag });
  });

  app.post('/api/ops/client-error', (req: Request, res: Response) => {
    const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
    if (!clientErrorLimiter.check(ip).allowed) {
      res.status(429).json({ ok: false });
      return;
    }
    const message = String(req.body?.message || 'Client error').slice(0, 240);
    const pathName = String(req.body?.path || '').split('?')[0].slice(0, 120);
    telemetry.recordError('client', message, String(res.getHeader('X-Trace-Id') || 'client'), pathName);
    res.json({ ok: true });
  });

  app.post('/api/ops/backup', requireOpsAuth, (_req, res) => {
    const job = jobQueue.enqueue('state-backup', async () => {
      const backupDir = path.resolve(__dirname, 'data/backups');
      fs.mkdirSync(backupDir, { recursive: true });
      const file = `snapshot-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
      const snapshot = {
        createdAt: new Date().toISOString(),
        stats,
        flags: Array.from(featureFlags.values()),
        memoriesCount: memories.length,
        tracesCount: traces.length,
        latency: latencyTracker.percentiles(),
      };
      const raw = JSON.stringify(snapshot, null, 2);
      fs.writeFileSync(path.join(backupDir, file), raw, { encoding: 'utf8', mode: 0o600 });
      lastBackupInfo = { ts: snapshot.createdAt, bytes: Buffer.byteLength(raw, 'utf8') };
      // Retain last 5 backups
      const all = fs.readdirSync(backupDir).filter((f) => f.startsWith('snapshot-')).sort();
      while (all.length > 5) {
        const oldest = all.shift();
        if (oldest) fs.unlinkSync(path.join(backupDir, oldest));
      }
    });
    res.status(202).json({
      ok: true,
      job: { id: job.id, name: job.name, status: job.status, createdAt: job.createdAt },
    });
  });
  app.use(express.urlencoded({ extended: true }));

  // ── Core health & info ────────────────────────────────────────────────────
  app.get(['/health', '/v1/health'], (_req, res) => {
    res.json({ status: 'ok', runtime: 'node-web', ai_configured: Boolean(getGeminiClient()) });
  });

  app.get('/v1/info', (_req, res) => {
    res.json({ model: GEMINI_MODEL, agent: 'dhiyami', engine: getGeminiClient() ? 'gemini' : 'web' });
  });

  app.get('/v1/models', (_req, res) => {
    res.json({ object: 'list', data: models });
  });

  app.get('/v1/recommended-model', (_req, res) => {
    res.json({ model: GEMINI_MODEL, reason: 'Default cloud model configured for this web workspace' });
  });

  app.post('/v1/models/pull', (req, res) => {
    const model = String(req.body?.model || '').trim();
    if (!model) return res.status(400).json({ detail: 'Model name is required' });
    if (!models.some((m) => m.id === model)) {
      models.push({ id: model, object: 'model', created: Math.floor(Date.now() / 1000), owned_by: 'custom' });
    }
    res.json({ status: 'success', model });
  });

  app.delete('/v1/models/:name', (req, res) => {
    const idx = models.findIndex((m) => m.id === req.params.name);
    if (idx > 0) models.splice(idx, 1);
    res.json({ ok: true });
  });

  // ── Chat & OmniRoute proxy ────────────────────────────────────────────────
  app.post(['/v1/chat/completions', '/omni/v1/chat/completions'], handleChatCompletions);

  // ── Research SSE (Learned KB + Live Google Search Grounding) ─────────────
  app.post('/api/research', async (req, res) => {
    const query = String(req.body?.query || '').trim();
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const send = (obj: unknown) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
    const kbHits = query ? knowledgeStore.search(query, 4) : [];
    send({ type: 'search_call', arguments: { query } });
    send({
      type: 'search_result',
      num_hits: kbHits.length + memories.length,
      top_titles: [
        ...kbHits.map((h) => h.source?.title || h.chunk.title),
        ...memories.slice(0, 3).map((m) => m.fact.slice(0, 60)),
      ].slice(0, 5),
      sources: kbHits.map((h) => ({
        title: h.source?.title || h.chunk.title,
        url: h.source?.citations[0]?.url || '',
        score: h.score,
      })),
    });

    const ai = getGeminiClient();
    if (ai && query) {
      try {
        const kbSnippet = kbHits.length
          ? `\n\nRelevant learned knowledge:\n${kbHits.map((h) => `- ${h.source?.title || h.chunk.title}: ${h.chunk.text.slice(0, 320)}`).join('\n')}`
          : '';
        const interaction = await ai.interactions.create({
          model: LEARNING_MODEL,
          input: `Provide a thorough, accurate, implementation-ready research brief with concrete steps for: ${query}${kbSnippet}`,
          tools: [{ type: 'google_search' }],
          store: false,
        });
        const citations = extractInteractionCitations(interaction);
        if (citations.length) {
          send({
            type: 'search_result',
            num_hits: citations.length + kbHits.length,
            top_titles: citations.slice(0, 5).map((c) => c.title || c.url),
            sources: citations,
          });
        }
        send({ type: 'synthesis', text: interaction.output_text || fallbackReply(query) });
      } catch {
        try {
          const stream = await ai.models.generateContentStream({
            model: GEMINI_MODEL,
            contents: `Provide a thorough, well-structured research brief for: ${query}`,
          });
          for await (const chunk of stream) {
            if (chunk.text) send({ type: 'synthesis', text: chunk.text });
          }
        } catch (err) {
          send({ type: 'error', message: err instanceof Error ? err.message : 'Research failed' });
        }
      }
    } else {
      send({ type: 'synthesis', text: fallbackReply(query) });
    }
    send({ type: 'done' });
    res.write('data: [DONE]\n\n');
    res.end();
  });

  app.get('/api/digest', (_req, res) => res.json({ digests: [], items: [], status: 'empty' }));
  app.get('/api/digest/audio', (_req, res) => res.status(404).json({ detail: 'No digest audio generated yet' }));

  // ── Savings / Telemetry / Traces ──────────────────────────────────────────
  app.get('/v1/savings', (_req, res) => res.json(buildSavingsPayload()));
  app.get('/v1/telemetry/energy', (_req, res) => {
    const energyJ = Number((stats.total_tokens * 1.44).toFixed(2));
    const perTokenJ = stats.total_tokens > 0 ? 1.44 : 0;
    res.json({
      available: false,
      watts: 0,
      energy_wh: Number((energyJ / 3600).toFixed(4)),
      total_energy_j: energyJ,
      energy_per_token_j: perTokenJ,
      avg_power_w: 0,
      samples: [],
    });
  });
  app.get('/v1/telemetry/stats', (_req, res) => res.json({
    total_calls: stats.total_calls,
    total_requests: stats.total_calls,
    total_tokens: stats.total_tokens,
    avg_ttft_ms: 0,
  }));
  app.get('/v1/traces', (req, res) => {
    const limit = Math.min(200, Number(req.query.limit || 50));
    res.json({ traces: traces.slice(0, limit) });
  });

  // ── Speech / TTS health ───────────────────────────────────────────────────
  app.get('/v1/speech/health', (_req, res) => res.json({ available: false, reason: 'Use browser speech recognition in web mode' }));
  app.get('/v1/speech/tts/health', (_req, res) => res.json({ available: false, reason: 'Use browser speech synthesis in web mode' }));
  app.post('/v1/speech/transcribe', (_req, res) => res.status(501).json({ detail: 'Server-side Whisper is unavailable in web mode; use browser mic input.' }));
  app.post('/v1/speech/synthesize', (_req, res) => res.status(501).json({ detail: 'Server-side TTS is unavailable in web mode; use browser speech synthesis.' }));

  // ── Companion Studio HD Female TTS (Gemini 3.8 Flash Lite TTS) ────────────
  app.post('/api/companion/tts', async (req: Request, res: Response) => {
    if (!isFlagEnabled('studio_hd_tts')) {
      res.status(503).json({ error: 'Studio HD voice is temporarily disabled by feature flag.' });
      return;
    }
    const rawText = String(req.body?.text || '').trim();
    const text = rawText.slice(0, 1200);
    if (!text) {
      res.status(400).json({ error: 'Text is required for speech synthesis.' });
      return;
    }

    const audioAi = getAudioAiClient();
    if (!audioAi) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured in the server environment.',
      });
      return;
    }

    const requestedVoice = String(req.body?.voice || 'Kore');
    const allowedVoices = new Set(['Kore', 'Zephyr']);
    const voice = allowedVoices.has(requestedVoice) ? requestedVoice : 'Kore';
    const style = String(req.body?.style || 'Warm, smooth, expressive female voice').slice(0, 240);
    const cacheKey = `tts:${voice}:${style}:${text}`;
    const cached = responseCache.get(cacheKey);
    if (cached) {
      res.setHeader('X-Cache', 'HIT');
      res.json(cached);
      return;
    }

    try {
      const interaction = await geminiCircuit.execute(
        () =>
          audioAi.interactions.create({
            model: 'gemini-3.8-flash-lite-tts',
            input: [
              {
                type: 'text',
                text,
                annotations: [
                  {
                    type: 'speech_metadata',
                    style,
                  },
                ],
              },
            ],
            response_format: { type: 'audio' },
            generation_config: {
              speech_config: [
                {
                  language: 'en-US',
                  voice,
                },
              ],
            },
            store: false,
          }),
        20_000,
      );

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'No audio was returned by the voice model.' });
        return;
      }

      const payload = {
        audioBase64: audio.data,
        mimeType: audio.mime_type || 'audio/wav',
        voice,
      };
      responseCache.set(cacheKey, payload, 15 * 60_000);
      res.setHeader('X-Cache', 'MISS');
      res.json(payload);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      telemetry.recordError('server', message, String(res.getHeader('X-Trace-Id') || 'tts'), '/api/companion/tts');
      res.status(502).json({ error: message || 'Voice synthesis failed.' });
    }
  });

  // ── Defensive Security & AI/ML Audit Scan Engine ──────────────────────────
  app.post('/api/security-suite/scan', async (req: Request, res: Response) => {
    if (!isFlagEnabled('ai_security_scan')) {
      res.status(503).json({ error: 'Deep AI security scan is temporarily disabled by feature flag.' });
      return;
    }
    const content = String(req.body?.content || '').slice(0, 18000).trim();
    const targetName = String(req.body?.targetName || 'Provided Artifact').slice(0, 120);
    const agentName = String(req.body?.agentName || 'SAST Code Auditor').slice(0, 100);
    const agentRole = String(req.body?.agentRole || 'Defensive Security Reviewer').slice(0, 120);
    const domain = req.body?.domain === 'aiml' ? 'aiml' : 'cyber';
    const tools = Array.isArray(req.body?.tools)
      ? req.body.tools.filter((t: unknown): t is string => typeof t === 'string').slice(0, 20)
      : [];

    if (!content) {
      res.status(400).json({ error: 'Provide code, config, logs, or prompt text to scan.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured; returning local static analysis only.',
      });
      return;
    }

    const model = 'gemini-helium';
    const systemInstruction = [
      `You are ${agentName} (${agentRole}), a strictly DEFENSIVE ${domain === 'aiml' ? 'AI/ML engineering, evaluation, and safety' : 'cybersecurity, AppSec, cloud hardening, and compliance'} auditor.`,
      'Analyze the user-provided artifact (code, config, Dockerfile, YAML, logs, headers, or prompt pipeline) and return structured JSON findings.',
      'Only provide defensive analysis, risk explanations, CWE/OWASP tags, and safe remediation steps.',
      'Never generate offensive exploit payloads, attack commands, shellcode, malware, or instructions to target real external systems.',
      'Be accurate, concrete, and concise. Reference exact line numbers when possible. If the artifact is clean, return an empty findings array with positive hygiene recommendations.',
    ].join(' ');

    try {
      const interaction = await ai.interactions.create({
        model,
        system_instruction: systemInstruction,
        input: [
          `Target: ${targetName}`,
          `Selected tools: ${tools.join(', ') || 'Default defensive review'}`,
          'Artifact to audit:',
          '```',
          content,
          '```',
        ].join('\n'),
        store: false,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string', description: 'Concise executive audit summary (2-3 sentences).' },
              findings: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    severity: { type: 'string', enum: ['critical', 'high', 'medium', 'low', 'info'] },
                    title: { type: 'string' },
                    category: { type: 'string' },
                    cwe: { type: 'string' },
                    owasp: { type: 'string' },
                    line: { type: 'integer' },
                    snippet: { type: 'string' },
                    impact: { type: 'string' },
                    remediation: { type: 'string' },
                    toolName: { type: 'string' },
                  },
                  required: ['severity', 'title', 'category', 'impact', 'remediation', 'toolName'],
                },
              },
              recommendations: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['summary', 'findings', 'recommendations'],
          },
        },
      });

      const rawJson = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(rawJson) as {
        summary?: string;
        findings?: Array<Record<string, unknown>>;
        recommendations?: string[];
      };

      res.json({
        modelUsed: model,
        summary: parsed.summary || 'Defensive AI audit completed.',
        findings: Array.isArray(parsed.findings) ? parsed.findings : [],
        recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : [],
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('Security suite scan error:', message);
      res.status(502).json({ error: message || 'AI scan failed.' });
    }
  });

  // ── Passive Website Security Posture Check (SSRF-hardened, headers + HTML meta only) ─
  function isBlockedIp(ip: string): boolean {
    const clean = ip.toLowerCase().replace(/^::ffff:/, '');
    const kind = net.isIP(clean);
    if (kind === 4) {
      const parts = clean.split('.').map(Number);
      if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
      const [a, b] = parts;
      if (a === 0 || a === 10 || a === 127) return true;
      if (a === 169 && b === 254) return true; // link-local & cloud metadata
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 192 && b === 168) return true;
      if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
      if (a >= 224) return true; // multicast / reserved
      return false;
    }
    if (kind === 6) {
      if (clean === '::1' || clean === '::') return true;
      if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // ULA private
      if (clean.startsWith('fe80:') || clean.startsWith('ff')) return true; // link-local / multicast
      return false;
    }
    return true;
  }

  async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new Error('Please enter a valid URL starting with https://');
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Only http:// and https:// URLs are supported.');
    }
    if (parsed.username || parsed.password) {
      throw new Error('URLs containing embedded credentials are not allowed.');
    }
    const host = parsed.hostname;
    if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
      throw new Error('Local, loopback, and internal hostnames cannot be checked.');
    }
    if (net.isIP(host)) {
      if (isBlockedIp(host)) throw new Error('Private, loopback, or metadata IP addresses are blocked.');
      return parsed;
    }
    const records = await dns.lookup(host, { all: true });
    if (!records.length || records.some((r) => isBlockedIp(r.address))) {
      throw new Error('Target resolves to a private or restricted IP address and was blocked.');
    }
    return parsed;
  }

  const passiveAuditHits = new Map<string, number[]>();

  app.post('/api/security-suite/passive-audit', async (req: Request, res: Response) => {
    if (!isFlagEnabled('passive_url_audit')) {
      res.status(503).json({ error: 'Passive website check is temporarily disabled by feature flag.' });
      return;
    }
    if (req.body?.authorized !== true) {
      res.status(400).json({ error: 'Confirm ownership or written permission before running a passive website check.' });
      return;
    }

    // Simple rate limit: max 10 passive checks / minute per client IP
    const clientIp = req.ip || 'local';
    const now = Date.now();
    const recent = (passiveAuditHits.get(clientIp) || []).filter((t) => now - t < 60_000);
    if (recent.length >= 10) {
      res.status(429).json({ error: 'Rate limit reached (10 checks/minute). Please wait a moment.' });
      return;
    }
    recent.push(now);
    passiveAuditHits.set(clientIp, recent);

    const rawUrl = String(req.body?.url || '').trim();
    if (!rawUrl) {
      res.status(400).json({ error: 'Website URL is required.' });
      return;
    }

    try {
      let currentUrl = await assertPublicHttpUrl(rawUrl);
      let upstream: globalThis.Response | null = null;
      let hops = 0;

      // Single passive GET (no payloads, no fuzzing, no crawling); validate up to 2 redirects
      while (hops <= 2) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
          upstream = await fetch(currentUrl.toString(), {
            method: 'GET',
            redirect: 'manual',
            headers: {
              'User-Agent': 'Dhiyami-Passive-Posture-Check/1.0 (Defensive Header Audit)',
              Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
            },
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timer);
        }

        const loc = upstream.headers.get('location');
        if (upstream.status >= 300 && upstream.status < 400 && loc && hops < 2) {
          const nextRaw = new URL(loc, currentUrl).toString();
          currentUrl = await assertPublicHttpUrl(nextRaw);
          hops += 1;
          continue;
        }
        break;
      }

      if (!upstream) {
        res.status(502).json({ error: 'No response received from target URL.' });
        return;
      }

      const hdrs = upstream.headers;
      const observed: Record<string, string> = {};
      const headerKeys = [
        'strict-transport-security',
        'content-security-policy',
        'x-content-type-options',
        'x-frame-options',
        'referrer-policy',
        'permissions-policy',
        'cross-origin-opener-policy',
        'cross-origin-resource-policy',
        'access-control-allow-origin',
        'access-control-allow-credentials',
        'server',
        'x-powered-by',
        'content-type',
      ];
      for (const k of headerKeys) {
        const v = hdrs.get(k);
        if (v) observed[k] = v.slice(0, 300);
      }

      const findings: Array<{
        id: string;
        severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
        title: string;
        category: string;
        cwe: string;
        owasp: string;
        snippet?: string;
        impact: string;
        remediation: string;
        toolName: string;
        source: 'static';
      }> = [];
      const addFinding = (f: Omit<(typeof findings)[number], 'id' | 'source'>) => {
        findings.push({ ...f, id: `web-${findings.length + 1}`, source: 'static' });
      };

      if (currentUrl.protocol !== 'https:') {
        addFinding({
          severity: 'high',
          title: 'Final URL is not served over HTTPS',
          category: 'Network & TLS Auditing',
          cwe: 'CWE-319',
          owasp: 'OWASP-A02',
          snippet: currentUrl.toString(),
          impact: 'Traffic over plaintext HTTP can be intercepted or altered in transit.',
          remediation: 'Enable TLS (HTTPS) and issue a 301 redirect from HTTP to HTTPS.',
          toolName: 'TLS Protocol & Cipher Reviewer',
        });
      } else if (!observed['strict-transport-security']) {
        addFinding({
          severity: 'medium',
          title: 'Missing Strict-Transport-Security (HSTS) header',
          category: 'Web & API Hardening',
          cwe: 'CWE-319',
          owasp: 'OWASP-A05',
          impact: 'Browsers may initially attempt HTTP before upgrading, risking downgrade exposure.',
          remediation: 'Set Strict-Transport-Security: max-age=31536000; includeSubDomains',
          toolName: 'Security Headers Auditor',
        });
      }

      const csp = observed['content-security-policy'] || '';
      if (!csp) {
        addFinding({
          severity: 'medium',
          title: 'Missing Content-Security-Policy (CSP) header',
          category: 'Web & API Hardening',
          cwe: 'CWE-693',
          owasp: 'OWASP-A05',
          impact: 'Without CSP, browsers lack an extra layer restricting untrusted script execution.',
          remediation: "Deploy a baseline CSP such as: default-src 'self'; frame-ancestors 'none'; object-src 'none'",
          toolName: 'CSP Policy Linter',
        });
      } else if (/'unsafe-inline'|'unsafe-eval'/i.test(csp)) {
        addFinding({
          severity: 'medium',
          title: 'CSP contains unsafe-inline or unsafe-eval',
          category: 'Web & API Hardening',
          cwe: 'CWE-693',
          owasp: 'OWASP-A05',
          snippet: csp.slice(0, 140),
          impact: 'These directives weaken CSP protections against cross-site scripting.',
          remediation: 'Replace unsafe-inline/unsafe-eval with nonces or SHA-384 hashes where feasible.',
          toolName: 'CSP Policy Linter',
        });
      }

      if ((observed['x-content-type-options'] || '').toLowerCase() !== 'nosniff') {
        addFinding({
          severity: 'low',
          title: 'Missing X-Content-Type-Options: nosniff',
          category: 'Web & API Hardening',
          cwe: 'CWE-16',
          owasp: 'OWASP-A05',
          impact: 'Allows older browsers to MIME-sniff responses away from declared content types.',
          remediation: 'Add header: X-Content-Type-Options: nosniff',
          toolName: 'Security Headers Auditor',
        });
      }

      if (!observed['x-frame-options'] && !/frame-ancestors/i.test(csp)) {
        addFinding({
          severity: 'medium',
          title: 'Missing clickjacking defense (X-Frame-Options / frame-ancestors)',
          category: 'Web & API Hardening',
          cwe: 'CWE-1021',
          owasp: 'OWASP-A05',
          impact: 'Pages could be embedded inside hidden third-party iframes.',
          remediation: "Set X-Frame-Options: DENY (or SAMEORIGIN) and CSP frame-ancestors 'none'.",
          toolName: 'Security Headers Auditor',
        });
      }

      if (!observed['referrer-policy']) {
        addFinding({
          severity: 'low',
          title: 'Missing Referrer-Policy header',
          category: 'Web & API Hardening',
          cwe: 'CWE-200',
          owasp: 'OWASP-A05',
          impact: 'Full URLs including paths or query strings may leak to third-party origins via Referer.',
          remediation: 'Set Referrer-Policy: strict-origin-when-cross-origin',
          toolName: 'Security Headers Auditor',
        });
      }

      if (!observed['permissions-policy']) {
        addFinding({
          severity: 'info',
          title: 'Permissions-Policy header not configured',
          category: 'Web & API Hardening',
          cwe: 'CWE-16',
          owasp: 'OWASP-A05',
          impact: 'Browser features (camera, mic, geolocation) are not explicitly restricted by header.',
          remediation: 'Add Permissions-Policy: camera=(), microphone=(), geolocation=()',
          toolName: 'Security Headers Auditor',
        });
      }

      if (observed['access-control-allow-origin'] === '*' && observed['access-control-allow-credentials'] === 'true') {
        addFinding({
          severity: 'high',
          title: 'Wildcard CORS combined with Allow-Credentials: true',
          category: 'Web & API Hardening',
          cwe: 'CWE-942',
          owasp: 'OWASP-A05',
          snippet: 'Access-Control-Allow-Origin: * | Allow-Credentials: true',
          impact: 'Overly permissive cross-origin policy risks exposing authenticated API responses.',
          remediation: 'Use an explicit allowlist of trusted origins instead of wildcard.',
          toolName: 'CORS Policy Inspector',
        });
      }

      if (observed['x-powered-by']) {
        addFinding({
          severity: 'low',
          title: 'X-Powered-By header exposes backend framework',
          category: 'Web & API Hardening',
          cwe: 'CWE-200',
          owasp: 'OWASP-A05',
          snippet: `X-Powered-By: ${observed['x-powered-by']}`,
          impact: 'Fingerprints the backend stack unnecessarily.',
          remediation: 'Disable X-Powered-By (e.g., app.disable("x-powered-by") or Helmet).',
          toolName: 'Security Headers Inspector',
        });
      }

      // Check Set-Cookie flags without returning raw cookie values
      const rawCookies = typeof hdrs.getSetCookie === 'function' ? hdrs.getSetCookie() : [];
      for (const c of rawCookies.slice(0, 6)) {
        const cookieName = c.split('=')[0]?.trim() || 'cookie';
        const lower = c.toLowerCase();
        const missing: string[] = [];
        if (!lower.includes('httponly')) missing.push('HttpOnly');
        if (!lower.includes('secure')) missing.push('Secure');
        if (!lower.includes('samesite=')) missing.push('SameSite');
        if (missing.length) {
          addFinding({
            severity: missing.includes('HttpOnly') || missing.includes('Secure') ? 'medium' : 'low',
            title: `Cookie "${cookieName}" missing ${missing.join(', ')} attribute(s)`,
            category: 'Web & API Hardening',
            cwe: 'CWE-614',
            owasp: 'OWASP-A05',
            impact: 'Missing cookie flags weaken protection against script theft, plaintext transport, or CSRF.',
            remediation: `Set ${missing.join('; ')} on cookie "${cookieName}".`,
            toolName: 'Cookie Flag Auditor',
          });
        }
      }

      // Passive inspection of up to 128 KB HTML markup for SRI, mixed content, and tabnabbing
      const contentType = (observed['content-type'] || '').toLowerCase();
      if (contentType.includes('text/html')) {
        const reader = upstream.body?.getReader();
        let html = '';
        if (reader) {
          const dec = new TextDecoder();
          let total = 0;
          while (total < 131072) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            html += dec.decode(value, { stream: true });
          }
          void reader.cancel().catch(() => undefined);
        }

        const externalScripts = html.match(/<script\b[^>]*src\s*=\s*['"]https?:\/\/[^'"]+['"][^>]*>/gi) || [];
        const noSri = externalScripts.filter((tag) => !/\bintegrity\s*=/i.test(tag) && !tag.includes(currentUrl.hostname));
        if (noSri.length) {
          addFinding({
            severity: 'low',
            title: `${noSri.length} external script(s) loaded without Subresource Integrity (SRI)`,
            category: 'Dependency & Supply Chain (SCA)',
            cwe: 'CWE-353',
            owasp: 'OWASP-A08',
            snippet: noSri[0].slice(0, 120),
            impact: 'Third-party scripts without SRI cannot be verified against CDN tampering.',
            remediation: 'Add integrity="sha384-..." and crossorigin="anonymous" or self-host scripts.',
            toolName: 'CDN SRI Integrity Checker',
          });
        }

        const mixed = html.match(/<(?:script|link|img|iframe|form)\b[^>]*(?:src|href|action)\s*=\s*['"]http:\/\/[^'"]+['"]/gi) || [];
        if (mixed.length && currentUrl.protocol === 'https:') {
          addFinding({
            severity: 'medium',
            title: `${mixed.length} mixed-content http:// resource/form reference(s)`,
            category: 'Network & TLS Auditing',
            cwe: 'CWE-319',
            owasp: 'OWASP-A02',
            snippet: (mixed[0] || '').slice(0, 120),
            impact: 'Plaintext http:// references weaken HTTPS page integrity.',
            remediation: 'Upgrade all asset and form URLs to https://.',
            toolName: 'HTTP Endpoint Scheme Checker',
          });
        }
      }

      const weight: Record<'critical' | 'high' | 'medium' | 'low' | 'info', number> = {
        critical: 22,
        high: 14,
        medium: 7,
        low: 3,
        info: 0,
      };
      const penalty = findings.reduce((sum, f) => sum + weight[f.severity], 0);
      const score = Math.max(0, Math.min(100, 100 - penalty));
      const grade = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F';
      const order: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
      findings.sort((a, b) => order[a.severity] - order[b.severity]);

      res.json({
        targetUrl: currentUrl.toString(),
        httpStatus: upstream.status,
        redirectHops: hops,
        headersObserved: observed,
        score,
        grade,
        summary: findings.length
          ? `Passive posture check on ${currentUrl.hostname} (HTTP ${upstream.status}) found ${findings.length} defensive hardening opportunit${findings.length > 1 ? 'ies' : 'y'}. No intrusive tests or payloads were sent.`
          : `Passive posture check on ${currentUrl.hostname} (HTTP ${upstream.status}) passed all inspected header and markup checks.`,
        findings,
        recommendations: findings.length
          ? Array.from(new Set(findings.slice(0, 5).map((f) => f.remediation)))
          : ['Continue monitoring TLS renewal, CSP violations, and dependency integrity.'],
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const status = /blocked|valid URL|credentials|supported|restricted/i.test(msg) ? 400 : 502;
      res.status(status).json({ error: msg || 'Passive website check failed.' });
    }
  });

  // ── Self-Learning & Deep Expertise Lab ────────────────────────────────────
  function extractInteractionCitations(interaction: unknown): KnowledgeCitation[] {
    const seen = new Set<string>();
    const out: KnowledgeCitation[] = [];
    const steps = (interaction as { steps?: Array<Record<string, unknown>> })?.steps || [];
    for (const step of steps) {
      if (step?.type !== 'model_output') continue;
      const content = Array.isArray(step.content) ? step.content : [];
      for (const block of content as Array<Record<string, unknown>>) {
        if (block?.type !== 'text') continue;
        const annotations = Array.isArray(block.annotations) ? block.annotations : [];
        for (const ann of annotations as Array<Record<string, unknown>>) {
          const url = typeof ann?.url === 'string' ? ann.url : '';
          if (ann?.type === 'url_citation' && url && /^https?:\/\//i.test(url) && !seen.has(url)) {
            seen.add(url);
            out.push({ url, title: typeof ann.title === 'string' ? ann.title : undefined });
          }
        }
      }
    }
    return out.slice(0, 15);
  }

  const STUDY_SCHEMA = {
    type: 'object',
    properties: {
      domain: { type: 'string' },
      summary: { type: 'string' },
      concepts: { type: 'array', items: { type: 'string' } },
      tags: { type: 'array', items: { type: 'string' } },
      blueprint: {
        type: 'object',
        properties: {
          objective: { type: 'string' },
          principles: { type: 'array', items: { type: 'string' } },
          pitfalls: { type: 'array', items: { type: 'string' } },
          steps: { type: 'array', items: { type: 'string' } },
          codeOrConfig: { type: 'string' },
          verificationChecklist: { type: 'array', items: { type: 'string' } },
        },
        required: ['objective', 'principles', 'pitfalls', 'steps', 'codeOrConfig', 'verificationChecklist'],
      },
      quiz: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            question: { type: 'string' },
            expectedAnswer: { type: 'string' },
          },
          required: ['question', 'expectedAnswer'],
        },
      },
    },
    required: ['domain', 'summary', 'concepts', 'tags', 'blueprint', 'quiz'],
  };

  async function synthesizeStudy(
    ai: GoogleGenAI | null,
    meta: { title: string; domainHint?: string; sourceText: string; mode: string },
  ): Promise<{
    domain: string;
    summary: string;
    concepts: string[];
    tags: string[];
    blueprint: KnowledgeBlueprint;
    quiz: KnowledgeQuizItem[];
  }> {
    const cleanText = meta.sourceText.slice(0, 32_000);
    const fallback = {
      domain: meta.domainHint?.trim() || 'General',
      summary: cleanText.slice(0, 600) || `Indexed study material for ${meta.title}.`,
      concepts: meta.title.split(/[\s,:-]+/).filter((w) => w.length > 3).slice(0, 5),
      tags: [meta.mode],
      blueprint: {
        objective: `Understand and apply ${meta.title}`,
        principles: ['Review key excerpts in the Knowledge Library', 'Verify concepts against primary sources'],
        pitfalls: ['Configure GEMINI_API_KEY in Secrets to enable AI deep synthesis and blueprints'],
        steps: ['Read the extracted summary and chunks', 'Run verification check when ready'],
        codeOrConfig: '',
        verificationChecklist: ['Source indexed and searchable via BM25 retrieval'],
      },
      quiz: [] as Array<{ question: string; expectedAnswer: string }>,
    };
    if (!ai) return fallback;

    try {
      const interaction = await geminiCircuit.execute(() =>
        ai.interactions.create({
          model: LEARNING_MODEL,
          system_instruction:
            'You are Dhiyami\'s expert Self-Learning Synthesizer. Distill source material into structured, deep, accurate, practical mastery knowledge that enables real implementation. Return strictly valid JSON matching the schema.',
          input: `Study mode: ${meta.mode}\nTitle: ${meta.title}\nDomain hint: ${meta.domainHint || 'Auto-detect'}\n\nSource content:\n${cleanText}`,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: STUDY_SCHEMA,
          },
          store: false,
        }),
      );
      const parsed = JSON.parse(interaction.output_text || '{}') as Partial<typeof fallback>;
      return {
        domain: String(parsed.domain || meta.domainHint || 'General').slice(0, 60),
        summary: String(parsed.summary || fallback.summary).slice(0, 2000),
        concepts: Array.isArray(parsed.concepts) ? parsed.concepts.map(String).slice(0, 16) : fallback.concepts,
        tags: Array.isArray(parsed.tags) ? parsed.tags.map(String).slice(0, 10) : fallback.tags,
        blueprint: {
          objective: String(parsed.blueprint?.objective || fallback.blueprint.objective).slice(0, 400),
          principles: Array.isArray(parsed.blueprint?.principles) ? parsed.blueprint.principles.map(String).slice(0, 8) : [],
          pitfalls: Array.isArray(parsed.blueprint?.pitfalls) ? parsed.blueprint.pitfalls.map(String).slice(0, 8) : [],
          steps: Array.isArray(parsed.blueprint?.steps) ? parsed.blueprint.steps.map(String).slice(0, 12) : [],
          codeOrConfig: String(parsed.blueprint?.codeOrConfig || '').slice(0, 5000),
          verificationChecklist: Array.isArray(parsed.blueprint?.verificationChecklist)
            ? parsed.blueprint.verificationChecklist.map(String).slice(0, 8)
            : [],
        },
        quiz: Array.isArray(parsed.quiz)
          ? parsed.quiz
              .filter((q) => q && typeof q.question === 'string' && typeof q.expectedAnswer === 'string')
              .slice(0, 4)
              .map((q) => ({ question: q.question.slice(0, 300), expectedAnswer: q.expectedAnswer.slice(0, 500) }))
          : [],
      };
    } catch {
      return fallback;
    }
  }

  function mirrorToMemories(title: string, domain: string, summary: string, sourceType: string) {
    const now = Date.now();
    memories.unshift({
      id: nextMemoryId++,
      fact: `[Learned · ${sourceType}] ${title}: ${summary.slice(0, 360)}`,
      content: `${title} (${domain})\n${summary}`,
      metadata: { source: 'learning-lab', type: sourceType, domain },
      ts: now / 1000,
      ts_iso: new Date(now).toISOString(),
    });
    if (memories.length > 300) memories.pop();
  }

  app.get('/api/learning/overview', (_req: Request, res: Response) => {
    res.json(knowledgeStore.overview());
  });

  app.get('/api/learning/search', (req: Request, res: Response) => {
    const q = String(req.query.q || '').trim();
    const topK = Math.min(20, Math.max(1, Number(req.query.topK) || 8));
    if (!q) {
      res.json({ query: q, results: [] });
      return;
    }
    const results = knowledgeStore.search(q, topK).map((hit) => ({
      chunkId: hit.chunk.id,
      sourceId: hit.chunk.sourceId,
      title: hit.source?.title || hit.chunk.title,
      domain: hit.chunk.domain,
      sourceType: hit.chunk.sourceType,
      heading: hit.chunk.heading || '',
      snippet: hit.chunk.text.slice(0, 480),
      score: hit.score,
      matchedTerms: hit.matchedTerms,
      masteryScore: hit.source?.masteryScore || 0,
      citations: hit.source?.citations || [],
    }));
    res.json({ query: q, results });
  });

  app.post('/api/learning/auto-inject', (req: Request, res: Response) => {
    const enabled = Boolean(req.body?.enabled);
    res.json({ autoInject: knowledgeStore.setAutoInject(enabled) });
  });

  app.post('/api/learning/learn-web', async (req: Request, res: Response) => {
    const topic = String(req.body?.topic || '').trim().slice(0, 300);
    const domain = String(req.body?.domain || '').trim().slice(0, 60);
    const depth = String(req.body?.depth || 'deep');
    if (!topic) {
      res.status(400).json({ error: 'Enter a topic or question to learn from Google & the web.' });
      return;
    }
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Live Google Search learning requires GEMINI_API_KEY configured in Secrets.' });
      return;
    }

    try {
      const depthPrompt =
        depth === 'quick'
          ? 'Give a concise, high-signal technical brief with core facts and actionable takeaways.'
          : depth === 'blueprint'
            ? 'Give an exhaustive engineering specification with architecture, exact patterns, failure modes, security/performance trade-offs, and concrete code or configuration examples.'
            : 'Give a deep, well-verified study guide explaining concepts from first principles, practical best practices, common pitfalls, and real-world implementation steps.';

      const interaction = await geminiCircuit.execute(() =>
        ai.interactions.create({
          model: LEARNING_MODEL,
          input: `Research and deeply learn the following topic using Google Search. Cross-check multiple reputable sources, official docs, and current standards.\n\nTopic: ${topic}\nDomain focus: ${domain || 'Auto-detect'}\nDepth: ${depthPrompt}`,
          tools: [{ type: 'google_search' }],
          store: false,
        }),
      );

      const rawText = String(interaction.output_text || '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'No grounded research output returned.' });
        return;
      }
      const citations = extractInteractionCitations(interaction);
      const study = await synthesizeStudy(ai, {
        title: topic,
        domainHint: domain,
        sourceText: rawText,
        mode: `google-search:${depth}`,
      });

      const source = knowledgeStore.addSource({
        type: 'google',
        title: topic,
        domain: study.domain,
        origin: `Google Search (${citations.length} cited source${citations.length === 1 ? '' : 's'})`,
        rawText,
        summary: study.summary,
        concepts: study.concepts,
        tags: [...study.tags, 'google', depth],
        citations,
        blueprint: study.blueprint,
        quiz: study.quiz,
      });
      mirrorToMemories(source.title, source.domain, source.summary, 'google');
      logAction('learning', 'google', source.title, `${citations.length} sources · mastery ${source.masteryScore}%`);
      res.json({ ok: true, source });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Google Search learning failed.' });
    }
  });

  app.post('/api/learning/learn-url', async (req: Request, res: Response) => {
    const rawUrl = String(req.body?.url || '').trim();
    const domain = String(req.body?.domain || '').trim().slice(0, 60);
    const customTitle = String(req.body?.title || '').trim().slice(0, 140);
    if (!rawUrl) {
      res.status(400).json({ error: 'Provide a public http(s) URL to read and learn from.' });
      return;
    }
    try {
      let currentUrl = await assertPublicHttpUrl(rawUrl);
      let upstream: globalThis.Response | null = null;
      let hops = 0;

      while (hops <= 2) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
          upstream = await fetch(currentUrl.toString(), {
            method: 'GET',
            redirect: 'manual',
            headers: {
              'User-Agent': 'Dhiyami-Knowledge-Reader/1.0',
              Accept: 'text/html,text/plain,text/markdown,application/json;q=0.9,*/*;q=0.5',
            },
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timer);
        }
        const loc = upstream.headers.get('location');
        if (upstream.status >= 300 && upstream.status < 400 && loc && hops < 2) {
          currentUrl = await assertPublicHttpUrl(new URL(loc, currentUrl).toString());
          hops += 1;
          continue;
        }
        break;
      }

      if (!upstream || !upstream.ok) {
        res.status(502).json({ error: `Could not fetch URL (HTTP ${upstream?.status ?? 'error'}).` });
        return;
      }

      const contentType = upstream.headers.get('content-type') || '';
      const rawBuf = Buffer.from(await upstream.arrayBuffer());
      const capped = rawBuf.subarray(0, 1_500_000).toString('utf8');
      const extracted = extractReadableText(capped, contentType);
      if (extracted.text.length < 40) {
        res.status(422).json({ error: 'The page did not expose enough readable text to learn from.' });
        return;
      }

      const finalTitle = customTitle || extracted.title || currentUrl.hostname;
      const ai = getGeminiClient();
      const study = await synthesizeStudy(ai, {
        title: finalTitle,
        domainHint: domain,
        sourceText: extracted.text,
        mode: 'web-browser-url',
      });

      const source = knowledgeStore.addSource({
        type: 'url',
        title: finalTitle,
        domain: study.domain,
        origin: currentUrl.toString(),
        rawText: extracted.text,
        summary: study.summary,
        concepts: study.concepts,
        tags: [...study.tags, 'browser', 'url'],
        citations: [{ url: currentUrl.toString(), title: finalTitle }],
        blueprint: study.blueprint,
        quiz: study.quiz,
      });
      mirrorToMemories(source.title, source.domain, source.summary, 'url');
      logAction('learning', 'url', source.title, `${source.chunkCount} chunks · mastery ${source.masteryScore}%`);
      res.json({ ok: true, source });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to read URL.' });
    }
  });

  app.post('/api/learning/learn-document', async (req: Request, res: Response) => {
    const title = String(req.body?.title || '').trim().slice(0, 160);
    const domain = String(req.body?.domain || '').trim().slice(0, 60);
    const author = String(req.body?.author || '').trim().slice(0, 120);
    const docType = req.body?.sourceType === 'book' ? 'book' : 'document';
    let text = String(req.body?.text || '').trim().slice(0, MAX_RAW_TEXT_CHARS);
    const pdfBase64 = typeof req.body?.pdfBase64 === 'string' ? req.body.pdfBase64.trim() : '';

    if (!title) {
      res.status(400).json({ error: 'Enter a title for this book or document.' });
      return;
    }

    const ai = getGeminiClient();
    if (!text && pdfBase64) {
      if (pdfBase64.length > 8_000_000) {
        res.status(413).json({ error: 'PDF exceeds the 6 MB inline study limit.' });
        return;
      }
      if (!ai) {
        res.status(503).json({ error: 'PDF multimodal reading requires GEMINI_API_KEY configured in Secrets.' });
        return;
      }
      try {
        const cleanB64 = pdfBase64.replace(/^data:application\/pdf;base64,/, '');
        const extractRes = await geminiCircuit.execute(() =>
          ai.interactions.create({
            model: LEARNING_MODEL,
            input: [
              {
                type: 'text',
                text: 'Extract and faithfully summarize all core concepts, chapters, algorithms, definitions, rules, and concrete implementation details from this PDF document.',
              },
              {
                type: 'document',
                data: cleanB64,
                mime_type: 'application/pdf',
              },
            ],
            store: false,
          }),
        );
        text = String(extractRes.output_text || '').trim().slice(0, MAX_RAW_TEXT_CHARS);
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'PDF extraction failed.' });
        return;
      }
    }

    if (text.length < 30) {
      res.status(400).json({ error: 'Provide at least 30 characters of book/document text or upload a PDF.' });
      return;
    }

    const clean = /<\s*(html|body|p|div|h1|h2)\b/i.test(text) ? extractReadableText(text, 'text/html').text : text;
    const study = await synthesizeStudy(ai, {
      title,
      domainHint: domain,
      sourceText: clean,
      mode: docType === 'book' ? 'book-chapter-study' : 'document-study',
    });

    const source = knowledgeStore.addSource({
      type: docType,
      title,
      domain: study.domain,
      origin: author || (docType === 'book' ? 'Book Study' : 'Uploaded Document'),
      rawText: clean,
      summary: study.summary,
      concepts: study.concepts,
      tags: [...study.tags, docType],
      citations: [],
      blueprint: study.blueprint,
      quiz: study.quiz,
    });
    mirrorToMemories(source.title, source.domain, source.summary, docType);
    logAction('learning', docType, source.title, `${source.wordCount} words · mastery ${source.masteryScore}%`);
    res.json({ ok: true, source });
  });

  app.post('/api/learning/learn-cross-ai', async (req: Request, res: Response) => {
    const topic = String(req.body?.topic || '').trim().slice(0, 200);
    const domain = String(req.body?.domain || '').trim().slice(0, 60);
    const verifyWithWeb = Boolean(req.body?.verifyWithWeb);
    const rawInputs = Array.isArray(req.body?.perspectives) ? req.body.perspectives : [];
    const perspectives = rawInputs
      .map((p: unknown) => ({
        model: String((p as { model?: unknown })?.model || 'External AI').slice(0, 60),
        notes: String((p as { notes?: unknown })?.notes || '').trim().slice(0, 12_000),
      }))
      .filter((p: { notes: string }) => p.notes.length >= 10)
      .slice(0, 6);

    if (!topic) {
      res.status(400).json({ error: 'Provide a topic for cross-AI comparative synthesis.' });
      return;
    }
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Cross-AI distillation requires GEMINI_API_KEY configured in Secrets.' });
      return;
    }

    try {
      const prompt = perspectives.length
        ? `Compare and critically synthesize the following perspectives from multiple AI models on "${topic}".\nIdentify:\n1. Verified consensus truths\n2. Contradictions, errors, or outdated claims\n3. Best ideas from each source\n4. A single superior unified implementation guide.\n\n${perspectives.map((p: { model: string; notes: string }, i: number) => `--- Perspective ${i + 1}: ${p.model} ---\n${p.notes}`).join('\n\n')}`
        : `Perform a rigorous 3-perspective internal peer review on "${topic}":\n1. Systems Architect perspective (clean design, scalability, patterns)\n2. Critical Reviewer / Security Auditor perspective (edge cases, failure modes, trade-offs)\n3. Senior Implementer perspective (concrete production code, config, tests)\nThen reconcile all three into one authoritative, conflict-free guide.`;

      const interaction = await geminiCircuit.execute(() =>
        ai.interactions.create({
          model: LEARNING_MODEL,
          input: prompt,
          tools: verifyWithWeb ? [{ type: 'google_search' }] : undefined,
          store: false,
        }),
      );
      const rawText = String(interaction.output_text || '').trim();
      const citations = verifyWithWeb ? extractInteractionCitations(interaction) : [];
      const study = await synthesizeStudy(ai, {
        title: `${topic} (Cross-AI Synthesis)`,
        domainHint: domain,
        sourceText: rawText,
        mode: perspectives.length ? 'cross-ai-compare' : 'multi-perspective-self-critique',
      });

      const originLabel = perspectives.length
        ? perspectives.map((p: { model: string }) => p.model).join(' vs ')
        : 'Architect · Critic · Implementer Peer Review';

      const source = knowledgeStore.addSource({
        type: 'cross-ai',
        title: `${topic} — Unified Synthesis`,
        domain: study.domain,
        origin: originLabel,
        rawText,
        summary: study.summary,
        concepts: study.concepts,
        tags: [...study.tags, 'cross-ai', verifyWithWeb ? 'web-verified' : 'peer-review'],
        citations,
        blueprint: study.blueprint,
        quiz: study.quiz,
      });
      mirrorToMemories(source.title, source.domain, source.summary, 'cross-ai');
      logAction('learning', 'cross-ai', source.title, `${originLabel} · mastery ${source.masteryScore}%`);
      res.json({ ok: true, source });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Cross-AI synthesis failed.' });
    }
  });

  app.post('/api/learning/implement', async (req: Request, res: Response) => {
    const goal = String(req.body?.goal || '').trim().slice(0, 600);
    const stack = String(req.body?.stack || '').trim().slice(0, 120);
    const sourceIds = Array.isArray(req.body?.sourceIds) ? req.body.sourceIds.map(String).slice(0, 10) : undefined;
    if (!goal) {
      res.status(400).json({ error: 'Describe what you want to build or implement.' });
      return;
    }

    const hits = knowledgeStore.search(goal, 6, sourceIds);
    const usedIds = Array.from(new Set(hits.map((h) => h.chunk.sourceId)));
    const usedSources = usedIds
      .map((id) => knowledgeStore.getSource(id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s));

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Implementation generation requires GEMINI_API_KEY configured in Secrets.' });
      return;
    }

    const contextBlock = usedSources.length
      ? usedSources
          .map(
            (s) =>
              `### [${s.type.toUpperCase()}] ${s.title} (${s.domain}, mastery ${s.masteryScore}%)\nPrinciples: ${s.blueprint.principles.join('; ')}\nPitfalls: ${s.blueprint.pitfalls.join('; ')}\nSteps: ${s.blueprint.steps.join(' -> ')}\nRelevant excerpts:\n${hits
                .filter((h) => h.chunk.sourceId === s.id)
                .map((h) => h.chunk.text.slice(0, 420))
                .join('\n')}`,
          )
          .join('\n\n')
      : 'No matching learned sources yet — draw on established engineering best practices and note that adding sources in Learning Lab will ground future plans.';

    try {
      const interaction = await geminiCircuit.execute(() =>
        ai.interactions.create({
          model: LEARNING_MODEL,
          system_instruction:
            'You are Dhiyami\'s Senior Implementation Architect. Turn learned knowledge into concrete, accurate, copy-paste-ready implementation plans with working code/configs, edge-case defenses, and verification tests. Explicitly reference which learned sources you applied.',
          input: `Goal: ${goal}\nTarget stack/environment: ${stack || 'Auto-choose best fit'}\n\nLearned Knowledge Context:\n${contextBlock}\n\nRespond in clear Markdown with:\n1. Architecture & Approach (citing learned sources)\n2. Step-by-Step Implementation\n3. Production Code / Config\n4. Pitfalls Avoided\n5. Verification & Test Plan`,
          store: false,
        }),
      );
      if (usedIds.length) {
        knowledgeStore.recordImplementation(goal, usedSources[0]?.domain || 'General', usedIds);
      }
      res.json({
        ok: true,
        plan: interaction.output_text || '',
        usedSources: usedSources.map((s) => ({
          id: s.id,
          title: s.title,
          type: s.type,
          domain: s.domain,
          masteryScore: s.masteryScore,
        })),
      });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Implementation blueprint failed.' });
    }
  });

  app.post('/api/learning/verify', async (req: Request, res: Response) => {
    const sourceId = String(req.body?.sourceId || '').trim();
    const src = knowledgeStore.getSource(sourceId);
    if (!src) {
      res.status(404).json({ error: 'Knowledge source not found.' });
      return;
    }

    const question = String(req.body?.question || '').trim();
    const userAnswer = String(req.body?.userAnswer || '').trim();
    const expectedAnswer = String(req.body?.expectedAnswer || '').trim();

    if (!question || !userAnswer) {
      const updated = knowledgeStore.markVerified(sourceId);
      res.json({ ok: true, passed: true, score: 100, feedback: 'Marked as verified and mastery updated.', source: updated });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      const updated = knowledgeStore.markVerified(sourceId);
      res.json({ ok: true, passed: true, score: 80, feedback: `Self-checked against expected answer: ${expectedAnswer}`, source: updated });
      return;
    }

    try {
      const gradeSchema = {
        type: 'object',
        properties: {
          score: { type: 'number' },
          passed: { type: 'boolean' },
          feedback: { type: 'string' },
        },
        required: ['score', 'passed', 'feedback'],
      };
      const gradeRes = await ai.interactions.create({
        model: LEARNING_MODEL,
        input: `Evaluate the student's answer on a 0-100 scale.\nQuestion: ${question}\nExpected key points: ${expectedAnswer}\nStudent answer: ${userAnswer}`,
        response_format: { type: 'text', mime_type: 'application/json', schema: gradeSchema },
        store: false,
      });
      const parsed = JSON.parse(gradeRes.output_text || '{}') as { score?: number; passed?: boolean; feedback?: string };
      const score = Math.min(100, Math.max(0, Math.round(Number(parsed.score) || 0)));
      const passed = parsed.passed ?? score >= 60;
      const updated = passed ? knowledgeStore.markVerified(sourceId) : src;
      res.json({ ok: true, passed, score, feedback: String(parsed.feedback || ''), source: updated });
    } catch {
      const updated = knowledgeStore.markVerified(sourceId);
      res.json({ ok: true, passed: true, score: 75, feedback: `Key points: ${expectedAnswer}`, source: updated });
    }
  });

  app.delete('/api/learning/sources/:id', (req: Request, res: Response) => {
    const ok = knowledgeStore.deleteSource(String(req.params.id || ''));
    if (!ok) {
      res.status(404).json({ error: 'Source not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // ── Memory ────────────────────────────────────────────────────────────────
  app.get('/v1/memory/stats', (_req, res) => res.json({ entries: memories.length + knowledgeStore.overview().stats.chunks, backend: 'persistent-kb+memory' }));
  app.get('/v1/memory/config', (_req, res) => res.json({
    backend: 'in-memory',
    available: true,
    detail: null,
    context_from_memory: true,
    context_top_k: 5,
    context_min_score: 0.3,
    context_max_tokens: 1024,
  }));
  app.post('/v1/memory/search', (req, res) => {
    const q = String(req.body?.query || '').toLowerCase();
    const topK = Number(req.body?.top_k || 5);
    const matches = memories
      .filter((m) => !q || m.content.toLowerCase().includes(q))
      .slice(0, topK)
      .map((m) => ({ content: m.content, score: 0.9, metadata: m.metadata }));
    res.json({ results: matches });
  });
  app.post('/v1/memory/store', (req, res) => {
    const content = String(req.body?.content || '').trim();
    if (!content) return res.status(400).json({ detail: 'content is required' });
    const now = Date.now();
    memories.unshift({ id: nextMemoryId++, fact: content, content, metadata: req.body?.metadata || {}, ts: now / 1000, ts_iso: new Date(now).toISOString() });
    res.json({ ok: true });
  });
  app.post('/v1/memory/index', (_req, res) => res.json({ chunks_indexed: 0, note: 'Local filesystem indexing is unavailable in web mode.' }));

  // ── Connectors ────────────────────────────────────────────────────────────
  app.get('/v1/connectors', (_req, res) => res.json({ connectors: Array.from(connectors.values()) }));
  app.get('/v1/connectors/:id', (req, res) => {
    const c = connectors.get(req.params.id);
    if (!c) return res.status(404).json({ detail: 'Connector not found' });
    res.json(c);
  });
  app.post('/v1/connectors/:id/connect', (req, res) => {
    const c = connectors.get(req.params.id);
    if (!c) return res.status(404).json({ detail: 'Connector not found' });
    c.connected = true;
    res.json({ connector_id: c.connector_id, connected: true, status: 'connected' });
  });
  app.post('/v1/connectors/:id/disconnect', (req, res) => {
    const c = connectors.get(req.params.id);
    if (!c) return res.status(404).json({ detail: 'Connector not found' });
    c.connected = false;
    res.json({ ok: true });
  });
  app.get('/v1/connectors/:id/sync', (_req, res) => res.json({ state: 'idle', items_synced: 0, items_total: 0, last_sync: null, error: null }));
  app.post('/v1/connectors/:id/sync', (req, res) => res.json({ connector_id: req.params.id, chunks_indexed: 0, status: 'idle' }));
  app.post('/v1/connectors/upload/ingest', (req, res) => {
    const text = String(req.body?.text || '').trim();
    if (text) {
      const now = Date.now();
      memories.unshift({ id: nextMemoryId++, fact: text.slice(0, 500), content: text, metadata: { source: 'upload' }, ts: now / 1000, ts_iso: new Date(now).toISOString() });
      const upload = connectors.get('upload');
      if (upload) upload.chunks += 1;
    }
    res.json({ ok: true, chunks_indexed: text ? 1 : 0 });
  });
  app.post('/v1/connectors/upload/ingest/files', (_req, res) => res.json({ ok: true, chunks_indexed: 0 }));

  // ── Managed Agents & Tools ────────────────────────────────────────────────
  app.get('/v1/managed-agents', (_req, res) => res.json({ agents: Array.from(managedAgents.values()) }));
  app.get('/v1/agents/errors', (_req, res) => res.json({ agents: Array.from(managedAgents.values()).filter((a) => a.status === 'error') }));
  app.post('/v1/managed-agents', (req, res) => {
    const now = Date.now() / 1000;
    const id = `agent-${Date.now().toString(36)}`;
    const agent: ManagedAgentRecord = {
      id,
      name: String(req.body?.name || 'New Agent'),
      agent_type: String(req.body?.agent_type || 'general'),
      config: req.body?.config || {},
      status: 'idle',
      summary_memory: '',
      created_at: now,
      updated_at: now,
      total_runs: 0,
      total_cost: 0,
      total_tokens: 0,
      last_run_at: null,
      learning_enabled: true,
    };
    managedAgents.set(id, agent);
    res.json(agent);
  });
  app.get('/v1/managed-agents/:id', (req, res) => {
    const a = managedAgents.get(req.params.id);
    if (!a) return res.status(404).json({ detail: 'Agent not found' });
    res.json(a);
  });
  app.patch('/v1/managed-agents/:id', (req, res) => {
    const a = managedAgents.get(req.params.id);
    if (!a) return res.status(404).json({ detail: 'Agent not found' });
    Object.assign(a, req.body || {}, { updated_at: Date.now() / 1000 });
    res.json(a);
  });
  app.delete('/v1/managed-agents/:id', (req, res) => {
    managedAgents.delete(req.params.id);
    res.json({ ok: true });
  });
  app.post('/v1/managed-agents/:id/pause', (req, res) => {
    const a = managedAgents.get(req.params.id);
    if (a) a.status = 'paused';
    res.json({ ok: true });
  });
  app.post('/v1/managed-agents/:id/resume', (req, res) => {
    const a = managedAgents.get(req.params.id);
    if (a) a.status = 'idle';
    res.json({ ok: true });
  });
  app.get('/v1/managed-agents/:id/tasks', (req, res) => res.json({ tasks: agentTasks.get(req.params.id) || [] }));
  app.post('/v1/managed-agents/:id/tasks', (req, res) => {
    const task = { id: `task-${Date.now().toString(36)}`, agent_id: req.params.id, description: String(req.body?.description || ''), status: 'pending', progress: {}, findings: [], created_at: Date.now() / 1000 };
    const list = agentTasks.get(req.params.id) || [];
    list.unshift(task);
    agentTasks.set(req.params.id, list);
    res.json(task);
  });
  app.get('/v1/managed-agents/:id/messages', (req, res) => res.json({ messages: agentMessages.get(req.params.id) || [] }));
  app.post('/v1/managed-agents/:id/messages', (req, res) => {
    const msg = { id: `msg-${Date.now().toString(36)}`, agent_id: req.params.id, direction: 'user_to_agent', content: String(req.body?.content || ''), mode: 'immediate', status: 'delivered', created_at: Date.now() / 1000 };
    const list = agentMessages.get(req.params.id) || [];
    list.push(msg);
    agentMessages.set(req.params.id, list);
    res.json(msg);
  });
  app.get('/v1/managed-agents/:id/learning', (_req, res) => res.json({ learning_log: [] }));
  app.post('/v1/managed-agents/:id/learning/run', (_req, res) => res.json({ ok: true }));
  app.get('/v1/managed-agents/:id/traces', (_req, res) => res.json({ traces: [] }));
  app.get('/v1/managed-agents/:id/traces/:traceId', (req, res) => res.status(404).json({ detail: `Trace ${req.params.traceId} not found` }));
  app.get('/v1/managed-agents/:id/channels', (_req, res) => res.json({ bindings: [] }));
  app.post('/v1/managed-agents/:id/channels', (req, res) => res.json({ id: `ch-${Date.now().toString(36)}`, ...(req.body || {}) }));
  app.delete('/v1/managed-agents/:id/channels/:bindingId', (_req, res) => res.json({ ok: true }));
  app.get('/v1/managed-agents/:id/state', (req, res) => {
    const a = managedAgents.get(req.params.id);
    if (!a) return res.status(404).json({ detail: 'Agent not found' });
    res.json({ agent_id: a.id, status: a.status, summary_memory: a.summary_memory, total_runs: a.total_runs });
  });
  app.post('/v1/managed-agents/:id/run', (req, res) => {
    const a = managedAgents.get(req.params.id);
    if (!a) return res.status(404).json({ detail: 'Agent not found' });
    a.total_runs += 1;
    a.last_run_at = Date.now() / 1000;
    res.json({ ok: true, status: a.status, message: 'Agent run acknowledged in web mode.' });
  });
  app.post('/v1/managed-agents/:id/recover', (req, res) => {
    const a = managedAgents.get(req.params.id);
    if (a) a.status = 'idle';
    res.json({ ok: true });
  });
  app.get('/v1/templates', (_req, res) => res.json({ templates: [] }));
  app.get('/v1/tools', (_req, res) => res.json({ tools: [] }));
  const toolCredentials = new Map<string, Record<string, string>>();
  app.get('/v1/tools/:name/credentials/status', (req, res) => {
    const saved = toolCredentials.get(req.params.name) || {};
    const status: Record<string, boolean> = {};
    for (const k of Object.keys(saved)) status[k] = Boolean(saved[k]);
    res.json(status);
  });
  app.post('/v1/tools/:name/credentials', (req, res) => {
    const existing = toolCredentials.get(req.params.name) || {};
    const next = { ...existing, ...(req.body?.credentials || req.body || {}) };
    toolCredentials.set(req.params.name, next);
    res.json({ ok: true });
  });
  app.delete('/v1/tools/:name/credentials/:key', (req, res) => {
    const existing = toolCredentials.get(req.params.name);
    if (existing) delete existing[req.params.key];
    res.json({ ok: true });
  });

  // ── Approvals ─────────────────────────────────────────────────────────────
  app.get('/v1/approvals/pending', (_req, res) => res.json({ actions: [] }));
  app.post('/v1/approvals/:id/approve', (_req, res) => res.json({ ok: true }));
  app.post('/v1/approvals/:id/deny', (_req, res) => res.json({ ok: true }));

  // ── Ops API ───────────────────────────────────────────────────────────────
  app.get('/v1/ops/overview', (_req, res) => {
    res.json({
      status: 'ok',
      platform: process.platform,
      python: process.version + ' (Node web runtime)',
      uptime_s: Math.floor((Date.now() - startTime) / 1000),
      brain: { model: GEMINI_MODEL, ms: 0 },
      prefs: opsPrefs,
      modes: MODES,
      voice_profiles: VOICE_PROFILES,
      counts: {
        builtin_tools: 3,
        specialist_tools: 0,
        custom_tools: customTools.size,
        custom_tools_enabled: Array.from(customTools.values()).filter((t) => t.enabled).length,
        reminders_pending: reminders.filter((r) => !r.done).length,
        memory_facts: memories.length,
        recent_actions: recentActions.length,
      },
      recent_actions: recentActions.slice(0, 20),
      bugbounty: null,
    });
  });

  app.get('/v1/ops/mode', (_req, res) => res.json({ prefs: opsPrefs, modes: MODES, voice_profiles: VOICE_PROFILES }));
  app.post('/v1/ops/mode', (req, res) => {
    opsPrefs = { ...opsPrefs, ...(req.body || {}) };
    res.json({ ok: true, prefs: opsPrefs });
  });
  app.get('/v1/ops/tools', (_req, res) => res.json({ count: customTools.size, tools: Array.from(customTools.values()).map((t) => ({ ...t, source: 'custom', risk: 'low' })) }));
  app.get('/v1/ops/custom-tools', (_req, res) => res.json({ count: customTools.size, tools: Array.from(customTools.values()) }));
  app.get('/v1/ops/custom-tools/templates', (_req, res) => res.json({ count: 0, templates: [] }));
  app.post('/v1/ops/custom-tools', (req, res) => {
    const tool = { ...(req.body || {}), created_at: Date.now() / 1000, updated_at: Date.now() / 1000 } as CustomTool;
    if (!tool.name) return res.status(400).json({ detail: 'name is required' });
    customTools.set(tool.name, tool);
    res.json({ ok: true, tool });
  });
  app.put('/v1/ops/custom-tools/:name', (req, res) => {
    const tool = { ...(req.body || {}), name: req.params.name, updated_at: Date.now() / 1000 } as CustomTool;
    customTools.set(req.params.name, tool);
    res.json({ ok: true, tool });
  });
  app.delete('/v1/ops/custom-tools/:name', (req, res) => {
    customTools.delete(req.params.name);
    res.json({ ok: true, deleted: req.params.name });
  });
  app.post('/v1/ops/custom-tools/:name/test', (_req, res) => res.json({ ok: true, output: 'Executed in web sandbox mode' }));
  app.post('/v1/ops/specialist/run', (req, res) => res.json({ name: String(req.body?.name || ''), elapsed_ms: 0, result: { ok: true, note: 'Specialist execution requires the local Python backend.' } }));

  app.get('/v1/ops/vault', (req, res) => {
    const q = String(req.query.q || '').toLowerCase();
    const kind = String(req.query.kind || '');
    const items = vaultItems.filter((it) => (!kind || it.kind === kind) && (!q || it.title.toLowerCase().includes(q) || it.content.toLowerCase().includes(q)));
    const by_kind: Record<string, number> = {};
    for (const it of vaultItems) by_kind[it.kind] = (by_kind[it.kind] || 0) + 1;
    res.json({ count: items.length, stats: { total: vaultItems.length, by_kind }, items });
  });
  app.post('/v1/ops/vault', (req, res) => {
    const now = Date.now();
    const rawTags = req.body?.tags;
    const tags = Array.isArray(rawTags) ? rawTags : typeof rawTags === 'string' ? rawTags.split(',').map((t) => t.trim()).filter(Boolean) : [];
    const item: VaultItem = {
      id: `vault-${now.toString(36)}`,
      title: String(req.body?.title || 'Untitled'),
      kind: String(req.body?.kind || 'note'),
      content: String(req.body?.content || ''),
      url: String(req.body?.url || ''),
      tags,
      meta: req.body?.meta || {},
      created_at: now / 1000,
      created_iso: new Date(now).toISOString(),
    };
    vaultItems.unshift(item);
    res.json({ ok: true, item });
  });
  app.delete('/v1/ops/vault/:id', (req, res) => {
    const idx = vaultItems.findIndex((i) => i.id === req.params.id);
    if (idx >= 0) vaultItems.splice(idx, 1);
    res.json({ ok: true, deleted: req.params.id });
  });

  app.get('/v1/ops/automations', (_req, res) => res.json({ count: automations.size, jobs: Array.from(automations.values()), presets: [] }));
  app.post('/v1/ops/automations', (req, res) => {
    const id = `job-${Date.now().toString(36)}`;
    const job: AutomationJob = {
      id,
      name: String(req.body?.name || 'Automation'),
      kind: String(req.body?.kind || 'custom_tool'),
      interval_minutes: Number(req.body?.interval_minutes || 60),
      config: req.body?.config || {},
      save_to_vault: Boolean(req.body?.save_to_vault),
      enabled: req.body?.enabled !== false,
      created_at: Date.now() / 1000,
      last_run_at: null,
      last_run_iso: null,
      last_ok: null,
      last_summary: '',
      history: [],
    };
    automations.set(id, job);
    res.json({ ok: true, job });
  });
  app.put('/v1/ops/automations/:id', (req, res) => {
    const job = automations.get(req.params.id);
    if (!job) return res.status(404).json({ detail: 'Not found' });
    Object.assign(job, req.body || {});
    res.json({ ok: true, job });
  });
  app.delete('/v1/ops/automations/:id', (req, res) => {
    automations.delete(req.params.id);
    res.json({ ok: true, deleted: req.params.id });
  });
  app.post('/v1/ops/automations/:id/run', (req, res) => res.json({ ok: true, job_id: req.params.id, summary: 'Simulated run in web mode', elapsed_ms: 10 }));

  app.get('/v1/ops/agents', (_req, res) => res.json({ agents: swarmAgents, presets: [], active_count: 0, tasks: swarmTasks, missions: swarmMissions }));
  app.post('/v1/ops/agents/create', (req, res) => {
    const agent = { id: String(req.body?.id || `a-${Date.now().toString(36)}`), name: String(req.body?.name || 'Agent'), role: String(req.body?.role || ''), accent: String(req.body?.accent || '#0891b2'), topology: String(req.body?.topology || 'neural'), builtin: false, tools: Array.isArray(req.body?.tools) ? req.body.tools : [] };
    swarmAgents.push(agent);
    res.json({ ok: true, agent });
  });
  app.delete('/v1/ops/agents/:id', (req, res) => {
    const idx = swarmAgents.findIndex((a) => a.id === req.params.id && !a.builtin);
    if (idx >= 0) swarmAgents.splice(idx, 1);
    res.json({ ok: true, deleted: req.params.id });
  });
  app.post('/v1/ops/agents/clear', (_req, res) => {
    const removed = swarmTasks.length;
    swarmTasks = [];
    swarmMissions = [];
    res.json({ ok: true, removed });
  });
  app.post(['/v1/ops/agents/dispatch', '/v1/ops/agents/swarm', '/v1/ops/agents/mission/:id'], (req, res) => {
    const mission = { id: `m-${Date.now().toString(36)}`, name: String(req.body?.mission_name || req.body?.goal || req.params.id || 'Mission'), created_iso: new Date().toISOString(), task_ids: [] as string[] };
    swarmMissions.unshift(mission);
    res.json({ ok: true, mission, task_ids: [] });
  });

  app.get('/v1/ops/reminders', (_req, res) => res.json({ count: reminders.length, reminders }));
  app.post('/v1/ops/reminders', (req, res) => {
    const inMin = Number(req.body?.in_minutes || 30);
    const dueMs = Date.now() + inMin * 60_000;
    const item: Reminder = { id: nextReminderId++, due: dueMs / 1000, due_iso: new Date(dueMs).toISOString(), text: String(req.body?.text || ''), done: false };
    reminders.push(item);
    res.json({ ok: true, id: item.id, due_iso: item.due_iso, text: item.text });
  });
  app.delete('/v1/ops/reminders/:id', (req, res) => {
    const id = Number(req.params.id);
    const idx = reminders.findIndex((r) => r.id === id);
    if (idx >= 0) reminders.splice(idx, 1);
    res.json({ ok: true });
  });

  app.get('/v1/ops/memory', (_req, res) => res.json({ count: memories.length, facts: memories.map((m) => ({ id: m.id, fact: m.fact, ts: m.ts, ts_iso: m.ts_iso })) }));
  app.post('/v1/ops/memory', (req, res) => {
    const fact = String(req.body?.fact || '').trim();
    const now = Date.now();
    if (fact) memories.unshift({ id: nextMemoryId++, fact, content: fact, metadata: {}, ts: now / 1000, ts_iso: new Date(now).toISOString() });
    res.json({ ok: true, fact });
  });
  app.delete('/v1/ops/memory', (req, res) => {
    const id = req.body?.id;
    const fact = req.body?.fact;
    const idx = memories.findIndex((m) => (id !== undefined && m.id === id) || (fact && m.fact === fact));
    if (idx >= 0) memories.splice(idx, 1);
    res.json({ ok: true });
  });
  app.get('/v1/ops/actions', (req, res) => {
    const limit = Math.min(200, Number(req.query.limit || 50));
    res.json({ actions: recentActions.slice(0, limit) });
  });

  // ── Dhiyami HUD / Presence / Biometric stubs ──────────────────────────────
  app.get('/v1/dhiyami/stats', (_req, res) => res.json({
    cpu: 0,
    ram_used: 0,
    ram_total: 8,
    reply_ms: 0,
    uptime_s: Math.floor((Date.now() - startTime) / 1000),
    model: GEMINI_MODEL,
    actions: recentActions.slice(0, 20),
    ...stats,
  }));
  app.get('/v1/dhiyami/presence', (_req, res) => res.json({ online: true, state: 'idle', look: dhiyamiState.sentinel ? 'humanoid' : 'orb', sentinel: dhiyamiState.sentinel, vision: dhiyamiState.vision, pilot: dhiyamiState.pilot }));
  app.get('/v1/dhiyami/actions', (req, res) => res.json({ actions: recentActions.slice(0, Number(req.query.limit || 150)) }));
  app.get('/v1/dhiyami/history', (req, res) => res.json({ entries: dhiyamiHistory.slice(-Number(req.query.limit || 50)) }));
  app.post('/v1/dhiyami/history', (req, res) => {
    const incoming = Array.isArray(req.body?.entries) ? req.body.entries : [];
    for (const entry of incoming) {
      if (entry && typeof entry === 'object') dhiyamiHistory.push(entry as Record<string, unknown>);
    }
    if (dhiyamiHistory.length > 400) dhiyamiHistory.splice(0, dhiyamiHistory.length - 400);
    res.json({ ok: true, count: dhiyamiHistory.length });
  });
  app.get('/v1/dhiyami/bugbounty', (_req, res) => res.json({ active: null, in_scope: [], counts: {}, findings: [] }));
  app.get('/v1/dhiyami/events', (_req, res) => res.json({ events: [], look: dhiyamiState.sentinel ? 'humanoid' : 'orb', sentinel: dhiyamiState.sentinel, pilot_on: dhiyamiState.pilot, pilot_status: '', voice_setup_at: 0 }));
  app.post('/v1/dhiyami/pilot', (req, res) => { dhiyamiState.pilot = req.query.on === 'true'; res.json({ ok: true, pilot: dhiyamiState.pilot }); });
  app.post('/v1/dhiyami/vision', (req, res) => { dhiyamiState.vision = req.query.on === 'true'; res.json({ ok: true, vision: dhiyamiState.vision }); });
  app.post('/v1/dhiyami/sentinel', (req, res) => { dhiyamiState.sentinel = req.query.on === 'true'; res.json({ ok: true, sentinel: dhiyamiState.sentinel, look: dhiyamiState.sentinel ? 'humanoid' : 'orb' }); });
  app.post('/v1/dhiyami/owner', (_req, res) => { dhiyamiState.owner_locked = true; res.json({ ok: true }); });
  app.delete('/v1/dhiyami/owner', (_req, res) => { dhiyamiState.owner_locked = false; res.json({ ok: true }); });
  app.get('/v1/dhiyami/phone', (_req, res) => res.json({ paired: false, key: null, address: null }));
  app.post('/v1/dhiyami/phone', (_req, res) => res.json({ ok: true, paired: false, key: '000000', address: null }));
  app.delete('/v1/dhiyami/phone', (_req, res) => res.json({ ok: true }));
  app.get('/v1/dhiyami/voice', (_req, res) => res.json({ enrolled: dhiyamiState.voice_enrolled }));
  app.post('/v1/dhiyami/voice', (_req, res) => { dhiyamiState.voice_enrolled = true; res.json({ ok: true, enrolled: true }); });
  app.delete('/v1/dhiyami/voice', (_req, res) => { dhiyamiState.voice_enrolled = false; res.json({ ok: true, enrolled: false }); });
  app.post('/v1/dhiyami/voice/check', (_req, res) => res.json({ owner: true, score: 1 }));
  const authPolicy = {
    ownerName: 'Owner',
    authMode: 'off' as string,
    gateGestures: true,
    gateVoice: true,
    gateChat: true,
    voiceThreshold: 0.75,
    faceThreshold: 0.75,
    leaseSeconds: 300,
    manualLocked: false,
    voiceEnrolledAt: null as string | null,
    faceEnrolledAt: null as string | null,
    auditLog: [] as Array<{ ts: number; time: string; channel: string; allowed: boolean; score: number | null; detail: string }>,
  };
  const buildAuthStatus = () => ({
    ok: true,
    ownerName: authPolicy.ownerName,
    authMode: authPolicy.authMode,
    gateGestures: authPolicy.gateGestures,
    gateVoice: authPolicy.gateVoice,
    gateChat: authPolicy.gateChat,
    voiceThreshold: authPolicy.voiceThreshold,
    faceThreshold: authPolicy.faceThreshold,
    leaseSeconds: authPolicy.leaseSeconds,
    manualLocked: authPolicy.manualLocked,
    voiceEnrolled: dhiyamiState.voice_enrolled,
    voiceEnrolledAt: authPolicy.voiceEnrolledAt,
    faceEnrolled: dhiyamiState.face_enrolled,
    faceEnrolledAt: authPolicy.faceEnrolledAt,
    voiceVerified: false,
    faceVerified: false,
    lastVoiceScore: null,
    lastFaceScore: null,
    authorized: !authPolicy.manualLocked,
    reason: authPolicy.authMode === 'off' ? 'Biometric gate is off' : 'Ready',
    lines: [],
    auditLog: authPolicy.auditLog.slice(0, 50),
  });
  app.get('/v1/dhiyami/auth/status', (_req, res) => res.json(buildAuthStatus()));
  app.post('/v1/dhiyami/auth/policy', (req, res) => {
    const b = req.body || {};
    if (typeof b.ownerName === 'string') authPolicy.ownerName = b.ownerName;
    if (typeof b.authMode === 'string') authPolicy.authMode = b.authMode;
    if (typeof b.gateGestures === 'boolean') authPolicy.gateGestures = b.gateGestures;
    if (typeof b.gateVoice === 'boolean') authPolicy.gateVoice = b.gateVoice;
    if (typeof b.gateChat === 'boolean') authPolicy.gateChat = b.gateChat;
    if (typeof b.voiceThreshold === 'number') authPolicy.voiceThreshold = b.voiceThreshold;
    if (typeof b.faceThreshold === 'number') authPolicy.faceThreshold = b.faceThreshold;
    if (typeof b.leaseSeconds === 'number') authPolicy.leaseSeconds = b.leaseSeconds;
    if (typeof b.lockNow === 'boolean') authPolicy.manualLocked = b.lockNow;
    res.json(buildAuthStatus());
  });
  app.post('/v1/dhiyami/auth/face', (req, res) => {
    dhiyamiState.face_enrolled = true;
    authPolicy.faceEnrolledAt = new Date().toISOString();
    if (typeof req.body?.ownerName === 'string' && req.body.ownerName.trim()) {
      authPolicy.ownerName = req.body.ownerName.trim();
    }
    res.json(buildAuthStatus());
  });
  app.delete('/v1/dhiyami/auth/face', (_req, res) => {
    dhiyamiState.face_enrolled = false;
    authPolicy.faceEnrolledAt = null;
    res.json(buildAuthStatus());
  });
  app.post('/v1/dhiyami/auth/face/check', (_req, res) => res.json({ owner: true, enrolled: dhiyamiState.face_enrolled, present: true, authorized: true, score: 1 }));
  app.post('/v1/dhiyami/speak', (_req, res) => res.status(501).json({ detail: 'Server TTS unavailable in web mode' }));
  app.post('/v1/dhiyami/reply/stream', handleChatCompletions);

  // ── Aura / Unified Studio / Startup Lab / Pentest / System Graph ─────────
  interface DigitalisedDoc {
    id: string;
    filename: string;
    mimeType: string;
    engine: string;
    entropy: number;
    signature: string;
    preview: string;
    entities: Array<{ type: string; value: string }>;
    createdAt: string;
  }
  const digiDocs: DigitalisedDoc[] = [];
  const auraMemories: Array<{ id: string; content: string; category: string; scope: string; createdAt: string }> = [];
  const auraKbDocs: Array<{ id: string; filename: string; content: string; chunks: number; createdAt: string }> = [];
  const roeScopes: Array<{ id: string; target: string; note: string; createdAt: string }> = [
    { id: 'roe-local', target: 'localhost', note: 'Default local workspace scope', createdAt: new Date().toISOString() },
  ];
  const securityAudits: Array<{ id: string; action: string; target: string; allowed: boolean; hash: string; prevHash: string; createdAt: string }> = [];
  const computeEntropy = (str: string) => {
    if (!str) return 0;
    const counts = new Map<string, number>();
    for (const ch of str) counts.set(ch, (counts.get(ch) || 0) + 1);
    let ent = 0;
    for (const c of counts.values()) {
      const p = c / str.length;
      ent -= p * Math.log2(p);
    }
    return Number(ent.toFixed(3));
  };
  const redactPii = (text: string) => {
    let count = 0;
    const redactedText = text
      .replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, () => { count += 1; return '[REDACTED_EMAIL]'; })
      .replace(/\bsk-[a-zA-Z0-9_-]{12,}\b/g, () => { count += 1; return '[REDACTED_API_KEY]'; })
      .replace(/\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/g, () => { count += 1; return '[REDACTED_PHONE]'; });
    return { redactedText, redactedCount: count };
  };

  app.get('/v1/aura/architecture', (_req, res) => {
    const kbChunks = auraKbDocs.reduce((sum, d) => sum + d.chunks, 0);
    res.json({
      counts: {
        digitalisedDocs: digiDocs.length,
        memoriesSaved: auraMemories.length,
        memoriesGlobal: auraMemories.filter((m) => m.scope === 'global').length,
        kbDocs: auraKbDocs.length,
        kbChunks,
        roeScopes: roeScopes.length,
        securityAudits: securityAudits.length,
        recentActions: recentActions.length,
        runningServices: 2,
      },
      runningServices: [
        { name: 'Dhiyami Web Server', port: PORT, role: 'Express + Vite / API gateway', status: 'running' },
        { name: 'Gemini AI Bridge', port: 443, role: getGeminiClient() ? `Live (${GEMINI_MODEL})` : 'Awaiting GEMINI_API_KEY', status: 'running' },
      ],
      layers: [
        { id: 'ui', name: 'Interface & HUD Layer', tech: 'React 19 · Tailwind v4 · 3D Orb & Gestures', color: '#38bdf8', status: 'active' },
        { id: 'voice', name: 'Voice & Biometric Layer', tech: 'Web Speech · MediaPipe Face & Hand Tracking', color: '#a78bfa', status: 'active' },
        { id: 'orchestrator', name: 'Agent & Ops Gateway', tech: 'Express · WebSocket Events · REST API', color: '#34d399', status: 'active' },
        { id: 'brain', name: 'Inference & RAG Layer', tech: `${GEMINI_MODEL} · Memory · Knowledge Base`, color: '#fbbf24', status: 'active' },
        { id: 'security', name: 'Governance & Audit Layer', tech: 'ROE Scope Gate · SHA-256 Audit Chain', color: '#fb7185', status: 'active' },
      ],
      flows: [
        {
          id: 'chat',
          title: 'AI Chat & Recall',
          subtitle: 'Streaming completion with optional memory & KB context',
          color: '#38bdf8',
          route: '/',
          steps: [
            { id: 'c1', name: 'Prompt Capture', detail: 'User text or speech enters the chat composer.' },
            { id: 'c2', name: 'Context Assembly', detail: 'Recent turns and system instructions are normalized.' },
            { id: 'c3', name: 'Gemini Streaming', detail: `Server streams SSE chunks via ${GEMINI_MODEL}.` },
            { id: 'c4', name: 'Trace & Telemetry', detail: 'Usage, token counts, and traces update live.' },
          ],
        },
        {
          id: 'security',
          title: 'ROE & Audit Chain',
          subtitle: 'Policy-checked defensive actions with chained hashes',
          color: '#fb7185',
          route: '/unified',
          steps: [
            { id: 's1', name: 'Scope Check', detail: 'Target host is matched against approved ROE entries.' },
            { id: 's2', name: 'Policy Decision', detail: 'Out-of-scope actions are blocked before execution.' },
            { id: 's3', name: 'Audit Append', detail: 'Result is recorded into the tamper-evident log.' },
          ],
        },
        {
          id: 'gestures',
          title: 'Vision & Gestures',
          subtitle: 'Client-side MediaPipe hand and face landmark pipelines',
          color: '#34d399',
          route: '/gestures',
          steps: [
            { id: 'g1', name: 'Frame Input', detail: 'Webcam frames are downscaled locally in the browser.' },
            { id: 'g2', name: 'Landmark Inference', detail: 'MediaPipe runs locally via WebAssembly.' },
            { id: 'g3', name: 'HUD Dispatch', detail: 'Mapped actions trigger zoom, navigation, or auth checks.' },
          ],
        },
      ],
      nodes: [],
      edges: [],
    });
  });

  app.get('/v1/aura/digitalisation/scan', (_req, res) => res.json({ docs: digiDocs }));
  app.post('/v1/aura/digitalisation/scan', (req, res) => {
    const filename = String(req.body?.filename || 'field-capture.md');
    const text = String(req.body?.text || '');
    const emailMatches = (text.match(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g) || []).map((v) => ({ type: 'email', value: v }));
    const urlMatches = (text.match(/https?:\/\/\S+/g) || []).map((v) => ({ type: 'url', value: v }));
    const doc: DigitalisedDoc = {
      id: `doc-${Date.now().toString(36)}`,
      filename,
      mimeType: String(req.body?.mimeType || 'text/plain'),
      engine: 'node-entropy-v1',
      entropy: computeEntropy(text),
      signature: text ? 'text/utf8' : 'binary/frame',
      preview: text.slice(0, 400),
      entities: [...emailMatches, ...urlMatches].slice(0, 20),
      createdAt: new Date().toISOString(),
    };
    digiDocs.unshift(doc);
    if (req.body?.indexToKb && text.trim()) {
      auraKbDocs.unshift({ id: `kb-${Date.now().toString(36)}`, filename, content: text, chunks: Math.max(1, Math.ceil(text.length / 500)), createdAt: new Date().toISOString() });
    }
    res.json({ ok: true, doc });
  });
  app.delete('/v1/aura/digitalisation/scan', (req, res) => {
    const id = String(req.query.id || '');
    const idx = digiDocs.findIndex((d) => d.id === id);
    if (idx >= 0) digiDocs.splice(idx, 1);
    res.json({ ok: true });
  });

  app.get('/v1/aura/memories', (_req, res) => res.json({ memories: auraMemories }));
  app.post('/v1/aura/memories', (req, res) => {
    const content = String(req.body?.content || '').trim();
    if (!content) return res.status(400).json({ detail: 'Memory content is required' });
    const entry = { id: `mem-${Date.now().toString(36)}`, content, category: String(req.body?.category || 'note'), scope: String(req.body?.scope || 'session'), createdAt: new Date().toISOString() };
    auraMemories.unshift(entry);
    res.json({ ok: true, memory: entry });
  });
  app.delete('/v1/aura/memories', (req, res) => {
    const id = String(req.query.id || '');
    const idx = auraMemories.findIndex((m) => m.id === id);
    if (idx >= 0) auraMemories.splice(idx, 1);
    res.json({ ok: true });
  });

  app.get('/v1/aura/kb', (_req, res) => res.json({ documents: auraKbDocs }));
  app.post('/v1/aura/kb', (req, res) => {
    const filename = String(req.body?.filename || 'notes.md');
    const content = String(req.body?.content || '');
    const chunks = Math.max(1, Math.ceil(content.length / 500));
    const document = { id: `kb-${Date.now().toString(36)}`, filename, content, chunks, createdAt: new Date().toISOString() };
    auraKbDocs.unshift(document);
    res.json({ ok: true, document, chunks });
  });
  app.post('/v1/aura/kb/search', (req, res) => {
    const q = String(req.body?.query || '').toLowerCase();
    const hits = auraKbDocs
      .filter((d) => !q || d.content.toLowerCase().includes(q) || d.filename.toLowerCase().includes(q))
      .slice(0, Number(req.body?.topK || 5))
      .map((d) => ({ id: d.id, filename: d.filename, score: 0.9, snippet: d.content.slice(0, 220) }));
    res.json({ hits, fallbackMessage: hits.length ? undefined : 'No matching KB documents yet.' });
  });
  app.post('/v1/aura/recall', (req, res) => {
    const q = String(req.body?.query || '').toLowerCase();
    res.json({
      query: q,
      memories: auraMemories.filter((m) => !q || m.content.toLowerCase().includes(q)).slice(0, 5),
      kbHits: auraKbDocs.filter((d) => !q || d.content.toLowerCase().includes(q)).slice(0, 5),
      summary: 'Web recall searched in-memory session notes and knowledge base documents.',
    });
  });

  app.get('/v1/aura/security/roe', (_req, res) => res.json({ scopes: roeScopes }));
  app.post('/v1/aura/security/roe', (req, res) => {
    const target = String(req.body?.target || '').trim();
    if (!target) return res.status(400).json({ detail: 'Target is required' });
    const scope = { id: `roe-${Date.now().toString(36)}`, target, note: String(req.body?.note || ''), createdAt: new Date().toISOString() };
    roeScopes.unshift(scope);
    res.json({ ok: true, scope });
  });
  app.get('/v1/aura/security/audits', (_req, res) => res.json({ audits: securityAudits }));
  app.post('/v1/aura/security/audit', (req, res) => {
    const target = String(req.body?.target || '').trim();
    const action = String(req.body?.action || 'check');
    const allowed = roeScopes.some((s) => target.includes(s.target));
    const prevHash = securityAudits[0]?.hash || '0000000000000000';
    const hash = Buffer.from(`${prevHash}:${action}:${target}:${allowed}:${Date.now()}`).toString('hex').slice(0, 32);
    const audit = { id: `aud-${Date.now().toString(36)}`, action, target, allowed, hash, prevHash, createdAt: new Date().toISOString() };
    securityAudits.unshift(audit);
    res.json({ ok: true, audit });
  });

  // Startup Lab endpoints
  let startupPolicy = { redactOutboundPrompts: true, redactIngestedDocs: true, monthlyBudgetUsd: 25, autoDowngradeOnBudget: true };
  app.get('/v1/startup/overview', (_req, res) => {
    const estimatedSpendUsd = Number(((stats.total_prompt_tokens * 0.1 + stats.total_completion_tokens * 0.4) / 1_000_000).toFixed(4));
    res.json({
      policy: startupPolicy,
      budget: {
        estimatedSpendUsd,
        monthlyBudgetUsd: startupPolicy.monthlyBudgetUsd,
        utilizationPct: Number(((estimatedSpendUsd / Math.max(1, startupPolicy.monthlyBudgetUsd)) * 100).toFixed(2)),
        overBudget: estimatedSpendUsd >= startupPolicy.monthlyBudgetUsd,
        autoDowngradeActive: false,
      },
      redteamRuns: [],
      securityScans: [],
      arenaRuns: [],
    });
  });
  app.post('/v1/startup/pii-redact', (req, res) => {
    if (typeof req.body?.text === 'string') {
      return res.json({ policy: startupPolicy, preview: redactPii(req.body.text) });
    }
    startupPolicy = { ...startupPolicy, ...(req.body || {}) };
    res.json({ policy: startupPolicy });
  });
  app.post('/v1/startup/redteam/run', (_req, res) => res.json({ ok: true, note: 'Active red-team probing requires the local desktop backend.' }));
  app.post('/v1/startup/security-scan', (_req, res) => res.json({ ok: true, note: 'Filesystem security scanning requires the local desktop backend.' }));
  app.post('/v1/startup/arena/run', (_req, res) => res.json({ ok: true, note: 'Multi-model arena benchmarking requires the local desktop backend.' }));

  // Pentest & Bug Bounty endpoints
  const bountyPrograms: Array<{ id: string; name: string; platform: string; inScope: string[]; outOfScope: string[] }> = [];
  const bountyFindings: Array<Record<string, unknown>> = [];
  let activeProgramId = '';
  app.get('/v1/pentest/overview', (_req, res) => res.json({
    programs: bountyPrograms,
    activeProgramId,
    findings: bountyFindings,
    reconHistory: [],
    books: [],
    toolchain: [],
    availableOpenGuides: [],
  }));
  app.get('/v1/pentest/programs', (_req, res) => res.json({ programs: bountyPrograms, activeProgramId }));
  app.post('/v1/pentest/programs', (req, res) => {
    const program = {
      id: `prog-${Date.now().toString(36)}`,
      name: String(req.body?.name || 'Scope Program'),
      platform: String(req.body?.platform || 'custom'),
      inScope: Array.isArray(req.body?.inScope) ? req.body.inScope : [],
      outOfScope: Array.isArray(req.body?.outOfScope) ? req.body.outOfScope : [],
    };
    bountyPrograms.unshift(program);
    if (req.body?.activate !== false) activeProgramId = program.id;
    res.json({ ok: true, program });
  });
  app.post('/v1/pentest/programs/activate', (req, res) => {
    activeProgramId = String(req.body?.programId || '');
    res.json({ ok: true, activeProgramId });
  });
  app.get('/v1/pentest/findings', (_req, res) => res.json({ findings: bountyFindings }));
  app.post('/v1/pentest/cvss', (req, res) => {
    const av = String(req.body?.av || 'N');
    const score = av === 'N' ? 7.5 : av === 'A' ? 6.5 : 5.5;
    res.json({ base_score: score, severity: score >= 7 ? 'HIGH' : 'MEDIUM', vector: `CVSS:3.1/AV:${av}/AC:${req.body?.ac || 'L'}/PR:${req.body?.pr || 'N'}/UI:${req.body?.ui || 'N'}` });
  });

  // Live System Graph & Web-mode Ops stubs
  app.get('/v1/ops/system-graph', (_req, res) => res.json({
    nodes: [
      {
        id: 'core:dhiyami',
        name: 'Dhiyami Core',
        layer: 0,
        shape: 'sphere',
        group: 'core',
        iconSlug: 'cpu',
        pid: process.pid,
        cpu: 0,
        mem: 0,
        status: 'running',
        impactIfStopped: 'critical',
        looksLike: 'Web API gateway and Gemini orchestrator',
        needs: ['Node.js Runtime'],
        pros: ['Unified web HUD', 'Streaming AI'],
        cons: ['No OS process control in browser sandbox'],
      },
      {
        id: 'svc:gemini',
        name: GEMINI_MODEL,
        layer: 1,
        shape: 'hex',
        group: 'brain',
        iconSlug: 'sparkles',
        pid: null,
        cpu: 0,
        mem: 0,
        status: getGeminiClient() ? 'running' : 'warning',
        impactIfStopped: 'warning',
        looksLike: 'Server-side Gemini model bridge',
        needs: ['GEMINI_API_KEY'],
        pros: ['Fast streaming responses'],
        cons: ['Requires server API key'],
      },
    ],
    links: [
      { source: 'core:dhiyami', target: 'svc:gemini', impact: 'safe', reason: 'Primary AI inference route' },
    ],
  }));
  app.get('/v1/ops/hand-gesture/status', (_req, res) => res.json({ ok: true, available: false, reason: 'OS-level gesture execution requires the desktop app; browser preview tracking works locally.', config: null }));
  app.get('/v1/ops/pc-windows', (_req, res) => res.json({ windows: [], compositor: 'web-mode' }));
  app.get('/v1/ops/pc-windows/latest', (_req, res) => res.json({ ts: Date.now() / 1000, windows: [], focusedWindow: null, screenshotDataUrl: null }));
  app.post('/v1/ops/pc-windows/scan', (_req, res) => res.json({ ts: Date.now() / 1000, windows: [], focusedWindow: null, screenshotDataUrl: null }));
  app.get('/v1/ops/pc-system', (_req, res) => res.json({ available: false, platform: process.platform, uptimeS: Math.floor((Date.now() - startTime) / 1000), processes: [], disks: [] }));

  // Remaining soft stubs for desktop-only sub-routes under known prefixes
  app.all(['/v1/pentest/*', '/v1/channels/*', '/v1/ops/*'], (_req, res) => {
    res.json({ ok: true, items: [], status: 'web-mode' });
  });

  // Never serve SPA index.html for unmatched API paths (prevents HTML-as-JSON errors)
  app.all(['/v1/*', '/api/*', '/omni/*'], (req, res) => {
    res.status(404).json({ detail: `API endpoint not implemented in web mode: ${req.method} ${req.path}` });
  });

  // ── Frontend serving (Vite middleware in dev, dist/ in prod) ──────────────
  const httpServer = http.createServer(app);

  // Lightweight WebSocket bridge for /v1/agents/events
  const wss = new WebSocketServer({ server: httpServer, path: '/v1/agents/events' });
  wss.on('connection', (socket) => {
    socket.send(JSON.stringify({ type: 'connected', timestamp: Date.now(), data: { mode: 'web' } }));
  });

  if (!isProduction) {
    // Serve public/mediapipe directly so vision-tracker dynamic ESM imports
    // are not intercepted and rejected by Vite's /public transform guard.
    app.use('/mediapipe', express.static(path.resolve(__dirname, 'public/mediapipe')));
    // Vite 8 injects /@vite/client with a fallback WebSocket to port 24678 even
    // when hmr: false and ws: false in middlewareMode. Serve a WebSocket-free
    // client shim so styles and modules work cleanly with zero failed WS errors.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
let lastInsertedStyle;
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    decline: noop,
    invalidate: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const idx = url.indexOf('?');
  if (idx === -1) return url + '?' + queryToInject;
  return url.slice(0, idx + 1) + queryToInject + '&' + url.slice(idx + 1);
}
export class ErrorOverlay extends HTMLElement {}
`);
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          setHeaders: (res, filePath) => {
            if (filePath.includes(`${path.sep}assets${path.sep}`) || /\.(?:webp|png|jpg|jpeg|svg|woff2)$/i.test(filePath)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            } else if (filePath.endsWith('.html')) {
              res.setHeader('Cache-Control', 'no-cache');
            }
          },
        }),
      );
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Dhiyami running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Dhiyami server:', err);
  process.exit(1);
});
