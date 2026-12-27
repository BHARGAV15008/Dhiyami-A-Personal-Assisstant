import { AlertTriangle, Check, Loader2, Navigation, Play, ShieldAlert, Square, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PilotPlan, PilotStep } from '../../shared/pilot';
import { BRIDGE_ACTION_URL, BRIDGE_TOKEN_STORAGE_KEY, buildBridgeHeaders } from '../../shared/pcBridge';

interface PilotPanelProps {
  initialGoal?: string;
  onClose?: () => void;
}

async function sendPilotBridge(payload: Record<string, unknown>): Promise<boolean> {
  let token = '';
  try {
    token = localStorage.getItem(BRIDGE_TOKEN_STORAGE_KEY) ?? '';
  } catch {
    token = '';
  }
  try {
    const r = await fetch(BRIDGE_ACTION_URL, {
      method: 'POST',
      headers: buildBridgeHeaders(token),
      body: JSON.stringify(payload),
    });
    return r.ok;
  } catch {
    return false;
  }
}

export function PilotPanel({ initialGoal = '', onClose }: PilotPanelProps) {
  const [goal, setGoal] = useState(initialGoal);
  const [plan, setPlan] = useState<PilotPlan | null>(null);
  const [planning, setPlanning] = useState(false);
  const [running, setRunning] = useState(false);
  const [confirmStepId, setConfirmStepId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const stopRef = useRef(false);
  const confirmResolverRef = useRef<((allow: boolean) => void) | null>(null);
  const lastEscRef = useRef(0);

  const abortPilot = useCallback(() => {
    stopRef.current = true;
    if (confirmResolverRef.current) {
      confirmResolverRef.current(false);
      confirmResolverRef.current = null;
    }
    setConfirmStepId(null);
    setRunning(false);
    setPlan((prev) =>
      prev
        ? {
            ...prev,
            steps: prev.steps.map((s) => (s.status === 'pending' || s.status === 'awaiting_confirm' ? { ...s, status: 'stopped' } : s)),
          }
        : prev
    );
  }, []);

  // Emergency stop: press Esc twice within 600ms (OpenUltron safety shortcut)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const now = Date.now();
      if (running && now - lastEscRef.current < 600) {
        abortPilot();
      }
      lastEscRef.current = now;
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [running, abortPilot]);

  const executePlan = useCallback(async (activePlan: PilotPlan) => {
    stopRef.current = false;
    setRunning(true);
    setError(null);

    const updateStep = (id: string, patch: Partial<PilotStep>) => {
      setPlan((prev) =>
        prev ? { ...prev, steps: prev.steps.map((s) => (s.id === id ? { ...s, ...patch } : s)) } : prev
      );
    };

    for (const step of activePlan.steps) {
      if (stopRef.current) break;

      if (step.risky) {
        updateStep(step.id, { status: 'awaiting_confirm' });
        setConfirmStepId(step.id);
        const allowed = await new Promise<boolean>((resolve) => {
          confirmResolverRef.current = resolve;
        });
        confirmResolverRef.current = null;
        setConfirmStepId(null);

        if (stopRef.current) {
          updateStep(step.id, { status: 'stopped' });
          break;
        }
        if (!allowed) {
          updateStep(step.id, { status: 'skipped', detail: 'Skipped by user' });
          continue;
        }
      }

      if (step.action === 'wait') {
        const ms = typeof step.args.ms === 'number' ? Math.min(2000, Math.max(50, step.args.ms)) : 250;
        await new Promise((r) => setTimeout(r, ms));
        updateStep(step.id, { status: 'done' });
        continue;
      }

      if (step.action === 'open_url' && typeof step.args.url === 'string') {
        const okBridge = await sendPilotBridge({ action: 'open_url', url: step.args.url });
        if (!okBridge) {
          window.open(step.args.url, '_blank', 'noopener,noreferrer');
        }
        updateStep(step.id, { status: 'done' });
        await new Promise((r) => setTimeout(r, 220));
        continue;
      }

      const payload: Record<string, unknown> =
        step.action === 'hotkey' && typeof step.args.action === 'string'
          ? { action: step.args.action }
          : { action: step.action, ...step.args };

      const ok = await sendPilotBridge(payload);
      if (!ok) {
        updateStep(step.id, { status: 'error', detail: 'PC Bridge not connected or token missing' });
        setError('Connect Laptop PC Bridge (127.0.0.1:47821) to execute OS mouse/keyboard steps.');
        break;
      }
      updateStep(step.id, { status: 'done' });
      await new Promise((r) => setTimeout(r, 180));
    }

    setRunning(false);
  }, []);

  const handlePlanAndRun = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = goal.trim();
    if (!clean || planning || running) return;
    setPlanning(true);
    setError(null);
    try {
      const resp = await fetch('/api/pilot/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: clean }),
      });
      if (!resp.ok) throw new Error('Failed to plan Pilot goal');
      const nextPlan = (await resp.json()) as PilotPlan;
      setPlan(nextPlan);
      setPlanning(false);
      await executePlan(nextPlan);
    } catch (err) {
      setPlanning(false);
      setError(err instanceof Error ? err.message : 'Pilot planning failed');
    }
  };

  return (
    <div className="rounded-xl border border-cyan-500/30 bg-slate-950/90 p-3.5 text-slate-100 shadow-lg">
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <Navigation className="h-4 w-4 text-cyan-400" />
          <span className="text-xs font-semibold tracking-wide uppercase text-cyan-300">
            Pilot Mode (OS &amp; App Automation)
          </span>
          <span className="hidden sm:inline text-[11px] text-slate-400">
            Press Esc twice anytime to stop
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {running && (
            <button
              type="button"
              onClick={abortPilot}
              className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-500"
            >
              <Square className="h-3 w-3" /> STOP
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Pilot Mode"
              className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <form onSubmit={(e) => void handlePlanAndRun(e)} className="mt-2.5 flex gap-2">
        <input
          type="text"
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          placeholder='e.g. "Open YouTube and play lo-fi music" or "Switch window and paste"'
          className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={planning || running || !goal.trim()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
        >
          {planning || running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
          Run Pilot
        </button>
      </form>

      {error && (
        <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-950/40 px-2.5 py-1.5 text-[11px] text-amber-300">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {plan && plan.steps.length > 0 && (
        <div className="mt-2.5 space-y-1.5">
          <p className="text-[11px] text-slate-400">
            {plan.summary} ({plan.source === 'local_fast' ? 'instant local' : 'AI planned'})
          </p>
          {plan.steps.map((s) => (
            <div
              key={s.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1.5 text-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                {s.risky && <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-400" />}
                <span className="truncate text-slate-200">{s.label}</span>
              </div>
              <span
                className={`shrink-0 text-[10px] font-medium uppercase ${
                  s.status === 'done'
                    ? 'text-emerald-400'
                    : s.status === 'awaiting_confirm'
                      ? 'text-amber-300'
                      : s.status === 'error' || s.status === 'stopped'
                        ? 'text-rose-400'
                        : 'text-slate-500'
                }`}
              >
                {s.status}
              </span>
            </div>
          ))}
        </div>
      )}

      {confirmStepId && (
        <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-950/50 px-3 py-2 text-xs text-amber-200">
          <span>Safety check: allow this potentially sensitive action?</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => confirmResolverRef.current?.(true)}
              className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
            >
              <Check className="h-3 w-3" /> Yes
            </button>
            <button
              type="button"
              onClick={() => confirmResolverRef.current?.(false)}
              className="inline-flex items-center gap-1 rounded bg-slate-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-600"
            >
              <X className="h-3 w-3" /> No
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
