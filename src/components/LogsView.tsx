import { Search, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type {
  AuditChainEntry,
  AuditChainVerification,
  ExecutionLog,
  ExecutionStatus,
} from '../../shared/types';
import { api } from '../api';
import { ExecutionStatusText, formatShortTimestamp } from './StatusText';

interface LogsViewProps {
  logs: ExecutionLog[];
  auditChain?: AuditChainEntry[];
}

export function LogsView({ logs, auditChain = [] }: LogsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ExecutionStatus>('all');
  const [selected, setSelected] = useState<ExecutionLog | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verification, setVerification] = useState<AuditChainVerification | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const headHash = auditChain.length > 0 ? auditChain[auditChain.length - 1].hash : '';

  const handleVerifyChain = async () => {
    setVerifying(true);
    setVerifyError(null);
    try {
      const res = await api.verifyAuditChain();
      setVerification(res.verification);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setVerifying(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (statusFilter !== 'all' && log.status !== statusFilter) return false;
      if (!q) return true;
      return (
        log.toolName.toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q) ||
        log.source.toLowerCase().includes(q)
      );
    });
  }, [logs, search, statusFilter]);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Operations log
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Inspect tool arguments, outputs, durations, and safety decisions across all runs.
        </p>
      </div>

      {/* Tamper-Evident Audit Chain */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-[#10161d]">
        <div className="flex min-w-0 items-center gap-3">
          {verification && !verification.valid ? (
            <ShieldAlert className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
          ) : (
            <ShieldCheck
              className={`h-5 w-5 shrink-0 ${
                verification?.valid
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-cyan-700 dark:text-cyan-400'
              }`}
              aria-hidden="true"
            />
          )}
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Tamper-evident audit chain
            </p>
            <p className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {verifyError
                ? verifyError
                : verification
                ? verification.message
                : `${auditChain.length} SHA-256 linked ${auditChain.length === 1 ? 'entry' : 'entries'}${headHash ? ` · head ${headHash.slice(0, 14)}…` : ''}`}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={verifying}
          onClick={() => void handleVerifyChain()}
          className={`inline-flex shrink-0 items-center justify-center rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
            verification && !verification.valid
              ? 'bg-rose-700 text-white hover:bg-rose-800'
              : verification?.valid
              ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
              : 'border border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          {verifying ? 'Verifying…' : verification?.valid ? 'Re-verify chain' : 'Verify chain'}
        </button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <label htmlFor="log-search" className="sr-only">
            Search operations log
          </label>
          <input
            id="log-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search logs…"
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-100"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/70">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'ok', label: 'Succeeded' },
              { id: 'awaiting_approval', label: 'Approval' },
              { id: 'error', label: 'Failed' },
              { id: 'blocked', label: 'Blocked' },
            ] as Array<{ id: 'all' | ExecutionStatus; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                statusFilter === f.id
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-[#10161d] dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">No matching log entries</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Try adjusting your search or status filter.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="px-5 py-3">Timestamp</th>
                  <th className="px-4 py-3">Tool</th>
                  <th className="px-4 py-3">Summary</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filtered.map((log) => (
                  <tr
                    key={log.id}
                    onClick={() => setSelected(log)}
                    className="cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-5 py-3 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {formatShortTimestamp(log.timestamp)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {log.toolName}
                    </td>
                    <td className="max-w-md truncate px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                      {log.summary}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {log.source.replace('_', ' ')}
                    </td>
                    <td className="px-4 py-3">
                      <ExecutionStatusText status={log.status} />
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {log.durationMs}ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Log Detail Drawer */}
      {selected && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40" role="dialog" aria-modal="true" aria-labelledby="log-detail-title">
          <div className="flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <div>
                <h3 id="log-detail-title" className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {selected.toolName}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {formatShortTimestamp(selected.timestamp)} · {selected.durationMs}ms · {selected.source}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close trace drawer"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-5 overflow-y-auto p-6">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Outcome</span>
                <ExecutionStatusText status={selected.status} />
              </div>

              <div>
                <h4 className="mb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">Summary</h4>
                <p className="text-sm text-slate-800 dark:text-slate-200">{selected.summary}</p>
              </div>

              <div>
                <h4 className="mb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">Arguments</h4>
                <pre className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                  {JSON.stringify(selected.args, null, 2)}
                </pre>
              </div>

              {selected.error ? (
                <div>
                  <h4 className="mb-1.5 text-xs font-medium text-rose-700 dark:text-rose-400">Error</h4>
                  <pre className="overflow-x-auto rounded-lg border border-rose-200 bg-rose-50 p-3 font-mono text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                    {selected.error}
                  </pre>
                </div>
              ) : (
                <div>
                  <h4 className="mb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">Result</h4>
                  <pre className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                    {JSON.stringify(selected.result ?? null, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
