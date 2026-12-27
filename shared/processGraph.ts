import type {
  AppStatePayload,
  ExecutionStatus,
  SafetyTier,
} from './types';
import { identifySoftwareApp, type SoftwareAppBadge } from './softwareIcons';

export type ProcessLayerId = 'core' | 'intelligence' | 'orchestration' | 'tasks' | 'executions' | 'system';

export type ProcessNodeShape =
  | 'hexagon'
  | 'diamond'
  | 'orbital'
  | 'chevron'
  | 'shield'
  | 'ticket'
  | 'chip'
  | 'server';

export type ProcessNodeStatus =
  | 'running'
  | 'healthy'
  | 'queued'
  | 'waiting'
  | 'error'
  | 'idle';

export type ZoomDetailTier = 'overview' | 'standard' | 'peak';

export interface ProcessNodeMetric {
  label: string;
  value: string;
}

export interface ProcessNode {
  id: string;
  title: string;
  subtitle: string;
  layer: ProcessLayerId;
  layerIndex: number;
  shape: ProcessNodeShape;
  status: ProcessNodeStatus;
  statusLabel: string;
  category: string;
  activity: string;
  timestamp?: string;
  durationMs?: number;
  safetyTier?: SafetyTier;
  progressPct?: number;
  needs: string[];
  pros: string[];
  cons: string[];
  metrics: ProcessNodeMetric[];
  parentIds: string[];
  softwareApp?: SoftwareAppBadge;
  isAutoSpawned?: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
}

export type EdgeImpact = 'critical' | 'warning' | 'healthy' | 'active';
export type EdgeKind = 'runtime' | 'data' | 'control' | 'security';

export interface ProcessEdge {
  id: string;
  from: string;
  to: string;
  active: boolean;
  impact: EdgeImpact;
  kind: EdgeKind;
  reason: string;
  tone: 'cyan' | 'emerald' | 'amber' | 'rose' | 'slate' | 'indigo';
}

export interface NodeConnectionsSummary {
  incoming: Array<{ edge: ProcessEdge; node: ProcessNode }>;
  outgoing: Array<{ edge: ProcessEdge; node: ProcessNode }>;
  counts: Record<EdgeImpact, number>;
}

export interface ProcessLayerBand {
  id: ProcessLayerId;
  index: number;
  title: string;
  subtitle: string;
  x: number;
  y: number;
  width: number;
  height: number;
  nodeCount: number;
  activeCount: number;
}

export interface ProcessGraph {
  nodes: ProcessNode[];
  edges: ProcessEdge[];
  layers: ProcessLayerBand[];
  width: number;
  height: number;
  totalActive: number;
}

export const PROCESS_LAYER_META: Array<{
  id: ProcessLayerId;
  index: number;
  title: string;
  subtitle: string;
}> = [
  { id: 'core', index: 0, title: 'Layer 1 · Core Engine', subtitle: 'Central router, voice & safety guardrails' },
  { id: 'intelligence', index: 1, title: 'Layer 2 · Agents & Learning', subtitle: 'Specialist agents, auto-learn & evolutions' },
  { id: 'orchestration', index: 2, title: 'Layer 3 · Workflows & Pipelines', subtitle: 'Multi-step definitions & recent runs' },
  { id: 'tasks', index: 3, title: 'Layer 4 · Tasks & Approval Gates', subtitle: 'Queued work items & human confirmation gates' },
  { id: 'executions', index: 4, title: 'Layer 5 · Tools & Live Executions', subtitle: 'Real-time tool calls, audits & system logs' },
  { id: 'system', index: 5, title: 'Layer 6 · System & OS', subtitle: 'Host CPU, RAM, disk, network, Node runtime & live OS processes' },
];

export function getZoomDetailTier(scale: number): ZoomDetailTier {
  if (scale >= 1.5) return 'peak';
  if (scale >= 0.82) return 'standard';
  return 'overview';
}

export function detectNewProcessNodeIds(
  previousIds: Iterable<string>,
  currentNodes: Array<{ id: string }>
): string[] {
  const prev = new Set(previousIds);
  if (prev.size === 0) return [];
  return currentNodes.map((n) => n.id).filter((id) => !prev.has(id));
}

function mapExecStatus(status: ExecutionStatus): { status: ProcessNodeStatus; label: string } {
  switch (status) {
    case 'ok':
      return { status: 'healthy', label: 'Succeeded' };
    case 'awaiting_approval':
      return { status: 'waiting', label: 'Needs approval' };
    case 'blocked':
    case 'error':
      return { status: 'error', label: status === 'blocked' ? 'Blocked' : 'Failed' };
    default:
      return { status: 'idle', label: 'Idle' };
  }
}

export function computeEdgeImpact(
  from: ProcessNode,
  to: ProcessNode,
  kind: EdgeKind
): { impact: EdgeImpact; tone: ProcessEdge['tone']; reason: string } {
  const fromDown = from.status === 'error';
  const toDown = to.status === 'error';
  const fromPaused = from.status === 'idle' && (from.statusLabel === 'Paused' || from.statusLabel === 'Disabled');
  const toPaused = to.status === 'idle' && (to.statusLabel === 'Paused' || to.statusLabel === 'Disabled');

  // Strongly affected (RED): either side failed/corrupted, or a critical runtime/system dependency stopped
  if (fromDown) {
    return {
      impact: 'critical',
      tone: 'rose',
      reason: `${from.title} fault directly impacts ${to.title}`,
    };
  }
  if (toDown) {
    return {
      impact: 'critical',
      tone: 'rose',
      reason: `${to.title} failed on ${kind} link from ${from.title}`,
    };
  }
  if (fromPaused && (from.id === 'sys:runtime' || from.id === 'sys:cpu' || from.id === 'sys:memory' || from.id === 'core:dhiyami')) {
    return {
      impact: 'critical',
      tone: 'rose',
      reason: `${from.title} paused — dependent ${to.title} affected`,
    };
  }

  // Warning (YELLOW/AMBER): waiting gate, elevated load, paused optional dependency, or security link
  if (from.status === 'waiting' || to.status === 'waiting') {
    return {
      impact: 'warning',
      tone: 'amber',
      reason:
        kind === 'security'
          ? `Safety gate review holding ${to.title}`
          : `Elevated load or pending gate between ${from.title} and ${to.title}`,
    };
  }
  if (fromPaused || toPaused || from.status === 'queued' || to.status === 'queued') {
    return {
      impact: 'warning',
      tone: 'amber',
      reason: `Queued or paused link — partial impact on ${to.title}`,
    };
  }

  // Active live data stream (CYAN)
  if (from.status === 'running' || to.status === 'running') {
    return {
      impact: 'active',
      tone: 'cyan',
      reason: `Active ${kind} stream flowing cleanly`,
    };
  }

  // Healthy / Safe (GREEN)
  return {
    impact: 'healthy',
    tone: 'emerald',
    reason: `Healthy ${kind} link — no negative impact`,
  };
}

export function computeNodeConnections(
  nodeId: string,
  nodes: ProcessNode[],
  edges: ProcessEdge[]
): NodeConnectionsSummary {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const incoming: Array<{ edge: ProcessEdge; node: ProcessNode }> = [];
  const outgoing: Array<{ edge: ProcessEdge; node: ProcessNode }> = [];
  const counts: Record<EdgeImpact, number> = {
    critical: 0,
    warning: 0,
    healthy: 0,
    active: 0,
  };

  for (const edge of edges) {
    if (edge.to === nodeId) {
      const src = byId.get(edge.from);
      if (src) {
        incoming.push({ edge, node: src });
        counts[edge.impact] += 1;
      }
    } else if (edge.from === nodeId) {
      const dst = byId.get(edge.to);
      if (dst) {
        outgoing.push({ edge, node: dst });
        counts[edge.impact] += 1;
      }
    }
  }

  const order: Record<EdgeImpact, number> = { critical: 0, warning: 1, active: 2, healthy: 3 };
  incoming.sort((a, b) => order[a.edge.impact] - order[b.edge.impact]);
  outgoing.sort((a, b) => order[a.edge.impact] - order[b.edge.impact]);

  return { incoming, outgoing, counts };
}

function edgeToneForStatus(status: ProcessNodeStatus, layer: ProcessLayerId): ProcessEdge['tone'] {
  if (status === 'error') return 'rose';
  if (status === 'waiting' || status === 'queued') return 'amber';
  if (status === 'running') return 'cyan';
  if (status === 'healthy') return layer === 'intelligence' ? 'indigo' : 'emerald';
  return 'slate';
}

/**
 * Node dimensions vary slightly by architectural shape so each layer
 * has distinct silhouette rhythm and crisp alignment.
 */
function nodeDimensions(shape: ProcessNodeShape): { width: number; height: number } {
  switch (shape) {
    case 'hexagon':
      return { width: 270, height: 118 };
    case 'diamond':
      return { width: 236, height: 114 };
    case 'orbital':
      return { width: 232, height: 114 };
    case 'chevron':
      return { width: 240, height: 110 };
    case 'shield':
      return { width: 228, height: 114 };
    case 'ticket':
      return { width: 226, height: 108 };
    case 'server':
      return { width: 232, height: 112 };
    case 'chip':
    default:
      return { width: 218, height: 106 };
  }
}

function formatBytesGb(bytes: number): string {
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function formatBytesMb(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

function formatUptime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${s % 60}s`;
}

function systemStatusForPct(pct: number): { status: ProcessNodeStatus; label: string } {
  if (pct >= 85) return { status: 'error', label: 'High load' };
  if (pct >= 70) return { status: 'waiting', label: 'Elevated' };
  return { status: 'running', label: 'Live' };
}

export interface BuildProcessGraphOptions {
  maxPerLayer?: number;
  collapsedLayers?: Partial<Record<ProcessLayerId, boolean>>;
  nowIso?: string;
}

/**
 * Builds a complete, deterministic layered process graph strictly from live
 * Dhiyami state data (zero fabricated telemetry).
 */
export function buildProcessGraph(
  state: AppStatePayload,
  options: BuildProcessGraphOptions = {}
): ProcessGraph {
  const maxPerLayer = options.maxPerLayer ?? 8;
  const collapsed = options.collapsedLayers ?? {};
  const rawNodes: Array<Omit<ProcessNode, 'x' | 'y' | 'width' | 'height'>> = [];

  const pendingApprovals = state.approvals.filter((a) => a.status === 'pending');
  const activeTools = state.tools.filter((t) => t.enabled);
  const autoLearnRunning = Boolean(state.autoLearnStatus?.isRunning);
  const appliedEvolutions = (state.evolutions ?? []).filter((e) => e.status === 'applied');
  const pendingEvolutions = (state.evolutions ?? []).filter((e) => e.status === 'pending');

  // --- Layer 0: Core Engine ---
  const coreCons: string[] = [];
  if (!state.summary.geminiConfigured) {
    coreCons.push('GEMINI_API_KEY is not configured — AI chat and synthesis are paused.');
  } else {
    coreCons.push('Heavy reasoning models have tighter free-tier rate limits than Flash-Lite.');
  }
  if (pendingApprovals.length > 0) {
    coreCons.push(`${pendingApprovals.length} action(s) currently paused waiting for human sign-off.`);
  }
  if (state.summary.successRate < 90) {
    coreCons.push(`Run reliability is ${state.summary.successRate}% — review failed execution nodes in Layer 5.`);
  }

  rawNodes.push({
    id: 'core:dhiyami',
    title: 'Dhiyami Core',
    subtitle: 'Orchestrator & Router',
    layer: 'core',
    layerIndex: 0,
    shape: 'hexagon',
    status: autoLearnRunning ? 'running' : pendingApprovals.length > 0 ? 'waiting' : 'healthy',
    statusLabel: autoLearnRunning ? 'Active cycle' : pendingApprovals.length > 0 ? 'Awaiting gate' : 'Operational',
    category: 'core_engine',
    activity: `${activeTools.length}/${state.tools.length} tools armed · ${state.summary.totalRuns} logged executions · avg ${state.summary.avgDurationMs}ms`,
    timestamp: state.logs[0]?.timestamp,
    durationMs: state.summary.avgDurationMs,
    needs: [
      state.summary.geminiConfigured ? 'Gemini API connected (fast-path + reasoning)' : 'Requires GEMINI_API_KEY in server secrets',
      `${activeTools.length} enabled tool definitions & safety tier rules`,
      'Atomic JSON state store for persistence across restarts',
    ],
    pros: [
      'Routes simple casual chat through Flash-Lite streaming (~0.5s first token).',
      'Enforces approval gates outside model prose before side-effect tools run.',
      `Coordinates ${state.agents.length} agents, ${state.workflows.length} workflows, and ${state.voiceProfiles.length} voice profiles.`,
    ],
    cons: coreCons,
    metrics: [
      { label: 'Reliability', value: `${state.summary.successRate}%` },
      { label: 'Avg latency', value: `${state.summary.avgDurationMs}ms` },
      { label: 'Tools armed', value: `${activeTools.length}/${state.tools.length}` },
    ],
    parentIds: [],
  });

  // --- Layer 1: Intelligence (AI Agents + Self-Learning / Auto-Learn) ---
  const recentAgentRunById = new Map<string, (typeof state.agentRuns)[number]>();
  for (const run of state.agentRuns) {
    if (!recentAgentRunById.has(run.agentId)) {
      recentAgentRunById.set(run.agentId, run);
    }
  }

  rawNodes.push({
    id: 'learn:auto-engine',
    title: 'Auto-Learn Engine',
    subtitle: state.learningSettings.autoLearnWhenIdle ? 'Idle scheduler active' : 'Manual study mode',
    layer: 'intelligence',
    layerIndex: 1,
    shape: 'orbital',
    status: autoLearnRunning
      ? 'running'
      : pendingEvolutions.length > 0
      ? 'waiting'
      : state.learningSettings.autoLearnWhenIdle
      ? 'healthy'
      : 'idle',
    statusLabel: autoLearnRunning
      ? 'Studying now'
      : pendingEvolutions.length > 0
      ? `${pendingEvolutions.length} draft upgrade`
      : state.learningSettings.autoLearnWhenIdle
      ? 'Ready (idle)'
      : 'Paused',
    category: 'self_learning',
    activity: state.autoLearnStatus?.nextPlannedTopic
      ? `Next topic: ${state.autoLearnStatus.nextPlannedTopic}`
      : `${state.knowledge.length} knowledge entries · ${appliedEvolutions.length} applied upgrades`,
    timestamp: state.autoLearnHistory[0]?.completedAt,
    durationMs: state.autoLearnHistory[0]?.durationMs,
    progressPct: state.autoLearnStatus
      ? Math.round((state.autoLearnStatus.cyclesToday / Math.max(1, state.autoLearnStatus.maxDailyCycles)) * 100)
      : undefined,
    needs: [
      `Daily cap: ${state.autoLearnStatus?.cyclesToday ?? 0}/${state.learningSettings.maxDailyCycles} cycles used`,
      `Idle trigger: ${state.learningSettings.idleMinutes} min idle · ${state.learningSettings.intervalMinutes} min cooldown`,
      'Human approval before applying self-evolution prompt upgrades',
    ],
    pros: [
      `Injects up to ${state.learningSettings.maxInjectedEntries} relevant lessons directly into task context.`,
      'Alternates between web research, AI synthesis, and queued user topics.',
      `Keeps versioned evolution history (${appliedEvolutions.length} applied, reversible).`,
    ],
    cons: [
      'Self-study cycles consume API quota and time out after 45s if upstream stalls.',
      state.learningSettings.autoLearnWhenIdle
        ? 'Requires operator review so proposed directives do not drift behavior.'
        : 'Currently paused — knowledge only grows on manual study or user feedback.',
    ],
    metrics: [
      { label: 'Knowledge', value: String(state.knowledge.length) },
      { label: 'Cycles today', value: `${state.autoLearnStatus?.cyclesToday ?? 0}/${state.learningSettings.maxDailyCycles}` },
      { label: 'Upgrades', value: String(appliedEvolutions.length) },
    ],
    parentIds: ['core:dhiyami'],
  });

  for (const agent of state.agents.slice(0, Math.max(1, maxPerLayer - 1))) {
    const latestRun = recentAgentRunById.get(agent.id);
    const runStatus: ProcessNodeStatus = !agent.enabled
      ? 'idle'
      : latestRun?.status === 'failed'
      ? 'error'
      : latestRun?.status === 'awaiting_approval'
      ? 'waiting'
      : latestRun
      ? 'healthy'
      : 'idle';

    rawNodes.push({
      id: `agent:${agent.id}`,
      title: agent.name,
      subtitle: agent.role,
      layer: 'intelligence',
      layerIndex: 1,
      shape: 'diamond',
      status: runStatus,
      statusLabel: !agent.enabled
        ? 'Disabled'
        : latestRun?.status === 'failed'
        ? 'Last run failed'
        : latestRun?.status === 'awaiting_approval'
        ? 'Awaiting gate'
        : latestRun
        ? 'Ready'
        : 'Standby',
      category: agent.specialistMode,
      activity: latestRun
        ? `Last: ${latestRun.taskPrompt.slice(0, 72)} (${latestRun.durationMs}ms)`
        : agent.description,
      timestamp: latestRun?.completedAt ?? agent.lastRunAt,
      durationMs: latestRun?.durationMs,
      needs: [
        `Thinking tier: ${agent.thinkingLevel}`,
        `Allowed tools: ${agent.allowedTools.length > 0 ? agent.allowedTools.slice(0, 4).join(', ') : 'none'}`,
        agent.enabled ? 'Active Gemini API credentials' : 'Enable agent toggle to schedule runs',
      ],
      pros: [
        `Specialized for ${agent.specialistMode.replace('_', '/')} prompts with isolated instructions.`,
        `Supports parallel batch execution (${agent.runCount} recorded runs).`,
        'Bounded tool allowlist limits blast radius.',
      ],
      cons: [
        agent.thinkingLevel === 'high' || agent.thinkingLevel === 'medium'
          ? `Higher thinking tier (${agent.thinkingLevel}) increases response latency and quota draw.`
          : 'Minimal/low thinking favors speed over deep multi-step verification.',
        ...(latestRun?.error ? [`Recent error: ${latestRun.error.slice(0, 120)}`] : []),
      ],
      metrics: [
        { label: 'Runs', value: String(agent.runCount) },
        { label: 'Tools', value: String(agent.allowedTools.length) },
        { label: 'Thinking', value: agent.thinkingLevel },
      ],
      parentIds: ['core:dhiyami'],
    });
  }

  // --- Layer 2: Orchestration (Workflows & Recent Workflow Runs) ---
  const workflowRunById = new Map<string, (typeof state.workflowRuns)[number]>();
  for (const run of state.workflowRuns) {
    if (!workflowRunById.has(run.workflowId)) {
      workflowRunById.set(run.workflowId, run);
    }
  }

  const wfParents = rawNodes.filter((n) => n.layerIndex === 1).map((n) => n.id);
  for (const wf of state.workflows.slice(0, maxPerLayer)) {
    const latestRun = workflowRunById.get(wf.id);
    const hasConfirmStep = wf.steps.some((step) => {
      const toolDef = state.tools.find((t) => t.name === step.toolName);
      return toolDef?.safetyTier === 'confirm';
    });
    const wfStatus: ProcessNodeStatus =
      latestRun?.status === 'failed'
        ? 'error'
        : latestRun?.status === 'awaiting_approval'
        ? 'waiting'
        : latestRun?.status === 'completed'
        ? 'healthy'
        : 'idle';

    rawNodes.push({
      id: `wf:${wf.id}`,
      title: wf.name,
      subtitle: `${wf.steps.length} steps · v${wf.version}`,
      layer: 'orchestration',
      layerIndex: 2,
      shape: 'chevron',
      status: wfStatus,
      statusLabel:
        wfStatus === 'error'
          ? 'Last run failed'
          : wfStatus === 'waiting'
          ? 'Paused at gate'
          : wfStatus === 'healthy'
          ? 'Verified'
          : 'Ready',
      category: wf.source,
      activity: latestRun
        ? `${latestRun.stepResults.length} steps ran in ${latestRun.totalDurationMs}ms`
        : wf.description,
      timestamp: latestRun?.startedAt ?? wf.lastRunAt,
      durationMs: latestRun?.totalDurationMs,
      safetyTier: hasConfirmStep ? 'confirm' : 'auto',
      needs: [
        `Required inputs: ${wf.inputVariables.map((v) => v.name).join(', ') || 'none'}`,
        `Step tools: ${wf.steps.map((s) => s.toolName).join(' → ')}`,
        hasConfirmStep ? 'Human approval required at confirmation-tier step' : 'Runs autonomously with auto-tier tools',
      ],
      pros: [
        'Deterministic step chaining with template interpolation and TOML export.',
        'Every step logs individual status and duration for easy debugging.',
        `Reusable pipeline (${wf.runCount} total executions).`,
      ],
      cons: [
        hasConfirmStep
          ? 'Execution pauses midway until an operator approves the gated step.'
          : 'Sequential steps wait on each previous tool output before continuing.',
        ...(latestRun?.status === 'failed' ? ['Most recent run failed — inspect tool logs in Layer 5.'] : []),
      ],
      metrics: [
        { label: 'Steps', value: String(wf.steps.length) },
        { label: 'Runs', value: String(wf.runCount) },
        { label: 'Tier', value: hasConfirmStep ? 'Confirm' : 'Auto' },
      ],
      parentIds: wfParents.length > 0 ? [wfParents[rawNodes.length % wfParents.length]] : ['core:dhiyami'],
    });
  }

  // --- Layer 3: Tasks & Approval Gates ---
  const wfNodeIds = rawNodes.filter((n) => n.layerIndex === 2).map((n) => n.id);
  const taskParentFallback = wfNodeIds[0] ?? 'core:dhiyami';

  for (const approval of pendingApprovals.slice(0, 3)) {
    rawNodes.push({
      id: `approval:${approval.id}`,
      title: approval.toolName,
      subtitle: 'Approval gate',
      layer: 'tasks',
      layerIndex: 3,
      shape: 'shield',
      status: 'waiting',
      statusLabel: 'Pending sign-off',
      category: 'approval_gate',
      activity: approval.description,
      timestamp: approval.createdAt,
      safetyTier: approval.tier,
      needs: [
        `Triggered by: ${approval.requestedBy}`,
        'Explicit operator Approve or Deny decision in Tasks & Approvals',
        'Payload review prior to side-effect execution',
      ],
      pros: [
        'Prevents unauthorized outbound or destructive actions from executing silently.',
        'Captures complete JSON payload snapshot for auditability.',
      ],
      cons: [
        'Blocks the dependent task or workflow until manually reviewed.',
        'Delayed decisions can make time-sensitive payloads stale.',
      ],
      metrics: [
        { label: 'Tier', value: approval.tier },
        { label: 'Source', value: approval.requestedBy },
        { label: 'State', value: 'Paused' },
      ],
      parentIds: [taskParentFallback],
    });
  }

  const remainingTaskSlots = Math.max(2, maxPerLayer - Math.min(3, pendingApprovals.length));
  for (const task of state.tasks.slice(0, remainingTaskSlots)) {
    const matchedWf = task.assignedTool
      ? rawNodes.find(
          (n) =>
            n.layerIndex === 2 &&
            state.workflows.find((w) => `wf:${w.id}` === n.id)?.steps.some((s) => s.toolName === task.assignedTool)
        )
      : undefined;

    const status: ProcessNodeStatus =
      task.status === 'completed'
        ? 'healthy'
        : task.status === 'in_progress'
        ? 'running'
        : task.status === 'failed'
        ? 'error'
        : 'queued';

    rawNodes.push({
      id: `task:${task.id}`,
      title: task.title,
      subtitle: `${task.priority} priority${task.assignedTool ? ` · ${task.assignedTool}` : ''}`,
      layer: 'tasks',
      layerIndex: 3,
      shape: 'ticket',
      status,
      statusLabel:
        status === 'healthy'
          ? 'Completed'
          : status === 'running'
          ? 'Running'
          : status === 'error'
          ? 'Failed'
          : 'Queued',
      category: 'task',
      activity: task.lastResult || task.description,
      timestamp: task.updatedAt,
      progressPct: status === 'healthy' ? 100 : status === 'running' ? 60 : status === 'queued' ? 15 : 10,
      needs: [
        task.assignedTool ? `Bound tool: ${task.assignedTool}` : 'No specific tool bound — manual or assistant execution',
        task.scheduleLabel ? `Schedule: ${task.scheduleLabel}` : 'Triggered on demand',
        `Priority band: ${task.priority}`,
      ],
      pros: [
        'Tracked persistently with clear lifecycle status and last result.',
        task.assignedTool ? 'Directly wired to an executable Dhiyami tool.' : 'Flexible scope for ad-hoc operator work.',
      ],
      cons: [
        status === 'queued'
          ? 'Still sitting in queue waiting to start execution.'
          : status === 'error'
          ? 'Task failed and requires retry or input adjustment.'
          : 'Task completion updates state locally without external SLA escalation.',
      ],
      metrics: [
        { label: 'Priority', value: task.priority },
        { label: 'Status', value: task.status.replace('_', ' ') },
        { label: 'Tool', value: task.assignedTool ?? 'Any' },
      ],
      parentIds: [matchedWf?.id ?? taskParentFallback],
    });
  }

  // --- Layer 4: Live Tools & System Executions ---
  const layer3Ids = rawNodes.filter((n) => n.layerIndex === 3).map((n) => n.id);
  const execLogs = state.logs.slice(0, maxPerLayer);
  for (let i = 0; i < execLogs.length; i++) {
    const log = execLogs[i];
    const mapped = mapExecStatus(log.status);
    const toolDef = state.tools.find((t) => t.name === log.toolName);
    const matchedTaskNode = rawNodes.find(
      (n) =>
        n.layerIndex === 3 &&
        n.id.startsWith('task:') &&
        state.tasks.find((t) => `task:${t.id}` === n.id)?.assignedTool === log.toolName
    );
    const matchedWfNode = rawNodes.find(
      (n) =>
        n.layerIndex === 2 &&
        state.workflows.find((w) => `wf:${w.id}` === n.id)?.steps.some((s) => s.toolName === log.toolName)
    );
    const parentId =
      matchedTaskNode?.id ?? matchedWfNode?.id ?? layer3Ids[i % Math.max(1, layer3Ids.length)] ?? 'core:dhiyami';

    rawNodes.push({
      id: `log:${log.id}`,
      title: log.toolName,
      subtitle: `${log.source.replace('_', ' ')} · ${log.durationMs}ms`,
      layer: 'executions',
      layerIndex: 4,
      shape: 'chip',
      status: mapped.status,
      statusLabel: mapped.label,
      category: toolDef?.category ?? log.source,
      activity: log.summary,
      timestamp: log.timestamp,
      durationMs: log.durationMs,
      safetyTier: toolDef?.safetyTier,
      needs: [
        `Source trigger: ${log.source.replace('_', ' ')}`,
        `Safety tier: ${toolDef?.safetyTier ?? 'auto'}`,
        `Inputs: ${Object.keys(log.args || {}).join(', ') || 'none'}`,
      ],
      pros: [
        log.durationMs < 50
          ? `Deterministic ultra-fast execution (${log.durationMs}ms).`
          : `Completed real execution in ${log.durationMs}ms with structured log trace.`,
        'Immutable audit record persisted in Operations Log.',
        toolDef?.kind === 'builtin' ? 'Zero external network failure risk for built-in execution.' : 'Extensible custom integration endpoint.',
      ],
      cons: [
        ...(log.error ? [`Failure reason: ${log.error}`] : []),
        ...(log.durationMs > 5000 ? [`Elevated runtime (${log.durationMs}ms) — consider caching or shorter timeout.`] : []),
        ...(log.status === 'awaiting_approval' ? ['Paused awaiting manual confirmation before running side effects.'] : []),
        ...(!log.error && log.durationMs <= 5000 && log.status !== 'awaiting_approval'
          ? ['Point-in-time snapshot; re-run tool to verify fresh state.']
          : []),
      ],
      metrics: [
        { label: 'Duration', value: `${log.durationMs}ms` },
        { label: 'Source', value: log.source.replace('_', ' ') },
        { label: 'Outcome', value: mapped.label },
      ],
      parentIds: [parentId],
    });
  }

  // --- Layer 5: Real Host System & OS Subsystems + Live Processes ---
  const sys = state.systemSnapshot;
  if (sys) {
    const monPaused = Boolean(sys.monitorPaused);
    const cpuState = monPaused
      ? { status: 'idle' as ProcessNodeStatus, label: 'Monitor paused' }
      : systemStatusForPct(sys.cpu.usagePct);
    const cpuModelLabel =
      sys.cpu.model && sys.cpu.model.toLowerCase() !== 'unknown'
        ? sys.cpu.model
        : `${sys.cpu.cores}-core ${sys.platform}/${sys.arch} CPU`;
    rawNodes.push({
      id: 'sys:cpu',
      title: 'CPU & Load',
      subtitle: `${sys.cpu.cores} cores · load ${sys.cpu.load1m}`,
      layer: 'system',
      layerIndex: 5,
      shape: 'server',
      status: cpuState.status,
      statusLabel: monPaused ? 'Paused' : `${sys.cpu.usagePct}% ${cpuState.label.toLowerCase()}`,
      category: 'system_cpu',
      activity: `${monPaused ? '[Monitor paused] ' : ''}${cpuModelLabel} · 1m/5m/15m load avg: ${sys.cpu.load1m} / ${sys.cpu.load5m} / ${sys.cpu.load15m}`,
      timestamp: sys.capturedAt,
      progressPct: Math.max(4, Math.min(100, Math.round(sys.cpu.usagePct))),
      needs: [
        `${sys.cpu.cores} logical CPU core(s) available to OS scheduler`,
        `Target load average below ${sys.cpu.cores.toFixed(1)} for responsive latency`,
        'Balanced event loop scheduling for streaming chat & background jobs',
      ],
      pros: [
        `Real hardware delta sampling via Node os.cpus() (${sys.cpu.usagePct}%).`,
        `${sys.cpu.cores} cores allow concurrent worker, API, and OS tasks.`,
      ],
      cons: [
        sys.cpu.usagePct >= 75
          ? 'Elevated CPU utilization can slow response streaming and 3D polling.'
          : 'Single-threaded Node event loop can still block on heavy synchronous code.',
        sys.cpu.load1m > sys.cpu.cores
          ? `1m load (${sys.cpu.load1m}) exceeds core count (${sys.cpu.cores}).`
          : 'First sample right after server start approximates CPU from load average.',
      ],
      metrics: [
        { label: 'Usage', value: `${sys.cpu.usagePct}%` },
        { label: 'Cores', value: String(sys.cpu.cores) },
        { label: 'Load 1m', value: String(sys.cpu.load1m) },
      ],
      parentIds: ['core:dhiyami'],
    });

    const memState = monPaused
      ? { status: 'idle' as ProcessNodeStatus, label: 'Paused' }
      : systemStatusForPct(sys.memory.usagePct);
    rawNodes.push({
      id: 'sys:memory',
      title: 'Memory & Heap',
      subtitle: `${formatBytesGb(sys.memory.usedBytes)} / ${formatBytesGb(sys.memory.totalBytes)}`,
      layer: 'system',
      layerIndex: 5,
      shape: 'server',
      status: memState.status,
      statusLabel: monPaused ? 'Paused' : `${sys.memory.usagePct}% used`,
      category: 'system_memory',
      activity: `${monPaused ? '[Monitor paused] ' : ''}Host free: ${formatBytesGb(sys.memory.freeBytes)} · Node RSS: ${formatBytesMb(sys.memory.processRssBytes)} · Heap: ${formatBytesMb(sys.memory.processHeapUsedBytes)}/${formatBytesMb(sys.memory.processHeapTotalBytes)}`,
      timestamp: sys.capturedAt,
      progressPct: Math.max(4, Math.min(100, Math.round(sys.memory.usagePct))),
      needs: [
        `Minimum free RAM headroom for OS cache and child processes`,
        `Node heap ceiling managed cleanly (currently ${formatBytesMb(sys.memory.processHeapUsedBytes)})`,
        'Bounded in-memory log & cache retention',
      ],
      pros: [
        'Tracks both host OS memory and Dhiyami Node.js RSS/heap footprint live.',
        `${formatBytesGb(sys.memory.freeBytes)} free RAM currently available on host.`,
      ],
      cons: [
        sys.memory.usagePct >= 75
          ? 'High memory pressure risks swap thrashing or OOM kills.'
          : 'Node RSS stays above heapUsed due to V8 buffers and native addons.',
        'Large uploaded audio buffers briefly raise memory during voice cloning.',
      ],
      metrics: [
        { label: 'Host RAM', value: `${sys.memory.usagePct}%` },
        { label: 'Node RSS', value: formatBytesMb(sys.memory.processRssBytes) },
        { label: 'Heap', value: formatBytesMb(sys.memory.processHeapUsedBytes) },
      ],
      parentIds: ['core:dhiyami'],
    });

    if (sys.disk) {
      const diskState = monPaused
        ? { status: 'idle' as ProcessNodeStatus, label: 'Paused' }
        : systemStatusForPct(sys.disk.usagePct);
      rawNodes.push({
        id: 'sys:disk',
        title: 'Disk Storage',
        subtitle: `${formatBytesGb(sys.disk.usedBytes)} / ${formatBytesGb(sys.disk.totalBytes)}`,
        layer: 'system',
        layerIndex: 5,
        shape: 'server',
        status: diskState.status,
        statusLabel: monPaused ? 'Paused' : `${sys.disk.usagePct}% used`,
        category: 'system_disk',
        activity: `${monPaused ? '[Monitor paused] ' : ''}Mount "${sys.disk.path}" · ${formatBytesGb(sys.disk.freeBytes)} available for state, logs & assets`,
        timestamp: sys.capturedAt,
        progressPct: Math.max(4, Math.min(100, Math.round(sys.disk.usagePct))),
        needs: [
          `Read/write access on "${sys.disk.path}" for atomic JSON state saves`,
          'Sufficient free space for temp build artifacts and audio uploads',
        ],
        pros: [
          `${formatBytesGb(sys.disk.freeBytes)} free storage verified live via fs.statfsSync().`,
          'Atomic write-and-rename persistence prevents state corruption.',
        ],
        cons: [
          sys.disk.usagePct >= 80
            ? 'Low free disk space can break writes, installs, or temp voice files.'
            : 'Single-volume metric covers root mount only, not separate external mounts.',
        ],
        metrics: [
          { label: 'Used', value: `${sys.disk.usagePct}%` },
          { label: 'Free', value: formatBytesGb(sys.disk.freeBytes) },
          { label: 'Mount', value: sys.disk.path },
        ],
        parentIds: ['core:dhiyami'],
      });
    }

    rawNodes.push({
      id: 'sys:network',
      title: 'Network & Interfaces',
      subtitle: `${sys.network.interfaceCount} interfaces · ${sys.network.externalIpv4Count} IPv4`,
      layer: 'system',
      layerIndex: 5,
      shape: 'server',
      status: monPaused ? 'idle' : sys.network.interfaceCount > 0 ? 'healthy' : 'error',
      statusLabel: monPaused ? 'Paused' : sys.network.interfaceCount > 0 ? 'Connected' : 'No link',
      category: 'system_network',
      activity: `${monPaused ? '[Monitor paused] ' : ''}Active interfaces: ${sys.network.interfaceNames.join(', ') || 'none'} · IPv4: ${sys.network.externalIpv4Count} · IPv6: ${sys.network.externalIpv6Count} · Loopback: ${sys.network.loopbackCount}`,
      timestamp: sys.capturedAt,
      needs: [
        'Loopback binding on port 3000 for local web UI & SSE chat streaming',
        'Outbound HTTPS reachability for Gemini API, web search & voice fetches',
      ],
      pros: [
        'Privacy-safe summary exposes interface counts/names without leaking private IPs or MACs.',
        `Monitors ${sys.network.interfaceCount} host network interface(s) live.`,
      ],
      cons: [
        'Does not run active packet inspection or external latency pings.',
        'Outbound firewall/DNS blocks surface only when an API call runs.',
      ],
      metrics: [
        { label: 'Interfaces', value: String(sys.network.interfaceCount) },
        { label: 'IPv4', value: String(sys.network.externalIpv4Count) },
        { label: 'IPv6', value: String(sys.network.externalIpv6Count) },
      ],
      parentIds: ['core:dhiyami'],
    });

    rawNodes.push({
      id: 'sys:runtime',
      title: 'Node & OS Runtime',
      subtitle: `${sys.platform}/${sys.arch} · Node ${sys.nodeVersion}`,
      layer: 'system',
      layerIndex: 5,
      shape: 'server',
      status: monPaused ? 'idle' : 'healthy',
      statusLabel: monPaused ? 'Paused' : `Up ${formatUptime(sys.serverUptimeSeconds)}`,
      category: 'system_runtime',
      activity: `${monPaused ? '[Monitor paused] ' : ''}Host "${sys.hostname}" running ${sys.platform} ${sys.release} (${sys.arch}) · OS up ${formatUptime(sys.uptimeSeconds)} · Server PID ${sys.serverPid}`,
      timestamp: sys.capturedAt,
      needs: [
        `Node.js ${sys.nodeVersion} runtime executing Express + Vite server`,
        'Clean environment variables loaded via server process only',
      ],
      pros: [
        `Live PID ${sys.serverPid} uptime tracked independently from OS uptime.`,
        'Zero browser exposure of secrets, tokens, or process CLI arguments.',
      ],
      cons: [
        'Full server restarts reset in-memory telemetry cache and SSE streams.',
        'Single-node process; horizontal scaling requires external state store.',
      ],
      metrics: [
        { label: 'PID', value: String(sys.serverPid) },
        { label: 'Node', value: sys.nodeVersion },
        { label: 'OS Up', value: formatUptime(sys.uptimeSeconds) },
      ],
      parentIds: ['core:dhiyami'],
    });

    // Top live OS processes from safe `ps -eo pid,pcpu,pmem,comm`
    const procSlots = Math.max(2, Math.min(4, maxPerLayer - 4));
    for (const proc of sys.processes.slice(0, procSlots)) {
      const pState = systemStatusForPct(Math.max(proc.cpuPct, proc.memPct));
      rawNodes.push({
        id: `sys:proc:${proc.pid}`,
        title: proc.name,
        subtitle: `OS Process · PID ${proc.pid}`,
        layer: 'system',
        layerIndex: 5,
        shape: 'chip',
        status: proc.cpuPct >= 80 ? 'error' : proc.cpuPct >= 35 ? 'waiting' : pState.status === 'running' ? 'healthy' : pState.status,
        statusLabel: `${proc.cpuPct}% CPU`,
        category: 'os_process',
        activity: `Live OS process "${proc.name}" (PID ${proc.pid}) using ${proc.cpuPct}% CPU and ${proc.memPct}% host RAM.`,
        timestamp: sys.capturedAt,
        progressPct: Math.max(4, Math.min(100, Math.round(proc.cpuPct))),
        needs: [
          `Host CPU slices scheduled under PID ${proc.pid}`,
          `Resident memory share currently ${proc.memPct}% of total RAM`,
        ],
        pros: [
          'Real OS process listing read directly with fixed read-only ps arguments.',
          'Command-line arguments omitted so credentials can never leak into the UI.',
        ],
        cons: [
          'Short-lived child processes may appear and exit between 4–8s polls.',
          proc.cpuPct >= 50
            ? `High CPU draw (${proc.cpuPct}%) — investigate workload inside this process.`
            : 'Read-only visibility — process termination is intentionally disabled.',
        ],
        metrics: [
          { label: 'PID', value: String(proc.pid) },
          { label: 'CPU', value: `${proc.cpuPct}%` },
          { label: 'RAM', value: `${proc.memPct}%` },
        ],
        parentIds: ['sys:runtime'],
      });
    }
  }

  // --- Compute Clean Layered Geometry ---
  const hGap = 24;
  const bandPaddingX = 32;
  const bandHeaderH = 38;
  const bandPaddingBottom = 18;
  const layerGapY = 38;
  const canvasPaddingX = 32;
  const canvasPaddingY = 26;

  // Determine max row width so every layer centers around the exact same horizontal midline
  let maxRowWidth = 1040;
  const nodesByLayer = new Map<ProcessLayerId, typeof rawNodes>();
  for (const meta of PROCESS_LAYER_META) {
    const group = rawNodes.filter((n) => n.layer === meta.id);
    nodesByLayer.set(meta.id, group);
    if (!collapsed[meta.id] && group.length > 0) {
      const rowW =
        group.reduce((sum, n) => sum + nodeDimensions(n.shape).width, 0) +
        Math.max(0, group.length - 1) * hGap +
        bandPaddingX * 2;
      if (rowW > maxRowWidth) maxRowWidth = rowW;
    }
  }

  const totalWidth = maxRowWidth + canvasPaddingX * 2;
  const centerX = totalWidth / 2;
  const nodes: ProcessNode[] = [];
  const layers: ProcessLayerBand[] = [];
  let cursorY = canvasPaddingY;

  for (const meta of PROCESS_LAYER_META) {
    const group = nodesByLayer.get(meta.id) ?? [];
    const isCollapsed = Boolean(collapsed[meta.id]);
    const activeCount = group.filter((n) => n.status === 'running' || n.status === 'waiting').length;

    if (isCollapsed || group.length === 0) {
      layers.push({
        id: meta.id,
        index: meta.index,
        title: meta.title,
        subtitle: meta.subtitle,
        x: canvasPaddingX,
        y: cursorY,
        width: maxRowWidth,
        height: 52,
        nodeCount: group.length,
        activeCount,
      });
      cursorY += 52 + layerGapY * 0.55;
      continue;
    }

    const maxNodeH = Math.max(...group.map((n) => nodeDimensions(n.shape).height));
    const bandHeight = bandHeaderH + maxNodeH + bandPaddingBottom;
    layers.push({
      id: meta.id,
      index: meta.index,
      title: meta.title,
      subtitle: meta.subtitle,
      x: canvasPaddingX,
      y: cursorY,
      width: maxRowWidth,
      height: bandHeight,
      nodeCount: group.length,
      activeCount,
    });

    const rowInnerWidth =
      group.reduce((sum, n) => sum + nodeDimensions(n.shape).width, 0) +
      Math.max(0, group.length - 1) * hGap;
    let x = centerX - rowInnerWidth / 2;
    const nodeCenterOffsetY = cursorY + bandHeaderH;

    for (const item of group) {
      const dims = nodeDimensions(item.shape);
      nodes.push({
        ...item,
        softwareApp: identifySoftwareApp({
          id: item.id,
          title: item.title,
          layer: item.layer,
          shape: item.shape,
          category: item.category,
        }),
        x,
        y: nodeCenterOffsetY + (maxNodeH - dims.height) / 2,
        width: dims.width,
        height: dims.height,
      });
      x += dims.width + hGap;
    }

    cursorY += bandHeight + layerGapY;
  }

  // Build rich multi-link dependency edges between materialized nodes (deduplicated)
  const visibleNodeMap = new Map(nodes.map((n) => [n.id, n]));
  const edges: ProcessEdge[] = [];
  const seenEdgeIds = new Set<string>();

  const addEdge = (fromId: string, toId: string, kind: EdgeKind) => {
    if (fromId === toId) return;
    const edgeId = `${fromId}->${toId}`;
    if (seenEdgeIds.has(edgeId)) return;
    const from = visibleNodeMap.get(fromId);
    const to = visibleNodeMap.get(toId);
    if (!from || !to) return;
    seenEdgeIds.add(edgeId);
    const evaluated = computeEdgeImpact(from, to, kind);
    edges.push({
      id: edgeId,
      from: fromId,
      to: toId,
      active: evaluated.impact === 'active' || evaluated.impact === 'warning' || evaluated.impact === 'critical',
      impact: evaluated.impact,
      kind,
      reason: evaluated.reason,
      tone: evaluated.tone || edgeToneForStatus(to.status, to.layer),
    });
  };

  // 1. Primary hierarchical parent links
  for (const node of nodes) {
    const kind: EdgeKind =
      node.shape === 'shield'
        ? 'security'
        : node.layer === 'system'
        ? 'runtime'
        : node.layer === 'orchestration' || node.layer === 'tasks'
        ? 'control'
        : 'data';
    for (const parentId of node.parentIds) {
      addEdge(parentId, node.id, kind);
    }
  }

  // 2. Real cross-layer multi-links (one process feeds multiple apps/tasks/services!)
  const agents = nodes.filter((n) => n.id.startsWith('agent:'));
  const workflows = nodes.filter((n) => n.id.startsWith('wf:'));
  const tasks = nodes.filter((n) => n.id.startsWith('task:'));
  const approvals = nodes.filter((n) => n.id.startsWith('approval:'));
  const osProcs = nodes.filter((n) => n.id.startsWith('sys:proc:'));

  // Auto-Learn feeds knowledge into specialist agents
  if (visibleNodeMap.has('learn:auto-engine')) {
    for (const agent of agents.slice(0, 4)) {
      addEdge('learn:auto-engine', agent.id, 'data');
    }
  }

  // Network powers Auto-Learn web search & AI agents
  if (visibleNodeMap.has('sys:network')) {
    addEdge('sys:network', 'learn:auto-engine', 'data');
    for (const agent of agents.slice(0, 2)) {
      addEdge('sys:network', agent.id, 'data');
    }
  }

  // CPU & Memory drive top live OS processes & core engine
  if (visibleNodeMap.has('sys:cpu')) {
    for (const proc of osProcs.slice(0, 3)) {
      addEdge('sys:cpu', proc.id, 'runtime');
    }
  }
  if (visibleNodeMap.has('sys:memory')) {
    addEdge('sys:memory', 'learn:auto-engine', 'runtime');
    for (const proc of osProcs.slice(0, 2)) {
      addEdge('sys:memory', proc.id, 'runtime');
    }
  }

  // Disk backs workflows & persistence
  if (visibleNodeMap.has('sys:disk')) {
    for (const wf of workflows.slice(0, 2)) {
      addEdge('sys:disk', wf.id, 'data');
    }
  }

  // Approval gates guard dependent workflows/tasks
  for (const gate of approvals) {
    for (const wf of workflows.slice(0, 1)) {
      addEdge(gate.id, wf.id, 'security');
    }
    for (const task of tasks.slice(0, 2)) {
      addEdge(gate.id, task.id, 'security');
    }
  }

  // Workflows link directly to related execution logs too (multi-connection)
  const logs = nodes.filter((n) => n.id.startsWith('log:'));
  for (const wf of workflows) {
    const wfDef = state.workflows.find((w) => `wf:${w.id}` === wf.id);
    if (!wfDef) continue;
    for (const logNode of logs) {
      if (wfDef.steps.some((s) => s.toolName === logNode.title)) {
        addEdge(wf.id, logNode.id, 'data');
      }
    }
  }

  const totalActive = nodes.filter((n) => n.status === 'running' || n.status === 'waiting').length;

  return {
    nodes,
    edges,
    layers,
    width: totalWidth,
    height: cursorY + canvasPaddingY - layerGapY * 0.5,
    totalActive,
  };
}
