import {
  Loader2,
  Pause,
  Play,
  RotateCw,
  ShieldCheck,
  Square,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  getNodeControllerSpec,
  type NodeControlButtonSpec,
} from '../../shared/nodeControl';
import type { ProcessNode } from '../../shared/processGraph';
import type { NodeControlAction, SystemSnapshot } from '../../shared/types';

interface NodeControllerPanelProps {
  node: ProcessNode;
  systemSnapshot?: SystemSnapshot;
  theme?: 'dark' | 'adaptive';
  onControlNode: (
    nodeId: string,
    action: NodeControlAction,
    confirm?: boolean
  ) => Promise<{ ok: boolean; message: string }>;
}

const ACTION_ICONS: Record<NodeControlAction, typeof Play> = {
  start: Play,
  pause: Pause,
  restart: RotateCw,
  stop: Square,
};

export function NodeControllerPanel({
  node,
  systemSnapshot,
  theme = 'adaptive',
  onControlNode,
}: NodeControllerPanelProps) {
  const spec = useMemo(
    () => getNodeControllerSpec(node, systemSnapshot),
    [node, systemSnapshot]
  );

  const [busyAction, setBusyAction] = useState<NodeControlAction | null>(null);
  const [confirmSpec, setConfirmSpec] = useState<NodeControlButtonSpec | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Clear stale confirmation/feedback whenever the operator switches to a different node
  useEffect(() => {
    setConfirmSpec(null);
    setFeedback(null);
  }, [node.id]);

  const execute = async (btn: NodeControlButtonSpec, confirmed = false) => {
    if (btn.disabled || busyAction) return;
    if (btn.requiresConfirm && !confirmed) {
      setConfirmSpec(btn);
      setFeedback(null);
      return;
    }
    setConfirmSpec(null);
    setBusyAction(btn.action);
    try {
      const result = await onControlNode(node.id, btn.action, confirmed || undefined);
      setFeedback({ ok: result.ok, text: result.message });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Action failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const isDark = theme === 'dark';

  const cardCls = isDark
    ? 'border-b border-slate-800 bg-[#081018] px-4 py-3'
    : 'border-b border-slate-200 bg-slate-50/90 px-4 py-3 dark:border-slate-800 dark:bg-[#081018]';

  const headingCls = isDark
    ? 'text-[10.5px] font-semibold uppercase tracking-wider text-slate-300'
    : 'text-[10.5px] font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300';

  const helperCls = isDark
    ? 'mt-0.5 text-[11px] leading-snug text-slate-400'
    : 'mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400';

  const buttonStyle = (action: NodeControlAction, disabled: boolean) => {
    const base =
      'inline-flex items-center justify-center gap-1.5 rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40';
    if (disabled) {
      return isDark
        ? `${base} border-slate-800 bg-slate-900/60 text-slate-500`
        : `${base} border-slate-200 bg-slate-100 text-slate-400 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-500`;
    }
    switch (action) {
      case 'start':
        return isDark
          ? `${base} border-emerald-500/45 bg-emerald-950/60 text-emerald-200 hover:bg-emerald-900/70`
          : `${base} border-emerald-600/35 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-500/45 dark:bg-emerald-950/60 dark:text-emerald-200 dark:hover:bg-emerald-900/70`;
      case 'pause':
        return isDark
          ? `${base} border-amber-500/45 bg-amber-950/50 text-amber-200 hover:bg-amber-900/60`
          : `${base} border-amber-600/35 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/45 dark:bg-amber-950/50 dark:text-amber-200 dark:hover:bg-amber-900/60`;
      case 'restart':
        return isDark
          ? `${base} border-cyan-500/45 bg-cyan-950/55 text-cyan-200 hover:bg-cyan-900/65`
          : `${base} border-cyan-600/35 bg-cyan-50 text-cyan-800 hover:bg-cyan-100 dark:border-cyan-500/45 dark:bg-cyan-950/55 dark:text-cyan-200 dark:hover:bg-cyan-900/65`;
      case 'stop':
        return isDark
          ? `${base} border-rose-500/45 bg-rose-950/55 text-rose-200 hover:bg-rose-900/65`
          : `${base} border-rose-600/35 bg-rose-50 text-rose-800 hover:bg-rose-100 dark:border-rose-500/45 dark:bg-rose-950/55 dark:text-rose-200 dark:hover:bg-rose-900/65`;
    }
  };

  return (
    <div className={cardCls} data-testid="node-controller-panel">
      <div className="flex items-center justify-between gap-2">
        <p className={headingCls}>{spec.title}</p>
        {spec.protectedNotice && (
          <span
            className={
              isDark
                ? 'inline-flex items-center gap-1 text-[10px] font-medium text-teal-300'
                : 'inline-flex items-center gap-1 text-[10px] font-medium text-teal-700 dark:text-teal-300'
            }
          >
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            Protected
          </span>
        )}
      </div>
      <p className={helperCls}>{spec.helperText}</p>

      <div className="mt-2.5 grid grid-cols-2 gap-1.5">
        {spec.buttons.map((btn) => {
          const Icon = busyAction === btn.action ? Loader2 : ACTION_ICONS[btn.action];
          return (
            <button
              key={btn.action}
              type="button"
              disabled={btn.disabled || busyAction !== null}
              title={btn.hint}
              data-node-action={btn.action}
              onClick={() => void execute(btn)}
              className={buttonStyle(btn.action, btn.disabled)}
            >
              <Icon
                className={`h-3 w-3 shrink-0 ${busyAction === btn.action ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{btn.label}</span>
            </button>
          );
        })}
      </div>

      {confirmSpec && (
        <div
          role="alertdialog"
          aria-label="Confirm node action"
          className={
            isDark
              ? 'mt-2.5 flex items-center justify-between gap-2 rounded-md border border-amber-500/45 bg-amber-950/40 px-2.5 py-2 text-[11px] text-amber-100'
              : 'mt-2.5 flex items-center justify-between gap-2 rounded-md border border-amber-400/70 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900 dark:border-amber-500/45 dark:bg-amber-950/40 dark:text-amber-100'
          }
        >
          <span className="min-w-0 leading-snug">
            {confirmSpec.confirmPrompt ?? `Confirm ${confirmSpec.label}?`}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => setConfirmSpec(null)}
              className={
                isDark
                  ? 'rounded px-2 py-0.5 text-[10.5px] text-slate-300 hover:bg-slate-800'
                  : 'rounded px-2 py-0.5 text-[10.5px] text-slate-700 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800'
              }
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void execute(confirmSpec, true)}
              className="rounded bg-rose-600 px-2 py-0.5 text-[10.5px] font-medium text-white hover:bg-rose-700"
            >
              Confirm
            </button>
          </div>
        </div>
      )}

      {feedback && (
        <p
          role="status"
          className={`mt-2 text-[11px] leading-snug ${
            feedback.ok
              ? isDark
                ? 'text-emerald-300'
                : 'text-emerald-700 dark:text-emerald-300'
              : isDark
              ? 'text-rose-300'
              : 'text-rose-700 dark:text-rose-300'
          }`}
        >
          {feedback.text}
        </p>
      )}
    </div>
  );
}
