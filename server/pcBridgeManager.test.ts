import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { spawn as spawnFn } from 'node:child_process';
import { PcBridgeManager } from './pcBridgeManager';

function tempContext() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhiyami-bridge-test-'));
  return {
    dir,
    tokenPath: path.join(dir, 'pc-bridge-token'),
    scriptPath: path.join(dir, 'bridge.py'),
    logPath: path.join(dir, 'bridge.log'),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

function fakeFetch(healthOk: boolean, actionStatus = 200) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const impl = (async (url: string | URL, init?: RequestInit) => {
    const urlStr = String(url);
    calls.push({ url: urlStr, init });
    if (urlStr.endsWith('/health')) {
      return {
        ok: healthOk,
        status: healthOk ? 200 : 503,
        json: async () => ({
          ok: healthOk,
          backend: 'linux-uinput',
          os: 'Linux',
          screenWidth: 1920,
          screenHeight: 1080,
        }),
      } as Response;
    }
    return {
      ok: actionStatus === 200,
      status: actionStatus,
      json: async () => (actionStatus === 200 ? { ok: true } : { error: 'denied' }),
    } as Response;
  }) as typeof fetch;
  return { impl, calls };
}

test('loadOrCreateToken persists a strong token with 0600 permissions', async () => {
  const ctx = tempContext();
  try {
    const { impl } = fakeFetch(true);
    const manager = new PcBridgeManager({
      tokenPath: ctx.tokenPath,
      scriptPath: ctx.scriptPath,
      logPath: ctx.logPath,
      fetchImpl: impl,
    });
    // forwardAction always materializes the pairing token before proxying.
    await manager.forwardAction({ action: 'move' });
    const token = fs.readFileSync(ctx.tokenPath, 'utf8').trim();
    assert.ok(token.length >= 24, 'token should be long enough');
    assert.ok(!/[\s]/.test(token), 'token must be single-line');
    if (process.platform !== 'win32') {
      const mode = fs.statSync(ctx.tokenPath).mode & 0o777;
      assert.equal(mode, 0o600);
    }
  } finally {
    ctx.cleanup();
  }
});

test('ensureRunning reports an already-healthy external bridge without spawning', async () => {
  const ctx = tempContext();
  try {
    const { impl } = fakeFetch(true);
    let spawnCalls = 0;
    const spawnImpl = (() => {
      spawnCalls += 1;
      throw new Error('should not spawn');
    }) as unknown as typeof spawnFn;
    const manager = new PcBridgeManager({
      tokenPath: ctx.tokenPath,
      scriptPath: ctx.scriptPath,
      logPath: ctx.logPath,
      fetchImpl: impl,
      spawnImpl,
    });
    const status = await manager.ensureRunning();
    assert.equal(status.connected, true);
    assert.equal(status.managed, false);
    assert.equal(status.backend, 'linux-uinput');
    assert.equal(spawnCalls, 0);
  } finally {
    ctx.cleanup();
  }
});

test('forwardAction sends the pairing token header and relays failures', async () => {
  const ctx = tempContext();
  try {
    const { impl, calls } = fakeFetch(true, 403);
    const manager = new PcBridgeManager({
      tokenPath: ctx.tokenPath,
      scriptPath: ctx.scriptPath,
      logPath: ctx.logPath,
      fetchImpl: impl,
      env: { DHIYAMI_PC_BRIDGE_AUTOSTART: '0' },
    });
    const result = await manager.forwardAction({ action: 'move', nx: 0.5, ny: 0.5 });
    assert.equal(result.status, 403);
    assert.equal(result.body.needsToken, true);
    const actionCall = calls.find((c) => c.url.endsWith('/action'));
    assert.ok(actionCall, 'action request should hit the bridge');
    const headers = (actionCall.init?.headers ?? {}) as Record<string, string>;
    assert.ok(headers['X-Dhiyami-Token']?.length >= 16, 'pairing token must be attached');
    // Token file should now exist with the same value used on the wire.
    assert.equal(fs.readFileSync(ctx.tokenPath, 'utf8').trim(), headers['X-Dhiyami-Token']);
  } finally {
    ctx.cleanup();
  }
});
