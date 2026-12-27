import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBridgeHeaders,
  computeAutoLearnCooldownMs,
  isQuotaErrorMessage,
  normalizeBridgeToken,
} from './pcBridge';

test('normalizeBridgeToken trims and strips whitespace', () => {
  assert.equal(normalizeBridgeToken('  abc_123 \n\t xyz  '), 'abc_123xyz');
});

test('buildBridgeHeaders attaches X-Dhiyami-Token only when provided', () => {
  assert.deepEqual(buildBridgeHeaders(''), { 'Content-Type': 'application/json' });
  assert.deepEqual(buildBridgeHeaders(null), { 'Content-Type': 'application/json' });
  assert.deepEqual(buildBridgeHeaders(' my-token '), {
    'Content-Type': 'application/json',
    'X-Dhiyami-Token': 'my-token',
  });
});

test('isQuotaErrorMessage detects 429 and quota exhaustion messages accurately', () => {
  assert.equal(isQuotaErrorMessage('429 You exceeded your current quota'), true);
  assert.equal(isQuotaErrorMessage('RESOURCE_EXHAUSTED: rate limit hit'), true);
  assert.equal(isQuotaErrorMessage('Too many requests'), true);
  assert.equal(isQuotaErrorMessage('ECONNRESET while reading response'), false);
  assert.equal(isQuotaErrorMessage('Invalid JSON payload'), false);
});

test('computeAutoLearnCooldownMs applies exponential backoff with caps', () => {
  const min = 60_000;
  // Quota/429: 15m, 30m, 60m, 120m (cap)
  assert.equal(computeAutoLearnCooldownMs(1, true), 15 * min);
  assert.equal(computeAutoLearnCooldownMs(2, true), 30 * min);
  assert.equal(computeAutoLearnCooldownMs(3, true), 60 * min);
  assert.equal(computeAutoLearnCooldownMs(4, true), 120 * min);
  assert.equal(computeAutoLearnCooldownMs(8, true), 120 * min);

  // Other errors: 2m, 4m, 8m, 16m, 30m (cap)
  assert.equal(computeAutoLearnCooldownMs(1, false), 2 * min);
  assert.equal(computeAutoLearnCooldownMs(2, false), 4 * min);
  assert.equal(computeAutoLearnCooldownMs(3, false), 8 * min);
  assert.equal(computeAutoLearnCooldownMs(4, false), 16 * min);
  assert.equal(computeAutoLearnCooldownMs(5, false), 30 * min);
  assert.equal(computeAutoLearnCooldownMs(10, false), 30 * min);
});
