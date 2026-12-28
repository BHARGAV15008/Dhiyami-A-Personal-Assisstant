import {
  ArrowRight,
  Check,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { summarizeInvoices } from '../../shared/businessOps';
import { computeCareerMetrics } from '../../shared/careerSuite';
import { computeComplianceSummary } from '../../shared/startupSuite';
import type { AppStatePayload, DashboardSummary } from '../../shared/types';
import type { NavSection } from './Layout';
import { ExecutionStatusText, formatRelativeTime } from './StatusText';

interface OverviewViewProps {
  summary: DashboardSummary;
  appState?: AppStatePayload;
  onNavigate: (section: NavSection) => void;
  onDecideApproval: (id: string, decision: 'approved' | 'denied') => Promise<void>;
  busyApprovalId: string | null;
  darkMode: boolean;
}

export function OverviewView({
  summary,
  appState,
  onNavigate,
  onDecideApproval,
  busyApprovalId,
  darkMode,
}: OverviewViewProps) {
  const invoiceStats = summarizeInvoices(appState?.invoices ?? []);
  const complianceStats = computeComplianceSummary(appState?.complianceControls ?? []);
  const careerStats = computeCareerMetrics({
    projects: appState?.portfolioProjects ?? [],
    jobs: appState?.jobApplications ?? [],
    leads: appState?.freelanceLeads ?? [],
  });
  const activeClients = (appState?.startupClients ?? []).filter((c) => c.stage !== 'completed');
  const retainerMrr = activeClients.reduce((sum, c) => sum + (c.monthlyRetainerUsd || 0), 0);
  const nextJobFollowUp = (appState?.jobApplications ?? [])
    .filter((j) => j.stage !== 'rejected' && j.nextFollowUp)
    .sort((a, b) => (a.nextFollowUp ?? '').localeCompare(b.nextFollowUp ?? ''))[0];
  const kpis = [
    {
      label: 'Active tools',
      value: `${summary.activeTools}/${summary.totalTools}`,
      detail: 'Enabled in assistant & workflows',
      target: 'tools' as NavSection,
    },
    {
      label: 'Pending approvals',
      value: String(summary.pendingApprovals),
      detail: summary.pendingApprovals > 0 ? 'Awaiting operator decision' : 'Queue is clear',
      target: 'tasks' as NavSection,
      highlight: summary.pendingApprovals > 0,
    },
    {
      label: 'Open tasks',
      value: String(summary.queuedTasks),
      detail: `${summary.completedTasks} completed`,
      target: 'tasks' as NavSection,
    },
    {
      label: 'Run reliability',
      value: `${summary.successRate}%`,
      detail: `${summary.totalRuns} logged · avg ${summary.avgDurationMs}ms`,
      target: 'logs' as NavSection,
    },
  ];

  const axisColor = darkMode ? '#94a3b8' : '#64748b';
  const gridColor = darkMode ? '#1e293b' : '#e2e8f0';

  return (
    <div className="space-y-6">
      {/* Intro heading */}
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Operations summary
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Manage custom Dhiyami tool integrations, multi-step workflows, queued tasks, and safety approvals.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span>{summary.totalWorkflows} workflows</span>
          <span aria-hidden="true">·</span>
          <span>{summary.geminiConfigured ? 'Assistant key connected' : 'Assistant key required'}</span>
        </div>
      </div>

      {/* KPI Strip */}
      <section aria-label="Key metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            onClick={() => onNavigate(kpi.target)}
            className="group rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 dark:border-slate-800 dark:bg-[#10161d] dark:hover:border-slate-700"
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{kpi.label}</p>
            <p
              className={`mt-2 font-mono text-3xl font-semibold tracking-tight tabular-nums ${
                kpi.highlight
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {kpi.value}
            </p>
            <p className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span className="truncate">{kpi.detail}</span>
              <ArrowRight
                className="h-3.5 w-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100"
                aria-hidden="true"
              />
            </p>
          </button>
        ))}
      </section>

      {/* Startup & Career Pulse */}
      {appState && (
        <section aria-label="Startup and career pulse" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <button
            type="button"
            onClick={() => onNavigate('startup')}
            className="group rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-cyan-500/50 dark:border-slate-800 dark:bg-[#10161d] dark:hover:border-cyan-600/50"
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Startup revenue</p>
            <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
              ${invoiceStats.paidTotal.toLocaleString()} paid
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              ${invoiceStats.outstandingTotal.toLocaleString()} outstanding · ${retainerMrr.toLocaleString()}/mo MRR
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('startup')}
            className="group rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-cyan-500/50 dark:border-slate-800 dark:bg-[#10161d] dark:hover:border-cyan-600/50"
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Compliance readiness</p>
            <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-cyan-800 dark:text-cyan-300">
              {complianceStats.overallPercent}%
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {complianceStats.passing}/{complianceStats.total} passing · {activeClients.length} active clients
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('career')}
            className="group rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-cyan-500/50 dark:border-slate-800 dark:bg-[#10161d] dark:hover:border-cyan-600/50"
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Job applications</p>
            <p className="mt-1.5 whitespace-nowrap font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {careerStats.activeJobs} active
              <span className="ml-2 text-xs font-normal text-cyan-700 dark:text-cyan-400">
                {careerStats.interviews} interview{careerStats.interviews === 1 ? '' : 's'}
              </span>
            </p>
            <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
              {nextJobFollowUp
                ? `Next: ${nextJobFollowUp.company} · ${nextJobFollowUp.nextFollowUp}`
                : 'No follow-ups scheduled'}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('career')}
            className="group rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-cyan-500/50 dark:border-slate-800 dark:bg-[#10161d] dark:hover:border-cyan-600/50"
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Freelance pipeline</p>
            <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-cyan-800 dark:text-cyan-300">
              ${careerStats.pipelineValueUsd.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              ${careerStats.wonRevenueUsd.toLocaleString()} won · {careerStats.totalPortfolio} portfolio case studies
            </p>
          </button>
        </section>
      )}

      {/* Main 2-column split: Activity Chart + Approvals Queue */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        <section className="lg:col-span-7 flex flex-col rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Execution volume (7 days)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tool invocations grouped by outcome
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="h-2.5 w-2.5 rounded-sm bg-cyan-600" aria-hidden="true" />
                OK
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" aria-hidden="true" />
                Approval
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" aria-hidden="true" />
                Failed
              </span>
            </div>
          </div>
          <div className="h-64 w-full flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary.dailyActivity} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: axisColor, fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: axisColor, fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: darkMode ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.04)' }}
                  contentStyle={{
                    backgroundColor: darkMode ? '#0f172a' : '#ffffff',
                    border: `1px solid ${darkMode ? '#334155' : '#e2e8f0'}`,
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: darkMode ? '#f1f5f9' : '#0f172a',
                  }}
                />
                <Bar dataKey="ok" stackId="a" name="Succeeded" fill="#0891b2" radius={[0, 0, 0, 0]} />
                <Bar dataKey="approval" stackId="a" name="Awaiting approval" fill="#d97706" radius={[0, 0, 0, 0]} />
                <Bar dataKey="error" stackId="a" name="Failed / blocked" fill="#e11d48" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="lg:col-span-5 flex flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Pending approvals
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Actions paused by safety tier
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('tasks')}
              className="text-xs font-medium text-cyan-700 hover:text-cyan-800 dark:text-cyan-400 dark:hover:text-cyan-300 whitespace-nowrap"
            >
              View queue
            </button>
          </div>

          {summary.pendingApprovalItems.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">No pending approvals</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Confirmation-tier tool actions from the assistant or workflows will pause here for review.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {summary.pendingApprovalItems.map((item) => {
                const busy = busyApprovalId === item.id;
                return (
                  <li key={item.id} className="px-5 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {item.description}
                        </p>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono">{item.toolName}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>{item.requestedBy}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>{formatRelativeTime(item.createdAt)}</span>
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onDecideApproval(item.id, 'approved')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-cyan-800 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onDecideApproval(item.id, 'denied')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        Deny
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Recent execution trace table */}
      <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Recent operations
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Latest tool calls, workflow steps, and safety checks
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('logs')}
            className="text-xs font-medium text-cyan-700 hover:text-cyan-800 dark:text-cyan-400 dark:hover:text-cyan-300 whitespace-nowrap"
          >
            Open log
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="px-5 py-3">Tool</th>
                <th className="px-4 py-3">Summary</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Duration</th>
                <th className="px-5 py-3 text-right">When</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {summary.recentLogs.map((log) => (
                <tr
                  key={log.id}
                  onClick={() => onNavigate('logs')}
                  className="cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
                >
                  <td className="px-5 py-3 font-mono text-xs font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {log.toolName}
                  </td>
                  <td className="max-w-xs truncate px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                    {log.summary}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {log.source.replace('_', ' ')}
                  </td>
                  <td className="px-4 py-3">
                    <ExecutionStatusText status={log.status} />
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                    {log.durationMs}ms
                  </td>
                  <td className="px-5 py-3 text-right text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                    {formatRelativeTime(log.timestamp)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
