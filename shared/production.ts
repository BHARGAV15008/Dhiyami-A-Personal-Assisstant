import crypto from 'node:crypto';

// --- 1. Compression Negotiation ---
export type CompressionAlgo = 'br' | 'gzip' | 'identity';

export function pickCompressionEncoding(acceptEncodingHeader: string): CompressionAlgo {
  const raw = acceptEncodingHeader.toLowerCase();
  if (/\bbr\b/.test(raw)) return 'br';
  if (/\bgzip\b/.test(raw)) return 'gzip';
  return 'identity';
}

// --- 2. TTL Cache (Redis-compatible interface with local RAM backend) ---
export interface CacheStats {
  backend: 'memory' | 'redis-configured';
  size: number;
  maxEntries: number;
  hits: number;
  misses: number;
  evictions: number;
  hitRate: number;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class TtlCache<T = unknown> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly maxEntries: number;
  private hits = 0;
  private misses = 0;
  private evictions = 0;
  private readonly backend: 'memory' | 'redis-configured';

  constructor(options: { maxEntries?: number; redisUrl?: string } = {}) {
    this.maxEntries = Math.max(1, Math.floor(options.maxEntries ?? 256));
    this.backend = options.redisUrl?.trim() ? 'redis-configured' : 'memory';
  }

  get(key: string, nowMs = Date.now()): T | undefined {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses++;
      return undefined;
    }
    if (entry.expiresAt <= nowMs) {
      this.store.delete(key);
      this.misses++;
      this.evictions++;
      return undefined;
    }
    // Refresh insertion order for LRU eviction
    this.store.delete(key);
    this.store.set(key, entry);
    this.hits++;
    return entry.value;
  }

  set(key: string, value: T, ttlMs: number, nowMs = Date.now()): void {
    if (this.store.has(key)) this.store.delete(key);
    while (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
        this.evictions++;
      } else {
        break;
      }
    }
    this.store.set(key, { value, expiresAt: nowMs + Math.max(100, ttlMs) });
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  invalidatePrefix(prefix: string): number {
    let removed = 0;
    for (const k of this.store.keys()) {
      if (k.startsWith(prefix)) {
        this.store.delete(k);
        removed++;
      }
    }
    return removed;
  }

  clear(): void {
    this.store.clear();
  }

  stats(): CacheStats {
    const total = this.hits + this.misses;
    return {
      backend: this.backend,
      size: this.store.size,
      maxEntries: this.maxEntries,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      hitRate: total > 0 ? Math.round((this.hits / total) * 1000) / 10 : 0,
    };
  }
}

// --- 3. Circuit Breaker ---
export type CircuitState = 'closed' | 'open' | 'half_open';

export interface CircuitSnapshot {
  name: string;
  state: CircuitState;
  failures: number;
  failureThreshold: number;
  cooldownMs: number;
  lastFailureAt: string | null;
}

export class CircuitBreaker {
  readonly name: string;
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private state: CircuitState = 'closed';
  private failures = 0;
  private openedAt = 0;
  private lastFailureAt: number | null = null;

  constructor(name: string, options: { failureThreshold?: number; cooldownMs?: number } = {}) {
    this.name = name;
    this.failureThreshold = Math.max(1, options.failureThreshold ?? 4);
    this.cooldownMs = Math.max(100, options.cooldownMs ?? 30_000);
  }

  canRequest(nowMs = Date.now()): boolean {
    if (this.state === 'closed') return true;
    if (this.state === 'open') {
      if (nowMs - this.openedAt >= this.cooldownMs) {
        this.state = 'half_open';
        return true;
      }
      return false;
    }
    // half_open allows probe
    return true;
  }

  recordSuccess(): void {
    this.failures = 0;
    this.state = 'closed';
  }

  recordFailure(nowMs = Date.now()): void {
    this.failures++;
    this.lastFailureAt = nowMs;
    if (this.state === 'half_open' || this.failures >= this.failureThreshold) {
      this.state = 'open';
      this.openedAt = nowMs;
    }
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    if (!this.canRequest()) {
      throw new Error(`Circuit breaker "${this.name}" is open — failing fast to protect upstream.`);
    }
    try {
      const res = await fn();
      this.recordSuccess();
      return res;
    } catch (err) {
      this.recordFailure();
      throw err;
    }
  }

  snapshot(): CircuitSnapshot {
    return {
      name: this.name,
      state: this.state,
      failures: this.failures,
      failureThreshold: this.failureThreshold,
      cooldownMs: this.cooldownMs,
      lastFailureAt: this.lastFailureAt ? new Date(this.lastFailureAt).toISOString() : null,
    };
  }
}

// --- 4. Idempotency Store ---
export interface IdempotencyRecord {
  statusCode: number;
  body: unknown;
  createdAt: number;
}

export class IdempotencyStore {
  private readonly records = new Map<string, IdempotencyRecord>();
  private readonly ttlMs: number;
  private readonly maxKeys: number;

  constructor(options: { ttlMs?: number; maxKeys?: number } = {}) {
    this.ttlMs = options.ttlMs ?? 5 * 60_000;
    this.maxKeys = options.maxKeys ?? 500;
  }

  get(key: string, nowMs = Date.now()): IdempotencyRecord | undefined {
    const rec = this.records.get(key);
    if (!rec) return undefined;
    if (nowMs - rec.createdAt > this.ttlMs) {
      this.records.delete(key);
      return undefined;
    }
    return rec;
  }

  set(key: string, statusCode: number, body: unknown, nowMs = Date.now()): void {
    if (this.records.size >= this.maxKeys) {
      const oldest = this.records.keys().next().value;
      if (oldest !== undefined) this.records.delete(oldest);
    }
    this.records.set(key, { statusCode, body, createdAt: nowMs });
  }
}

// --- 5. Pagination Helper ---
export interface PaginatedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export function paginateArray<T>(items: T[], page = 1, pageSize = 25): PaginatedResult<T> {
  const safeSize = Math.max(1, Math.min(200, Math.floor(pageSize)));
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const safePage = Math.max(1, Math.min(totalPages, Math.floor(page)));
  const start = (safePage - 1) * safeSize;
  return {
    items: items.slice(start, start + safeSize),
    page: safePage,
    pageSize: safeSize,
    totalItems,
    totalPages,
    hasNextPage: safePage < totalPages,
    hasPrevPage: safePage > 1,
  };
}

// --- 6. Latency Tracker (P50 / P95 / P99) & Error Tracker ---
export interface LatencySummary {
  sampleCount: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
}

export interface TrackedErrorEvent {
  id: string;
  timestamp: string;
  traceId: string;
  method: string;
  path: string;
  statusCode: number;
  message: string;
}

export function computePercentiles(samples: number[]): LatencySummary {
  if (samples.length === 0) {
    return { sampleCount: 0, avgMs: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0 };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const pick = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0;
  return {
    sampleCount: sorted.length,
    avgMs: Math.round((sum / sorted.length) * 10) / 10,
    p50Ms: Math.round(pick(50) * 10) / 10,
    p95Ms: Math.round(pick(95) * 10) / 10,
    p99Ms: Math.round(pick(99) * 10) / 10,
    maxMs: Math.round((sorted[sorted.length - 1] ?? 0) * 10) / 10,
  };
}

export class TelemetryCollector {
  private readonly samples: number[] = [];
  private readonly errors: TrackedErrorEvent[] = [];
  private readonly maxSamples: number;
  private readonly maxErrors: number;
  totalRequests = 0;
  totalErrors = 0;

  constructor(options: { maxSamples?: number; maxErrors?: number } = {}) {
    this.maxSamples = options.maxSamples ?? 500;
    this.maxErrors = options.maxErrors ?? 50;
  }

  recordRequest(durationMs: number, statusCode: number): void {
    this.totalRequests++;
    if (statusCode >= 500) this.totalErrors++;
    this.samples.push(Math.max(0, durationMs));
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }
  }

  recordError(event: Omit<TrackedErrorEvent, 'id' | 'timestamp'>): void {
    this.errors.unshift({
      id: `err-${crypto.randomBytes(4).toString('hex')}`,
      timestamp: new Date().toISOString(),
      ...event,
    });
    if (this.errors.length > this.maxErrors) {
      this.errors.length = this.maxErrors;
    }
  }

  summary(): LatencySummary {
    return computePercentiles(this.samples);
  }

  recentErrors(): TrackedErrorEvent[] {
    return [...this.errors];
  }
}

export function generateTraceId(): string {
  return crypto.randomBytes(16).toString('hex');
}

export function buildTraceparent(traceId: string): string {
  const spanId = crypto.randomBytes(8).toString('hex');
  return `00-${traceId}-${spanId}-01`;
}

// --- 7. Security Helpers: Password Hashing (scrypt), RBAC, HMAC Webhooks, TOTP 2FA ---
export type WorkspaceRole = 'owner' | 'admin' | 'analyst' | 'viewer';

const ROLE_PERMISSIONS: Record<WorkspaceRole, Set<string>> = {
  owner: new Set(['*']),
  admin: new Set([
    'read',
    'write',
    'execute_tool',
    'delegate_agent',
    'security_audit',
    'manage_flags',
    'manage_backup',
    'approve_action',
  ]),
  analyst: new Set(['read', 'execute_tool', 'delegate_agent', 'security_audit']),
  viewer: new Set(['read']),
};

export function hasRolePermission(role: WorkspaceRole, permission: string): boolean {
  const perms = ROLE_PERMISSIONS[role];
  if (!perms) return false;
  return perms.has('*') || perms.has(permission);
}

/**
 * Memory-hard password hashing using Node's built-in crypto.scrypt
 * (random 16-byte salt + timing-safe verify; Argon2id config provided in production Docker/Postgres docs).
 */
export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const key = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$16384$8$1$${salt}$${key}`;
}

export function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = parts[4] ?? '';
  const expectedHex = parts[5] ?? '';
  if (!salt || !expectedHex || !Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) {
    return false;
  }
  const actual = crypto.scryptSync(password, salt, 64, { N, r, p });
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

/**
 * Verifies HMAC-SHA256 webhook signatures with replay-attack timestamp protection
 * and constant-time equality comparison.
 */
export function signWebhookPayload(payload: string, secret: string, timestampSec: number): string {
  const signedContent = `${timestampSec}.${payload}`;
  return crypto.createHmac('sha256', secret).update(signedContent, 'utf8').digest('hex');
}

export function verifyWebhookSignature(params: {
  payload: string;
  secret: string;
  signatureHex: string;
  timestampSec: number;
  maxSkewSec?: number;
  nowSec?: number;
}): { valid: boolean; reason?: string } {
  const maxSkewSec = params.maxSkewSec ?? 300;
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  if (!params.secret || !params.signatureHex) {
    return { valid: false, reason: 'Missing secret or signature.' };
  }
  if (!Number.isFinite(params.timestampSec) || Math.abs(nowSec - params.timestampSec) > maxSkewSec) {
    return { valid: false, reason: 'Timestamp outside allowed replay window.' };
  }
  const cleanSig = params.signatureHex.replace(/^sha256=/i, '').trim();
  const expectedHex = signWebhookPayload(params.payload, params.secret, params.timestampSec);
  const a = Buffer.from(cleanSig, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length === 0 || a.length !== b.length) {
    return { valid: false, reason: 'Signature length mismatch.' };
  }
  return crypto.timingSafeEqual(a, b)
    ? { valid: true }
    : { valid: false, reason: 'Invalid HMAC signature.' };
}

/**
 * RFC 6238 TOTP (6-digit, 30s step, HMAC-SHA1) helper for two-factor verification.
 */
export function computeTotpCode(secretBytes: Buffer, epochMs = Date.now(), stepSec = 30): string {
  const counter = Math.floor(epochMs / 1000 / stepSec);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const digest = crypto.createHmac('sha1', secretBytes).update(buf).digest();
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  const bin =
    (((digest[offset] ?? 0) & 0x7f) << 24) |
    (((digest[offset + 1] ?? 0) & 0xff) << 16) |
    (((digest[offset + 2] ?? 0) & 0xff) << 8) |
    ((digest[offset + 3] ?? 0) & 0xff);
  return String(bin % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(
  secretBytes: Buffer,
  candidateCode: string,
  epochMs = Date.now(),
  windowSteps = 1
): boolean {
  const clean = candidateCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  const candidateBuf = Buffer.from(clean, 'utf8');
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const expected = computeTotpCode(secretBytes, epochMs + delta * 30_000);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (crypto.timingSafeEqual(candidateBuf, expectedBuf)) {
      return true;
    }
  }
  return false;
}

// --- 8. Feature Flags ---
export interface FeatureFlagItem {
  key: string;
  label: string;
  description: string;
  enabled: boolean;
  updatedAt: string;
}

export const DEFAULT_FEATURE_FLAGS: FeatureFlagItem[] = [
  {
    key: 'brotli_compression',
    label: 'Brotli & Gzip Compression',
    description: 'Compress JSON responses with Brotli (or Gzip fallback) to reduce bandwidth.',
    enabled: true,
    updatedAt: '2026-12-28T00:00:00.000Z',
  },
  {
    key: 'state_cache',
    label: 'Response TTL Cache',
    description: 'Cache /api/state briefly in memory with instant invalidation on mutations (Redis-ready).',
    enabled: true,
    updatedAt: '2026-12-28T00:00:00.000Z',
  },
  {
    key: 'idempotency_guard',
    label: 'Idempotency Key Guard',
    description: 'Deduplicate retried mutating POST requests carrying an Idempotency-Key header.',
    enabled: true,
    updatedAt: '2026-12-28T00:00:00.000Z',
  },
  {
    key: 'structured_request_logs',
    label: 'Structured JSON Request Logs',
    description: 'Emit JSON request logs with trace IDs and durations for observability.',
    enabled: true,
    updatedAt: '2026-12-28T00:00:00.000Z',
  },
  {
    key: 'website_passive_audit',
    label: 'Passive Website Posture Audit',
    description: 'Allow authorized passive HTTP/HTML posture checks on public URLs.',
    enabled: true,
    updatedAt: '2026-12-28T00:00:00.000Z',
  },
  {
    key: 'agent_delegation',
    label: 'Multi-Agent Chat Delegation',
    description: 'Let Dhiyami summon 1–5 specialist agents in parallel during assistant turns.',
    enabled: true,
    updatedAt: '2026-12-28T00:00:00.000Z',
  },
];
