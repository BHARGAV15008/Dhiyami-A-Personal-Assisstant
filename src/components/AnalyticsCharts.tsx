import { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  PolarAngleAxis,
  RadialBar,
  RadialBarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export interface DailyActivityPoint {
  label: string;
  ok: number;
  approval: number;
  error: number;
}

export interface DomainDistributionPoint {
  name: string;
  value: number;
  color: string;
}

interface ExecutionTelemetryChartProps {
  data: DailyActivityPoint[];
  darkMode: boolean;
}

export function ExecutionTelemetryChart({ data, darkMode }: ExecutionTelemetryChartProps) {
  const [chartMode, setChartMode] = useState<'area' | 'bar'>('area');
  const axisColor = darkMode ? '#94a3b8' : '#64748b';
  const gridColor = darkMode ? 'rgba(148,163,184,0.12)' : '#e2e8f0';
  const tooltipStyle = {
    backgroundColor: darkMode ? 'rgba(15, 23, 42, 0.94)' : 'rgba(255, 255, 255, 0.96)',
    border: `1px solid ${darkMode ? '#334155' : '#e2e8f0'}`,
    borderRadius: '10px',
    fontSize: '12px',
    color: darkMode ? '#f1f5f9' : '#0f172a',
    boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.3)',
  };

  return (
    <div className="flex flex-col h-full">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Execution telemetry (7 days)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tool invocations &amp; agent runs grouped by outcome
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="hidden sm:flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-cyan-500" /> OK
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Approval
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Failed
            </span>
          </div>
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-medium dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => setChartMode('area')}
              className={`rounded-md px-2 py-1 transition-colors ${
                chartMode === 'area'
                  ? 'bg-white text-cyan-700 shadow-sm dark:bg-[#10161d] dark:text-cyan-300'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              Area
            </button>
            <button
              type="button"
              onClick={() => setChartMode('bar')}
              className={`rounded-md px-2 py-1 transition-colors ${
                chartMode === 'bar'
                  ? 'bg-white text-cyan-700 shadow-sm dark:bg-[#10161d] dark:text-cyan-300'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              Bars
            </button>
          </div>
        </div>
      </div>

      <div className="h-64 w-full flex-1">
        <ResponsiveContainer width="100%" height="100%">
          {chartMode === 'area' ? (
            <AreaChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
              <defs>
                <linearGradient id="dhiyamiGradOk" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.42} />
                  <stop offset="95%" stopColor="#06b6d4" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="dhiyamiGradApp" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="dhiyamiGradErr" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#f43f5e" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
              <XAxis dataKey="label" tick={{ fill: axisColor, fontSize: 12 }} axisLine={false} tickLine={false} />
              <YAxis allowDecimals={false} tick={{ fill: axisColor, fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={tooltipStyle} />
              <Area type="monotone" dataKey="ok" name="Succeeded" stroke="#06b6d4" strokeWidth={2.2} fill="url(#dhiyamiGradOk)" />
              <Area type="monotone" dataKey="approval" name="Awaiting approval" stroke="#f59e0b" strokeWidth={2} fill="url(#dhiyamiGradApp)" />
              <Area type="monotone" dataKey="error" name="Failed / blocked" stroke="#f43f5e" strokeWidth={2} fill="url(#dhiyamiGradErr)" />
            </AreaChart>
          ) : (
            <BarChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
              <XAxis dataKey="label" tick={{ fill: axisColor, fontSize: 12 }} axisLine={false} tickLine={false} />
              <YAxis allowDecimals={false} tick={{ fill: axisColor, fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip cursor={{ fill: darkMode ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.04)' }} contentStyle={tooltipStyle} />
              <Bar dataKey="ok" stackId="a" name="Succeeded" fill="#06b6d4" />
              <Bar dataKey="approval" stackId="a" name="Awaiting approval" fill="#f59e0b" />
              <Bar dataKey="error" stackId="a" name="Failed / blocked" fill="#f43f5e" radius={[4, 4, 0, 0]} />
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

interface CapabilityVisualsProps {
  domains: DomainDistributionPoint[];
  reliabilityPct: number;
  compliancePct: number;
  darkMode: boolean;
}

export function CapabilityVisuals({
  domains,
  reliabilityPct,
  compliancePct,
  darkMode,
}: CapabilityVisualsProps) {
  const totalAgents = domains.reduce((s, d) => s + d.value, 0);
  const tooltipStyle = {
    backgroundColor: darkMode ? 'rgba(15, 23, 42, 0.94)' : 'rgba(255, 255, 255, 0.96)',
    border: `1px solid ${darkMode ? '#334155' : '#e2e8f0'}`,
    borderRadius: '10px',
    fontSize: '12px',
    color: darkMode ? '#f1f5f9' : '#0f172a',
  };

  const radialData = [
    { name: 'Compliance', value: compliancePct, fill: '#10b981' },
    { name: 'Reliability', value: reliabilityPct, fill: '#06b6d4' },
  ];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Donut chart: Specialist fleet distribution */}
      <section className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Specialist AI &amp; Security fleet
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Active agents across Security, AI/ML, Engineering &amp; Ops
            </p>
          </div>
          <span className="rounded-full bg-cyan-500/10 px-2.5 py-1 font-mono text-xs font-semibold text-cyan-700 dark:text-cyan-300">
            {totalAgents} agents
          </span>
        </div>

        <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-12">
          <div className="relative h-52 sm:col-span-6">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={domains}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={56}
                  outerRadius={82}
                  paddingAngle={3}
                  stroke="none"
                >
                  {domains.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={tooltipStyle} />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-100">
                {totalAgents}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Specialists</span>
            </div>
          </div>

          <div className="space-y-2 sm:col-span-6">
            {domains.map((d) => (
              <div key={d.name} className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: d.color }} />
                  {d.name}
                </span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {d.value}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Radial gauge: Reliability & Compliance */}
      <section className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]">
        <div className="mb-2">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            System health &amp; posture
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Execution reliability and compliance readiness rings
          </p>
        </div>

        <div className="flex items-center gap-4">
          <div className="h-48 w-48 shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <RadialBarChart
                cx="50%"
                cy="50%"
                innerRadius="42%"
                outerRadius="92%"
                barSize={14}
                data={radialData}
                startAngle={90}
                endAngle={-270}
              >
                <PolarAngleAxis type="number" domain={[0, 100]} angleAxisId={0} tick={false} />
                <RadialBar background={{ fill: darkMode ? '#1e293b' : '#f1f5f9' }} dataKey="value" cornerRadius={8} />
                <Tooltip contentStyle={tooltipStyle} />
              </RadialBarChart>
            </ResponsiveContainer>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <p className="text-slate-500 dark:text-slate-400">Run reliability</p>
              <p className="font-mono text-xl font-bold text-cyan-600 dark:text-cyan-400 tabular-nums">
                {reliabilityPct}%
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">Compliance posture</p>
              <p className="font-mono text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {compliancePct}%
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
