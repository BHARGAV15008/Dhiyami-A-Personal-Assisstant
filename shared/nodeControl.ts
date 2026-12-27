import type { ProcessNode } from './processGraph';
import type { NodeControlAction, SystemSnapshot } from './types';

export type ParsedNodeKind =
  | 'core'
  | 'auto_learn'
  | 'agent'
  | 'workflow'
  | 'approval'
  | 'task'
  | 'log'
  | 'system_subsystem'
  | 'os_process'
  | 'unknown';

export interface ParsedNodeTarget {
  kind: ParsedNodeKind;
  rawId: string;
  targetId: string;
  pid?: number;
}

export interface NodeControlButtonSpec {
  action: NodeControlAction;
  label: string;
  disabled: boolean;
  requiresConfirm?: boolean;
  confirmPrompt?: string;
  hint?: string;
}

export interface NodeControllerSpec {
  kind: ParsedNodeKind;
  title: string;
  helperText: string;
  protectedNotice?: string;
  buttons: NodeControlButtonSpec[];
}

const PROTECTED_PROCESS_PATTERNS = [
  /^init$/i,
  /^systemd/i,
  /^control-plane/i,
  /^kthreadd/i,
  /^npm\b/i,
  /^esbuild/i,
  /^vite\b/i,
  /^chrome/i,
  /^chromium/i,
  /^playwright/i,
  /^sh$/i,
  /^bash$/i,
];

export function parseProcessNodeId(nodeId: string): ParsedNodeTarget {
  const id = String(nodeId || '').trim();
  if (id === 'core:dhiyami') {
    return { kind: 'core', rawId: id, targetId: 'dhiyami' };
  }
  if (id === 'learn:auto-engine') {
    return { kind: 'auto_learn', rawId: id, targetId: 'auto-engine' };
  }
  if (id.startsWith('agent:')) {
    return { kind: 'agent', rawId: id, targetId: id.slice('agent:'.length) };
  }
  if (id.startsWith('wf:')) {
    return { kind: 'workflow', rawId: id, targetId: id.slice('wf:'.length) };
  }
  if (id.startsWith('approval:')) {
    return { kind: 'approval', rawId: id, targetId: id.slice('approval:'.length) };
  }
  if (id.startsWith('task:')) {
    return { kind: 'task', rawId: id, targetId: id.slice('task:'.length) };
  }
  if (id.startsWith('log:')) {
    return { kind: 'log', rawId: id, targetId: id.slice('log:'.length) };
  }
  if (id.startsWith('sys:proc:')) {
    const pidText = id.slice('sys:proc:'.length);
    const pid = /^\d+$/.test(pidText) ? Number(pidText) : NaN;
    return {
      kind: 'os_process',
      rawId: id,
      targetId: pidText,
      pid: Number.isInteger(pid) && pid > 0 ? pid : undefined,
    };
  }
  if (id.startsWith('sys:')) {
    return { kind: 'system_subsystem', rawId: id, targetId: id.slice('sys:'.length) };
  }
  return { kind: 'unknown', rawId: id, targetId: id };
}

export function isProtectedOsProcess(
  pid: number,
  name: string,
  serverPid: number,
  parentPid?: number
): boolean {
  if (!Number.isInteger(pid) || pid <= 1) return true;
  if (pid === serverPid) return true;
  if (typeof parentPid === 'number' && pid === parentPid) return true;
  const trimmed = (name || '').trim();
  if (!trimmed) return true;
  if (trimmed.toLowerCase().includes('dhiyami')) return true;
  return PROTECTED_PROCESS_PATTERNS.some((re) => re.test(trimmed));
}

export function getNodeControllerSpec(
  node: ProcessNode,
  systemSnapshot?: SystemSnapshot
): NodeControllerSpec {
  const parsed = parseProcessNodeId(node.id);
  const monitorPaused = Boolean(systemSnapshot?.monitorPaused);

  switch (parsed.kind) {
    case 'core':
      return {
        kind: 'core',
        title: 'Core controller',
        helperText: 'Controls background jobs & telemetry safely without dropping this web UI.',
        buttons: [
          { action: 'start', label: 'Start', disabled: false, hint: 'Enable idle scheduler & telemetry' },
          { action: 'pause', label: 'Pause', disabled: false, hint: 'Pause background learning & polling' },
          { action: 'restart', label: 'Restart', disabled: false, hint: 'Refresh snapshot & reset idle timer' },
          { action: 'stop', label: 'Standby', disabled: false, hint: 'Put background jobs into safe standby' },
        ],
      };

    case 'auto_learn': {
      const paused = node.status === 'idle';
      return {
        kind: 'auto_learn',
        title: 'Auto-learn controller',
        helperText: 'Start, pause, stop, or immediately trigger a fresh self-study cycle.',
        buttons: [
          { action: 'start', label: paused ? 'Resume' : 'Start', disabled: false },
          { action: 'pause', label: 'Pause', disabled: paused },
          { action: 'restart', label: 'Restart', disabled: false, hint: 'Re-enable & run a study cycle now' },
          { action: 'stop', label: 'Stop', disabled: paused },
        ],
      };
    }

    case 'agent': {
      const disabledAgent = node.status === 'idle' && node.statusLabel === 'Disabled';
      return {
        kind: 'agent',
        title: 'Agent controller',
        helperText: disabledAgent ? 'Agent is disabled — click Start to re-arm.' : 'Enable, pause, stop, or reset this specialist agent.',
        buttons: [
          { action: 'start', label: 'Start', disabled: !disabledAgent },
          { action: 'pause', label: 'Pause', disabled: disabledAgent },
          { action: 'restart', label: 'Restart', disabled: false, hint: 'Reset & ensure agent is enabled' },
          { action: 'stop', label: 'Stop', disabled: disabledAgent },
        ],
      };
    }

    case 'workflow':
      return {
        kind: 'workflow',
        title: 'Pipeline controller',
        helperText: 'Run this workflow with default inputs or re-verify the latest steps.',
        buttons: [
          { action: 'start', label: 'Start', disabled: false, hint: 'Execute workflow with default inputs' },
          { action: 'pause', label: 'Pause', disabled: false, hint: 'Hold automated runs' },
          { action: 'restart', label: 'Restart', disabled: false, hint: 'Re-run pipeline from step 1' },
          { action: 'stop', label: 'Stop', disabled: false, hint: 'Record operator stop' },
        ],
      };

    case 'approval':
      return {
        kind: 'approval',
        title: 'Gate controller',
        helperText: 'Explicit operator sign-off controls for this gated action.',
        buttons: [
          {
            action: 'start',
            label: 'Approve',
            disabled: false,
            requiresConfirm: true,
            confirmPrompt: 'Approve and execute this gated action?',
          },
          { action: 'pause', label: 'Hold', disabled: false },
          { action: 'restart', label: 'Refresh', disabled: false },
          {
            action: 'stop',
            label: 'Deny',
            disabled: false,
            requiresConfirm: true,
            confirmPrompt: 'Deny this pending action request?',
          },
        ],
      };

    case 'task': {
      const running = node.status === 'running';
      const queued = node.status === 'queued';
      return {
        kind: 'task',
        title: 'Task controller',
        helperText: 'Update execution state live across the dashboard and 3D map.',
        buttons: [
          { action: 'start', label: 'Start', disabled: running },
          { action: 'pause', label: 'Pause', disabled: queued },
          { action: 'restart', label: 'Restart', disabled: false },
          { action: 'stop', label: 'Stop', disabled: node.status === 'error' },
        ],
      };
    }

    case 'log':
      return {
        kind: 'log',
        title: 'Execution controller',
        helperText: 'Audit records are immutable; Start or Restart safely re-runs the tool.',
        buttons: [
          { action: 'start', label: 'Re-run', disabled: false },
          { action: 'pause', label: 'Pause', disabled: true, hint: 'Completed audit record' },
          { action: 'restart', label: 'Restart', disabled: false },
          { action: 'stop', label: 'Stop', disabled: true, hint: 'Completed audit record' },
        ],
      };

    case 'system_subsystem':
      return {
        kind: 'system_subsystem',
        title: 'System monitor controller',
        helperText: monitorPaused
          ? 'Live host polling is paused. Click Start or Restart to sample again.'
          : 'Pause, resume, or force an immediate live sample of host OS metrics.',
        buttons: [
          { action: 'start', label: 'Start', disabled: !monitorPaused },
          { action: 'pause', label: 'Pause', disabled: monitorPaused },
          { action: 'restart', label: 'Restart', disabled: false, hint: 'Force fresh live sample now' },
          { action: 'stop', label: 'Stop', disabled: monitorPaused, hint: 'Stop polling safely (keeps server online)' },
        ],
      };

    case 'os_process': {
      const pid = parsed.pid ?? -1;
      const serverPid = systemSnapshot?.serverPid ?? -1;
      const isProtected = isProtectedOsProcess(pid, node.title, serverPid);
      return {
        kind: 'os_process',
        title: `Process controller (PID ${pid > 0 ? pid : '?'})`,
        helperText: isProtected
          ? 'Protected host/server process — signal controls are locked for safety.'
          : 'Send POSIX signals safely to this live OS process.',
        protectedNotice: isProtected
          ? 'Protected runtime process (cannot be stopped or frozen from UI).'
          : undefined,
        buttons: [
          { action: 'start', label: 'Resume', disabled: isProtected },
          { action: 'pause', label: 'Pause', disabled: isProtected },
          { action: 'restart', label: 'Refresh', disabled: false, hint: 'Re-scan live process table' },
          {
            action: 'stop',
            label: 'Stop',
            disabled: isProtected,
            requiresConfirm: true,
            confirmPrompt: `Send SIGTERM to "${node.title}" (PID ${pid})?`,
          },
        ],
      };
    }

    default:
      return {
        kind: 'unknown',
        title: 'Node controller',
        helperText: 'No direct controller mapped for this node.',
        buttons: [
          { action: 'start', label: 'Start', disabled: true },
          { action: 'pause', label: 'Pause', disabled: true },
          { action: 'restart', label: 'Restart', disabled: true },
          { action: 'stop', label: 'Stop', disabled: true },
        ],
      };
  }
}
