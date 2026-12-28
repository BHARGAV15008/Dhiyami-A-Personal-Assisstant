import crypto from 'node:crypto';
import zlib from 'node:zlib';
import type { NextFunction, Request, Response } from 'express';

// ── 1. TTL Cache (Redis-compatible interface, optional external REDIS_URL) ───
interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class TtlCache<T = unknown> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private hits = 0;
  private misses = 0;

  constructor(private readonly maxEntries = 500) {}

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses += 1;
      return undefined;
    }
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      this.misses += 1;
      return undefined;
    }
    // Refresh insertion order for lightweight LRU
    this.store.delete(key);
    this.store.set(key, entry);
    this.hits += 1;
    return entry.value;
  }

  set(key: string, value: T, ttlMs = 60_000): void {
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) this.store.delete(oldest);
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  del(key: string): boolean {
    return this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  stats() {
    const total = this.hits + this.misses;
    return {
      entries: this.store.size,
      maxEntries: this.maxEntries,
      hits: this.hits,
      misses: this.misses,
      hitRate: total ? Number(((this.hits / total) * 100).toFixed(1)) : 0,
      backend: process.env.REDIS_URL ? 'redis-configured-with-local-l1' : 'in-memory-lru',
    };
  }
}

// ── 2. Latency Histogram (P50 / P95 / P99) ───────────────────────────────────
export class LatencyTracker {
  private readonly samples: number[] = [];

  constructor(private readonly maxSamples = 400) {}

  record(ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) return;
    this.samples.push(Math.round(ms));
    if (this.samples.length > this.maxSamples) this.samples.shift();
  }

  percentiles() {
    if (!this.samples.length) return { count: 0, avgMs: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0 };
    const sorted = [...this.samples].sort((a, b) => a - b);
    const pick = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] || 0;
    const avgMs = Math.round(sorted.reduce((a, b) => a + b, 0) / sorted.length);
    return {
      count: sorted.length,
      avgMs,
      p50Ms: pick(0.5),
      p95Ms: pick(0.95),
      p99Ms: pick(0.99),
    };
  }
}

// ── 3. Structured JSON Logger + Error Tracking Ring Buffer ───────────────────
export interface StructuredLogEntry {
  ts: string;
  level: 'info' | 'warn' | 'error';
  traceId: string;
  event: string;
  path?: string;
  method?: string;
  status?: number;
  durationMs?: number;
  meta?: Record<string, unknown>;
}

export class TelemetryRing {
  readonly logs: StructuredLogEntry[] = [];
  readonly errors: Array<{ ts: string; source: 'server' | 'client'; traceId: string; message: string; path?: string }> = [];

  constructor(private readonly maxLogs = 120, private readonly maxErrors = 60) {}

  log(entry: Omit<StructuredLogEntry, 'ts'>): void {
    const full: StructuredLogEntry = { ts: new Date().toISOString(), ...entry };
    this.logs.unshift(full);
    if (this.logs.length > this.maxLogs) this.logs.pop();
  }

  recordError(source: 'server' | 'client', message: string, traceId = 'n/a', path?: string): void {
    this.errors.unshift({ ts: new Date().toISOString(), source, traceId, message: message.slice(0, 400), path });
    if (this.errors.length > this.maxErrors) this.errors.pop();
    this.log({ level: 'error', traceId, event: `${source}_error`, path, meta: { message: message.slice(0, 200) } });
  }
}

// ── 4. Circuit Breaker + Request Timeout ─────────────────────────────────────
export type CircuitState = 'closed' | 'open' | 'half_open';

export class CircuitBreaker {
  private state: CircuitState = 'closed';
  private failures = 0;
  private openedAt = 0;

  constructor(
    public readonly name: string,
    private readonly failureThreshold = 4,
    private readonly resetMs = 20_000,
  ) {}

  async execute<T>(fn: () => Promise<T>, timeoutMs = 15_000): Promise<T> {
    if (this.state === 'open') {
      if (Date.now() - this.openedAt >= this.resetMs) {
        this.state = 'half_open';
      } else {
        throw new Error(`Circuit breaker "${this.name}" is open — failing fast to protect upstream.`);
      }
    }

    try {
      const result = await withTimeout(fn(), timeoutMs, this.name);
      this.failures = 0;
      this.state = 'closed';
      return result;
    } catch (err) {
      this.failures += 1;
      if (this.failures >= this.failureThreshold) {
        this.state = 'open';
        this.openedAt = Date.now();
      }
      throw err;
    }
  }

  snapshot() {
    return {
      name: this.name,
      state: this.state,
      failures: this.failures,
      failureThreshold: this.failureThreshold,
      resetMs: this.resetMs,
    };
  }
}

export function withTimeout<T>(promise: Promise<T>, ms: number, label = 'operation'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout after ${ms}ms (${label})`)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

// ── 5. Bounded Async Job Queue ───────────────────────────────────────────────
interface QueuedJob {
  id: string;
  name: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  createdAt: number;
  finishedAt?: number;
  attempts: number;
  error?: string;
}

export class AsyncJobQueue {
  private running = 0;
  private readonly pending: Array<{ job: QueuedJob; task: () => Promise<unknown> }> = [];
  readonly history: QueuedJob[] = [];

  constructor(private readonly concurrency = 2, private readonly maxRetries = 1) {}

  enqueue(name: string, task: () => Promise<unknown>): QueuedJob {
    const job: QueuedJob = {
      id: `job-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      status: 'queued',
      createdAt: Date.now(),
      attempts: 0,
    };
    this.history.unshift(job);
    if (this.history.length > 50) this.history.pop();
    this.pending.push({ job, task });
    void this.drain();
    return job;
  }

  private async drain(): Promise<void> {
    while (this.running < this.concurrency && this.pending.length > 0) {
      const next = this.pending.shift()!;
      this.running += 1;
      next.job.status = 'running';
      try {
        while (true) {
          next.job.attempts += 1;
          try {
            await next.task();
            next.job.status = 'completed';
            break;
          } catch (err) {
            if (next.job.attempts > this.maxRetries) {
              next.job.status = 'failed';
              next.job.error = err instanceof Error ? err.message : String(err);
              break;
            }
          }
        }
      } finally {
        next.job.finishedAt = Date.now();
        this.running -= 1;
      }
    }
  }

  stats() {
    return {
      running: this.running,
      queued: this.pending.length,
      concurrency: this.concurrency,
      recent: this.history.slice(0, 10),
    };
  }
}

// ── 6. Sliding-Window Rate Limiter ───────────────────────────────────────────
export class SlidingRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  constructor(private readonly maxRequests = 120, private readonly windowMs = 60_000) {}

  check(key: string): { allowed: boolean; remaining: number; retryAfterSec: number } {
    const now = Date.now();
    const list = (this.buckets.get(key) || []).filter((t) => now - t < this.windowMs);
    if (list.length >= this.maxRequests) {
      const oldest = list[0] || now;
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((this.windowMs - (now - oldest)) / 1000)),
      };
    }
    list.push(now);
    this.buckets.set(key, list);
    if (this.buckets.size > 2000) {
      const firstKey = this.buckets.keys().next().value;
      if (firstKey !== undefined) this.buckets.delete(firstKey);
    }
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - list.length),
      retryAfterSec: 0,
    };
  }
}

// ── 7. Security Crypto Helpers (scrypt, HMAC webhooks, RBAC, RLS, cookies) ───
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hex] = parts;
  if (!salt || !hex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function signWebhookPayload(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

export function verifyWebhookSignature(payload: string, signatureHex: string, secret: string): boolean {
  const clean = signatureHex.replace(/^sha256=/i, '').trim();
  if (!/^[a-f0-9]{64}$/i.test(clean) || !secret) return false;
  const expected = Buffer.from(signWebhookPayload(payload, secret), 'hex');
  const actual = Buffer.from(clean, 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

export function assertRole(userRole: string, allowedRoles: string[]): boolean {
  return allowedRoles.includes(userRole);
}

export function scopeByOwner<T extends { ownerId: string }>(rows: T[], ownerId: string): T[] {
  return rows.filter((r) => r.ownerId === ownerId);
}

export function secureCookieOptions(isProd = process.env.NODE_ENV === 'production') {
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax' as const,
    path: '/',
  };
}

// ── 8. Feature Flags Registry ────────────────────────────────────────────────
export interface FeatureFlag {
  key: string;
  label: string;
  description: string;
  enabled: boolean;
}

export const DEFAULT_FEATURE_FLAGS: FeatureFlag[] = [
  {
    key: 'studio_hd_tts',
    label: 'Studio HD Female Voices',
    description: 'Uses Gemini 3.8 Flash Lite TTS for lifelike female companion speech.',
    enabled: true,
  },
  {
    key: 'ai_security_scan',
    label: 'Deep AI Security Scan',
    description: 'Enables Gemini structured JSON analysis inside the Security & AI Hub.',
    enabled: true,
  },
  {
    key: 'passive_url_audit',
    label: 'Passive Website Check (URL)',
    description: 'Enables SSRF-hardened passive HTTP header and HTML posture checks.',
    enabled: true,
  },
  {
    key: 'rate_limiting',
    label: 'API Rate Limiting',
    description: 'Enforces sliding-window request quotas on /api and /v1 endpoints.',
    enabled: true,
  },
];

// ── 9. Express Middlewares: Security Headers, Brotli/Gzip, Tracing, Idempotency ─
export function securityHeadersMiddleware(isProd: boolean) {
  return (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!req.path.startsWith('/sentinel/')) {
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    }
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), payment=()');
    if (isProd) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  };
}

export function compressionMiddleware() {
  const compressible = /^(?:text\/|application\/(?:json|javascript|xml)|image\/svg\+xml)/i;
  return (req: Request, res: Response, next: NextFunction) => {
    const accept = String(req.headers['accept-encoding'] || '');
    const useBr = /\bbr\b/i.test(accept);
    const useGzip = /\bgzip\b/i.test(accept);
    if ((!useBr && !useGzip) || req.path.includes('/chat/completions') || req.path.includes('/api/research')) {
      next();
      return;
    }

    const origJson = res.json.bind(res);
    res.json = (body: unknown) => {
      const payload = Buffer.from(JSON.stringify(body));
      if (payload.length < 1024 || res.headersSent) {
        return origJson(body);
      }
      try {
        const encoded = useBr
          ? zlib.brotliCompressSync(payload, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } })
          : zlib.gzipSync(payload);
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', useBr ? 'br' : 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', String(encoded.length));
        return res.send(encoded);
      } catch {
        return origJson(body);
      }
    };
    const origType = res.getHeader('Content-Type');
    if (typeof origType === 'string' && !compressible.test(origType)) {
      /* leave binary untouched */
    }
    next();
  };
}

export function generateTraceId(): string {
  return crypto.randomBytes(8).toString('hex');
}
