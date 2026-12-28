import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { ApprovalStatus, ExecutionStatus, SafetyTier, TaskPriority, TaskStatus } from '../../shared/types';

export function formatRelativeTime(iso?: string): string {
  if (!iso) return 'Never';
  const diffSec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function formatShortTimestamp(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function ExecutionStatusText({ status }: { status: ExecutionStatus | 'completed' | 'failed' }) {
  if (status === 'ok' || status === 'completed') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Succeeded
      </span>
    );
  }
  if (status === 'awaiting_approval') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Needs approval
      </span>
    );
  }
  if (status === 'blocked') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 whitespace-nowrap">
        <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Blocked
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 whitespace-nowrap">
      <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      Failed
    </span>
  );
}

export function SafetyTierText({ tier }: { tier: SafetyTier }) {
  if (tier === 'auto') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Auto
      </span>
    );
  }
  if (tier === 'confirm') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Confirm
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 dark:text-rose-400 whitespace-nowrap">
      <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      Blocked
    </span>
  );
}

export function TaskStatusText({ status }: { status: TaskStatus }) {
  const map: Record<TaskStatus, { label: string; className: string }> = {
    queued: { label: 'Queued', className: 'text-slate-600 dark:text-slate-300' },
    in_progress: { label: 'In progress', className: 'text-cyan-700 dark:text-cyan-400' },
    completed: { label: 'Completed', className: 'text-emerald-700 dark:text-emerald-400' },
    failed: { label: 'Failed', className: 'text-rose-700 dark:text-rose-400' },
  };
  const cfg = map[status];
  return <span className={`text-xs font-medium whitespace-nowrap ${cfg.className}`}>{cfg.label}</span>;
}

export function PriorityText({ priority }: { priority: TaskPriority }) {
  const map: Record<TaskPriority, { label: string; className: string }> = {
    high: { label: 'High', className: 'text-rose-700 dark:text-rose-400' },
    medium: { label: 'Medium', className: 'text-amber-700 dark:text-amber-400' },
    low: { label: 'Low', className: 'text-slate-500 dark:text-slate-400' },
  };
  const cfg = map[priority];
  return <span className={`text-xs font-medium whitespace-nowrap ${cfg.className}`}>{cfg.label}</span>;
}

export function ApprovalStatusText({ status }: { status: ApprovalStatus }) {
  if (status === 'pending') {
    return <span className="text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">Pending review</span>;
  }
  if (status === 'approved') {
    return <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">Approved</span>;
  }
  return <span className="text-xs font-medium text-rose-700 dark:text-rose-400 whitespace-nowrap">Denied</span>;
}
