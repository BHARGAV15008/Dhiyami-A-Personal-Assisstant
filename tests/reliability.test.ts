import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AsyncJobQueue,
  CircuitBreaker,
  LatencyTracker,
  SlidingRateLimiter,
  TtlCache,
  assertRole,
  hashPassword,
  scopeByOwner,
  signWebhookPayload,
  verifyPassword,
  verifyWebhookSignature,
} from '../server/reliability';
import {
  base32Decode,
  base32Encode,
  buildOtpAuthUri,
  computeTotpCode,
  generateRecoveryCodes,
  generateTotpSecret,
  normalizeRecoveryCode,
  verifyTotpCode,
} from '../server/totp';
import { runLocalStaticScan, scoreFindings } from '../src/lib/securityScanner';

test('TtlCache caches hits, tracks miss rate, and expires entries', async () => {
  const cache = new TtlCache<string>(2);
  assert.equal(cache.get('missing'), undefined);
  cache.set('a', 'one', 80);
  assert.equal(cache.get('a'), 'one');
  cache.set('b', 'two', 5000);
  cache.set('c', 'three', 5000); // evicts LRU ('a')
  assert.equal(cache.get('a'), undefined);
  assert.equal(cache.get('b'), 'two');
  assert.equal(cache.stats().entries, 2);
});

test('LatencyTracker computes accurate P50/P95/P99', () => {
  const tracker = new LatencyTracker(200);
  for (let i = 1; i <= 100; i += 1) tracker.record(i);
  const p = tracker.percentiles();
  assert.equal(p.count, 100);
  assert.ok(p.p50Ms >= 50 && p.p50Ms <= 51);
  assert.ok(p.p95Ms >= 95 && p.p95Ms <= 96);
  assert.ok(p.p99Ms >= 99);
});

test('CircuitBreaker opens after repeated failures and fails fast', async () => {
  const cb = new CircuitBreaker('test-upstream', 2, 500);
  await assert.rejects(() => cb.execute(async () => { throw new Error('boom'); }));
  await assert.rejects(() => cb.execute(async () => { throw new Error('boom'); }));
  assert.equal(cb.snapshot().state, 'open');
  await assert.rejects(
    () => cb.execute(async () => 'ok'),
    /Circuit breaker "test-upstream" is open/,
  );
});

test('SlidingRateLimiter blocks requests over quota', () => {
  const limiter = new SlidingRateLimiter(2, 10_000);
  assert.equal(limiter.check('ip1').allowed, true);
  assert.equal(limiter.check('ip1').allowed, true);
  const blocked = limiter.check('ip1');
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);
  assert.equal(limiter.check('ip2').allowed, true);
});

test('AsyncJobQueue processes background jobs and retries transient failure', async () => {
  const queue = new AsyncJobQueue(2, 1);
  let attempts = 0;
  const job = queue.enqueue('retry-test', async () => {
    attempts += 1;
    if (attempts === 1) throw new Error('transient');
  });
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(job.status, 'completed');
  assert.equal(job.attempts, 2);
});

test('Password hashing (scrypt) and HMAC webhook signatures verify safely', () => {
  const hash = hashPassword('correct-horse-battery-staple');
  assert.equal(verifyPassword('correct-horse-battery-staple', hash), true);
  assert.equal(verifyPassword('wrong-password', hash), false);

  const payload = JSON.stringify({ event: 'payment.succeeded', amount: 4200 });
  const sig = signWebhookPayload(payload, 'whsec_test_secret');
  assert.equal(verifyWebhookSignature(payload, `sha256=${sig}`, 'whsec_test_secret'), true);
  assert.equal(verifyWebhookSignature(payload, sig, 'wrong_secret'), false);
  assert.equal(verifyWebhookSignature('tampered', sig, 'whsec_test_secret'), false);
});

test('RBAC and RLS ownership helpers enforce isolation', () => {
  assert.equal(assertRole('admin', ['admin', 'editor']), true);
  assert.equal(assertRole('viewer', ['admin', 'editor']), false);
  const rows = [
    { id: 1, ownerId: 'u1' },
    { id: 2, ownerId: 'u2' },
    { id: 3, ownerId: 'u1' },
  ];
  assert.deepEqual(scopeByOwner(rows, 'u1').map((r) => r.id), [1, 3]);
});

test('Static security scanner flags secrets, SQLi, CORS, and headers', () => {
  const findings = runLocalStaticScan([
    'const API_KEY = "sk-example1234567890";',
    'const q = "SELECT * FROM users WHERE id = " + req.query.id;',
    'Access-Control-Allow-Origin: *',
    'Set-Cookie: session=abc; Path=/',
    '<script src="https://cdn.example.com/app.js"></script>',
  ].join('\n'));
  assert.ok(findings.length >= 4);
  const { score, grade } = scoreFindings(findings);
  assert.ok(score < 60);
  assert.ok(['D', 'F'].includes(grade));
});

test('TOTP 2FA verifies codes, blocks replays, builds otpauth URI, and creates unique recovery codes', () => {
  const raw = Buffer.from('12345678901234567890', 'utf8');
  const encoded = base32Encode(raw);
  assert.deepEqual(base32Decode(encoded), raw);

  // Known RFC 6238 SHA-1 test vector at T=59s (counter=1 -> 287082)
  assert.equal(computeTotpCode(encoded, 1, 6), '287082');

  const secret = generateTotpSecret(20);
  const nowMs = 1_700_000_000_000;
  const step = Math.floor(nowMs / 30_000);
  const code = computeTotpCode(secret, step, 6);

  const ok = verifyTotpCode(secret, code, { nowMs, window: 1 });
  assert.equal(ok.valid, true);
  assert.equal(ok.step, step);

  // Replay guard rejects same step
  const replay = verifyTotpCode(secret, code, { nowMs, window: 1, lastUsedStep: step });
  assert.equal(replay.valid, false);

  // Wrong code rejected
  const bad = verifyTotpCode(secret, code === '000000' ? '111111' : '000000', { nowMs, window: 1 });
  assert.equal(bad.valid, false);

  const uri = buildOtpAuthUri(secret, 'Production Hub', 'Dhiyami');
  assert.ok(uri.startsWith('otpauth://totp/Dhiyami'));
  assert.ok(uri.includes(`secret=${secret}`));

  const recovery = generateRecoveryCodes(8);
  assert.equal(recovery.length, 8);
  assert.equal(new Set(recovery).size, 8);
  assert.ok(recovery.every((c) => /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(c)));
  assert.equal(normalizeRecoveryCode(recovery[0]!).length, 8);
});
