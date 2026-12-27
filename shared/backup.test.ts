import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BACKUP_SCHEMA_VERSION,
  computeBackupCounts,
  formatBytes,
  formatUptime,
  InMemoryRateLimiter,
  validateBackupPayload,
} from './backup';

function minimalValidStore(): Record<string, unknown> {
  return {
    tools: [{ id: 't1', name: 'echo' }],
    workflows: [],
    agents: [{ id: 'a1' }],
    tasks: [],
    approvals: [],
    memories: [],
    reminders: [],
    logs: [],
    messages: [],
    knowledge: [{ id: 'k1' }, { id: 'k2' }],
    playbooks: [{ id: 'p1' }],
    playbookReports: [],
  };
}

test('validateBackupPayload accepts wrapped Dhiyami envelope and counts items', () => {
  const result = validateBackupPayload({
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: 'Dhiyami',
    exportedAt: '2026-01-01T00:00:00.000Z',
    data: minimalValidStore(),
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.schemaVersion, 1);
  assert.equal(result.counts.tools, 1);
  assert.equal(result.counts.agents, 1);
  assert.equal(result.counts.knowledge, 2);
  assert.equal(result.counts.playbooks, 1);
});

test('validateBackupPayload accepts raw store JSON object', () => {
  const result = validateBackupPayload(minimalValidStore());
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.counts.tools, 1);
});

test('validateBackupPayload rejects non-objects, wrong app, bad schema version, and missing arrays', () => {
  assert.equal(validateBackupPayload(null).ok, false);
  assert.equal(validateBackupPayload([]).ok, false);
  assert.equal(validateBackupPayload({ app: 'OtherApp', data: minimalValidStore() }).ok, false);
  assert.equal(validateBackupPayload({ schemaVersion: 99, app: 'Dhiyami', data: minimalValidStore() }).ok, false);

  const missing = minimalValidStore();
  delete missing.tools;
  const missingRes = validateBackupPayload({ schemaVersion: 1, app: 'Dhiyami', data: missing });
  assert.equal(missingRes.ok, false);
  if (!missingRes.ok) assert.match(missingRes.error, /tools/);

  const badOptional = minimalValidStore();
  badOptional.playbooks = 'not-an-array';
  assert.equal(validateBackupPayload(badOptional).ok, false);
});

test('validateBackupPayload strips prototype-pollution keys cleanly', () => {
  const raw = minimalValidStore();
  const payload = JSON.parse(
    `{"tools":[{"id":"t1","__proto__":{"polluted":true}}],"workflows":[],"agents":[],"tasks":[],"approvals":[],"memories":[],"reminders":[],"logs":[],"messages":[],"knowledge":[]}`
  );
  assert.ok(raw);
  const result = validateBackupPayload(payload);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const firstTool = (result.data.tools as Array<Record<string, unknown>>)[0];
  assert.equal(Object.prototype.hasOwnProperty.call(firstTool, '__proto__'), false);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test('computeBackupCounts handles missing collections as zero', () => {
  const counts = computeBackupCounts({ tools: [1, 2], knowledge: [3] });
  assert.equal(counts.tools, 2);
  assert.equal(counts.knowledge, 1);
  assert.equal(counts.workflows, 0);
  assert.equal(counts.playbookReports, 0);
});

test('InMemoryRateLimiter enforces sliding window limits and resets after expiry', () => {
  const limiter = new InMemoryRateLimiter({ maxRequests: 3, windowMs: 1_000 });
  assert.equal(limiter.check('ip-1', 100).allowed, true);
  assert.equal(limiter.check('ip-1', 200).allowed, true);
  assert.equal(limiter.check('ip-1', 300).allowed, true);

  const blocked = limiter.check('ip-1', 400);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterMs > 0);

  // Different client unaffected
  assert.equal(limiter.check('ip-2', 400).allowed, true);

  // After oldest hit expires (100 + 1000 = 1100), allow again
  const recovered = limiter.check('ip-1', 1_150);
  assert.equal(recovered.allowed, true);

  limiter.prune(5_000);
  assert.equal(limiter.size, 0);
});

test('formatBytes and formatUptime render clean human strings', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(2 * 1024 * 1024), '2.00 MB');

  assert.equal(formatUptime(42), '42s');
  assert.equal(formatUptime(125), '2m 5s');
  assert.equal(formatUptime(3_900), '1h 5m');
  assert.equal(formatUptime(90_000), '1d 1h');
});
