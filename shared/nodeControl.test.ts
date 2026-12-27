import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getNodeControllerSpec,
  isProtectedOsProcess,
  parseProcessNodeId,
} from './nodeControl';
import type { ProcessNode } from './processGraph';
import type { SystemSnapshot } from './types';

function makeNode(overrides: Partial<ProcessNode>): ProcessNode {
  return {
    id: 'task:t1',
    title: 'Sample Task',
    subtitle: 'medium priority',
    layer: 'tasks',
    layerIndex: 3,
    shape: 'ticket',
    status: 'queued',
    statusLabel: 'Queued',
    category: 'task',
    activity: 'Test activity',
    needs: ['need'],
    pros: ['pro'],
    cons: ['con'],
    metrics: [{ label: 'Status', value: 'queued' }],
    parentIds: [],
    x: 0,
    y: 0,
    width: 200,
    height: 100,
    ...overrides,
  };
}

const mockSnapshot: SystemSnapshot = {
  capturedAt: '2026-12-19T05:00:00.000Z',
  monitorPaused: false,
  hostname: 'host',
  platform: 'linux',
  arch: 'x64',
  release: '6.6',
  uptimeSeconds: 100,
  nodeVersion: 'v22.0.0',
  serverPid: 5000,
  serverUptimeSeconds: 50,
  cpu: { cores: 4, model: 'CPU', usagePct: 12, load1m: 0.2, load5m: 0.2, load15m: 0.1 },
  memory: {
    totalBytes: 1000,
    usedBytes: 400,
    freeBytes: 600,
    usagePct: 40,
    processRssBytes: 100,
    processHeapUsedBytes: 50,
    processHeapTotalBytes: 80,
  },
  disk: null,
  network: { interfaceCount: 1, externalIpv4Count: 1, externalIpv6Count: 0, loopbackCount: 1, interfaceNames: ['lo'] },
  processes: [],
};

test('parseProcessNodeId parses all supported Dhiyami and system node prefixes', () => {
  assert.equal(parseProcessNodeId('core:dhiyami').kind, 'core');
  assert.equal(parseProcessNodeId('learn:auto-engine').kind, 'auto_learn');
  assert.deepEqual(parseProcessNodeId('agent:a1'), { kind: 'agent', rawId: 'agent:a1', targetId: 'a1' });
  assert.deepEqual(parseProcessNodeId('wf:w1'), { kind: 'workflow', rawId: 'wf:w1', targetId: 'w1' });
  assert.deepEqual(parseProcessNodeId('approval:ap1'), { kind: 'approval', rawId: 'approval:ap1', targetId: 'ap1' });
  assert.deepEqual(parseProcessNodeId('task:t1'), { kind: 'task', rawId: 'task:t1', targetId: 't1' });
  assert.deepEqual(parseProcessNodeId('log:l1'), { kind: 'log', rawId: 'log:l1', targetId: 'l1' });
  assert.deepEqual(parseProcessNodeId('sys:cpu'), { kind: 'system_subsystem', rawId: 'sys:cpu', targetId: 'cpu' });
  assert.deepEqual(parseProcessNodeId('sys:proc:9876'), {
    kind: 'os_process',
    rawId: 'sys:proc:9876',
    targetId: '9876',
    pid: 9876,
  });
  assert.equal(parseProcessNodeId('sys:proc:notanumber').pid, undefined);
});

test('isProtectedOsProcess protects PID 1, server PID, parent PID, and critical binaries', () => {
  assert.equal(isProtectedOsProcess(0, 'worker', 5000, 4000), true);
  assert.equal(isProtectedOsProcess(1, 'init', 5000, 4000), true);
  assert.equal(isProtectedOsProcess(5000, 'node', 5000, 4000), true);
  assert.equal(isProtectedOsProcess(4000, 'custom', 5000, 4000), true);
  assert.equal(isProtectedOsProcess(900, 'systemd-journald', 5000, 4000), true);
  assert.equal(isProtectedOsProcess(901, 'chrome-headless', 5000, 4000), true);
  assert.equal(isProtectedOsProcess(902, 'esbuild', 5000, 4000), true);
  assert.equal(isProtectedOsProcess(903, 'python-worker', 5000, 4000), false);
});

test('getNodeControllerSpec configures accurate buttons and safety confirmations', () => {
  // Task queued: Start enabled, Pause disabled
  const taskSpec = getNodeControllerSpec(makeNode({ id: 'task:1', status: 'queued' }), mockSnapshot);
  assert.equal(taskSpec.buttons.find((b) => b.action === 'start')?.disabled, false);
  assert.equal(taskSpec.buttons.find((b) => b.action === 'pause')?.disabled, true);

  // Approval gate: explicit Approve / Deny with confirmation
  const gateSpec = getNodeControllerSpec(makeNode({ id: 'approval:ap1', status: 'waiting' }), mockSnapshot);
  assert.equal(gateSpec.buttons.find((b) => b.action === 'start')?.label, 'Approve');
  assert.equal(gateSpec.buttons.find((b) => b.action === 'start')?.requiresConfirm, true);
  assert.equal(gateSpec.buttons.find((b) => b.action === 'stop')?.label, 'Deny');
  assert.equal(gateSpec.buttons.find((b) => b.action === 'stop')?.requiresConfirm, true);

  // System monitor reflects paused state truthfully
  const sysRunning = getNodeControllerSpec(makeNode({ id: 'sys:cpu', layer: 'system' }), mockSnapshot);
  assert.equal(sysRunning.buttons.find((b) => b.action === 'pause')?.disabled, false);
  const sysPaused = getNodeControllerSpec(
    makeNode({ id: 'sys:cpu', layer: 'system' }),
    { ...mockSnapshot, monitorPaused: true }
  );
  assert.equal(sysPaused.buttons.find((b) => b.action === 'start')?.disabled, false);
  assert.equal(sysPaused.buttons.find((b) => b.action === 'pause')?.disabled, true);

  // Protected OS process locks Stop/Pause/Resume while allowing Refresh
  const procProtected = getNodeControllerSpec(
    makeNode({ id: 'sys:proc:5000', title: 'node', layer: 'system' }),
    mockSnapshot
  );
  assert.ok(procProtected.protectedNotice);
  assert.equal(procProtected.buttons.find((b) => b.action === 'stop')?.disabled, true);
  assert.equal(procProtected.buttons.find((b) => b.action === 'restart')?.disabled, false);

  // Regular OS process enables Stop with confirmation prompt
  const procRegular = getNodeControllerSpec(
    makeNode({ id: 'sys:proc:7777', title: 'python-worker', layer: 'system' }),
    mockSnapshot
  );
  assert.equal(procRegular.protectedNotice, undefined);
  assert.equal(procRegular.buttons.find((b) => b.action === 'stop')?.disabled, false);
  assert.equal(procRegular.buttons.find((b) => b.action === 'stop')?.requiresConfirm, true);
});
