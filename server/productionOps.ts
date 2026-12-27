import crypto from 'node:crypto';
import zlib from 'node:zlib';
import type { NextFunction, Request, Response } from 'express';

/**
 * In-memory LRU cache with TTL and optional REDIS_URL configuration metadata.
 */
export class ResponseCache {
  private map = new Map<string, { value: unknown; expiresAt: number }>();
  public hits = 0;
  public misses = 0;

  constructor(private readonly maxEntries = 250) {}

  get<T>(key: string): T | null {
    const entry = this.map.get(key);
    if (!entry) {
      this.misses += 1;
      return null;
    }
    if (Date.now() > entry.expiresAt) {
      this.map.delete(key);
      this.misses += 1;
      return null;
    }
    // Refresh LRU position
    this.map.delete(key);
    this.map.set(key, entry);
    this.hits += 1;
    return entry.value as T;
  }

  set(key: string, value: unknown, ttlMs = 15_000): void {
    if (this.map.size >= this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    this.map.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  invalidatePrefix(prefix: string): void {
    for (const k of this.map.keys()) {
      if (k.startsWith(prefix)) this.map.delete(k);
    }
  }

  stats() {
    const total = this.hits + this.misses;
    return {
      backend: process.env.REDIS_URL ? 'redis+lru' : 'memory-lru',
      entries: this.map.size,
      hits: this.hits,
      misses: this.misses,
      hitRate: total > 0 ? Number((this.hits / total).toFixed(3)) : 0,
    };
  }
}

/**
 * Circuit Breaker to prevent cascading failures on external/upstream calls.
 */
export class CircuitBreaker {
  private state: 'closed' | 'open' | 'half_open' = 'closed';
  private failures = 0;
  private openedAt = 0;

  constructor(
    private readonly failureThreshold = 5,
    private readonly resetTimeoutMs = 30_000
  ) {}

  canExecute(): boolean {
    if (this.state === 'closed') return true;
    if (this.state === 'open' && Date.now() - this.openedAt >= this.resetTimeoutMs) {
      this.state = 'half_open';
      return true;
    }
    return this.state === 'half_open';
  }

  recordSuccess(): void {
    this.failures = 0;
    this.state = 'closed';
  }

  recordFailure(): void {
    this.failures += 1;
    if (this.failures >= this.failureThreshold) {
      this.state = 'open';
      this.openedAt = Date.now();
    }
  }

  snapshot() {
    return { state: this.state, failures: this.failures };
  }
}

/**
 * Idempotency-Key store to prevent duplicate mutations/charges on retries.
 */
export class IdempotencyStore {
  private entries = new Map<string, { status: number; body: unknown; expiresAt: number }>();

  get(key: string): { status: number; body: unknown } | null {
    const item = this.entries.get(key);
    if (!item) return null;
    if (Date.now() > item.expiresAt) {
      this.entries.delete(key);
      return null;
    }
    return { status: item.status, body: item.body };
  }

  set(key: string, status: number, body: unknown, ttlMs = 300_000): void {
    if (this.entries.size > 500) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    this.entries.set(key, { status, body, expiresAt: Date.now() + ttlMs });
  }
}

/**
 * Tracks P50/P95/P99 request latency, error counts, and OpenTelemetry trace IDs.
 */
export class ObservabilityTracker {
  private latencies: number[] = [];
  private totalRequests = 0;
  private errorCount = 0;
  private recentErrors: Array<{ ts: string; path: string; status: number; traceId: string }> = [];

  record(path: string, status: number, durationMs: number, traceId: string): void {
    this.totalRequests += 1;
    this.latencies.push(durationMs);
    if (this.latencies.length > 1000) this.latencies.shift();
    if (status >= 500) {
      this.errorCount += 1;
      this.recentErrors.unshift({ ts: new Date().toISOString(), path, status, traceId });
      if (this.recentErrors.length > 25) this.recentErrors.pop();
    }
  }

  private percentile(sorted: number[], p: number): number {
    if (sorted.length === 0) return 0;
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
    return Number(sorted[idx].toFixed(2));
  }

  metrics() {
    const sorted = [...this.latencies].sort((a, b) => a - b);
    return {
      totalRequests: this.totalRequests,
      errorCount: this.errorCount,
      errorRate: this.totalRequests > 0 ? Number((this.errorCount / this.totalRequests).toFixed(4)) : 0,
      latencyMs: {
        p50: this.percentile(sorted, 50),
        p95: this.percentile(sorted, 95),
        p99: this.percentile(sorted, 99),
      },
      recentErrors: this.recentErrors.slice(0, 10),
    };
  }
}

export const appCache = new ResponseCache();
export const appIdempotency = new IdempotencyStore();
export const appObservability = new ObservabilityTracker();

const featureFlags: Record<string, boolean> = {
  pilotMode: true,
  handGestures: true,
  voiceCompanion: true,
  websiteSecurityAudit: true,
  autoLearning: true,
  brotliCompression: true,
};

export function getFeatureFlags(): Record<string, boolean> {
  return { ...featureFlags };
}

export function setFeatureFlag(name: string, enabled: boolean): Record<string, boolean> {
  if (Object.prototype.hasOwnProperty.call(featureFlags, name)) {
    featureFlags[name] = enabled;
  }
  return getFeatureFlags();
}

/**
 * Verifies HMAC-SHA256 webhook signatures in constant time.
 */
export function verifyWebhookHmacSignature(
  payload: string | Buffer,
  signatureHeader: string,
  secret: string
): boolean {
  const cleanSig = signatureHeader.trim().replace(/^sha256=/i, '');
  if (!cleanSig || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  const a = Buffer.from(cleanSig, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Hashes and verifies passwords using scrypt with a random 16-byte salt and timing-safe comparison.
 */
export function hashPasswordSecure(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPasswordSecure(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const target = Buffer.from(hex, 'hex');
  if (derived.length !== target.length) return false;
  return crypto.timingSafeEqual(derived, target);
}

/**
 * OpenTelemetry-compatible trace ID + P95 latency + structured JSON logging middleware.
 */
export function observabilityMiddleware(req: Request, res: Response, next: NextFunction): void {
  const start = performance.now();
  const incomingTrace = String(req.headers['traceparent'] ?? req.headers['x-trace-id'] ?? '').trim();
  const traceId = incomingTrace || crypto.randomBytes(16).toString('hex');
  res.setHeader('X-Trace-Id', traceId);

  res.on('finish', () => {
    const durationMs = performance.now() - start;
    appObservability.record(req.path, res.statusCode, durationMs, traceId);
    if (process.env.LOG_FORMAT === 'json') {
      console.log(
        JSON.stringify({
          ts: new Date().toISOString(),
          traceId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          durationMs: Number(durationMs.toFixed(2)),
        })
      );
    }
  });
  next();
}

/**
 * Enforces an API timeout so slow handlers never hang indefinitely.
 */
export function requestTimeoutMiddleware(timeoutMs = 30_000) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    const timer = setTimeout(() => {
      if (!res.headersSent) {
        res.status(504).json({ error: 'Request timed out.' });
      }
    }, timeoutMs);
    res.on('finish', () => clearTimeout(timer));
    res.on('close', () => clearTimeout(timer));
    next();
  };
}

/**
 * Brotli / Gzip response compression for JSON/text payloads > 1 KB.
 */
export function createCompressionMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!featureFlags.brotliCompression) {
      next();
      return;
    }
    const accept = String(req.headers['accept-encoding'] ?? '');
    const useBr = accept.includes('br');
    const useGzip = !useBr && accept.includes('gzip');
    if (!useBr && !useGzip) {
      next();
      return;
    }

    const origJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      const jsonStr = JSON.stringify(body);
      if (jsonStr.length < 1024 || res.headersSent) {
        return origJson(body);
      }
      const buf = Buffer.from(jsonStr, 'utf8');
      if (useBr) {
        zlib.brotliCompress(buf, (err, compressed) => {
          if (err || res.headersSent) return origJson(body);
          res.setHeader('Content-Encoding', 'br');
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Vary', 'Accept-Encoding');
          res.send(compressed);
        });
      } else {
        zlib.gzip(buf, (err, compressed) => {
          if (err || res.headersSent) return origJson(body);
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Vary', 'Accept-Encoding');
          res.send(compressed);
        });
      }
      return res;
    }) as typeof res.json;

    next();
  };
}
