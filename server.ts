import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  classifyChatIntent,
  exportWorkflowToToml,
  interpolateTemplate,
  prepareTextForSpeech,
  resolveAdaptiveTone,
  resolveAgentTaskPrompt,
  slugifyToolName,
  summarizeAgentBatch,
  TONE_PROFILES,
  validateSafeExternalUrl,
  validateWorkflowDefinition,
} from './shared/rules';
import { SPECIALIST_PROFILES } from './shared/specialists';
import type {
  AgentDefinition,
  ChatMessage,
  ChatToolTrace,
  ResolvedTone,
  SpecialistMode,
  ToolDefinition,
  WorkflowDefinition,
  WorkflowStepResult,
} from './shared/types';
import { createHash } from 'node:crypto';
import { InMemoryRateLimiter, validateBackupPayload } from './shared/backup';
import { buildLearnedContextBlock, selectRelevantKnowledge } from './shared/learning';
import { buildPlaybookContextBlock, selectRelevantPlaybooks } from './shared/playbooks';
import { buildUnifiedSecurityScanReport } from './shared/catalogEngines';
import { SECURITY_TOOL_SPECS } from './shared/securityCatalog';
import {
  chunkDocumentText,
  computeByteStats,
  detectMagicSignature,
  isBlockedMemoryContent,
  parseImageDimensions,
  proposeMemoriesFromTurn,
  searchKbChunks,
} from './shared/suite';
import { runSingleAgentTask } from './server/agentRunner';
import { verifyAuditChainEntries } from './server/auditChain';
import { buildOrchestratorContext, executeOrchestratedToolCall } from './server/commandOrchestrator';
import { runPassiveWebsiteAudit } from './server/webAuditor';
import {
  createSafeFolder,
  deleteSafeItem,
  listDirectoryReport,
  readSafeTextPreview,
  renameSafeItem,
  scanLiveOsWindows,
} from './server/pcScanner';
import { resolveSoftwareIconFromPack } from './server/softwareIconLookup';
import {
  extractCitations,
  getGeminiClient,
  isGeminiConfigured,
  synthesizeSpeech,
  transcribeAudio,
} from './server/gemini';
import {
  getAutoLearnStatus,
  runIdleLearnCycle,
  startIdleLearnScheduler,
  stopIdleLearnScheduler,
  touchUserActivity,
} from './server/idleLearner';
import {
  learnFromAiSynthesis,
  learnFromDocument,
  deepResearchAndLearn,
  learnFromInternet,
  learnFromUploadedFile,
  learnFromUrl,
  proposeSelfEvolution,
  recordAndDistillFeedback,
} from './server/learningEngine';
import {
  extractPlaybookFromKnowledgeEntry,
  runPlaybookAndGenerateReport,
} from './server/playbookEngine';
import {
  addChatMessage,
  addDigitalisedDoc,
  addExecutionLog,
  addKbDoc,
  addMemory,
  addModelCard,
  addReminder,
  addTask,
  bumpKnowledgeUsage,
  clearChatMessages,
  deleteAgent,
  deleteDigitalisedDoc,
  deleteFreelanceLead,
  deleteInvoice,
  deleteJobApplication,
  deleteKbDoc,
  deleteKnowledgeEntry,
  deleteMemory,
  deleteModelCard,
  deletePlaybook,
  deletePlaybookReport,
  deletePortfolioProject,
  deleteReminder,
  deleteStartupClient,
  deleteTask,
  deleteTool,
  deleteVoiceProfile,
  deleteWorkflow,
  exportFullBackup,
  getAppState,
  getDb,
  getStoreDiagnostics,
  importFullBackup,
  makeId,
  persist,
  recordWorkflowRun,
  toggleReminder,
  updateCareerProfile,
  updateComplianceControl,
  updateMemory,
  updateEvolutionStatus,
  updateKnowledgeEntry,
  updateLearningSettings,
  updatePlaybook,
  updateTask,
  upsertAgent,
  upsertFreelanceLead,
  upsertInvoice,
  upsertJobApplication,
  upsertPortfolioProject,
  upsertStartupClient,
  upsertTool,
  upsertWorkflow,
} from './server/store';
import {
  cloneVoiceFromAudio,
  importVoiceFromExternalSite,
  synthesizeWithVoiceProfile,
} from './server/voiceEngine';
import { executeToolByName } from './server/toolExecutor';
import {
  buildSystemSnapshot,
  getSystemSnapshotCached,
  setSystemMonitorPaused,
} from './server/systemMonitor';
import zlib from 'node:zlib';
import { isProtectedOsProcess, parseProcessNodeId } from './shared/nodeControl';
import { runFreelanceCopilot } from './server/freelanceCopilot';
import { scanPromptInjection, scrubSensitiveInput } from './shared/safetyShield';
import {
  buildTraceparent,
  CircuitBreaker,
  DEFAULT_FEATURE_FLAGS,
  generateTraceId,
  IdempotencyStore,
  pickCompressionEncoding,
  TelemetryCollector,
  TtlCache,
  verifyWebhookSignature,
  type FeatureFlagItem,
} from './shared/production';

const TONE_MODE_ZOD = z.enum([
  'auto',
  'professional',
  'casual',
  'incident',
  'friend',
  'partner',
  'confidante',
]);
const RESOLVED_TONE_ZOD = z.enum([
  'professional',
  'casual',
  'incident',
  'friend',
  'partner',
  'confidante',
]);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const stateCache = new TtlCache<unknown>({ maxEntries: 64, redisUrl: process.env.REDIS_URL });
const idempotencyStore = new IdempotencyStore({ ttlMs: 5 * 60_000, maxKeys: 500 });
const telemetry = new TelemetryCollector({ maxSamples: 500, maxErrors: 50 });
const outboundCircuitBreaker = new CircuitBreaker('outbound_http', { failureThreshold: 4, cooldownMs: 30_000 });
const featureFlags = new Map<string, FeatureFlagItem>(
  DEFAULT_FEATURE_FLAGS.map((f) => [f.key, { ...f }])
);

function isFlagEnabled(key: string): boolean {
  return featureFlags.get(key)?.enabled ?? true;
}

// OpenTelemetry-style trace correlation, P50/P95/P99 latency tracking & structured JSON logs
app.use('/api', (req, res, next) => {
  const startedMs = performance.now();
  const incomingTrace = String(req.headers['x-trace-id'] || '').replace(/[^a-f0-9]/gi, '');
  const traceId = incomingTrace.length === 32 ? incomingTrace.toLowerCase() : generateTraceId();
  res.setHeader('X-Trace-Id', traceId);
  res.setHeader('traceparent', buildTraceparent(traceId));

  // Auto-invalidate /api/state cache on mutating requests
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    stateCache.invalidatePrefix('state:');
  }

  res.on('finish', () => {
    const durationMs = Math.round((performance.now() - startedMs) * 10) / 10;
    telemetry.recordRequest(durationMs, res.statusCode);
    if (res.statusCode >= 500) {
      telemetry.recordError({
        traceId,
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
        message: `HTTP ${res.statusCode} on ${req.method} ${req.path}`,
      });
    }
    if (isFlagEnabled('structured_request_logs') && req.path !== '/healthz' && req.path !== '/readyz') {
      console.log(
        JSON.stringify({
          level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
          traceId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          durationMs,
        })
      );
    }
  });
  next();
});

// Idempotency-Key guard for mutating POST requests
app.use('/api', (req, res, next) => {
  if (req.method !== 'POST' || !isFlagEnabled('idempotency_guard')) {
    next();
    return;
  }
  const rawKey = String(req.headers['idempotency-key'] || '').trim();
  if (!rawKey || rawKey.length > 128) {
    next();
    return;
  }
  const cacheKey = `${req.path}:${rawKey}`;
  const existing = idempotencyStore.get(cacheKey);
  if (existing) {
    res.setHeader('X-Idempotency-Replayed', 'true');
    res.status(existing.statusCode).json(existing.body);
    return;
  }
  const origJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    if (res.statusCode < 500) {
      idempotencyStore.set(cacheKey, res.statusCode, body);
    }
    return origJson(body);
  }) as typeof res.json;
  next();
});

// Brotli (preferred) + Gzip response compression for JSON payloads (skips SSE streams)
app.use((req, res, next) => {
  if (!isFlagEnabled('brotli_compression') || req.path === '/api/assistant/stream') {
    next();
    return;
  }
  const algo = pickCompressionEncoding(String(req.headers['accept-encoding'] || ''));
  if (algo === 'identity') {
    next();
    return;
  }
  const origJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    const serialized = JSON.stringify(body);
    if (serialized.length < 1024) {
      return origJson(body);
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Encoding', algo);
    res.setHeader('Vary', 'Accept-Encoding');
    const compressed =
      algo === 'br'
        ? zlib.brotliCompressSync(serialized, {
            params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
          })
        : zlib.gzipSync(serialized, { level: 4 });
    res.setHeader('Content-Length', String(compressed.length));
    return res.end(compressed);
  }) as typeof res.json;
  next();
});

// Baseline security headers (preserve camera & microphone for Hand Gestures and Voice input)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  next();
});

const apiRateLimiter = new InMemoryRateLimiter({ maxRequests: 240, windowMs: 60_000 });
const expensiveRateLimiter = new InMemoryRateLimiter({ maxRequests: 30, windowMs: 60_000 });

const EXPENSIVE_ROUTE_RE =
  /^\/(assistant\/(run|stream|speak|transcribe)|learning\/(ingest\/|playbooks\/[^/]+\/run|evolutions\/propose)|voices\/(clone|import-by-id)|backup\/import|vision\/analyze|digitalise|career\/copilot)/;

app.use('/api', (req, res, next) => {
  const clientKey = req.ip || req.socket.remoteAddress || 'local';
  const general = apiRateLimiter.check(clientKey);
  res.setHeader('X-RateLimit-Limit', String(general.limit));
  res.setHeader('X-RateLimit-Remaining', String(general.remaining));
  if (!general.allowed) {
    res.setHeader('Retry-After', String(Math.ceil(general.retryAfterMs / 1000)));
    res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
    return;
  }
  if (req.method === 'POST' && EXPENSIVE_ROUTE_RE.test(req.path)) {
    const strict = expensiveRateLimiter.check(`${clientKey}:heavy`);
    if (!strict.allowed) {
      res.setHeader('Retry-After', String(Math.ceil(strict.retryAfterMs / 1000)));
      res.status(429).json({ error: 'Rate limit reached for heavy AI or upload actions. Please pause briefly.' });
      return;
    }
  }
  next();
});

app.use(express.json({ limit: '14mb' }));

const paramPropertySchema = z.object({
  type: z.enum(['string', 'number', 'integer', 'boolean', 'array', 'object']),
  description: z.string().max(400),
  enum: z.array(z.string()).optional(),
});

const toolInputSchema = z.object({
  name: z.string().min(2).max(60),
  displayName: z.string().min(2).max(80),
  description: z.string().min(4).max(500),
  category: z.enum(['assistant', 'integration', 'productivity', 'research', 'developer', 'automation', 'security', 'ai_ml']),
  kind: z.enum(['http', 'template', 'transform']),
  safetyTier: z.enum(['auto', 'confirm', 'blocked']),
  enabled: z.boolean().default(true),
  parameters: z.object({
    type: z.literal('object'),
    properties: z.record(z.string(), paramPropertySchema),
    required: z.array(z.string()).optional(),
  }),
  httpConfig: z
    .object({
      method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
      url: z.string().min(8).max(500),
      headers: z.record(z.string(), z.string()).optional(),
      bodyTemplate: z.string().max(4000).optional(),
    })
    .optional(),
  templateConfig: z
    .object({
      template: z.string().min(1).max(4000),
      outputFormat: z.enum(['text', 'json']),
    })
    .optional(),
  transformConfig: z
    .object({
      operation: z.enum(['text_stats', 'json_prettify', 'extract_action_items', 'timestamp_format', 'base64_encode']),
    })
    .optional(),
  sampleArgs: z.record(z.string(), z.unknown()).optional(),
});

const workflowInputSchema = z.object({
  name: z.string().min(2).max(80),
  slug: z.string().min(2).max(49),
  description: z.string().min(4).max(400),
  version: z.string().default('0.1.0'),
  author: z.string().default('custom'),
  inputVariables: z
    .array(
      z.object({
        name: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/),
        label: z.string().min(1).max(60),
        defaultValue: z.string().max(2000),
      })
    )
    .default([]),
  steps: z
    .array(
      z.object({
        id: z.string().optional(),
        toolName: z.string().min(1).max(60),
        label: z.string().min(1).max(80),
        argumentsTemplate: z.string().min(2).max(4000),
        outputKey: z.string().min(1).max(40),
      })
    )
    .min(1)
    .max(12),
});

function formatZodError(err: z.ZodError): string {
  return err.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
}

function getApiErrorStatus(err: unknown): number {
  const code = (err as { statusCode?: number; status?: number })?.statusCode ?? (err as { status?: number })?.status;
  if (typeof code === 'number' && code >= 400 && code < 600) return code;
  return 500;
}

function getFullState() {
  return {
    ...getAppState(),
    autoLearnStatus: getAutoLearnStatus(),
    systemSnapshot: getSystemSnapshotCached(),
  };
}

// Track active operator usage so free-time auto-learning waits politely until idle
app.use('/api', (req, _res, next) => {
  if (
    req.method !== 'GET' &&
    !req.path.startsWith('/learning/auto') &&
    req.path !== '/learning/settings'
  ) {
    touchUserActivity();
  }
  next();
});

// --- State bootstrap ---
app.get('/api/health', (_req, res) => {
  const diag = getStoreDiagnostics();
  res.json({
    ok: true,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    geminiConfigured: isGeminiConfigured(),
    elevenlabsConfigured: Boolean(process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_API_KEY.trim().length > 0),
    storeBytes: diag.storeBytes,
    backupBytes: diag.backupBytes,
    hasBackup: diag.hasBackup,
    recoveredFromBackup: diag.recoveredFromBackup,
    counts: diag.counts,
  });
});

app.get('/api/backup/export', (_req, res) => {
  const snapshot = exportFullBackup();
  const stamp = snapshot.exportedAt.slice(0, 10);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="dhiyami-backup-${stamp}.json"`);
  res.send(JSON.stringify(snapshot, null, 2));
});

app.post('/api/backup/import', (req, res) => {
  const validation = validateBackupPayload(req.body);
  if (!validation.ok) {
    res.status(400).json({ error: validation.error });
    return;
  }
  try {
    const counts = importFullBackup(validation.data);
    addExecutionLog({
      source: 'node_controller',
      toolName: 'backup_import',
      args: { schemaVersion: validation.schemaVersion, counts },
      status: 'ok',
      durationMs: 0,
      summary: `Restored workspace backup (${counts.tools} tools, ${counts.agents} agents, ${counts.knowledge} knowledge items).`,
    });
    res.json({ restored: true, schemaVersion: validation.schemaVersion, counts, state: getFullState() });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message || 'Could not restore backup file.' });
  }
});

// Liveness & readiness probes (K8s / container orchestrator compatible)
app.get('/api/healthz', (_req, res) => {
  res.json({ ok: true, status: 'alive', uptimeSeconds: Math.round(process.uptime()) });
});

app.get('/api/readyz', (_req, res) => {
  const diag = getStoreDiagnostics();
  const cb = outboundCircuitBreaker.snapshot();
  const ready = diag.storeBytes > 0 || diag.counts.tools > 0;
  res.status(ready ? 200 : 503).json({
    ok: ready,
    status: ready ? 'ready' : 'initializing',
    checks: {
      store: { ok: ready, bytes: diag.storeBytes, hasBackup: diag.hasBackup },
      cache: stateCache.stats(),
      circuitBreaker: cb,
    },
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/metrics', (_req, res) => {
  const diag = getStoreDiagnostics();
  res.json({
    uptimeSeconds: Math.round(process.uptime()),
    totalRequests: telemetry.totalRequests,
    totalErrors: telemetry.totalErrors,
    latency: telemetry.summary(),
    cache: stateCache.stats(),
    circuitBreaker: outboundCircuitBreaker.snapshot(),
    featureFlags: Array.from(featureFlags.values()),
    store: {
      bytes: diag.storeBytes,
      backupBytes: diag.backupBytes,
      hasBackup: diag.hasBackup,
    },
    memoryMb: Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10,
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/ops/errors', (_req, res) => {
  res.json({ errors: telemetry.recentErrors() });
});

app.get('/api/feature-flags', (_req, res) => {
  res.json({ flags: Array.from(featureFlags.values()) });
});

app.patch('/api/feature-flags/:key', (req, res) => {
  const key = String(req.params.key || '').trim();
  const existing = featureFlags.get(key);
  if (!existing) {
    res.status(404).json({ error: `Unknown feature flag "${key}".` });
    return;
  }
  const schema = z.object({ enabled: z.boolean() });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const updated: FeatureFlagItem = {
    ...existing,
    enabled: parsed.data.enabled,
    updatedAt: new Date().toISOString(),
  };
  featureFlags.set(key, updated);
  if (key === 'state_cache' && !parsed.data.enabled) {
    stateCache.clear();
  }
  res.json({ flag: updated, flags: Array.from(featureFlags.values()) });
});

app.post('/api/security/verify-webhook', (req, res) => {
  const schema = z.object({
    payload: z.string().max(100_000),
    signatureHex: z.string().min(8).max(200),
    timestampSec: z.number().finite(),
    maxSkewSec: z.number().int().min(30).max(3600).optional(),
    secretEnvOverride: z.string().max(256).optional(),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const secret = parsed.data.secretEnvOverride || process.env.WEBHOOK_SIGNING_SECRET || '';
  if (!secret) {
    res.status(400).json({ error: 'Configure WEBHOOK_SIGNING_SECRET in environment (or supply a test secret) to verify signatures.' });
    return;
  }
  const result = verifyWebhookSignature({
    payload: parsed.data.payload,
    secret,
    signatureHex: parsed.data.signatureHex,
    timestampSec: parsed.data.timestampSec,
    maxSkewSec: parsed.data.maxSkewSec,
  });
  res.status(result.valid ? 200 : 401).json(result);
});

app.get('/api/state', (_req, res) => {
  if (isFlagEnabled('state_cache')) {
    const cached = stateCache.get('state:full');
    if (cached) {
      res.setHeader('X-Cache', 'HIT');
      res.json(cached);
      return;
    }
    const fresh = getFullState();
    stateCache.set('state:full', fresh, 4_000);
    res.setHeader('X-Cache', 'MISS');
    res.json(fresh);
    return;
  }
  res.setHeader('X-Cache', 'BYPASS');
  res.json(getFullState());
});

// --- Live host system & OS process telemetry (read-only, no secrets) ---
app.get('/api/system/telemetry', async (_req, res) => {
  try {
    const snapshot = await buildSystemSnapshot();
    res.json(snapshot);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to read system telemetry.' });
  }
});

// --- Dynamic software/application logo resolver (3,000+ official simple-icons) ---
app.get('/api/software/icon', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 64) : '';
  if (!q.trim()) {
    res.json({ found: false });
    return;
  }
  const result = resolveSoftwareIconFromPack(q);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.json(result);
});

// --- Tools CRUD & Testing ---
app.post('/api/tools', (req, res) => {
  const parsed = toolInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const normalizedName = slugifyToolName(parsed.data.name);
  if (!normalizedName) {
    res.status(400).json({ error: 'Tool name must contain letters or digits.' });
    return;
  }

  const db = getDb();
  if (db.tools.some((t) => t.name === normalizedName)) {
    res.status(409).json({ error: `A tool named "${normalizedName}" already exists.` });
    return;
  }

  if (parsed.data.kind === 'http') {
    if (!parsed.data.httpConfig) {
      res.status(400).json({ error: 'HTTP tools require httpConfig.' });
      return;
    }
    // Check base URL syntax and SSRF safety with placeholder substitution
    const probeUrl = parsed.data.httpConfig.url.replace(/\{\{?[^}]+\}?\}/g, 'sample');
    const urlCheck = validateSafeExternalUrl(probeUrl);
    if (!urlCheck.ok) {
      res.status(400).json({ error: urlCheck.error });
      return;
    }
  }
  if (parsed.data.kind === 'template' && !parsed.data.templateConfig) {
    res.status(400).json({ error: 'Template tools require templateConfig.' });
    return;
  }
  if (parsed.data.kind === 'transform' && !parsed.data.transformConfig) {
    res.status(400).json({ error: 'Transform tools require transformConfig.' });
    return;
  }

  const now = new Date().toISOString();
  const tool: ToolDefinition = {
    id: makeId('tool'),
    ...parsed.data,
    name: normalizedName,
    isBuiltin: false,
    runCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  upsertTool(tool);
  res.status(201).json(tool);
});

app.patch('/api/tools/:id', (req, res) => {
  const db = getDb();
  const existing = db.tools.find((t) => t.id === req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Tool not found.' });
    return;
  }

  const patchSchema = z.object({
    enabled: z.boolean().optional(),
    displayName: z.string().min(2).max(80).optional(),
    description: z.string().min(4).max(500).optional(),
    safetyTier: z.enum(['auto', 'confirm', 'blocked']).optional(),
    category: z.enum(['assistant', 'integration', 'productivity', 'research', 'developer', 'automation', 'security', 'ai_ml']).optional(),
    parameters: toolInputSchema.shape.parameters.optional(),
    httpConfig: toolInputSchema.shape.httpConfig,
    templateConfig: toolInputSchema.shape.templateConfig,
    transformConfig: toolInputSchema.shape.transformConfig,
    sampleArgs: z.record(z.string(), z.unknown()).optional(),
  });

  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  if (parsed.data.httpConfig) {
    const probeUrl = parsed.data.httpConfig.url.replace(/\{\{?[^}]+\}?\}/g, 'sample');
    const urlCheck = validateSafeExternalUrl(probeUrl);
    if (!urlCheck.ok) {
      res.status(400).json({ error: urlCheck.error });
      return;
    }
  }

  const updated: ToolDefinition = {
    ...existing,
    ...parsed.data,
    safetyTier: existing.isBuiltin && existing.name === 'system_power_action' ? 'blocked' : (parsed.data.safetyTier ?? existing.safetyTier),
    updatedAt: new Date().toISOString(),
  };
  upsertTool(updated);
  res.json(updated);
});

app.delete('/api/tools/:id', (req, res) => {
  const ok = deleteTool(req.params.id);
  if (!ok) {
    res.status(400).json({ error: 'Tool not found or built-in tool cannot be deleted.' });
    return;
  }
  res.json({ deleted: true });
});

app.post('/api/tools/:id/test', async (req, res) => {
  const db = getDb();
  const tool = db.tools.find((t) => t.id === req.params.id);
  if (!tool) {
    res.status(404).json({ error: 'Tool not found.' });
    return;
  }

  const argsSchema = z.object({ args: z.record(z.string(), z.unknown()).default({}) });
  const parsed = argsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const outcome = await executeToolByName(tool.name, parsed.data.args, {
    source: 'tool_test',
  });
  res.status(outcome.status === 'error' || outcome.status === 'blocked' ? 400 : 200).json(outcome);
});

app.post('/api/security/scan-report', (req, res) => {
  const schema = z.object({
    title: z.string().max(160).optional(),
    targetName: z.string().max(160).optional(),
    group: z.string().max(120).optional(),
    code: z.string().max(100_000).optional(),
    config: z.string().max(100_000).optional(),
    headers: z.string().max(40_000).optional(),
    logs: z.string().max(100_000).optional(),
    dependencies: z.string().max(100_000).optional(),
    policy: z.string().max(100_000).optional(),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const hasAny = [
    parsed.data.code,
    parsed.data.config,
    parsed.data.headers,
    parsed.data.logs,
    parsed.data.dependencies,
    parsed.data.policy,
  ].some((v) => (v ?? '').trim().length > 0);
  if (!hasAny) {
    res.status(400).json({ error: 'Provide at least one artifact (code, config, headers, logs, dependencies, or policy) to scan.' });
    return;
  }
  const selectedSpecs = parsed.data.group
    ? SECURITY_TOOL_SPECS.filter((s) => s.group === parsed.data.group)
    : SECURITY_TOOL_SPECS;
  const report = buildUnifiedSecurityScanReport({
    ...parsed.data,
    specs: selectedSpecs.length > 0 ? selectedSpecs : SECURITY_TOOL_SPECS,
  });
  addExecutionLog({
    source: 'tool_test',
    toolName: 'security_scan_report_builder',
    status: 'ok',
    durationMs: 1,
    summary: `Generated defensive scan report (${report.scannersExecuted} scanners, score ${report.overallScore}/100, grade ${report.overallGrade})`,
    args: { targetName: report.targetName, scanners: report.scannersExecuted },
    result: { score: report.overallScore, grade: report.overallGrade, counts: report.findingCounts },
  });
  res.json(report);
});

const websiteAuditLimiter = new InMemoryRateLimiter({ maxRequests: 12, windowMs: 60_000 });

app.post('/api/security/website-audit', async (req, res) => {
  if (!isFlagEnabled('website_passive_audit')) {
    res.status(503).json({
      error: 'Passive website posture audit is temporarily disabled via feature flag.',
    });
    return;
  }
  const clientKey = String(req.ip || req.socket.remoteAddress || 'local');
  if (!websiteAuditLimiter.check(clientKey).allowed) {
    res.status(429).json({
      error: 'Too many website posture audits in a short window. Please wait a minute before retrying.',
    });
    return;
  }

  const schema = z.object({
    url: z.string().trim().min(4).max(512),
    confirmAuthorized: z.boolean(),
    checkWellKnown: z.boolean().optional().default(true),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  if (!parsed.data.confirmAuthorized) {
    res.status(403).json({
      error:
        'Authorization confirmation required: please confirm that you own or have explicit written permission to run a passive security posture review on this URL.',
    });
    return;
  }

  try {
    const report = await outboundCircuitBreaker.execute(() =>
      runPassiveWebsiteAudit({
        url: parsed.data.url,
        checkWellKnown: parsed.data.checkWellKnown,
      })
    );
    addExecutionLog({
      source: 'tool_test',
      toolName: 'passive_website_audit',
      status: 'ok',
      durationMs: report.durationMs,
      summary: `Passive posture audit on ${report.finalUrl} — Score ${report.overallScore}/100 (Grade ${report.overallGrade})`,
      args: { url: parsed.data.url, checkWellKnown: parsed.data.checkWellKnown },
      result: {
        statusCode: report.statusCode,
        overallScore: report.overallScore,
        overallGrade: report.overallGrade,
        counts: report.findingCounts,
      },
    });
    res.json(report);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Passive website posture audit failed.';
    const isBlocked = /blocked|private|loopback|reserved|invalid|scheme|only http|credentials|localhost|metadata/i.test(message);
    addExecutionLog({
      source: 'tool_test',
      toolName: 'passive_website_audit',
      status: isBlocked ? 'blocked' : 'error',
      durationMs: 1,
      summary: `Passive audit ${isBlocked ? 'blocked' : 'failed'} for ${parsed.data.url}: ${message}`,
      args: { url: parsed.data.url },
      result: { error: message },
    });
    res.status(isBlocked ? 400 : 502).json({ error: message });
  }
});

// --- Workflows (Dhiyami multi-step skills) ---
app.post('/api/workflows', (req, res) => {
  const parsed = workflowInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const validation = validateWorkflowDefinition(parsed.data);
  if (!validation.valid) {
    res.status(400).json({ error: validation.errors.join(' ') });
    return;
  }

  const now = new Date().toISOString();
  const workflow: WorkflowDefinition = {
    id: makeId('wf'),
    slug: parsed.data.slug.trim(),
    name: parsed.data.name.trim(),
    description: parsed.data.description.trim(),
    version: parsed.data.version,
    author: parsed.data.author,
    source: 'custom',
    inputVariables: parsed.data.inputVariables,
    steps: parsed.data.steps.map((s) => ({
      ...s,
      id: s.id || makeId('step'),
    })),
    runCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  upsertWorkflow(workflow);
  res.status(201).json(workflow);
});

app.delete('/api/workflows/:id', (req, res) => {
  const ok = deleteWorkflow(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Workflow not found.' });
    return;
  }
  res.json({ deleted: true });
});

app.get('/api/workflows/:id/toml', (req, res) => {
  const wf = getDb().workflows.find((w) => w.id === req.params.id);
  if (!wf) {
    res.status(404).json({ error: 'Workflow not found.' });
    return;
  }
  res.type('text/plain').send(exportWorkflowToToml(wf));
});

app.post('/api/workflows/:id/run', async (req, res) => {
  const wf = getDb().workflows.find((w) => w.id === req.params.id);
  if (!wf) {
    res.status(404).json({ error: 'Workflow not found.' });
    return;
  }

  const parsed = z.object({ inputs: z.record(z.string(), z.string()).default({}) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const context: Record<string, unknown> = {
    date: new Date().toISOString().slice(0, 10),
    ...parsed.data.inputs,
  };
  const stepResults: WorkflowStepResult[] = [];
  let totalDurationMs = 0;
  let overallStatus: 'completed' | 'failed' | 'awaiting_approval' = 'completed';
  let finalOutput = '';

  for (const step of wf.steps) {
    let argsObj: Record<string, unknown>;
    try {
      const interpolated = interpolateTemplate(step.argumentsTemplate, context, { jsonStringEscape: true });
      argsObj = JSON.parse(interpolated) as Record<string, unknown>;
    } catch (err) {
      stepResults.push({
        stepId: step.id,
        label: step.label,
        toolName: step.toolName,
        outputKey: step.outputKey,
        status: 'error',
        output: err instanceof Error ? err.message : 'Failed to parse step arguments template.',
        durationMs: 0,
      });
      overallStatus = 'failed';
      break;
    }

    const outcome = await executeToolByName(step.toolName, argsObj, { source: 'workflow' });
    totalDurationMs += outcome.durationMs;

    const outputText =
      outcome.status === 'ok'
        ? typeof outcome.output === 'string'
          ? outcome.output
          : JSON.stringify(outcome.output, null, 2)
        : outcome.error || outcome.summary;

    context[step.outputKey] =
      typeof outcome.output === 'object' && outcome.output !== null && 'text' in outcome.output
        ? (outcome.output as { text: unknown }).text
        : outcome.output ?? outputText;

    stepResults.push({
      stepId: step.id,
      label: step.label,
      toolName: step.toolName,
      outputKey: step.outputKey,
      status: outcome.status === 'ok' ? 'ok' : outcome.status === 'awaiting_approval' ? 'awaiting_approval' : 'error',
      output: outputText,
      durationMs: outcome.durationMs,
    });

    finalOutput = outputText;
    if (outcome.status === 'awaiting_approval') {
      overallStatus = 'awaiting_approval';
      break;
    }
    if (outcome.status === 'error' || outcome.status === 'blocked') {
      overallStatus = 'failed';
      break;
    }
  }

  const runRecord = {
    id: makeId('run'),
    workflowId: wf.id,
    workflowName: wf.name,
    inputs: parsed.data.inputs,
    status: overallStatus,
    stepResults,
    finalOutput,
    totalDurationMs,
    startedAt: new Date().toISOString(),
  };
  recordWorkflowRun(runRecord);
  res.json(runRecord);
});

// --- Tasks ---
app.post('/api/tasks', (req, res) => {
  const schema = z.object({
    title: z.string().min(2).max(120),
    description: z.string().max(600).default(''),
    priority: z.enum(['low', 'medium', 'high']).default('medium'),
    assignedTool: z.string().max(60).optional(),
    scheduleLabel: z.string().max(60).optional(),
    dueDate: z.string().max(30).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const now = new Date().toISOString();
  const task = {
    id: makeId('task'),
    ...parsed.data,
    status: 'queued' as const,
    createdAt: now,
    updatedAt: now,
  };
  addTask(task);
  res.status(201).json(task);
});

app.patch('/api/tasks/:id', (req, res) => {
  const schema = z.object({
    status: z.enum(['queued', 'in_progress', 'completed', 'failed']).optional(),
    priority: z.enum(['low', 'medium', 'high']).optional(),
    title: z.string().min(2).max(120).optional(),
    description: z.string().max(600).optional(),
    lastResult: z.string().max(2000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const updated = updateTask(req.params.id, parsed.data);
  if (!updated) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  res.json(updated);
});

app.delete('/api/tasks/:id', (req, res) => {
  if (!deleteTask(req.params.id)) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  res.json({ deleted: true });
});

// --- Approvals Queue ---
app.post('/api/approvals/:id/decide', async (req, res) => {
  const schema = z.object({
    decision: z.enum(['approved', 'denied']),
    note: z.string().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = getDb();
  const item = db.approvals.find((a) => a.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Approval request not found.' });
    return;
  }
  if (item.status !== 'pending') {
    res.status(409).json({ error: `Request is already ${item.status}.` });
    return;
  }

  item.status = parsed.data.decision;
  item.resolutionNote = parsed.data.note || (parsed.data.decision === 'approved' ? 'Approved in dashboard.' : 'Denied by operator.');
  item.resolvedAt = new Date().toISOString();

  if (parsed.data.decision === 'approved') {
    const outcome = await executeToolByName(item.toolName, item.payload, {
      source: 'approval',
      bypassApproval: true,
    });
    item.executionResult =
      outcome.status === 'ok'
        ? typeof outcome.output === 'string'
          ? outcome.output
          : JSON.stringify(outcome.output)
        : outcome.error || outcome.summary;
  } else {
    addExecutionLog({
      source: 'approval',
      toolName: item.toolName,
      status: 'blocked',
      durationMs: 1,
      summary: `Operator denied pending action (${item.id})`,
      args: item.payload,
      error: item.resolutionNote,
    });
  }

  persist();
  res.json(item);
});

// --- Memory & Reminders ---
app.post('/api/memories', (req, res) => {
  const schema = z.object({
    content: z.string().min(3).max(2000),
    category: z.string().min(1).max(40).default('fact'),
    pinned: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  if (isBlockedMemoryContent(parsed.data.content)) {
    res.status(400).json({
      error: 'Blocked for privacy: passwords, API keys, card numbers, and medical records are never saved to memory.',
    });
    return;
  }
  const item = {
    id: makeId('mem'),
    content: parsed.data.content.trim(),
    category: parsed.data.category.trim(),
    source: 'user',
    pinned: Boolean(parsed.data.pinned),
    confidence: 1,
    provenance: 'Manual entry',
    createdAt: new Date().toISOString(),
  };
  addMemory(item);
  res.status(201).json({ memory: item, state: getAppState() });
});

app.patch('/api/memories/:id', (req, res) => {
  const schema = z.object({
    content: z.string().min(3).max(2000).optional(),
    category: z.string().min(1).max(40).optional(),
    pinned: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  if (parsed.data.content && isBlockedMemoryContent(parsed.data.content)) {
    res.status(400).json({
      error: 'Blocked for privacy: sensitive secrets and medical records cannot be saved to memory.',
    });
    return;
  }
  const updated = updateMemory(req.params.id, parsed.data);
  if (!updated) {
    res.status(404).json({ error: 'Memory item not found.' });
    return;
  }
  res.json({ memory: updated, state: getAppState() });
});

app.delete('/api/memories/:id', (req, res) => {
  if (!deleteMemory(req.params.id)) {
    res.status(404).json({ error: 'Memory item not found.' });
    return;
  }
  res.json({ deleted: true, state: getAppState() });
});

// --- Knowledge Base (RAG Documents & Search, ported from AURA) ---
app.post('/api/kb', (req, res) => {
  const schema = z.object({
    title: z.string().min(1).max(160),
    filename: z.string().min(1).max(180).optional(),
    content: z.string().min(5).max(120_000),
    tags: z.array(z.string().min(1).max(32)).max(12).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const id = makeId('kb');
  const filename = (parsed.data.filename || `${parsed.data.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`).trim();
  const chunks = chunkDocumentText(id, filename, parsed.data.content);
  const doc = {
    id,
    title: parsed.data.title.trim(),
    filename,
    content: parsed.data.content,
    tags: parsed.data.tags ?? [],
    chunkCount: chunks.length,
    byteLength: Buffer.byteLength(parsed.data.content, 'utf8'),
    chunks,
    createdAt: new Date().toISOString(),
  };
  addKbDoc(doc);
  addExecutionLog({
    source: 'assistant',
    toolName: 'kb_ingest',
    status: 'ok',
    durationMs: 4,
    summary: `Indexed "${doc.title}" (${doc.chunkCount} chunks)`,
    args: { filename: doc.filename, bytes: doc.byteLength },
  });
  res.status(201).json({ doc, state: getAppState() });
});

app.post('/api/kb/search', (req, res) => {
  const schema = z.object({
    query: z.string().min(1).max(400),
    topK: z.number().int().min(1).max(12).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const store = getDb();
  const allChunks = (store.kbDocs ?? []).flatMap((d) => d.chunks ?? []);
  const hits = searchKbChunks(parsed.data.query, allChunks, parsed.data.topK ?? 6);
  res.json({ hits });
});

app.delete('/api/kb/:id', (req, res) => {
  if (!deleteKbDoc(req.params.id)) {
    res.status(404).json({ error: 'Knowledge document not found.' });
    return;
  }
  res.json({ deleted: true, state: getAppState() });
});

// --- Tamper-Evident Audit Hash Chain Verification (ported from AURA) ---
app.post('/api/audit/verify', (_req, res) => {
  const store = getDb();
  const verification = verifyAuditChainEntries(store.auditChain ?? []);
  res.json({ verification });
});

// --- Multimodal Vision Mode Analyzer (live camera frame or image upload) ---
app.post('/api/vision/analyze', async (req, res) => {
  const schema = z.object({
    data: z.string().min(16).max(14_000_000),
    mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
    prompt: z.string().min(2).max(2000).default('Describe what you see and highlight any actionable details, errors, or insights.'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const startedAt = Date.now();
  try {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: [
        { type: 'text', text: parsed.data.prompt },
        { type: 'image', data: parsed.data.data, mime_type: parsed.data.mimeType },
      ],
      system_instruction:
        'You are Dhiyami Vision, a sharp visual analyst. Inspect the image thoroughly (UI screenshots, error logs, circuits, documents, objects, or scenes). Be concrete, accurate, and well-structured.',
      store: false,
    });
    const text = interaction.output_text?.trim() || 'No visual analysis returned.';
    addExecutionLog({
      source: 'assistant',
      toolName: 'vision_analyze',
      status: 'ok',
      durationMs: Date.now() - startedAt,
      summary: `Vision check (${parsed.data.mimeType}): ${parsed.data.prompt.slice(0, 60)}`,
      args: { mimeType: parsed.data.mimeType },
    });
    res.json({ analysis: text, model: 'gemini-helium', durationMs: Date.now() - startedAt, state: getAppState() });
  } catch (err) {
    const statusCode = (err as { statusCode?: number }).statusCode ?? 500;
    res.status(statusCode).json({ error: err instanceof Error ? err.message : 'Vision analysis failed.' });
  }
});

// --- Document & Binary File Digitalisation (magic bytes, entropy, dimensions + optional AI OCR) ---
app.post('/api/digitalise', async (req, res) => {
  const schema = z.object({
    filename: z.string().min(1).max(200),
    mimeType: z.string().min(1).max(120).default('application/octet-stream'),
    data: z.string().min(1).max(16_000_000),
    extractWithAi: z.boolean().optional(),
    saveToKb: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const buf = Buffer.from(parsed.data.data, 'base64');
  const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  const magicSignature = detectMagicSignature(bytes, parsed.data.filename);
  const { entropy, histogram } = computeByteStats(bytes);
  const dimensions = parseImageDimensions(bytes);
  const sha256 = createHash('sha256').update(buf).digest('hex');

  let summary: string | undefined;
  let extractedText: string | undefined;
  let entities: Array<{ label: string; value: string }> = [];

  const isTextLike =
    magicSignature.includes('plain text') ||
    magicSignature.includes('JSON') ||
    magicSignature.includes('SVG') ||
    /\.(txt|md|csv|json|log|xml|yaml|yml|toml)$/i.test(parsed.data.filename);

  if (isTextLike && buf.length <= 200_000) {
    extractedText = buf.toString('utf8').slice(0, 40_000);
  }

  const isImageMime = /^image\/(png|jpeg|webp|gif)$/.test(parsed.data.mimeType);
  if (parsed.data.extractWithAi && isGeminiConfigured()) {
    try {
      const ai = getGeminiClient();
      if (isImageMime) {
        const result = await ai.interactions.create({
          model: 'gemini-helium',
          input: [
            {
              type: 'text',
              text: 'Extract all visible text and key structured fields (dates, totals, vendor, IDs, headings) from this document/image. Reply as strict JSON with keys: summary (string), extractedText (string), entities (array of {label, value}).',
            },
            { type: 'image', data: parsed.data.data, mime_type: parsed.data.mimeType as 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' },
          ],
          response_format: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              extractedText: { type: 'string' },
              entities: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { label: { type: 'string' }, value: { type: 'string' } },
                  required: ['label', 'value'],
                },
              },
            },
            required: ['summary', 'extractedText', 'entities'],
          },
          store: false,
        });
        const parsedJson = JSON.parse(result.output_text || '{}') as {
          summary?: string;
          extractedText?: string;
          entities?: Array<{ label: string; value: string }>;
        };
        summary = parsedJson.summary;
        extractedText = parsedJson.extractedText;
        entities = Array.isArray(parsedJson.entities) ? parsedJson.entities.slice(0, 20) : [];
      } else if (extractedText) {
        const result = await ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          input: `Summarize this file (${parsed.data.filename}) and extract up to 10 key entities (label/value pairs). Reply as strict JSON with keys: summary (string), entities (array of {label, value}).\n\nContent:\n${extractedText.slice(0, 8000)}`,
          response_format: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              entities: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { label: { type: 'string' }, value: { type: 'string' } },
                  required: ['label', 'value'],
                },
              },
            },
            required: ['summary', 'entities'],
          },
          store: false,
        });
        const parsedJson = JSON.parse(result.output_text || '{}') as {
          summary?: string;
          entities?: Array<{ label: string; value: string }>;
        };
        summary = parsedJson.summary;
        entities = Array.isArray(parsedJson.entities) ? parsedJson.entities.slice(0, 20) : [];
      }
    } catch {
      // Keep deterministic binary forensics even if optional AI OCR fails
    }
  }

  const artifact = {
    id: makeId('dig'),
    filename: parsed.data.filename,
    mimeType: parsed.data.mimeType,
    sizeBytes: buf.length,
    magicSignature,
    entropy,
    histogram,
    dimensions,
    sha256,
    summary,
    extractedText: extractedText?.slice(0, 12_000),
    entities,
    createdAt: new Date().toISOString(),
  };
  addDigitalisedDoc(artifact);

  if (parsed.data.saveToKb && (extractedText || summary)) {
    const kbText = [
      `# ${artifact.filename}`,
      `Signature: ${artifact.magicSignature}`,
      `SHA-256: ${artifact.sha256}`,
      summary ? `\n## Summary\n${summary}` : '',
      entities.length > 0 ? `\n## Entities\n${entities.map((e) => `- **${e.label}**: ${e.value}`).join('\n')}` : '',
      extractedText ? `\n## Extracted Text\n${extractedText}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    const kbId = makeId('kb');
    const chunks = chunkDocumentText(kbId, artifact.filename, kbText);
    addKbDoc({
      id: kbId,
      title: artifact.filename,
      filename: artifact.filename,
      content: kbText,
      tags: ['scanned', 'digitalised'],
      chunkCount: chunks.length,
      byteLength: Buffer.byteLength(kbText, 'utf8'),
      chunks,
      createdAt: new Date().toISOString(),
    });
  }

  addExecutionLog({
    source: 'assistant',
    toolName: 'digitalise_file',
    status: 'ok',
    durationMs: 12,
    summary: `Scanned ${artifact.filename} (${artifact.magicSignature}, entropy ${artifact.entropy})`,
    args: { filename: artifact.filename, sizeBytes: artifact.sizeBytes },
  });

  res.status(201).json({ artifact, state: getAppState() });
});

app.delete('/api/digitalise/:id', (req, res) => {
  if (!deleteDigitalisedDoc(req.params.id)) {
    res.status(404).json({ error: 'Scanned artifact not found.' });
    return;
  }
  res.json({ deleted: true, state: getAppState() });
});

app.post('/api/reminders', (req, res) => {
  const schema = z.object({
    text: z.string().min(2).max(240),
    dueAt: z.string().min(2).max(60),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const item = {
    id: makeId('rem'),
    text: parsed.data.text.trim(),
    dueAt: parsed.data.dueAt.trim(),
    completed: false,
    createdAt: new Date().toISOString(),
  };
  addReminder(item);
  res.status(201).json(item);
});

app.patch('/api/reminders/:id/toggle', (req, res) => {
  const item = toggleReminder(req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Reminder not found.' });
    return;
  }
  res.json(item);
});

app.delete('/api/reminders/:id', (req, res) => {
  if (!deleteReminder(req.params.id)) {
    res.status(404).json({ error: 'Reminder not found.' });
    return;
  }
  res.json({ deleted: true });
});

// --- Assistant chat powered by Gemini Interactions API + Custom Function Calling ---
app.post('/api/assistant/clear', (_req, res) => {
  clearChatMessages();
  res.json({ cleared: true });
});

app.post('/api/assistant/run', async (req, res) => {
  const schema = z.object({
    prompt: z.string().min(1).max(6000),
    thinkingLevel: z.enum(['minimal', 'low', 'medium', 'high']).default('low'),
    specialistMode: z.enum(['operations', 'coder', 'ai_ml', 'cybersecurity']).default('operations'),
    toneMode: TONE_MODE_ZOD.default('auto'),
    localHour: z.number().int().min(0).max(23).optional(),
    localDay: z.number().int().min(0).max(6).optional(),
    enabledToolNames: z.array(z.string()).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  if (!isGeminiConfigured()) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured. Open Settings > Secrets to attach your API key before running the assistant.',
    });
    return;
  }

  const db = getDb();
  const scrubbed = scrubSensitiveInput(parsed.data.prompt.trim());
  const injectionScan = scanPromptInjection(scrubbed.sanitized);
  const userMessage: ChatMessage = {
    id: makeId('msg'),
    role: 'user',
    content: scrubbed.sanitized,
    timestamp: new Date().toISOString(),
  };
  addChatMessage(userMessage);
  if (scrubbed.redactedCount > 0 || injectionScan.riskLevel === 'high') {
    addExecutionLog({
      source: 'tool_test',
      toolName: 'safety_shield',
      status: injectionScan.riskLevel === 'high' ? 'blocked' : 'ok',
      durationMs: 1,
      summary: `Safety Shield redacted ${scrubbed.redactedCount} secret(s)${injectionScan.riskLevel !== 'safe' ? ` · injection risk: ${injectionScan.riskLevel}` : ''}`,
      args: { categories: scrubbed.categories, riskLevel: injectionScan.riskLevel },
      result: { findingCount: injectionScan.findings.length },
    });
  }

  const intent = classifyChatIntent(userMessage.content);
  const isFastCasual = intent.kind === 'casual';
  const specialist = SPECIALIST_PROFILES[parsed.data.specialistMode as SpecialistMode];
  const toneDecision = resolveAdaptiveTone({
    requestedMode: parsed.data.toneMode,
    prompt: userMessage.content,
    specialistMode: parsed.data.specialistMode as SpecialistMode,
    hourOfDay: parsed.data.localHour,
    dayOfWeek: parsed.data.localDay,
  });

  const selectedSet = parsed.data.enabledToolNames ? new Set(parsed.data.enabledToolNames) : null;
  const orchestratorCtx = isFastCasual
    ? null
    : buildOrchestratorContext({
        prompt: userMessage.content,
        specialistMode: parsed.data.specialistMode as SpecialistMode,
        tools: db.tools,
        agents: db.agents,
        selectedToolSet: selectedSet,
      });

  const toolDeclarations = orchestratorCtx ? orchestratorCtx.toolDeclarations : [];

  const relevantKnowledge =
    !isFastCasual && db.learningSettings?.autoInjectKnowledge
      ? selectRelevantKnowledge(
          db.knowledge ?? [],
          userMessage.content,
          parsed.data.specialistMode as SpecialistMode,
          db.learningSettings.maxInjectedEntries
        )
      : [];
  const learnedBlock = isFastCasual
    ? ''
    : buildLearnedContextBlock({
        relevantKnowledge,
        appliedCoreDirectives: db.evolutions ?? [],
      });
  const playbookBlock = isFastCasual
    ? ''
    : buildPlaybookContextBlock(
        selectRelevantPlaybooks(db.playbooks ?? [], userMessage.content, 2)
      );
  if (relevantKnowledge.length > 0) {
    bumpKnowledgeUsage(relevantKnowledge.map((k) => k.id));
  }

  const systemInstruction = isFastCasual
    ? [
        'You are Dhiyami, a sharp, warm, helpful AI companion. Reply naturally and concisely to everyday conversation. When showing math, use complete valid LaTeX (`$...$` inline, blank-line-padded `$$...$$` display blocks) and clear numbered steps.',
        toneDecision.systemDirective,
      ].join('\n')
    : [
        specialist.systemPrompt,
        toneDecision.systemDirective,
        learnedBlock,
        playbookBlock,
        orchestratorCtx?.orchestratorGuidance || '',
        'Keep responses well-structured, accurate, and grounded strictly in actual tool and agent outputs.',
      ]
        .filter(Boolean)
        .join('\n');

  const modelToUse = isFastCasual ? 'gemini-3.5-flash-lite' : 'gemini-helium';
  const effectiveThinking = isFastCasual ? 'minimal' : parsed.data.thinkingLevel;

  const traces: ChatToolTrace[] = [];
  const citations: Array<{ url: string; title?: string }> = [];

  try {
    const ai = getGeminiClient();

    const recentHistory = db.messages
      .slice(isFastCasual ? -5 : -7, -1)
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, isFastCasual ? 200 : 400)}`)
      .join('\n');

    const initialInput = recentHistory
      ? `Prior context:\n${recentHistory}\n\nCurrent request:\n${userMessage.content}`
      : userMessage.content;

    let interaction = await ai.interactions.create({
      model: modelToUse,
      input: initialInput,
      system_instruction: systemInstruction,
      tools: toolDeclarations.length > 0 ? toolDeclarations : undefined,
      generation_config: { thinking_level: effectiveThinking },
      store: isFastCasual ? false : undefined,
    });

    citations.push(...extractCitations(interaction.steps as Array<Record<string, unknown>> | undefined));

    // Allow up to 5 tool/agent orchestration rounds (discover -> execute/delegate -> synthesize)
    for (let round = 0; !isFastCasual && round < 5; round++) {
      const calls = (interaction.steps ?? []).filter(
        (step): step is { type: 'function_call'; id: string; name: string; arguments: Record<string, unknown> } =>
          step.type === 'function_call'
      );
      if (calls.length === 0) break;

      const resultSteps = await Promise.all(
        calls.map(async (call) => {
          const callArgs =
            call.arguments && typeof call.arguments === 'object' ? (call.arguments as Record<string, unknown>) : {};
          const { trace, serializedOutput } = await executeOrchestratedToolCall({
            name: call.name,
            args: callArgs,
            selectedToolSet: selectedSet,
            specialistMode: parsed.data.specialistMode as SpecialistMode,
            toneMode: parsed.data.toneMode,
            hourOfDay: parsed.data.localHour,
            dayOfWeek: parsed.data.localDay,
          });
          traces.push(trace);

          return {
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            result: serializedOutput,
          };
        })
      );

      interaction = await ai.interactions.create({
        model: modelToUse,
        previous_interaction_id: interaction.id,
        input: resultSteps,
        system_instruction: systemInstruction,
        tools: toolDeclarations.length > 0 ? toolDeclarations : undefined,
        generation_config: { thinking_level: effectiveThinking },
      });
      citations.push(...extractCitations(interaction.steps as Array<Record<string, unknown>> | undefined));
    }

    const assistantMessage: ChatMessage = {
      id: makeId('msg'),
      role: 'assistant',
      content: interaction.output_text?.trim() || 'Completed tool calls without additional text output.',
      timestamp: new Date().toISOString(),
      model: modelToUse,
      thinkingLevel: effectiveThinking,
      specialistMode: parsed.data.specialistMode,
      tone: toneDecision.tone,
      toneReason: toneDecision.reason,
      learnedUsedCount: relevantKnowledge.length > 0 ? relevantKnowledge.length : undefined,
      traces: traces.length > 0 ? traces : undefined,
      citations: citations.length > 0 ? citations : undefined,
      routedSummary: orchestratorCtx?.routedSummary,
    };
    addChatMessage(assistantMessage);

    res.json({ userMessage, assistantMessage, state: getAppState() });
  } catch (err) {
    const status = getApiErrorStatus(err);
    const errorMsg = err instanceof Error ? err.message : 'Assistant request failed.';
    res.status(status).json({ error: errorMsg, traces });
  }
});

// --- Fast SSE streaming chat endpoint (instant token delivery for casual talk & tool tasks) ---
app.post('/api/assistant/stream', async (req, res) => {
  const schema = z.object({
    prompt: z.string().min(1).max(6000),
    thinkingLevel: z.enum(['minimal', 'low', 'medium', 'high']).default('minimal'),
    specialistMode: z.enum(['operations', 'coder', 'ai_ml', 'cybersecurity']).default('operations'),
    toneMode: TONE_MODE_ZOD.default('auto'),
    localHour: z.number().int().min(0).max(23).optional(),
    localDay: z.number().int().min(0).max(6).optional(),
    enabledToolNames: z.array(z.string()).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  if (!isGeminiConfigured()) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured. Open Settings > Secrets to attach your API key before running the assistant.',
    });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (payload: Record<string, unknown>) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  const db = getDb();
  const scrubbed = scrubSensitiveInput(parsed.data.prompt.trim());
  const userMessage: ChatMessage = {
    id: makeId('msg'),
    role: 'user',
    content: scrubbed.sanitized,
    timestamp: new Date().toISOString(),
  };
  addChatMessage(userMessage);
  if (scrubbed.redactedCount > 0) {
    sendEvent({
      type: 'shield',
      redactedCount: scrubbed.redactedCount,
      categories: scrubbed.categories,
    });
  }

  const intent = classifyChatIntent(userMessage.content);
  const isFastCasual = intent.kind === 'casual';
  const specialist = SPECIALIST_PROFILES[parsed.data.specialistMode as SpecialistMode];
  const toneDecision = resolveAdaptiveTone({
    requestedMode: parsed.data.toneMode,
    prompt: userMessage.content,
    specialistMode: parsed.data.specialistMode as SpecialistMode,
    hourOfDay: parsed.data.localHour,
    dayOfWeek: parsed.data.localDay,
  });

  sendEvent({ type: 'start', userMessage, fastPath: isFastCasual, tone: toneDecision.tone });

  const traces: ChatToolTrace[] = [];
  const citations: Array<{ url: string; title?: string }> = [];

  try {
    const ai = getGeminiClient();

    if (isFastCasual) {
      const recentHistory = db.messages
        .slice(-5, -1)
        .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, 200)}`)
        .join('\n');
      const initialInput = recentHistory
        ? `Recent chat:\n${recentHistory}\n\nUser: ${userMessage.content}`
        : userMessage.content;

      const systemInstruction = [
        'You are Dhiyami, a sharp, warm, helpful AI companion. Reply naturally and concisely to everyday conversation. When showing math, use complete valid LaTeX (`$...$` inline, blank-line-padded `$$...$$` display blocks) and clear numbered steps.',
        toneDecision.systemDirective,
      ].join('\n');

      const stream = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: initialInput,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: 'minimal' },
        stream: true,
        store: false,
      });

      let fullText = '';
      for await (const event of stream) {
        if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
          fullText += event.delta.text;
          sendEvent({ type: 'delta', text: event.delta.text });
        }
      }

      const assistantMessage: ChatMessage = {
        id: makeId('msg'),
        role: 'assistant',
        content: fullText.trim() || 'I’m here! How can I help?',
        timestamp: new Date().toISOString(),
        model: 'gemini-3.5-flash-lite',
        thinkingLevel: 'minimal',
        specialistMode: parsed.data.specialistMode,
        tone: toneDecision.tone,
        toneReason: `${toneDecision.reason} · Fast chat`,
      };
      addChatMessage(assistantMessage);
      sendEvent({ type: 'done', userMessage, assistantMessage, state: getAppState() });
      res.end();
      return;
    }

    // Smart routed tool + multi-agent orchestration path (keeps latency low across 340+ tools & 246+ agents)
    const selectedSet = parsed.data.enabledToolNames ? new Set(parsed.data.enabledToolNames) : null;
    const orchestratorCtx = buildOrchestratorContext({
      prompt: userMessage.content,
      specialistMode: parsed.data.specialistMode as SpecialistMode,
      tools: db.tools,
      agents: db.agents,
      selectedToolSet: selectedSet,
    });
    const toolDeclarations = orchestratorCtx.toolDeclarations;

    const relevantKnowledge = db.learningSettings?.autoInjectKnowledge
      ? selectRelevantKnowledge(
          db.knowledge ?? [],
          userMessage.content,
          parsed.data.specialistMode as SpecialistMode,
          db.learningSettings.maxInjectedEntries
        )
      : [];
    const learnedBlock = buildLearnedContextBlock({
      relevantKnowledge,
      appliedCoreDirectives: db.evolutions ?? [],
    });
    const playbookBlock = buildPlaybookContextBlock(
      selectRelevantPlaybooks(db.playbooks ?? [], userMessage.content, 2)
    );
    if (relevantKnowledge.length > 0) {
      bumpKnowledgeUsage(relevantKnowledge.map((k) => k.id));
    }

    // Automatically extract safe durable memories ("Remember that...") from user turn
    const memProposals = proposeMemoriesFromTurn(userMessage.content);
    for (const p of memProposals) {
      const exists = (db.memories ?? []).some(
        (m) => m.content.toLowerCase() === p.content.toLowerCase()
      );
      if (!exists) {
        addMemory({
          id: makeId('mem'),
          content: p.content,
          category: p.category,
          source: 'auto_chat',
          confidence: p.confidence,
          provenance: 'Extracted from conversation',
          createdAt: new Date().toISOString(),
        });
      }
    }

    // Ground replies in pinned/recent Long-Term Memories + matching Knowledge Base (RAG) chunks
    const topMemories = [...(db.memories ?? [])]
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
      .slice(0, 6);
    const memoryBlock =
      topMemories.length > 0
        ? `User long-term memory:\n${topMemories.map((m) => `- [${m.category}] ${m.content}`).join('\n')}`
        : '';

    const kbChunks = (db.kbDocs ?? []).flatMap((d) => d.chunks ?? []);
    const kbHits = searchKbChunks(userMessage.content, kbChunks, 3);
    const ragBlock =
      kbHits.length > 0
        ? `Relevant Knowledge Base excerpts (cite filename when used):\n${kbHits
            .map((h) => `- [${h.filename}] ${h.excerpt}`)
            .join('\n')}`
        : '';

    const systemInstruction = [
      specialist.systemPrompt,
      toneDecision.systemDirective,
      learnedBlock,
      playbookBlock,
      memoryBlock,
      ragBlock,
      orchestratorCtx.orchestratorGuidance,
      'Keep responses well-structured, accurate, and grounded strictly in actual tool and agent outputs.',
    ]
      .filter(Boolean)
      .join('\n');

    const recentHistory = db.messages
      .slice(-7, -1)
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, 400)}`)
      .join('\n');
    const initialInput = recentHistory
      ? `Prior context:\n${recentHistory}\n\nCurrent request:\n${userMessage.content}`
      : userMessage.content;

    let interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: initialInput,
      system_instruction: systemInstruction,
      tools: toolDeclarations.length > 0 ? toolDeclarations : undefined,
      generation_config: { thinking_level: parsed.data.thinkingLevel },
    });
    citations.push(...extractCitations(interaction.steps as Array<Record<string, unknown>> | undefined));

    for (let round = 0; round < 5; round++) {
      const calls = (interaction.steps ?? []).filter(
        (step): step is { type: 'function_call'; id: string; name: string; arguments: Record<string, unknown> } =>
          step.type === 'function_call'
      );
      if (calls.length === 0) break;

      const resultSteps = await Promise.all(
        calls.map(async (call) => {
          const callArgs =
            call.arguments && typeof call.arguments === 'object' ? (call.arguments as Record<string, unknown>) : {};
          const { trace, serializedOutput } = await executeOrchestratedToolCall({
            name: call.name,
            args: callArgs,
            selectedToolSet: selectedSet,
            specialistMode: parsed.data.specialistMode as SpecialistMode,
            toneMode: parsed.data.toneMode,
            hourOfDay: parsed.data.localHour,
            dayOfWeek: parsed.data.localDay,
          });
          traces.push(trace);
          sendEvent({ type: 'trace', trace });
          return {
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            result: serializedOutput,
          };
        })
      );

      interaction = await ai.interactions.create({
        model: 'gemini-helium',
        previous_interaction_id: interaction.id,
        input: resultSteps,
        system_instruction: systemInstruction,
        tools: toolDeclarations.length > 0 ? toolDeclarations : undefined,
        generation_config: { thinking_level: parsed.data.thinkingLevel },
      });
      citations.push(...extractCitations(interaction.steps as Array<Record<string, unknown>> | undefined));
    }

    const finalText = interaction.output_text?.trim() || 'Completed tool calls without additional text output.';
    sendEvent({ type: 'delta', text: finalText });

    const assistantMessage: ChatMessage = {
      id: makeId('msg'),
      role: 'assistant',
      content: finalText,
      timestamp: new Date().toISOString(),
      model: 'gemini-helium',
      thinkingLevel: parsed.data.thinkingLevel,
      specialistMode: parsed.data.specialistMode,
      tone: toneDecision.tone,
      toneReason: toneDecision.reason,
      learnedUsedCount: relevantKnowledge.length > 0 ? relevantKnowledge.length : undefined,
      traces: traces.length > 0 ? traces : undefined,
      citations: citations.length > 0 ? citations : undefined,
      routedSummary: orchestratorCtx.routedSummary,
    };
    addChatMessage(assistantMessage);
    sendEvent({ type: 'done', userMessage, assistantMessage, state: getAppState() });
    res.end();
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : 'Assistant request failed.';
    sendEvent({ type: 'error', error: errorMsg });
    res.end();
  }
});

// --- Voice Library: list, clone from audio file, import from popular voice site ID, delete ---
app.get('/api/voices', (_req, res) => {
  const db = getDb();
  res.json({
    voices: db.voiceProfiles,
    elevenlabsConfigured: Boolean(process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_API_KEY.trim().length > 0),
  });
});

app.post('/api/voices/clone', async (req, res) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(60),
    data: z.string().min(16).max(5_800_000),
    mimeType: z.enum(['audio/webm', 'audio/mp4', 'audio/wav', 'audio/ogg', 'audio/mpeg']),
    sampleFileName: z.string().max(120).optional(),
    styleHint: z.string().max(320).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  if (!isGeminiConfigured()) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured. Open Settings > Secrets to analyze and clone voice samples.',
    });
    return;
  }
  try {
    const profile = await cloneVoiceFromAudio({
      name: parsed.data.name,
      base64Audio: parsed.data.data,
      mimeType: parsed.data.mimeType,
      sampleFileName: parsed.data.sampleFileName,
      userStyleHint: parsed.data.styleHint,
    });
    res.status(201).json({ profile, state: getAppState() });
  } catch (err) {
    const status = getApiErrorStatus(err);
    res.status(status).json({
      error: err instanceof Error ? err.message : 'Voice cloning analysis failed.',
    });
  }
});

app.post('/api/voices/import-by-id', async (req, res) => {
  const schema = z.object({
    provider: z.enum(['elevenlabs', 'fish_audio', 'huggingface', 'audio_url']),
    voiceIdOrUrl: z.string().trim().min(2).max(500),
    customName: z.string().trim().max(60).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  try {
    const profile = await importVoiceFromExternalSite({
      provider: parsed.data.provider,
      rawIdOrUrl: parsed.data.voiceIdOrUrl,
      customName: parsed.data.customName || undefined,
    });
    res.status(201).json({ profile, state: getAppState() });
  } catch (err) {
    const status = getApiErrorStatus(err);
    res.status(status).json({
      error: err instanceof Error ? err.message : 'Could not fetch voice from that site.',
    });
  }
});

app.delete('/api/voices/:id', (req, res) => {
  const ok = deleteVoiceProfile(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Custom voice not found or built-in voice cannot be deleted.' });
    return;
  }
  res.json({ deleted: true, state: getAppState() });
});

app.post('/api/assistant/speak', async (req, res) => {
  const schema = z.object({
    text: z.string().min(1).max(8000),
    voice: z.enum(['Charon', 'Fenrir', 'Kore', 'Puck', 'Zephyr']).default('Kore'),
    voiceProfileId: z.string().max(80).optional(),
    specialistMode: z.enum(['operations', 'coder', 'ai_ml', 'cybersecurity']).default('operations'),
    tone: RESOLVED_TONE_ZOD.optional(),
    language: z.string().trim().max(20).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = getDb();
  const profile = parsed.data.voiceProfileId
    ? db.voiceProfiles.find((v) => v.id === parsed.data.voiceProfileId)
    : undefined;

  if (!isGeminiConfigured() && !(profile?.provider === 'elevenlabs' && process.env.ELEVENLABS_API_KEY)) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured. Open Settings > Secrets to enable voice replies.',
    });
    return;
  }

  const spokenText = prepareTextForSpeech(parsed.data.text);
  if (!spokenText) {
    res.status(400).json({ error: 'No speakable text found in this reply.' });
    return;
  }

  try {
    const baseStyle = SPECIALIST_PROFILES[parsed.data.specialistMode].voiceStyle;
    const toneStyle = parsed.data.tone ? TONE_PROFILES[parsed.data.tone as ResolvedTone].voiceStyle : '';

    if (profile) {
      const audio = await synthesizeWithVoiceProfile({
        text: spokenText,
        profile,
        toneStyle: toneStyle || baseStyle,
        language: parsed.data.language,
      });
      res.json({ ...audio, spokenText });
      return;
    }

    const style = toneStyle ? `${toneStyle}. Persona context: ${baseStyle}` : baseStyle;
    const audio = await synthesizeSpeech({
      text: spokenText,
      voice: parsed.data.voice,
      style,
      language: parsed.data.language,
    });
    res.json({ ...audio, spokenText });
  } catch (err) {
    const status = getApiErrorStatus(err);
    res.status(status).json({
      error: err instanceof Error ? err.message : 'Voice synthesis failed.',
    });
  }
});

app.post('/api/assistant/transcribe', async (req, res) => {
  const schema = z.object({
    data: z.string().min(16).max(5_500_000),
    mimeType: z.enum(['audio/webm', 'audio/mp4', 'audio/wav', 'audio/ogg', 'audio/mpeg']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  if (!isGeminiConfigured()) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured. Open Settings > Secrets to enable voice transcription.',
    });
    return;
  }

  try {
    const transcript = await transcribeAudio({
      data: parsed.data.data,
      mimeType: parsed.data.mimeType,
    });
    res.json({ transcript });
  } catch (err) {
    const status = getApiErrorStatus(err);
    res.status(status).json({
      error: err instanceof Error ? err.message : 'Audio transcription failed.',
    });
  }
});

// --- Multi-Agent Registry & Concurrent Dispatch ---
const agentInputSchema = z.object({
  name: z.string().trim().min(2).max(60),
  role: z.string().trim().min(2).max(60),
  description: z.string().trim().min(4).max(320),
  specialistMode: z.enum(['operations', 'coder', 'ai_ml', 'cybersecurity']).default('operations'),
  systemPrompt: z.string().trim().min(6).max(4000),
  allowedTools: z.array(z.string().min(1).max(60)).max(25).default([]),
  thinkingLevel: z.enum(['minimal', 'low', 'medium', 'high']).default('low'),
  toneMode: TONE_MODE_ZOD.default('auto'),
  enabled: z.boolean().default(true),
});

app.post('/api/agents', (req, res) => {
  const parsed = agentInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const db = getDb();
  const validToolNames = new Set(db.tools.filter((t) => t.safetyTier !== 'blocked').map((t) => t.name));
  const sanitizedTools = Array.from(new Set(parsed.data.allowedTools.filter((name) => validToolNames.has(name))));
  const now = new Date().toISOString();
  const agent: AgentDefinition = {
    id: makeId('agent'),
    name: parsed.data.name,
    role: parsed.data.role,
    description: parsed.data.description,
    specialistMode: parsed.data.specialistMode,
    systemPrompt: parsed.data.systemPrompt,
    allowedTools: sanitizedTools,
    thinkingLevel: parsed.data.thinkingLevel,
    toneMode: parsed.data.toneMode,
    enabled: parsed.data.enabled,
    isBuiltin: false,
    runCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  upsertAgent(agent);
  res.status(201).json(agent);
});

app.patch('/api/agents/:id', (req, res) => {
  const db = getDb();
  const existing = db.agents.find((a) => a.id === req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Agent not found.' });
    return;
  }
  const patchSchema = agentInputSchema.partial();
  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const validToolNames = new Set(db.tools.filter((t) => t.safetyTier !== 'blocked').map((t) => t.name));
  const updated: AgentDefinition = {
    ...existing,
    ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
    ...(parsed.data.role !== undefined ? { role: parsed.data.role } : {}),
    ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
    ...(parsed.data.specialistMode !== undefined ? { specialistMode: parsed.data.specialistMode } : {}),
    ...(parsed.data.systemPrompt !== undefined ? { systemPrompt: parsed.data.systemPrompt } : {}),
    ...(parsed.data.allowedTools !== undefined
      ? { allowedTools: Array.from(new Set(parsed.data.allowedTools.filter((n) => validToolNames.has(n)))) }
      : {}),
    ...(parsed.data.thinkingLevel !== undefined ? { thinkingLevel: parsed.data.thinkingLevel } : {}),
    ...(parsed.data.toneMode !== undefined ? { toneMode: parsed.data.toneMode } : {}),
    ...(parsed.data.enabled !== undefined ? { enabled: parsed.data.enabled } : {}),
    updatedAt: new Date().toISOString(),
  };
  upsertAgent(updated);
  res.json(updated);
});

app.delete('/api/agents/:id', (req, res) => {
  const ok = deleteAgent(req.params.id);
  if (!ok) {
    res.status(400).json({ error: 'Agent not found or built-in agents cannot be deleted.' });
    return;
  }
  res.json({ deleted: true });
});

app.post('/api/agents/:id/run', async (req, res) => {
  const schema = z.object({
    prompt: z.string().trim().min(1).max(6000),
    batchId: z.string().max(80).optional(),
    toneMode: TONE_MODE_ZOD.optional(),
    localHour: z.number().int().min(0).max(23).optional(),
    localDay: z.number().int().min(0).max(6).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  if (!isGeminiConfigured()) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured. Open Settings > Secrets to run specialized AI agents.',
    });
    return;
  }
  const db = getDb();
  const agent = db.agents.find((a) => a.id === req.params.id);
  if (!agent) {
    res.status(404).json({ error: 'Agent not found.' });
    return;
  }
  if (!agent.enabled) {
    res.status(400).json({ error: `Agent "${agent.name}" is currently disabled.` });
    return;
  }

  const run = await runSingleAgentTask({
    agent,
    taskPrompt: parsed.data.prompt,
    batchId: parsed.data.batchId,
    toneMode: parsed.data.toneMode,
    hourOfDay: parsed.data.localHour,
    dayOfWeek: parsed.data.localDay,
  });
  res.json({ run, state: getAppState() });
});

app.post('/api/agents/dispatch', async (req, res) => {
  const schema = z.object({
    missionPrompt: z.string().max(6000).default(''),
    agentIds: z.array(z.string().min(1)).min(1).max(8),
    perAgentPrompts: z.record(z.string(), z.string().max(6000)).optional(),
    toneMode: TONE_MODE_ZOD.optional(),
    localHour: z.number().int().min(0).max(23).optional(),
    localDay: z.number().int().min(0).max(6).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  if (!isGeminiConfigured()) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured. Open Settings > Secrets to run concurrent agents.',
    });
    return;
  }

  const db = getDb();
  const batchId = makeId('batch');
  const uniqueIds = Array.from(new Set(parsed.data.agentIds));
  const selectedAgents = uniqueIds
    .map((id) => db.agents.find((a) => a.id === id && a.enabled))
    .filter((a): a is AgentDefinition => Boolean(a));

  if (selectedAgents.length === 0) {
    res.status(400).json({ error: 'No enabled agents matched the requested selection.' });
    return;
  }

  const settled = await Promise.allSettled(
    selectedAgents.map((agent) => {
      const prompt = resolveAgentTaskPrompt(
        parsed.data.missionPrompt,
        parsed.data.perAgentPrompts?.[agent.id]
      );
      if (!prompt) {
        return Promise.reject(new Error(`No task prompt provided for ${agent.name}.`));
      }
      return runSingleAgentTask({
        agent,
        taskPrompt: prompt,
        batchId,
        toneMode: parsed.data.toneMode,
        hourOfDay: parsed.data.localHour,
        dayOfWeek: parsed.data.localDay,
      });
    })
  );

  const runs = settled
    .filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof runSingleAgentTask>>> => r.status === 'fulfilled')
    .map((r) => r.value);

  const summary = summarizeAgentBatch(runs);
  res.json({ batchId, summary, runs, state: getAppState() });
});

// --- Self-Learning & Evolution Engine ---
app.post('/api/learning/ingest/web', async (req, res) => {
  const schema = z.object({
    query: z.string().min(3).max(400),
    domain: z.enum(['general', 'operations', 'coder', 'ai_ml', 'cybersecurity']).default('general'),
    extractPlaybook: z.boolean().optional(),
    indexToKb: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  if (!isGeminiConfigured()) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured. Open Settings > Secrets to attach your API key.',
    });
    return;
  }
  try {
    const { entry, playbook } = await learnFromInternet(parsed.data);
    addExecutionLog({
      source: 'assistant',
      toolName: 'self_learn_web',
      status: 'ok',
      durationMs: 1,
      summary: `Learned from internet: ${entry.title}${playbook ? ` (+ playbook "${playbook.title}")` : ''}`,
      args: { query: parsed.data.query, domain: parsed.data.domain, extractPlaybook: Boolean(parsed.data.extractPlaybook) },
      result: { knowledgeId: entry.id, playbookId: playbook?.id, citations: entry.citations?.length ?? 0 },
    });
    res.status(201).json({ entry, playbook, state: getAppState() });
  } catch (err) {
    res.status(getApiErrorStatus(err)).json({
      error: err instanceof Error ? err.message : 'Internet learning failed.',
    });
  }
});

app.post('/api/learning/deep-research', async (req, res) => {
  const schema = z.object({
    topic: z.string().min(3).max(400),
    domain: z.enum(['general', 'operations', 'coder', 'ai_ml', 'cybersecurity']).default('general'),
    referenceUrls: z.array(z.string().max(600)).max(5).optional(),
    otherAiNotes: z.string().max(16_000).optional(),
    useGoogleSearch: z.boolean().optional(),
    crossCheckExisting: z.boolean().optional(),
    extractPlaybook: z.boolean().optional(),
    draftEvolution: z.boolean().optional(),
    targetAgentId: z.string().max(120).optional(),
    indexToKb: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  if (!isGeminiConfigured()) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured. Open Settings > Secrets to attach your API key.',
    });
    return;
  }
  const rl = expensiveRateLimiter.check(req.ip || 'local');
  if (!rl.allowed) {
    res.status(429).json({ error: 'Rate limit reached for deep research. Please wait a moment and retry.' });
    return;
  }
  const startedAt = Date.now();
  try {
    const outcome = await deepResearchAndLearn(parsed.data);
    addExecutionLog({
      source: 'assistant',
      toolName: 'self_learn_deep_mastery',
      status: 'ok',
      durationMs: Math.max(1, Date.now() - startedAt),
      summary: `Deep mastery learned: ${outcome.entry.title} (score ${outcome.mastery.masteryScore}/100, ${outcome.citations.length} citations${outcome.playbook ? ' + playbook' : ''})`,
      args: {
        topic: parsed.data.topic,
        domain: parsed.data.domain,
        urls: parsed.data.referenceUrls?.length ?? 0,
        hasOtherAiNotes: Boolean(parsed.data.otherAiNotes?.trim()),
      },
      result: {
        knowledgeId: outcome.entry.id,
        playbookId: outcome.playbook?.id,
        evolutionId: outcome.evolutionProposal?.id,
        masteryScore: outcome.mastery.masteryScore,
      },
    });
    res.status(201).json({ ...outcome, state: getAppState() });
  } catch (err) {
    res.status(getApiErrorStatus(err)).json({
      error: err instanceof Error ? err.message : 'Deep research learning failed.',
    });
  }
});

app.post('/api/learning/ingest/document', async (req, res) => {
  const schema = z.object({
    title: z.string().min(2).max(160),
    author: z.string().max(120).optional(),
    sourceType: z.enum(['book', 'paper', 'article', 'pdf']).default('book'),
    sourceRef: z.string().max(240).optional(),
    domain: z.enum(['general', 'operations', 'coder', 'ai_ml', 'cybersecurity']).default('general'),
    content: z.string().min(20).max(32000),
    extractPlaybook: z.boolean().optional(),
    indexToKb: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  if (!isGeminiConfigured()) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured. Open Settings > Secrets to attach your API key.',
    });
    return;
  }
  try {
    const { entry, playbook } = await learnFromDocument(parsed.data);
    addExecutionLog({
      source: 'assistant',
      toolName: `self_learn_${parsed.data.sourceType}`,
      status: 'ok',
      durationMs: 1,
      summary: `Distilled ${parsed.data.sourceType}: ${entry.title}${playbook ? ` (+ playbook "${playbook.title}")` : ''}`,
      args: { title: parsed.data.title, domain: parsed.data.domain, extractPlaybook: Boolean(parsed.data.extractPlaybook) },
      result: { knowledgeId: entry.id, playbookId: playbook?.id },
    });
    res.status(201).json({ entry, playbook, state: getAppState() });
  } catch (err) {
    res.status(getApiErrorStatus(err)).json({
      error: err instanceof Error ? err.message : 'Document learning failed.',
    });
  }
});

app.post('/api/learning/ingest/upload', async (req, res) => {
  const schema = z.object({
    filename: z.string().min(1).max(200),
    mimeType: z.string().max(120).optional(),
    dataBase64: z.string().min(4).max(12_000_000),
    title: z.string().max(160).optional(),
    author: z.string().max(120).optional(),
    sourceType: z.enum(['book', 'paper', 'article', 'pdf']).optional(),
    domain: z.enum(['general', 'operations', 'coder', 'ai_ml', 'cybersecurity']).default('general'),
    extractPlaybook: z.boolean().optional(),
    indexToKb: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  if (!isGeminiConfigured()) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured. Open Settings > Secrets to attach your API key.',
    });
    return;
  }
  try {
    const { entry, playbook } = await learnFromUploadedFile({
      ...parsed.data,
      mimeType: parsed.data.mimeType ?? '',
    });
    addExecutionLog({
      source: 'assistant',
      toolName: 'self_learn_upload',
      status: 'ok',
      durationMs: 1,
      summary: `Learned uploaded file: ${parsed.data.filename}${playbook ? ` (+ playbook "${playbook.title}")` : ''}`,
      args: { filename: parsed.data.filename, domain: parsed.data.domain, extractPlaybook: Boolean(parsed.data.extractPlaybook) },
      result: { knowledgeId: entry.id, playbookId: playbook?.id },
    });
    res.status(201).json({ entry, playbook, state: getAppState() });
  } catch (err) {
    res.status(getApiErrorStatus(err)).json({
      error: err instanceof Error ? err.message : 'File upload learning failed.',
    });
  }
});

app.post('/api/learning/ingest/url', async (req, res) => {
  const schema = z.object({
    url: z.string().url().max(600),
    domain: z.enum(['general', 'operations', 'coder', 'ai_ml', 'cybersecurity']).default('general'),
    extractPlaybook: z.boolean().optional(),
    indexToKb: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  if (!isGeminiConfigured()) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured. Open Settings > Secrets to attach your API key.',
    });
    return;
  }
  try {
    const { entry, playbook } = await learnFromUrl(parsed.data);
    addExecutionLog({
      source: 'assistant',
      toolName: 'self_learn_url',
      status: 'ok',
      durationMs: 1,
      summary: `Learned from URL: ${entry.title}${playbook ? ` (+ playbook "${playbook.title}")` : ''}`,
      args: { url: parsed.data.url, domain: parsed.data.domain, extractPlaybook: Boolean(parsed.data.extractPlaybook) },
      result: { knowledgeId: entry.id, playbookId: playbook?.id },
    });
    res.status(201).json({ entry, playbook, state: getAppState() });
  } catch (err) {
    res.status(getApiErrorStatus(err)).json({
      error: err instanceof Error ? err.message : 'URL ingestion failed.',
    });
  }
});

app.post('/api/learning/playbooks/from-knowledge/:knowledgeId', async (req, res) => {
  if (!isGeminiConfigured()) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured. Open Settings > Secrets to attach your API key.',
    });
    return;
  }
  try {
    const playbook = await extractPlaybookFromKnowledgeEntry(req.params.knowledgeId);
    addExecutionLog({
      source: 'assistant',
      toolName: 'playbook_extract',
      status: 'ok',
      durationMs: 1,
      summary: `Extracted playbook "${playbook.title}" (${playbook.mappedDhiyamiTools.length} tools)`,
      args: { knowledgeId: req.params.knowledgeId },
      result: { playbookId: playbook.id },
    });
    res.status(201).json({ playbook, state: getAppState() });
  } catch (err) {
    res.status(getApiErrorStatus(err)).json({
      error: err instanceof Error ? err.message : 'Could not extract playbook.',
    });
  }
});

app.patch('/api/learning/playbooks/:id', (req, res) => {
  const schema = z.object({
    enabled: z.boolean().optional(),
    title: z.string().min(2).max(160).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const updated = updatePlaybook(req.params.id, parsed.data);
  if (!updated) {
    res.status(404).json({ error: 'Playbook not found.' });
    return;
  }
  res.json({ playbook: updated, state: getAppState() });
});

app.delete('/api/learning/playbooks/:id', (req, res) => {
  const deleted = deletePlaybook(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Playbook not found.' });
    return;
  }
  res.json({ deleted: true, state: getAppState() });
});

app.post('/api/learning/playbooks/:id/run', async (req, res) => {
  const schema = z.object({
    targetName: z.string().min(2).max(160),
    scopeSummary: z.string().max(1200).optional(),
    evidenceText: z.string().min(10).max(60000),
    selectedTools: z.array(z.string().max(80)).max(12).optional(),
    saveToKb: z.boolean().optional(),
    authorizedConfirmed: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const db = getDb();
  const playbook = (db.playbooks ?? []).find((p) => p.id === req.params.id);
  if (!playbook) {
    res.status(404).json({ error: 'Playbook not found.' });
    return;
  }
  if (
    (playbook.category === 'pentest_defense' || playbook.category === 'security') &&
    !parsed.data.authorizedConfirmed
  ) {
    res.status(400).json({
      error: 'Please confirm you own or have explicit permission to assess the supplied target evidence.',
    });
    return;
  }
  try {
    const report = await runPlaybookAndGenerateReport({
      playbookId: playbook.id,
      targetName: parsed.data.targetName,
      scopeSummary: parsed.data.scopeSummary,
      evidenceText: parsed.data.evidenceText,
      selectedTools: parsed.data.selectedTools,
      saveToKb: parsed.data.saveToKb,
    });
    addExecutionLog({
      source: 'assistant',
      toolName: 'playbook_report_run',
      status: 'ok',
      durationMs: report.durationMs,
      summary: `Generated ${report.overallRisk} report for "${report.targetName}" via "${playbook.title}" (${report.toolTraces.length} tools)`,
      args: { playbookId: playbook.id, targetName: report.targetName },
      result: { reportId: report.id, score: report.score, grade: report.grade },
    });
    res.status(201).json({ report, state: getAppState() });
  } catch (err) {
    res.status(getApiErrorStatus(err)).json({
      error: err instanceof Error ? err.message : 'Playbook execution failed.',
    });
  }
});

app.delete('/api/learning/reports/:id', (req, res) => {
  const deleted = deletePlaybookReport(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Report not found.' });
    return;
  }
  res.json({ deleted: true, state: getAppState() });
});

app.post('/api/startup/clients', (req, res) => {
  const schema = z.object({
    name: z.string().min(2).max(120),
    industry: z.string().min(2).max(80),
    contactName: z.string().max(120).optional(),
    stage: z.enum(['lead', 'scoping', 'active', 'retest', 'retainer', 'completed']).default('scoping'),
    monthlyRetainerUsd: z.number().min(0).max(1_000_000).default(0),
    scopeSummary: z.string().min(2).max(800),
    targetDate: z.string().max(40).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const now = new Date().toISOString();
  const client = {
    id: makeId('client'),
    name: parsed.data.name.trim(),
    industry: parsed.data.industry.trim(),
    contactName: (parsed.data.contactName ?? '').trim(),
    stage: parsed.data.stage,
    monthlyRetainerUsd: Math.round(parsed.data.monthlyRetainerUsd),
    scopeSummary: parsed.data.scopeSummary.trim(),
    targetDate: parsed.data.targetDate?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
  };
  upsertStartupClient(client);
  addExecutionLog({
    source: 'tool_test',
    toolName: 'startup_client_create',
    status: 'ok',
    durationMs: 1,
    summary: `Added startup client "${client.name}" (${client.stage})`,
    args: { name: client.name, stage: client.stage },
    result: { id: client.id },
  });
  res.status(201).json({ client, state: getAppState() });
});

app.patch('/api/startup/clients/:id', (req, res) => {
  const schema = z.object({
    name: z.string().min(2).max(120).optional(),
    industry: z.string().min(2).max(80).optional(),
    contactName: z.string().max(120).optional(),
    stage: z.enum(['lead', 'scoping', 'active', 'retest', 'retainer', 'completed']).optional(),
    monthlyRetainerUsd: z.number().min(0).max(1_000_000).optional(),
    scopeSummary: z.string().min(2).max(800).optional(),
    targetDate: z.string().max(40).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const db = getDb();
  const existing = (db.startupClients ?? []).find((c) => c.id === req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Startup client not found.' });
    return;
  }
  const updated = {
    ...existing,
    ...(parsed.data.name !== undefined ? { name: parsed.data.name.trim() } : {}),
    ...(parsed.data.industry !== undefined ? { industry: parsed.data.industry.trim() } : {}),
    ...(parsed.data.contactName !== undefined ? { contactName: parsed.data.contactName.trim() } : {}),
    ...(parsed.data.stage !== undefined ? { stage: parsed.data.stage } : {}),
    ...(parsed.data.monthlyRetainerUsd !== undefined
      ? { monthlyRetainerUsd: Math.round(parsed.data.monthlyRetainerUsd) }
      : {}),
    ...(parsed.data.scopeSummary !== undefined ? { scopeSummary: parsed.data.scopeSummary.trim() } : {}),
    ...(parsed.data.targetDate !== undefined ? { targetDate: parsed.data.targetDate.trim() || undefined } : {}),
    updatedAt: new Date().toISOString(),
  };
  upsertStartupClient(updated);
  res.json({ client: updated, state: getAppState() });
});

app.delete('/api/startup/clients/:id', (req, res) => {
  const deleted = deleteStartupClient(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Startup client not found.' });
    return;
  }
  res.json({ deleted: true, state: getAppState() });
});

app.patch('/api/startup/controls/:id', (req, res) => {
  const schema = z.object({
    status: z.enum(['passing', 'in_progress', 'gap']).optional(),
    evidenceNote: z.string().max(600).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const control = updateComplianceControl(req.params.id, parsed.data);
  if (!control) {
    res.status(404).json({ error: 'Compliance control not found.' });
    return;
  }
  addExecutionLog({
    source: 'tool_test',
    toolName: 'compliance_control_update',
    status: 'ok',
    durationMs: 1,
    summary: `Updated ${control.framework} ${control.code} to "${control.status}"`,
    args: { id: control.id, status: control.status },
    result: { updatedAt: control.updatedAt },
  });
  res.json({ control, state: getAppState() });
});

app.post('/api/startup/model-cards', (req, res) => {
  const schema = z.object({
    modelName: z.string().min(2).max(160),
    version: z.string().min(1).max(40),
    provider: z.string().min(2).max(120),
    owner: z.string().min(2).max(100),
    riskTier: z.enum(['minimal', 'limited', 'high']).default('limited'),
    intendedUse: z.string().min(5).max(1200),
    evalMetrics: z.string().min(2).max(1200),
    guardrails: z.string().min(2).max(1200),
    limitations: z.string().min(2).max(1200),
    complianceTags: z.array(z.string().max(40)).max(12).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const now = new Date().toISOString();
  const card = {
    id: makeId('mc'),
    modelName: parsed.data.modelName.trim(),
    version: parsed.data.version.trim(),
    provider: parsed.data.provider.trim(),
    owner: parsed.data.owner.trim(),
    riskTier: parsed.data.riskTier,
    intendedUse: parsed.data.intendedUse.trim(),
    evalMetrics: parsed.data.evalMetrics.trim(),
    guardrails: parsed.data.guardrails.trim(),
    limitations: parsed.data.limitations.trim(),
    complianceTags: (parsed.data.complianceTags ?? []).map((t) => t.trim()).filter(Boolean),
    createdAt: now,
    updatedAt: now,
  };
  addModelCard(card);
  addExecutionLog({
    source: 'tool_test',
    toolName: 'model_card_create',
    status: 'ok',
    durationMs: 1,
    summary: `Created AI Model Card "${card.modelName}" (${card.version})`,
    args: { modelName: card.modelName, riskTier: card.riskTier },
    result: { id: card.id },
  });
  res.status(201).json({ card, state: getAppState() });
});

app.delete('/api/startup/model-cards/:id', (req, res) => {
  const deleted = deleteModelCard(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Model card not found.' });
    return;
  }
  res.json({ deleted: true, state: getAppState() });
});

app.post('/api/career/portfolio', (req, res) => {
  const schema = z.object({
    title: z.string().min(2).max(160),
    tagline: z.string().min(2).max(260),
    category: z.enum(['ai_ml', 'security', 'fullstack', 'saas', 'research']).default('fullstack'),
    role: z.string().min(2).max(100),
    techStack: z.array(z.string().max(40)).max(20).optional(),
    impactMetrics: z.string().min(2).max(500),
    summary: z.string().min(5).max(2000),
    liveUrl: z.string().max(300).optional(),
    repoUrl: z.string().max(300).optional(),
    featured: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const now = new Date().toISOString();
  const project = {
    id: makeId('proj'),
    title: parsed.data.title.trim(),
    tagline: parsed.data.tagline.trim(),
    category: parsed.data.category,
    role: parsed.data.role.trim(),
    techStack: (parsed.data.techStack ?? []).map((t) => t.trim()).filter(Boolean),
    impactMetrics: parsed.data.impactMetrics.trim(),
    summary: parsed.data.summary.trim(),
    liveUrl: parsed.data.liveUrl?.trim() || undefined,
    repoUrl: parsed.data.repoUrl?.trim() || undefined,
    featured: Boolean(parsed.data.featured),
    createdAt: now,
    updatedAt: now,
  };
  upsertPortfolioProject(project);
  addExecutionLog({
    source: 'tool_test',
    toolName: 'portfolio_project_create',
    status: 'ok',
    durationMs: 1,
    summary: `Added portfolio project "${project.title}"`,
    args: { title: project.title, category: project.category },
    result: { id: project.id },
  });
  res.status(201).json({ project, state: getAppState() });
});

app.patch('/api/career/portfolio/:id', (req, res) => {
  const schema = z.object({
    title: z.string().min(2).max(160).optional(),
    tagline: z.string().min(2).max(260).optional(),
    category: z.enum(['ai_ml', 'security', 'fullstack', 'saas', 'research']).optional(),
    role: z.string().min(2).max(100).optional(),
    techStack: z.array(z.string().max(40)).max(20).optional(),
    impactMetrics: z.string().min(2).max(500).optional(),
    summary: z.string().min(5).max(2000).optional(),
    liveUrl: z.string().max(300).optional(),
    repoUrl: z.string().max(300).optional(),
    featured: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const db = getDb();
  const existing = (db.portfolioProjects ?? []).find((p) => p.id === req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Portfolio project not found.' });
    return;
  }
  const updated = {
    ...existing,
    ...(parsed.data.title !== undefined ? { title: parsed.data.title.trim() } : {}),
    ...(parsed.data.tagline !== undefined ? { tagline: parsed.data.tagline.trim() } : {}),
    ...(parsed.data.category !== undefined ? { category: parsed.data.category } : {}),
    ...(parsed.data.role !== undefined ? { role: parsed.data.role.trim() } : {}),
    ...(parsed.data.techStack !== undefined
      ? { techStack: parsed.data.techStack.map((t) => t.trim()).filter(Boolean) }
      : {}),
    ...(parsed.data.impactMetrics !== undefined ? { impactMetrics: parsed.data.impactMetrics.trim() } : {}),
    ...(parsed.data.summary !== undefined ? { summary: parsed.data.summary.trim() } : {}),
    ...(parsed.data.liveUrl !== undefined ? { liveUrl: parsed.data.liveUrl.trim() || undefined } : {}),
    ...(parsed.data.repoUrl !== undefined ? { repoUrl: parsed.data.repoUrl.trim() || undefined } : {}),
    ...(parsed.data.featured !== undefined ? { featured: parsed.data.featured } : {}),
    updatedAt: new Date().toISOString(),
  };
  upsertPortfolioProject(updated);
  res.json({ project: updated, state: getAppState() });
});

app.delete('/api/career/portfolio/:id', (req, res) => {
  const deleted = deletePortfolioProject(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Portfolio project not found.' });
    return;
  }
  res.json({ deleted: true, state: getAppState() });
});

app.post('/api/career/jobs', (req, res) => {
  const schema = z.object({
    company: z.string().min(2).max(120),
    role: z.string().min(2).max(140),
    location: z.string().max(100).default('Remote'),
    stage: z.enum(['saved', 'applied', 'interview', 'offer', 'rejected']).default('saved'),
    salaryRange: z.string().max(80).optional(),
    jobUrl: z.string().max(300).optional(),
    matchScore: z.number().min(0).max(100).optional(),
    notes: z.string().max(1200).default(''),
    nextFollowUp: z.string().max(40).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const now = new Date().toISOString();
  const job = {
    id: makeId('job'),
    company: parsed.data.company.trim(),
    role: parsed.data.role.trim(),
    location: parsed.data.location.trim() || 'Remote',
    stage: parsed.data.stage,
    salaryRange: parsed.data.salaryRange?.trim() || undefined,
    jobUrl: parsed.data.jobUrl?.trim() || undefined,
    matchScore: parsed.data.matchScore !== undefined ? Math.round(parsed.data.matchScore) : undefined,
    notes: parsed.data.notes.trim(),
    nextFollowUp: parsed.data.nextFollowUp?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
  };
  upsertJobApplication(job);
  addExecutionLog({
    source: 'tool_test',
    toolName: 'job_application_create',
    status: 'ok',
    durationMs: 1,
    summary: `Tracked job "${job.role}" at ${job.company} (${job.stage})`,
    args: { company: job.company, role: job.role, stage: job.stage },
    result: { id: job.id },
  });
  res.status(201).json({ job, state: getAppState() });
});

app.patch('/api/career/jobs/:id', (req, res) => {
  const schema = z.object({
    company: z.string().min(2).max(120).optional(),
    role: z.string().min(2).max(140).optional(),
    location: z.string().max(100).optional(),
    stage: z.enum(['saved', 'applied', 'interview', 'offer', 'rejected']).optional(),
    salaryRange: z.string().max(80).optional(),
    jobUrl: z.string().max(300).optional(),
    matchScore: z.number().min(0).max(100).optional(),
    notes: z.string().max(1200).optional(),
    nextFollowUp: z.string().max(40).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const db = getDb();
  const existing = (db.jobApplications ?? []).find((j) => j.id === req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Job application not found.' });
    return;
  }
  const updated = {
    ...existing,
    ...(parsed.data.company !== undefined ? { company: parsed.data.company.trim() } : {}),
    ...(parsed.data.role !== undefined ? { role: parsed.data.role.trim() } : {}),
    ...(parsed.data.location !== undefined ? { location: parsed.data.location.trim() } : {}),
    ...(parsed.data.stage !== undefined ? { stage: parsed.data.stage } : {}),
    ...(parsed.data.salaryRange !== undefined ? { salaryRange: parsed.data.salaryRange.trim() || undefined } : {}),
    ...(parsed.data.jobUrl !== undefined ? { jobUrl: parsed.data.jobUrl.trim() || undefined } : {}),
    ...(parsed.data.matchScore !== undefined ? { matchScore: Math.round(parsed.data.matchScore) } : {}),
    ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes.trim() } : {}),
    ...(parsed.data.nextFollowUp !== undefined ? { nextFollowUp: parsed.data.nextFollowUp.trim() || undefined } : {}),
    updatedAt: new Date().toISOString(),
  };
  upsertJobApplication(updated);
  res.json({ job: updated, state: getAppState() });
});

app.delete('/api/career/jobs/:id', (req, res) => {
  const deleted = deleteJobApplication(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Job application not found.' });
    return;
  }
  res.json({ deleted: true, state: getAppState() });
});

const FREELANCE_STAGE_SCHEMA = z.enum([
  'lead',
  'proposal_sent',
  'negotiation',
  'won',
  'in_progress',
  'qa_testing',
  'delivered',
  'lost',
]);

const FREELANCE_CHECKLIST_ITEM_SCHEMA = z.object({
  id: z.string().min(1).max(80),
  title: z.string().min(2).max(240),
  kind: z.enum(['milestone', 'qa_test', 'handoff']),
  status: z.enum(['todo', 'pass', 'fail']),
  notes: z.string().max(500).optional(),
});

app.post('/api/career/leads', (req, res) => {
  const schema = z.object({
    clientName: z.string().min(2).max(120),
    platform: z.string().max(80).default('Direct'),
    projectTitle: z.string().min(2).max(160),
    stage: FREELANCE_STAGE_SCHEMA.default('lead'),
    budgetUsd: z.number().min(0).max(1_000_000).default(0),
    timeline: z.string().max(80).default('2 weeks'),
    scopeSummary: z.string().min(2).max(1200),
    contactOrUrl: z.string().max(300).optional(),
    bidDraft: z.string().max(8000).optional(),
    checklist: z.array(FREELANCE_CHECKLIST_ITEM_SCHEMA).max(60).optional(),
    deliveryNotes: z.string().max(4000).optional(),
    portfolioProjectId: z.string().max(120).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const now = new Date().toISOString();
  const lead = {
    id: makeId('lead'),
    clientName: parsed.data.clientName.trim(),
    platform: parsed.data.platform.trim() || 'Direct',
    projectTitle: parsed.data.projectTitle.trim(),
    stage: parsed.data.stage,
    budgetUsd: Math.round(parsed.data.budgetUsd),
    timeline: parsed.data.timeline.trim() || '2 weeks',
    scopeSummary: parsed.data.scopeSummary.trim(),
    contactOrUrl: parsed.data.contactOrUrl?.trim() || undefined,
    bidDraft: parsed.data.bidDraft !== undefined ? parsed.data.bidDraft : undefined,
    checklist: parsed.data.checklist,
    deliveryNotes: parsed.data.deliveryNotes !== undefined ? parsed.data.deliveryNotes : undefined,
    portfolioProjectId: parsed.data.portfolioProjectId?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
  };
  upsertFreelanceLead(lead);
  addExecutionLog({
    source: 'tool_test',
    toolName: 'freelance_lead_create',
    status: 'ok',
    durationMs: 1,
    summary: `Added freelance lead "${lead.projectTitle}" ($${lead.budgetUsd})`,
    args: { clientName: lead.clientName, stage: lead.stage },
    result: { id: lead.id },
  });
  res.status(201).json({ lead, state: getAppState() });
});

app.patch('/api/career/leads/:id', (req, res) => {
  const schema = z.object({
    clientName: z.string().min(2).max(120).optional(),
    platform: z.string().max(80).optional(),
    projectTitle: z.string().min(2).max(160).optional(),
    stage: FREELANCE_STAGE_SCHEMA.optional(),
    budgetUsd: z.number().min(0).max(1_000_000).optional(),
    timeline: z.string().max(80).optional(),
    scopeSummary: z.string().min(2).max(1200).optional(),
    contactOrUrl: z.string().max(300).optional(),
    bidDraft: z.string().max(8000).optional(),
    checklist: z.array(FREELANCE_CHECKLIST_ITEM_SCHEMA).max(60).optional(),
    deliveryNotes: z.string().max(4000).optional(),
    portfolioProjectId: z.string().max(120).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const db = getDb();
  const existing = (db.freelanceLeads ?? []).find((l) => l.id === req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Freelance lead not found.' });
    return;
  }
  const updated = {
    ...existing,
    ...(parsed.data.clientName !== undefined ? { clientName: parsed.data.clientName.trim() } : {}),
    ...(parsed.data.platform !== undefined ? { platform: parsed.data.platform.trim() } : {}),
    ...(parsed.data.projectTitle !== undefined ? { projectTitle: parsed.data.projectTitle.trim() } : {}),
    ...(parsed.data.stage !== undefined ? { stage: parsed.data.stage } : {}),
    ...(parsed.data.budgetUsd !== undefined ? { budgetUsd: Math.round(parsed.data.budgetUsd) } : {}),
    ...(parsed.data.timeline !== undefined ? { timeline: parsed.data.timeline.trim() } : {}),
    ...(parsed.data.scopeSummary !== undefined ? { scopeSummary: parsed.data.scopeSummary.trim() } : {}),
    ...(parsed.data.contactOrUrl !== undefined ? { contactOrUrl: parsed.data.contactOrUrl.trim() || undefined } : {}),
    ...(parsed.data.bidDraft !== undefined ? { bidDraft: parsed.data.bidDraft } : {}),
    ...(parsed.data.checklist !== undefined ? { checklist: parsed.data.checklist } : {}),
    ...(parsed.data.deliveryNotes !== undefined ? { deliveryNotes: parsed.data.deliveryNotes } : {}),
    ...(parsed.data.portfolioProjectId !== undefined
      ? { portfolioProjectId: parsed.data.portfolioProjectId.trim() || undefined }
      : {}),
    updatedAt: new Date().toISOString(),
  };
  upsertFreelanceLead(updated);
  res.json({ lead: updated, state: getAppState() });
});

app.post('/api/career/copilot', async (req, res) => {
  if (!isGeminiConfigured()) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured on the server. Add it in environment settings to use Dhiyami Freelance Copilot.',
    });
    return;
  }
  const schema = z.object({
    mode: z.enum(['analyze_bid', 'qa_plan', 'delivery_review', 'polish_portfolio']),
    leadId: z.string().max(120).optional(),
    portfolioProjectId: z.string().max(120).optional(),
    proofProjectId: z.string().max(120).optional(),
    userNotes: z.string().max(2000).optional(),
    leadSnapshot: z
      .object({
        clientName: z.string().max(120).optional(),
        platform: z.string().max(80).optional(),
        projectTitle: z.string().max(160).optional(),
        stage: FREELANCE_STAGE_SCHEMA.optional(),
        budgetUsd: z.number().min(0).max(1_000_000).optional(),
        timeline: z.string().max(80).optional(),
        scopeSummary: z.string().max(2000).optional(),
        deliveryNotes: z.string().max(4000).optional(),
        checklist: z.array(FREELANCE_CHECKLIST_ITEM_SCHEMA).max(60).optional(),
      })
      .optional(),
    portfolioSnapshot: z
      .object({
        title: z.string().max(160).optional(),
        tagline: z.string().max(240).optional(),
        category: z.enum(['ai_ml', 'security', 'fullstack', 'saas', 'research']).optional(),
        role: z.string().max(120).optional(),
        techStack: z.array(z.string().max(60)).max(20).optional(),
        impactMetrics: z.string().max(500).optional(),
        summary: z.string().max(4000).optional(),
      })
      .optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = getDb();
  const storedLead = parsed.data.leadId
    ? (db.freelanceLeads ?? []).find((l) => l.id === parsed.data.leadId)
    : undefined;
  const storedProject = parsed.data.portfolioProjectId
    ? (db.portfolioProjects ?? []).find((p) => p.id === parsed.data.portfolioProjectId)
    : undefined;
  const proofProject = parsed.data.proofProjectId
    ? (db.portfolioProjects ?? []).find((p) => p.id === parsed.data.proofProjectId)
    : null;

  const mergedLead =
    storedLead || parsed.data.leadSnapshot
      ? {
          ...(storedLead ?? {}),
          ...(parsed.data.leadSnapshot ?? {}),
        }
      : undefined;

  const mergedProject =
    storedProject || parsed.data.portfolioSnapshot
      ? {
          ...(storedProject ?? {}),
          ...(parsed.data.portfolioSnapshot ?? {}),
        }
      : undefined;

  if (parsed.data.mode === 'polish_portfolio' && !mergedProject) {
    res.status(400).json({ error: 'Select or provide a portfolio project to polish.' });
    return;
  }
  if (parsed.data.mode !== 'polish_portfolio' && !mergedLead) {
    res.status(400).json({ error: 'Select or provide a freelance project first.' });
    return;
  }

  const startedAt = Date.now();
  try {
    const result = await runFreelanceCopilot({
      mode: parsed.data.mode,
      lead: mergedLead,
      portfolioProject: mergedProject,
      proofProject,
      profile: db.careerProfile ?? null,
      userNotes: parsed.data.userNotes,
    });
    const durationMs = Date.now() - startedAt;
    addExecutionLog({
      source: 'tool_test',
      toolName: `freelance_copilot_${parsed.data.mode}`,
      status: 'ok',
      durationMs,
      summary: `Dhiyami Freelance Copilot completed "${parsed.data.mode}" in ${durationMs}ms`,
      args: { mode: parsed.data.mode, leadId: parsed.data.leadId, portfolioProjectId: parsed.data.portfolioProjectId },
      result: { ok: true },
    });
    res.json({ mode: parsed.data.mode, result, durationMs });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Freelance Copilot request failed.';
    addExecutionLog({
      source: 'tool_test',
      toolName: `freelance_copilot_${parsed.data.mode}`,
      status: 'error',
      durationMs: Date.now() - startedAt,
      summary: `Dhiyami Freelance Copilot failed: ${message}`,
      args: { mode: parsed.data.mode },
      result: { error: message },
    });
    res.status(500).json({ error: message });
  }
});

app.delete('/api/career/leads/:id', (req, res) => {
  const deleted = deleteFreelanceLead(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Freelance lead not found.' });
    return;
  }
  res.json({ deleted: true, state: getAppState() });
});

app.post('/api/startup/invoices', (req, res) => {
  const schema = z.object({
    number: z.string().min(2).max(40),
    kind: z.enum(['invoice', 'quote']).default('invoice'),
    status: z.enum(['draft', 'sent', 'paid', 'overdue']).default('draft'),
    issuerName: z.string().min(2).max(120),
    issuerEmail: z.string().max(160).optional(),
    clientName: z.string().min(2).max(120),
    clientEmail: z.string().max(160).optional(),
    issueDate: z.string().min(4).max(30),
    dueDate: z.string().min(4).max(30),
    taxRatePct: z.number().min(0).max(50).default(0),
    items: z
      .array(
        z.object({
          description: z.string().min(1).max(200),
          quantity: z.number().min(0.01).max(10000),
          unitPriceUsd: z.number().min(0).max(1_000_000),
        })
      )
      .min(1)
      .max(30),
    notes: z.string().max(1000).default(''),
    linkedSource: z.string().max(120).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const now = new Date().toISOString();
  const invoice = {
    id: makeId('inv'),
    number: parsed.data.number.trim(),
    kind: parsed.data.kind,
    status: parsed.data.status,
    issuerName: parsed.data.issuerName.trim(),
    issuerEmail: parsed.data.issuerEmail?.trim() || undefined,
    clientName: parsed.data.clientName.trim(),
    clientEmail: parsed.data.clientEmail?.trim() || undefined,
    issueDate: parsed.data.issueDate.trim(),
    dueDate: parsed.data.dueDate.trim(),
    taxRatePct: parsed.data.taxRatePct,
    items: parsed.data.items.map((it) => ({
      description: it.description.trim(),
      quantity: it.quantity,
      unitPriceUsd: it.unitPriceUsd,
    })),
    notes: parsed.data.notes.trim(),
    linkedSource: parsed.data.linkedSource?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
  };
  upsertInvoice(invoice);
  addExecutionLog({
    source: 'tool_test',
    toolName: 'invoice_create',
    status: 'ok',
    durationMs: 1,
    summary: `Created ${invoice.kind} ${invoice.number} for ${invoice.clientName}`,
    args: { number: invoice.number, kind: invoice.kind, status: invoice.status },
    result: { id: invoice.id },
  });
  res.status(201).json({ invoice, state: getAppState() });
});

app.patch('/api/startup/invoices/:id', (req, res) => {
  const schema = z.object({
    status: z.enum(['draft', 'sent', 'paid', 'overdue']).optional(),
    dueDate: z.string().max(30).optional(),
    notes: z.string().max(1000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const db = getDb();
  const existing = (db.invoices ?? []).find((i) => i.id === req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Invoice or quote not found.' });
    return;
  }
  const updated = {
    ...existing,
    ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
    ...(parsed.data.dueDate !== undefined ? { dueDate: parsed.data.dueDate.trim() } : {}),
    ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes.trim() } : {}),
    updatedAt: new Date().toISOString(),
  };
  upsertInvoice(updated);
  res.json({ invoice: updated, state: getAppState() });
});

app.delete('/api/startup/invoices/:id', (req, res) => {
  const deleted = deleteInvoice(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Invoice or quote not found.' });
    return;
  }
  res.json({ deleted: true, state: getAppState() });
});

app.patch('/api/career/profile', (req, res) => {
  const schema = z.object({
    fullName: z.string().min(2).max(120).optional(),
    headline: z.string().min(2).max(180).optional(),
    email: z.string().max(160).optional(),
    location: z.string().max(120).optional(),
    websiteUrl: z.string().max(260).optional(),
    githubUrl: z.string().max(260).optional(),
    linkedinUrl: z.string().max(260).optional(),
    summary: z.string().max(1600).optional(),
    skills: z.array(z.string().max(40)).max(40).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const profile = updateCareerProfile(parsed.data);
  res.json({ profile, state: getAppState() });
});

app.post('/api/learning/ingest/synthesize', async (req, res) => {
  const schema = z.object({
    topic: z.string().min(3).max(240),
    domain: z.enum(['general', 'operations', 'coder', 'ai_ml', 'cybersecurity']).default('general'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  if (!isGeminiConfigured()) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured. Open Settings > Secrets to attach your API key.',
    });
    return;
  }
  try {
    const entry = await learnFromAiSynthesis(parsed.data);
    addExecutionLog({
      source: 'assistant',
      toolName: 'self_learn_ai',
      status: 'ok',
      durationMs: 1,
      summary: `AI self-study synthesis: ${entry.title}`,
      args: { topic: parsed.data.topic, domain: parsed.data.domain },
      result: { knowledgeId: entry.id },
    });
    res.status(201).json({ entry, state: getAppState() });
  } catch (err) {
    res.status(getApiErrorStatus(err)).json({
      error: err instanceof Error ? err.message : 'AI synthesis failed.',
    });
  }
});

app.patch('/api/learning/knowledge/:id', (req, res) => {
  const schema = z.object({
    enabled: z.boolean().optional(),
    title: z.string().min(2).max(160).optional(),
    tags: z.array(z.string().max(40)).max(10).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const updated = updateKnowledgeEntry(req.params.id, parsed.data);
  if (!updated) {
    res.status(404).json({ error: 'Knowledge entry not found.' });
    return;
  }
  res.json({ entry: updated, state: getAppState() });
});

app.delete('/api/learning/knowledge/:id', (req, res) => {
  const removed = deleteKnowledgeEntry(req.params.id);
  if (!removed) {
    res.status(404).json({ error: 'Knowledge entry not found.' });
    return;
  }
  res.json({ deleted: true, state: getAppState() });
});

app.post('/api/learning/feedback', async (req, res) => {
  const schema = z.object({
    messageId: z.string().optional(),
    rating: z.enum(['up', 'down', 'correction']),
    userPrompt: z.string().max(2000).default(''),
    assistantReply: z.string().max(3000).default(''),
    correctionNote: z.string().max(1200).optional(),
    specialistMode: z.enum(['operations', 'coder', 'ai_ml', 'cybersecurity']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  try {
    const result = await recordAndDistillFeedback(parsed.data);
    res.status(201).json({ ...result, state: getAppState() });
  } catch (err) {
    res.status(getApiErrorStatus(err)).json({
      error: err instanceof Error ? err.message : 'Failed to save feedback.',
    });
  }
});

app.post('/api/learning/evolutions/propose', async (req, res) => {
  const schema = z.object({
    targetType: z.enum(['core_directive', 'agent_prompt']).default('core_directive'),
    targetAgentId: z.string().optional(),
    focusGoal: z.string().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  if (!isGeminiConfigured()) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured. Open Settings > Secrets to attach your API key.',
    });
    return;
  }
  try {
    const proposal = await proposeSelfEvolution(parsed.data);
    addExecutionLog({
      source: 'assistant',
      toolName: 'self_evolution_propose',
      status: 'awaiting_approval',
      durationMs: 1,
      summary: `Proposed self-upgrade (${proposal.versionTag}): ${proposal.title}`,
      args: { targetType: parsed.data.targetType, targetAgentId: parsed.data.targetAgentId },
      result: { proposalId: proposal.id },
    });
    res.status(201).json({ proposal, state: getAppState() });
  } catch (err) {
    res.status(getApiErrorStatus(err)).json({
      error: err instanceof Error ? err.message : 'Could not generate evolution proposal.',
    });
  }
});

app.post('/api/learning/evolutions/:id/decide', (req, res) => {
  const schema = z.object({
    action: z.enum(['apply', 'reject', 'revert']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const { proposal, error } = updateEvolutionStatus(req.params.id, parsed.data.action);
  if (!proposal) {
    res.status(400).json({ error: error || 'Could not update evolution proposal.' });
    return;
  }
  addExecutionLog({
    source: 'approval',
    toolName: `self_evolution_${parsed.data.action}`,
    status: 'ok',
    durationMs: 1,
    summary: `Self-upgrade ${parsed.data.action}: ${proposal.title} (${proposal.versionTag})`,
    args: { proposalId: proposal.id, target: proposal.targetName },
  });
  res.json({ proposal, state: getAppState() });
});

app.get('/api/learning/auto/status', (_req, res) => {
  res.json({
    autoLearnStatus: getAutoLearnStatus(),
    autoLearnHistory: getAppState().autoLearnHistory,
  });
});

app.post('/api/learning/auto/run-now', async (_req, res) => {
  const result = await runIdleLearnCycle({ manual: true });
  if (result.skipped) {
    res.status(409).json({
      error: result.reason || 'Could not start auto-learning cycle.',
      state: getFullState(),
    });
    return;
  }
  res.json({ record: result.record, state: getFullState() });
});

app.patch('/api/learning/settings', (req, res) => {
  const schema = z.object({
    autoInjectKnowledge: z.boolean().optional(),
    autoLearnFromFeedback: z.boolean().optional(),
    maxInjectedEntries: z.number().int().min(1).max(10).optional(),
    autoLearnWhenIdle: z.boolean().optional(),
    idleMinutes: z.number().int().min(1).max(120).optional(),
    intervalMinutes: z.number().int().min(5).max(720).optional(),
    maxDailyCycles: z.number().int().min(1).max(24).optional(),
    autoProposeUpgrades: z.boolean().optional(),
    autoLearnTopics: z.array(z.string().min(2).max(200)).max(25).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const learningSettings = updateLearningSettings(parsed.data);
  res.json({ learningSettings, state: getFullState() });
});

// --- Unified Safe Node Controller API (Start / Pause / Stop / Restart) ---
app.post('/api/nodes/control', async (req, res) => {
  const schema = z.object({
    nodeId: z.string().min(2).max(160),
    action: z.enum(['start', 'pause', 'stop', 'restart']),
    confirm: z.boolean().optional(),
  });
  const parsedBody = schema.safeParse(req.body);
  if (!parsedBody.success) {
    res.status(400).json({ error: formatZodError(parsedBody.error) });
    return;
  }

  const { nodeId, action, confirm } = parsedBody.data;
  const target = parseProcessNodeId(nodeId);
  const db = getDb();

  const logControl = (summary: string, status: 'ok' | 'blocked' | 'error' = 'ok', errMsg?: string) => {
    addExecutionLog({
      source: 'node_controller',
      toolName: 'node_controller',
      status,
      durationMs: 2,
      summary,
      args: { nodeId, action },
      error: errMsg,
    });
  };

  try {
    switch (target.kind) {
      case 'core': {
        if (action === 'start') {
          updateLearningSettings({ autoLearnWhenIdle: true });
          setSystemMonitorPaused(false);
          touchUserActivity();
          await buildSystemSnapshot();
          logControl('Core controller started idle scheduler and host monitoring.');
          res.json({ ok: true, nodeId, action, message: 'Core scheduler and live host monitoring started.', state: getFullState() });
          return;
        }
        if (action === 'pause' || action === 'stop') {
          updateLearningSettings({ autoLearnWhenIdle: false });
          setSystemMonitorPaused(true);
          logControl(`Core controller placed background jobs in ${action === 'stop' ? 'safe standby' : 'pause'}.`);
          res.json({
            ok: true,
            nodeId,
            action,
            message: action === 'stop' ? 'Background jobs stopped in safe standby (web UI remains online).' : 'Background jobs and host polling paused.',
            state: getFullState(),
          });
          return;
        }
        // restart
        setSystemMonitorPaused(false);
        touchUserActivity();
        await buildSystemSnapshot();
        logControl('Core controller refreshed host telemetry and reset scheduler timers.');
        res.json({ ok: true, nodeId, action, message: 'Core telemetry refreshed and idle timer reset.', state: getFullState() });
        return;
      }

      case 'auto_learn': {
        if (action === 'start') {
          updateLearningSettings({ autoLearnWhenIdle: true });
          logControl('Auto-Learn engine enabled.');
          res.json({ ok: true, nodeId, action, message: 'Auto-Learn idle scheduler enabled.', state: getFullState() });
          return;
        }
        if (action === 'pause' || action === 'stop') {
          updateLearningSettings({ autoLearnWhenIdle: false });
          logControl(`Auto-Learn engine ${action === 'pause' ? 'paused' : 'stopped'}.`);
          res.json({ ok: true, nodeId, action, message: `Auto-Learn engine ${action === 'pause' ? 'paused' : 'stopped'}.`, state: getFullState() });
          return;
        }
        // restart: enable + trigger a study cycle asynchronously if configured
        updateLearningSettings({ autoLearnWhenIdle: true });
        if (!isGeminiConfigured()) {
          logControl('Auto-Learn settings reset (API key missing, study cycle skipped).');
          res.json({
            ok: true,
            nodeId,
            action,
            message: 'Auto-Learn enabled. Add GEMINI_API_KEY to run a live study cycle.',
            state: getFullState(),
          });
          return;
        }
        void runIdleLearnCycle({ manual: true });
        logControl('Auto-Learn engine restarted and kicked off a background study cycle.');
        res.json({ ok: true, nodeId, action, message: 'Auto-Learn restarted — study cycle started in background.', state: getFullState() });
        return;
      }

      case 'agent': {
        const agent = db.agents.find((a) => a.id === target.targetId);
        if (!agent) {
          res.status(404).json({ error: 'Agent not found.' });
          return;
        }
        const enable = action === 'start' || action === 'restart';
        upsertAgent({ ...agent, enabled: enable, updatedAt: new Date().toISOString() });
        logControl(`Agent "${agent.name}" ${action === 'restart' ? 'restarted and enabled' : enable ? 'started' : action === 'pause' ? 'paused' : 'stopped'}.`);
        res.json({
          ok: true,
          nodeId,
          action,
          message: action === 'restart' ? `${agent.name} restarted and armed.` : enable ? `${agent.name} enabled.` : `${agent.name} ${action === 'pause' ? 'paused' : 'stopped'}.`,
          state: getFullState(),
        });
        return;
      }

      case 'workflow': {
        const wf = db.workflows.find((w) => w.id === target.targetId);
        if (!wf) {
          res.status(404).json({ error: 'Workflow not found.' });
          return;
        }
        if (action === 'pause' || action === 'stop') {
          logControl(`Operator marked workflow "${wf.name}" as ${action === 'pause' ? 'paused' : 'stopped'}.`);
          res.json({
            ok: true,
            nodeId,
            action,
            message: `Workflow "${wf.name}" ${action === 'pause' ? 'paused' : 'stopped'} (no automatic run scheduled).`,
            state: getFullState(),
          });
          return;
        }
        // start or restart executes workflow immediately with its default input variables
        const inputs: Record<string, string> = {};
        for (const v of wf.inputVariables) inputs[v.name] = v.defaultValue;
        const context: Record<string, unknown> = { date: new Date().toISOString().slice(0, 10), ...inputs };
        const stepResults: WorkflowStepResult[] = [];
        let totalDurationMs = 0;
        let overallStatus: 'completed' | 'failed' | 'awaiting_approval' = 'completed';
        let finalOutput = '';
        for (const step of wf.steps) {
          let argsObj: Record<string, unknown>;
          try {
            const interpolated = interpolateTemplate(step.argumentsTemplate, context, { jsonStringEscape: true });
            argsObj = JSON.parse(interpolated) as Record<string, unknown>;
          } catch (err) {
            stepResults.push({
              stepId: step.id,
              label: step.label,
              toolName: step.toolName,
              outputKey: step.outputKey,
              status: 'error',
              output: err instanceof Error ? err.message : 'Invalid template arguments.',
              durationMs: 0,
            });
            overallStatus = 'failed';
            break;
          }
          const outcome = await executeToolByName(step.toolName, argsObj, { source: 'workflow' });
          totalDurationMs += outcome.durationMs;
          const outputText =
            outcome.status === 'ok'
              ? typeof outcome.output === 'string'
                ? outcome.output
                : JSON.stringify(outcome.output, null, 2)
              : outcome.error || outcome.summary;
          context[step.outputKey] =
            typeof outcome.output === 'object' && outcome.output !== null && 'text' in outcome.output
              ? (outcome.output as { text: unknown }).text
              : outcome.output ?? outputText;
          stepResults.push({
            stepId: step.id,
            label: step.label,
            toolName: step.toolName,
            outputKey: step.outputKey,
            status: outcome.status === 'ok' ? 'ok' : outcome.status === 'awaiting_approval' ? 'awaiting_approval' : 'error',
            output: outputText,
            durationMs: outcome.durationMs,
          });
          finalOutput = outputText;
          if (outcome.status === 'awaiting_approval') {
            overallStatus = 'awaiting_approval';
            break;
          }
          if (outcome.status === 'error' || outcome.status === 'blocked') {
            overallStatus = 'failed';
            break;
          }
        }
        recordWorkflowRun({
          id: makeId('run'),
          workflowId: wf.id,
          workflowName: wf.name,
          inputs,
          status: overallStatus,
          stepResults,
          finalOutput,
          totalDurationMs,
          startedAt: new Date().toISOString(),
        });
        res.json({
          ok: overallStatus !== 'failed',
          nodeId,
          action,
          message:
            overallStatus === 'completed'
              ? `Workflow "${wf.name}" completed in ${totalDurationMs}ms.`
              : overallStatus === 'awaiting_approval'
              ? `Workflow "${wf.name}" paused at an approval gate.`
              : `Workflow "${wf.name}" failed — inspect Layer 5 logs.`,
          state: getFullState(),
        });
        return;
      }

      case 'approval': {
        const item = db.approvals.find((a) => a.id === target.targetId);
        if (!item) {
          res.status(404).json({ error: 'Approval request not found.' });
          return;
        }
        if (action === 'pause' || action === 'restart') {
          logControl(`Approval gate "${item.toolName}" kept pending (${action}).`);
          res.json({ ok: true, nodeId, action, message: `Approval gate "${item.toolName}" remains pending review.`, state: getFullState() });
          return;
        }
        if (item.status !== 'pending') {
          res.status(409).json({ error: `Approval request is already ${item.status}.`, state: getFullState() });
          return;
        }
        if (!confirm) {
          res.status(400).json({ error: 'Explicit confirmation required to approve or deny a gate.' });
          return;
        }
        const decision = action === 'start' ? 'approved' : 'denied';
        item.status = decision;
        item.resolutionNote = decision === 'approved' ? 'Approved via Node Controller.' : 'Denied via Node Controller.';
        item.resolvedAt = new Date().toISOString();
        if (decision === 'approved') {
          const outcome = await executeToolByName(item.toolName, item.payload, { source: 'approval', bypassApproval: true });
          item.executionResult =
            outcome.status === 'ok'
              ? typeof outcome.output === 'string'
                ? outcome.output
                : JSON.stringify(outcome.output)
              : outcome.error || outcome.summary;
        } else {
          logControl(`Denied pending approval gate (${item.toolName}).`, 'blocked', item.resolutionNote);
        }
        persist();
        res.json({ ok: true, nodeId, action, message: `Approval gate "${item.toolName}" ${decision}.`, state: getFullState() });
        return;
      }

      case 'task': {
        const existing = db.tasks.find((t) => t.id === target.targetId);
        if (!existing) {
          res.status(404).json({ error: 'Task not found.' });
          return;
        }
        const nextStatus =
          action === 'start' || action === 'restart'
            ? 'in_progress'
            : action === 'pause'
            ? 'queued'
            : 'failed';
        const note =
          action === 'restart'
            ? 'Restarted via Node Controller.'
            : action === 'start'
            ? 'Started via Node Controller.'
            : action === 'pause'
            ? 'Paused and returned to queue.'
            : 'Stopped by operator via Node Controller.';
        updateTask(existing.id, { status: nextStatus, lastResult: note });
        logControl(`Task "${existing.title}" → ${nextStatus.replace('_', ' ')} (${action}).`);
        res.json({ ok: true, nodeId, action, message: `Task "${existing.title}" is now ${nextStatus.replace('_', ' ')}.`, state: getFullState() });
        return;
      }

      case 'log': {
        const logItem = db.logs.find((l) => l.id === target.targetId);
        if (!logItem) {
          res.status(404).json({ error: 'Execution log not found.' });
          return;
        }
        if (action === 'pause' || action === 'stop') {
          res.json({ ok: true, nodeId, action, message: 'Completed audit logs are immutable and already stopped.', state: getFullState() });
          return;
        }
        const outcome = await executeToolByName(logItem.toolName, logItem.args || {}, { source: 'node_controller' });
        res.json({
          ok: outcome.status !== 'error',
          nodeId,
          action,
          message:
            outcome.status === 'ok'
              ? `Re-ran "${logItem.toolName}" in ${outcome.durationMs}ms.`
              : outcome.status === 'awaiting_approval'
              ? `"${logItem.toolName}" queued behind an approval gate.`
              : outcome.error || outcome.summary,
          state: getFullState(),
        });
        return;
      }

      case 'system_subsystem': {
        if (action === 'pause' || action === 'stop') {
          setSystemMonitorPaused(true);
          logControl(`Host system monitor ${action === 'stop' ? 'stopped' : 'paused'} safely.`);
          res.json({
            ok: true,
            nodeId,
            action,
            message: action === 'stop' ? 'Host monitor stopped safely (server stays online).' : 'Host system polling paused.',
            state: getFullState(),
          });
          return;
        }
        setSystemMonitorPaused(false);
        const snap = await buildSystemSnapshot();
        logControl(`Host system monitor ${action === 'restart' ? 'restarted and resampled' : 'resumed'} (${snap.cpu.usagePct}% CPU, ${snap.memory.usagePct}% RAM).`);
        res.json({
          ok: true,
          nodeId,
          action,
          message: action === 'restart'
            ? `Sampled fresh host metrics (${snap.cpu.usagePct}% CPU, ${snap.memory.usagePct}% RAM).`
            : 'Host system polling resumed.',
          state: getFullState(),
        });
        return;
      }

      case 'os_process': {
        const pid = target.pid;
        if (!pid || !Number.isInteger(pid) || pid <= 1) {
          res.status(400).json({ error: 'Invalid or protected process ID.' });
          return;
        }
        if (action === 'restart') {
          const snap = await buildSystemSnapshot();
          const alive = snap.processes.some((p) => p.pid === pid);
          res.json({
            ok: true,
            nodeId,
            action,
            message: alive
              ? `Process table refreshed — PID ${pid} is still active.`
              : `Process table refreshed — PID ${pid} has already exited.`,
            state: getFullState(),
          });
          return;
        }

        const snap = await buildSystemSnapshot();
        const observed = snap.processes.find((p) => p.pid === pid);
        if (!observed) {
          res.status(404).json({ error: `PID ${pid} is not in the live process list (it may have exited).`, state: getFullState() });
          return;
        }
        if (isProtectedOsProcess(pid, observed.name, process.pid, process.ppid)) {
          res.status(403).json({
            error: `"${observed.name}" (PID ${pid}) is a protected host/runtime process and cannot be signaled from the UI.`,
            state: getFullState(),
          });
          return;
        }
        if (action === 'stop' && !confirm) {
          res.status(400).json({ error: `Explicit confirmation required before sending SIGTERM to PID ${pid}.` });
          return;
        }
        const sig = action === 'pause' ? 'SIGSTOP' : action === 'start' ? 'SIGCONT' : 'SIGTERM';
        try {
          process.kill(pid, sig);
        } catch (err) {
          const code = (err as NodeJS.ErrnoException).code;
          const msg =
            code === 'EPERM'
              ? `Permission denied sending ${sig} to PID ${pid}.`
              : code === 'ESRCH'
              ? `PID ${pid} has already exited.`
              : `Could not signal PID ${pid}.`;
          logControl(msg, 'error', code || 'SIGNAL_ERROR');
          res.status(code === 'ESRCH' ? 404 : 403).json({ error: msg, state: getFullState() });
          return;
        }
        await buildSystemSnapshot();
        logControl(`Sent ${sig} to live OS process "${observed.name}" (PID ${pid}).`);
        res.json({
          ok: true,
          nodeId,
          action,
          message: `Sent ${sig} to "${observed.name}" (PID ${pid}).`,
          state: getFullState(),
        });
        return;
      }

      default:
        res.status(400).json({ error: 'Unsupported node type for control action.' });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Node control action failed.';
    logControl(`Node control failed for ${nodeId} (${action})`, 'error', message);
    res.status(getApiErrorStatus(err)).json({ error: message, state: getFullState() });
  }
});

// --- PC Live Screen/Window Probe & Sandboxed Directory Manager ---
app.get('/api/pc/windows', async (_req, res) => {
  try {
    const report = await scanLiveOsWindows();
    res.json(report);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to scan OS windows.' });
  }
});

app.get('/api/pc/files', (req, res) => {
  const relPath = typeof req.query.path === 'string' ? req.query.path : '';
  try {
    const report = listDirectoryReport(relPath);
    res.json(report);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to scan directory.' });
  }
});

app.get('/api/pc/preview', (req, res) => {
  const relPath = typeof req.query.path === 'string' ? req.query.path : '';
  try {
    const preview = readSafeTextPreview(relPath);
    res.json(preview);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to preview file.' });
  }
});

app.post('/api/pc/mkdir', (req, res) => {
  const schema = z.object({
    parentPath: z.string().max(400).optional().default(''),
    name: z.string().trim().min(1).max(100),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  try {
    const created = createSafeFolder(parsed.data.parentPath, parsed.data.name);
    addExecutionLog({
      source: 'assistant',
      toolName: 'pc_mkdir',
      status: 'ok',
      durationMs: 2,
      summary: `Created folder "${created.relativePath}"`,
      args: { path: created.relativePath },
    });
    res.status(201).json({ ...created, report: listDirectoryReport(parsed.data.parentPath) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create folder.' });
  }
});

app.post('/api/pc/rename', (req, res) => {
  const schema = z.object({
    path: z.string().trim().min(1).max(400),
    newName: z.string().trim().min(1).max(100),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  try {
    const renamed = renameSafeItem(parsed.data.path, parsed.data.newName);
    const parent = path.posix.dirname(parsed.data.path.replace(/\\/g, '/'));
    addExecutionLog({
      source: 'assistant',
      toolName: 'pc_rename',
      status: 'ok',
      durationMs: 2,
      summary: `Renamed "${parsed.data.path}" → "${renamed.relativePath}"`,
      args: { from: parsed.data.path, to: renamed.relativePath },
    });
    res.json({ ...renamed, report: listDirectoryReport(parent === '.' ? '' : parent) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not rename item.' });
  }
});

app.delete('/api/pc/item', (req, res) => {
  const relPath = typeof req.query.path === 'string' ? req.query.path : '';
  if (!relPath.trim()) {
    res.status(400).json({ error: 'Item path is required.' });
    return;
  }
  try {
    const result = deleteSafeItem(relPath);
    const parent = path.posix.dirname(relPath.replace(/\\/g, '/'));
    addExecutionLog({
      source: 'assistant',
      toolName: 'pc_delete',
      status: 'ok',
      durationMs: 3,
      summary: `Deleted "${result.relativePath}"`,
      args: { path: result.relativePath },
    });
    res.json({ ...result, report: listDirectoryReport(parent === '.' ? '' : parent) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not delete item.' });
  }
});

app.get('/api/pc/bridge-script', (_req, res) => {
  const scriptPath = path.resolve(process.cwd(), 'scripts', 'dhiyami_pc_bridge.py');
  if (!fs.existsSync(scriptPath)) {
    res.status(404).json({ error: 'Bridge script not found.' });
    return;
  }
  res.setHeader('Content-Type', 'text/x-python; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="dhiyami_pc_bridge.py"');
  res.send(fs.readFileSync(scriptPath, 'utf8'));
});

app.get('/api/pc/bridge-status', async (_req, res) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 550);
  try {
    const r = await fetch('http://127.0.0.1:47821/health', { signal: controller.signal });
    if (!r.ok) {
      res.json({ connected: false });
      return;
    }
    const data = (await r.json()) as { os?: string; screenWidth?: number; screenHeight?: number };
    res.json({
      connected: true,
      os: data.os ?? 'desktop',
      screenWidth: data.screenWidth ?? 0,
      screenHeight: data.screenHeight ?? 0,
    });
  } catch {
    res.json({ connected: false });
  } finally {
    clearTimeout(timer);
  }
});

// Unknown API route & global error handler (always return clean JSON for /api/*)
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API route not found.' });
});

app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const status = getApiErrorStatus(err);
  const message =
    status === 413 || (err as { type?: string })?.type === 'entity.too.large'
      ? 'Uploaded payload is too large (max 14 MB).'
      : err instanceof Error
        ? err.message
        : 'Unexpected server error.';
  if (req.path.startsWith('/api')) {
    const finalStatus = (err as { type?: string })?.type === 'entity.too.large' ? 413 : status;
    res.status(finalStatus).json({ error: message });
    return;
  }
  next(err);
});

// --- Serve frontend ---
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT || 3000);

  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      plugins: [
        {
          name: 'disable-unproxied-hmr-ws',
          apply: 'serve',
          enforce: 'post',
          transform(code, id) {
            if (id.includes('vite/dist/client/client.mjs')) {
              return code.replace(
                'transport.connect(createHMRHandler(handleMessage));',
                '/* HMR WebSocket disabled in proxy middleware mode */'
              );
            }
            return null;
          },
        },
      ],
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const httpServer = app.listen(port, '0.0.0.0', () => {
    console.log(`Dhiyami server listening on http://localhost:${port}`);
    startIdleLearnScheduler();
  });

  let shuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}, shutting down Dhiyami cleanly...`);
    stopIdleLearnScheduler();
    try {
      persist();
    } catch {
      // Best-effort flush on exit
    }
    const forceTimer = setTimeout(() => process.exit(0), 5_000);
    if (typeof forceTimer.unref === 'function') forceTimer.unref();
    httpServer.close(() => {
      clearTimeout(forceTimer);
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
