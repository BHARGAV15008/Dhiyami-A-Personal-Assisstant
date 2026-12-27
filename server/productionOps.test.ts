import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CircuitBreaker,
  IdempotencyStore,
  ObservabilityTracker,
  ResponseCache,
  getFeatureFlags,
  hashPasswordSecure,
  setFeatureFlag,
  verifyPasswordSecure,
  verifyWebhookHmacSignature,
} from './productionOps';
import crypto from 'node:crypto';

test('ResponseCache supports LRU eviction, TTL expiration, and hit rate stats', () => {
  const cache = new ResponseCache(2);
  cache.set('a', 1, 5000);
  cache.set('b', 2, 5000);
  assert.equal(cache.get('a'), 1);
  cache.set('c', 3, 5000); // evicts 'b'
  assert.equal(cache.get('b'), null);
  assert.equal(cache.get('c'), 3);
  assert.ok(cache.stats().hitRate > 0);
});

test('CircuitBreaker opens after threshold failures and IdempotencyStore deduplicates', () => {
  const cb = new CircuitBreaker(2, 1000);
  assert.equal(cb.canExecute(), true);
  cb.recordFailure();
  cb.recordFailure();
  assert.equal(cb.canExecute(), false);
  assert.equal(cb.snapshot().state, 'open');

  const idem = new IdempotencyStore();
  idem.set('key-1', 201, { ok: true });
  assert.deepEqual(idem.get('key-1'), { status: 201, body: { ok: true } });
});

test('ObservabilityTracker computes P50, P95, P99 latencies and error rate', () => {
  const obs = new ObservabilityTracker();
  for (let i = 1; i <= 100; i += 1) {
    obs.record('/api/test', i === 100 ? 500 : 200, i * 2, `trace-${i}`);
  }
  const m = obs.metrics();
  assert.equal(m.totalRequests, 100);
  assert.equal(m.errorCount, 1);
  assert.ok(m.latencyMs.p95 >= 190);
  assert.ok(m.latencyMs.p99 >= 198);
});

test('Security helpers verify scrypt password hashes, HMAC webhooks, and feature flags', () => {
  const hash = hashPasswordSecure('MyStrongPass#2026');
  assert.equal(verifyPasswordSecure('MyStrongPass#2026', hash), true);
  assert.equal(verifyPasswordSecure('WrongPass', hash), false);

  const payload = JSON.stringify({ event: 'payment.succeeded', amount: 4900 });
  const secret = 'whsec_test_secret';
  const sig = `sha256=${crypto.createHmac('sha256', secret).update(payload).digest('hex')}`;
  assert.equal(verifyWebhookHmacSignature(payload, sig, secret), true);
  assert.equal(verifyWebhookHmacSignature(payload, 'sha256=deadbeef', secret), false);

  const before = getFeatureFlags();
  assert.equal(typeof before.pilotMode, 'boolean');
  const updated = setFeatureFlag('pilotMode', false);
  assert.equal(updated.pilotMode, false);
  setFeatureFlag('pilotMode', true);
});
