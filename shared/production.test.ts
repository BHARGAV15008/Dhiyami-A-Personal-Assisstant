import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import {
  CircuitBreaker,
  computePercentiles,
  computeTotpCode,
  hashPasswordScrypt,
  hasRolePermission,
  IdempotencyStore,
  paginateArray,
  pickCompressionEncoding,
  signWebhookPayload,
  TelemetryCollector,
  TtlCache,
  verifyPasswordScrypt,
  verifyTotpCode,
  verifyWebhookSignature,
} from './production';

describe('production utilities', () => {
  it('prefers Brotli, falls back to Gzip, then identity', () => {
    assert.equal(pickCompressionEncoding('gzip, deflate, br'), 'br');
    assert.equal(pickCompressionEncoding('gzip, deflate'), 'gzip');
    assert.equal(pickCompressionEncoding('identity'), 'identity');
  });

  it('TTL cache serves hits, expires entries, evicts LRU, and tracks hit rate', () => {
    const cache = new TtlCache<string>({ maxEntries: 2 });
    cache.set('a', '1', 500, 1000);
    assert.equal(cache.get('a', 1200), '1');
    assert.equal(cache.get('a', 1600), undefined);
    cache.set('b', '2', 5000, 2000);
    cache.set('c', '3', 5000, 2000);
    cache.set('d', '4', 5000, 2000); // evicts b
    assert.equal(cache.get('b', 2001), undefined);
    assert.equal(cache.get('c', 2001), '3');
    const st = cache.stats();
    assert.ok(st.hits >= 2 && st.evictions >= 2);
  });

  it('CircuitBreaker opens on threshold, fails fast, and closes after cooldown probe', async () => {
    const cb = new CircuitBreaker('upstream-test', { failureThreshold: 2, cooldownMs: 1000 });
    cb.recordFailure(100);
    assert.equal(cb.canRequest(110), true);
    cb.recordFailure(200);
    assert.equal(cb.snapshot().state, 'open');
    assert.equal(cb.canRequest(500), false);
    assert.equal(cb.canRequest(1300), true);
    assert.equal(cb.snapshot().state, 'half_open');
    cb.recordSuccess();
    assert.equal(cb.snapshot().state, 'closed');
  });

  it('IdempotencyStore replays within TTL and expires afterwards', () => {
    const store = new IdempotencyStore({ ttlMs: 1000 });
    store.set('req-1', 201, { ok: true }, 1000);
    assert.deepEqual(store.get('req-1', 1500)?.body, { ok: true });
    assert.equal(store.get('req-1', 2500), undefined);
  });

  it('paginateArray slices pages accurately and clamps bounds', () => {
    const data = Array.from({ length: 53 }, (_, i) => i + 1);
    const p1 = paginateArray(data, 1, 20);
    assert.equal(p1.totalPages, 3);
    assert.equal(p1.items.length, 20);
    assert.equal(p1.hasNextPage, true);
    assert.equal(p1.hasPrevPage, false);
    const p3 = paginateArray(data, 99, 20);
    assert.equal(p3.page, 3);
    assert.equal(p3.items.length, 13);
    assert.equal(p3.hasNextPage, false);
  });

  it('computes P50/P95/P99 latency and tracks recent errors', () => {
    const summary = computePercentiles(Array.from({ length: 100 }, (_, i) => i + 1));
    assert.equal(summary.sampleCount, 100);
    assert.ok(summary.p50Ms >= 50 && summary.p50Ms <= 51);
    assert.ok(summary.p95Ms >= 95 && summary.p95Ms <= 96);
    assert.ok(summary.p99Ms >= 99);

    const tel = new TelemetryCollector({ maxErrors: 2 });
    tel.recordRequest(42, 200);
    tel.recordRequest(250, 500);
    tel.recordError({ traceId: 't1', method: 'POST', path: '/api/x', statusCode: 500, message: 'boom' });
    assert.equal(tel.totalRequests, 2);
    assert.equal(tel.totalErrors, 1);
    assert.equal(tel.recentErrors().length, 1);
  });

  it('hashes and verifies passwords with scrypt safely', () => {
    const hash = hashPasswordScrypt('S3cure!Passphrase#2026');
    assert.ok(hash.startsWith('scrypt$'));
    assert.equal(verifyPasswordScrypt('S3cure!Passphrase#2026', hash), true);
    assert.equal(verifyPasswordScrypt('wrong-password', hash), false);
  });

  it('enforces RBAC role permissions', () => {
    assert.equal(hasRolePermission('owner', 'anything'), true);
    assert.equal(hasRolePermission('admin', 'manage_flags'), true);
    assert.equal(hasRolePermission('analyst', 'security_audit'), true);
    assert.equal(hasRolePermission('analyst', 'manage_flags'), false);
    assert.equal(hasRolePermission('viewer', 'execute_tool'), false);
    assert.equal(hasRolePermission('viewer', 'read'), true);
  });

  it('verifies HMAC webhook signatures and rejects stale replay timestamps', () => {
    const secret = 'whsec_test_secret_123';
    const payload = '{"event":"payment.succeeded","amount":4900}';
    const nowSec = 1_760_000_000;
    const sig = signWebhookPayload(payload, secret, nowSec);
    assert.equal(
      verifyWebhookSignature({ payload, secret, signatureHex: `sha256=${sig}`, timestampSec: nowSec, nowSec }).valid,
      true
    );
    assert.equal(
      verifyWebhookSignature({ payload, secret, signatureHex: sig, timestampSec: nowSec - 999, nowSec }).valid,
      false
    );
    assert.equal(
      verifyWebhookSignature({ payload: `${payload}x`, secret, signatureHex: sig, timestampSec: nowSec, nowSec }).valid,
      false
    );
  });

  it('generates and verifies RFC 6238 TOTP 2FA codes across clock skew window', () => {
    const secret = crypto.randomBytes(20);
    const nowMs = 1_760_000_000_000;
    const code = computeTotpCode(secret, nowMs);
    assert.match(code, /^\d{6}$/);
    assert.equal(verifyTotpCode(secret, code, nowMs), true);
    assert.equal(verifyTotpCode(secret, code, nowMs + 30_000), true);
    assert.equal(verifyTotpCode(secret, '000000', nowMs + 600_000), false);
  });
});
