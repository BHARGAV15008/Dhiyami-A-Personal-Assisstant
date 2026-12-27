import { Bell, Check, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ApprovalRequest } from '../../shared/types';
import { formatShortTimestamp } from './StatusText';

interface ApprovalBellProps {
  approvals: ApprovalRequest[];
  busyApprovalId: string | null;
  onDecide: (id: string, decision: 'approved' | 'denied') => Promise<void>;
  onOpenAll: () => void;
}

export function ApprovalBell({ approvals, busyApprovalId, onDecide, onOpenAll }: ApprovalBellProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const pending = approvals.filter((a) => a.status === 'pending');

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={pending.length > 0 ? `${pending.length} pending approvals` : 'Approvals'}
        aria-expanded={open}
        className="relative inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {pending.length > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-600 px-1 font-mono text-[10px] font-semibold text-white tabular-nums">
            {pending.length > 9 ? '9+' : pending.length}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Pending approvals"
          className="absolute right-0 top-10 z-50 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-[#10161d]"
        >
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5 dark:border-slate-800">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Pending approvals
            </span>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {pending.length}
            </span>
          </div>

          {pending.length === 0 ? (
            <div className="px-4 py-6 text-center">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">All clear</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                No actions are waiting for approval.
              </p>
            </div>
          ) : (
            <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
              {pending.slice(0, 5).map((item) => {
                const isBusy = busyApprovalId === item.id;
                return (
                  <li key={item.id} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
                          {item.toolName}
                        </p>
                        <p className="mt-0.5 line-clamp-2 text-xs text-slate-600 dark:text-slate-400">
                          {item.description}
                        </p>
                        <p className="mt-1 font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                          {formatShortTimestamp(item.createdAt)}
                        </p>
                      </div>
                    </div>
                    <div className="mt-2.5 flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void onDecide(item.id, 'approved')}
                        className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-emerald-800 disabled:opacity-50"
                      >
                        <Check className="h-3 w-3" aria-hidden="true" />
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void onDecide(item.id, 'denied')}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                        Deny
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="border-t border-slate-200 bg-slate-50 px-4 py-2 dark:border-slate-800 dark:bg-slate-900/60">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenAll();
              }}
              className="text-xs font-medium text-cyan-700 hover:text-cyan-800 dark:text-cyan-400 dark:hover:text-cyan-300"
            >
              Review all in Tasks &amp; Approvals
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
