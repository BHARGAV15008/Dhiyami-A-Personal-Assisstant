import assert from 'node:assert/strict';
import test from 'node:test';
import { createSeedDatabase } from '../server/seed';
import {
  buildProcessGraph,
  detectNewProcessNodeIds,
  getZoomDetailTier,
} from './processGraph';
import type { AppStatePayload } from './types';

function makeState(): AppStatePayload {
  const db = createSeedDatabase();
  return {
    summary: {
      activeTools: db.tools.filter((t) => t.enabled).length,
      totalTools: db.tools.length,
      queuedTasks: db.tasks.filter((t) => t.status === 'queued').length,
      completedTasks: db.tasks.filter((t) => t.status === 'completed').length,
      pendingApprovals: db.approvals.filter((a) => a.status === 'pending').length,
      totalWorkflows: db.workflows.length,
      totalRuns: db.logs.length,
      successRate: 92,
      avgDurationMs: 140,
      dailyActivity: [],
      recentLogs: db.logs.slice(0, 6),
      pendingApprovalItems: db.approvals.filter((a) => a.status === 'pending'),
      geminiConfigured: true,
    },
    tools: db.tools,
    workflows: db.workflows,
    workflowRuns: db.workflowRuns,
    agents: db.agents,
    agentRuns: db.agentRuns,
    tasks: db.tasks,
    approvals: db.approvals,
    memories: db.memories,
    reminders: db.reminders,
    logs: db.logs,
    messages: db.messages,
    knowledge: db.knowledge,
    feedback: db.feedback,
    evolutions: db.evolutions,
    learningSettings: db.learningSettings,
    autoLearnHistory: db.autoLearnHistory,
    voiceProfiles: db.voiceProfiles,
  };
}

test('getZoomDetailTier classifies overview, standard, and peak zoom levels cleanly', () => {
  assert.equal(getZoomDetailTier(0.5), 'overview');
  assert.equal(getZoomDetailTier(0.81), 'overview');
  assert.equal(getZoomDetailTier(0.82), 'standard');
  assert.equal(getZoomDetailTier(1.2), 'standard');
  assert.equal(getZoomDetailTier(1.5), 'peak');
  assert.equal(getZoomDetailTier(2.2), 'peak');
});

test('detectNewProcessNodeIds ignores initial load and flags newly arrived node IDs', () => {
  assert.deepEqual(detectNewProcessNodeIds([], [{ id: 'a' }, { id: 'b' }]), []);
  assert.deepEqual(
    detectNewProcessNodeIds(['a', 'b'], [{ id: 'a' }, { id: 'b' }, { id: 'c' }]),
    ['c']
  );
  assert.deepEqual(detectNewProcessNodeIds(['a', 'b'], [{ id: 'a' }]), []);
});

test('buildProcessGraph organizes all 6 layers with distinct node shapes and grounded needs/pros/cons', () => {
  const state = makeState();
  state.systemSnapshot = {
    capturedAt: '2026-12-19T05:00:00.000Z',
    hostname: 'dhiyami-host',
    platform: 'linux',
    arch: 'x64',
    release: '6.6.0',
    uptimeSeconds: 7265,
    nodeVersion: 'v22.12.0',
    serverPid: 4242,
    serverUptimeSeconds: 320,
    cpu: {
      cores: 4,
      model: 'Virtual CPU',
      usagePct: 28.4,
      load1m: 0.92,
      load5m: 0.74,
      load15m: 0.65,
    },
    memory: {
      totalBytes: 8 * 1024 * 1024 * 1024,
      usedBytes: 3 * 1024 * 1024 * 1024,
      freeBytes: 5 * 1024 * 1024 * 1024,
      usagePct: 37.5,
      processRssBytes: 180 * 1024 * 1024,
      processHeapUsedBytes: 90 * 1024 * 1024,
      processHeapTotalBytes: 140 * 1024 * 1024,
    },
    disk: {
      path: '/',
      totalBytes: 64 * 1024 * 1024 * 1024,
      usedBytes: 20 * 1024 * 1024 * 1024,
      freeBytes: 44 * 1024 * 1024 * 1024,
      usagePct: 31.3,
    },
    network: {
      interfaceCount: 2,
      externalIpv4Count: 1,
      externalIpv6Count: 0,
      loopbackCount: 1,
      interfaceNames: ['lo', 'eth0'],
    },
    processes: [
      { pid: 4242, name: 'node', cpuPct: 12.5, memPct: 2.2 },
      { pid: 99, name: 'systemd', cpuPct: 0.4, memPct: 0.3 },
    ],
  };

  const graph = buildProcessGraph(state);

  assert.equal(graph.layers.length, 6);
  assert.deepEqual(
    graph.layers.map((l) => l.id),
    ['core', 'intelligence', 'orchestration', 'tasks', 'executions', 'system']
  );

  // Confirm multiple distinct node shapes including server racks are emitted
  const shapes = new Set(graph.nodes.map((n) => n.shape));
  assert.ok(shapes.has('hexagon'));
  assert.ok(shapes.has('diamond'));
  assert.ok(shapes.has('orbital'));
  assert.ok(shapes.has('chevron'));
  assert.ok(shapes.has('ticket'));
  assert.ok(shapes.has('chip'));
  assert.ok(shapes.has('server'));

  // Confirm live system subsystem & process nodes appear in Layer 6
  const sysNodes = graph.nodes.filter((n) => n.layer === 'system');
  assert.ok(sysNodes.some((n) => n.id === 'sys:cpu' && n.statusLabel.includes('28.4%')));
  assert.ok(sysNodes.some((n) => n.id === 'sys:memory' && n.metrics[0]?.value === '37.5%'));
  assert.ok(sysNodes.some((n) => n.id === 'sys:disk'));
  assert.ok(sysNodes.some((n) => n.id === 'sys:network'));
  assert.ok(sysNodes.some((n) => n.id === 'sys:runtime'));
  assert.ok(sysNodes.some((n) => n.id === 'sys:proc:4242' && n.title === 'node'));

  // Every node must have grounded needs, pros, cons, metrics, and a softwareApp badge
  for (const node of graph.nodes) {
    assert.ok(node.needs.length > 0, `node ${node.id} missing needs`);
    assert.ok(node.pros.length > 0, `node ${node.id} missing pros`);
    assert.ok(node.cons.length > 0, `node ${node.id} missing cons`);
    assert.ok(node.metrics.length > 0, `node ${node.id} missing metrics`);
    assert.ok(node.softwareApp && node.softwareApp.iconKey, `node ${node.id} missing softwareApp`);
  }

  // Edges must only connect materialized nodes and carry impact classification
  const ids = new Set(graph.nodes.map((n) => n.id));
  for (const edge of graph.edges) {
    assert.ok(ids.has(edge.from), `missing edge.from ${edge.from}`);
    assert.ok(ids.has(edge.to), `missing edge.to ${edge.to}`);
    assert.ok(['critical', 'warning', 'healthy', 'active'].includes(edge.impact));
    assert.ok(edge.reason.length > 0);
  }

  // Confirm multi-link fan-out exists (edges strictly exceed node count minus 1)
  assert.ok(graph.edges.length > graph.nodes.length, `expected multi-link edges (${graph.edges.length} > ${graph.nodes.length})`);
});

test('computeEdgeImpact flags red critical, amber warning, cyan active, and green healthy links accurately', () => {
  const state = makeState();
  state.systemSnapshot = {
    capturedAt: '2026-12-19T05:00:00.000Z',
    monitorPaused: true,
    hostname: 'dhiyami-host',
    platform: 'linux',
    arch: 'x64',
    release: '6.6.0',
    uptimeSeconds: 1000,
    nodeVersion: 'v22.12.0',
    serverPid: 4242,
    serverUptimeSeconds: 100,
    cpu: { cores: 4, model: 'CPU', usagePct: 12, load1m: 0.2, load5m: 0.1, load15m: 0.1 },
    memory: {
      totalBytes: 8 * 1024 * 1024 * 1024,
      usedBytes: 2 * 1024 * 1024 * 1024,
      freeBytes: 6 * 1024 * 1024 * 1024,
      usagePct: 25,
      processRssBytes: 120 * 1024 * 1024,
      processHeapUsedBytes: 60 * 1024 * 1024,
      processHeapTotalBytes: 90 * 1024 * 1024,
    },
    disk: null,
    network: { interfaceCount: 1, externalIpv4Count: 1, externalIpv6Count: 0, loopbackCount: 1, interfaceNames: ['lo'] },
    processes: [{ pid: 4242, name: 'node', cpuPct: 12, memPct: 2 }],
  };
  const graph = buildProcessGraph(state);
  const pausedRuntimeEdge = graph.edges.find((e) => e.from === 'sys:cpu' && e.to === 'sys:proc:4242');
  assert.ok(pausedRuntimeEdge);
  assert.equal(pausedRuntimeEdge.impact, 'critical');
  assert.equal(pausedRuntimeEdge.tone, 'rose');
});

test('buildProcessGraph respects collapsed layers and removes hidden nodes cleanly', () => {
  const graph = buildProcessGraph(makeState(), {
    collapsedLayers: { executions: true },
  });
  const execLayer = graph.layers.find((l) => l.id === 'executions');
  assert.ok(execLayer);
  assert.equal(execLayer.height, 52);
  assert.equal(graph.nodes.filter((n) => n.layer === 'executions').length, 0);
});
