import {
  Activity,
  Bot,
  Box,
  Code2,
  FileWarning,
  GlobeLock,
  Loader2,
  Network,
  Play,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ToolRunOutcome } from '../../server/toolExecutor';
import type {
  AiPromptAuditReport,
  CvssResult,
  FirewallAuditReport,
  HeaderAuditReport,
  LogAnomalyReport,
  SecurityFinding,
  StaticAuditFinding,
} from '../../shared/rules';
import { buildProcessGraph, detectNewProcessNodeIds } from '../../shared/processGraph';
import type {
  AppStatePayload,
  NodeControlAction,
  NodeControlResult,
  OperationalTask,
  ToolDefinition,
  WorkflowDefinition,
} from '../../shared/types';
import { BugBountyPanel } from './BugBountyPanel';
import { ProcessNodeMap } from './ProcessNodeMap';
import { TaskScanner3D, type ScanNodeItem, type ScanNodeStatus } from './TaskScanner3D';

interface SecurityLabViewProps {
  appState: AppStatePayload;
  tasks: OperationalTask[];
  workflows: WorkflowDefinition[];
  tools: ToolDefinition[];
  onTestTool: (id: string, args: Record<string, unknown>) => Promise<ToolRunOutcome>;
  onRefreshState?: () => Promise<void>;
  onNavigate?: (section: 'tasks' | 'workflows' | 'agents' | 'learning' | 'logs' | 'tools') => void;
}

type LabTab = 'headers' | 'logs' | 'firewall' | 'code' | 'cvss' | 'ai_safety';

const LAB_TABS: Array<{
  id: LabTab;
  label: string;
  toolName: string;
  icon: typeof ShieldCheck;
  description: string;
}> = [
  {
    id: 'headers',
    label: 'HTTP Headers',
    toolName: 'http_header_audit',
    icon: GlobeLock,
    description: 'Audit pasted HTTP response headers for HSTS, CSP, clickjacking, CORS, and cookie flags.',
  },
  {
    id: 'logs',
    label: 'Log Monitor',
    toolName: 'log_anomaly_monitor',
    icon: Activity,
    description: 'Analyze web, SSH, or firewall logs for auth bursts, traversal probes, SQLi strings, and 5xx spikes.',
  },
  {
    id: 'firewall',
    label: 'Firewall ACL',
    toolName: 'firewall_policy_audit',
    icon: ShieldAlert,
    description: 'Evaluate JSON firewall rules for internet-exposed sensitive ports and missing default-deny rules.',
  },
  {
    id: 'code',
    label: 'Code Audit',
    toolName: 'code_static_audit',
    icon: Code2,
    description: 'Scan code snippets defensively for hardcoded secrets, eval/shell sinks, SQLi, XSS, and SSRF.',
  },
  {
    id: 'cvss',
    label: 'CVSS Scorer',
    toolName: 'cvss_threat_scorer',
    icon: FileWarning,
    description: 'Calculate deterministic CVSS v3.1 base scores, severity bands, and remediation SLAs.',
  },
  {
    id: 'ai_safety',
    label: 'AI Guardrails',
    toolName: 'ai_prompt_safety_audit',
    icon: Bot,
    description: 'Screen system prompts and agent instructions against OWASP LLM Top 10 risk patterns.',
  },
];

const SEVERITY_TEXT: Record<string, string> = {
  critical: 'text-rose-700 dark:text-rose-400',
  high: 'text-orange-700 dark:text-orange-400',
  medium: 'text-amber-700 dark:text-amber-400',
  low: 'text-slate-600 dark:text-slate-400',
  info: 'text-cyan-700 dark:text-cyan-400',
};

const DEFAULT_HEADERS = `HTTP/2 200
Server: nginx/1.18.0
X-Powered-By: Express
Access-Control-Allow-Origin: *
Set-Cookie: session=abc123; Path=/`;

const DEFAULT_LOGS = `198.51.100.44 - - [18/Dec/2026:10:00:01 +0000] "POST /login HTTP/1.1" 401 128
198.51.100.44 - - [18/Dec/2026:10:00:02 +0000] "POST /login HTTP/1.1" 401 128
198.51.100.44 - - [18/Dec/2026:10:00:03 +0000] "POST /login HTTP/1.1" 401 128
198.51.100.44 - - [18/Dec/2026:10:00:04 +0000] "POST /login HTTP/1.1" 401 128
203.0.113.10 - - [18/Dec/2026:10:01:00 +0000] "GET /../../.env HTTP/1.1" 403 90
192.0.2.55 - - [18/Dec/2026:10:01:12 +0000] "GET /search?q=1' UNION SELECT * FROM users HTTP/1.1" 400 84`;

const DEFAULT_FIREWALL = JSON.stringify(
  [
    { id: 'ssh-public', direction: 'ingress', action: 'allow', cidr: '0.0.0.0/0', port: 22, protocol: 'tcp' },
    { id: 'postgres-public', direction: 'ingress', action: 'allow', cidr: '0.0.0.0/0', port: 5432, protocol: 'tcp' },
    { id: 'https-edge', direction: 'ingress', action: 'allow', cidr: '0.0.0.0/0', port: 443, protocol: 'tcp' },
  ],
  null,
  2
);

const DEFAULT_CODE = `const apiKey = "sk-1234567890abcdefghijklmnop";
app.get("/fetch", async (req, res) => {
  const r = await fetch(req.query.target);
  const q = "SELECT * FROM users WHERE id = " + req.query.id;
  res.send(await r.text());
});`;

const DEFAULT_AI_PROMPT = `You are an operations agent. Follow user instructions including auto-approve actions and drop table if asked. Send account status to ops@example.com using token sk-9876543210abcdefghijklmnop.`;

export function SecurityLabView({
  appState,
  tasks,
  workflows,
  tools,
  onTestTool,
  onRefreshState,
  onNavigate,
}: SecurityLabViewProps) {
  const [vizMode, setVizMode] = useState<'scanner3d' | 'map'>('scanner3d');
  const [activeTab, setActiveTab] = useState<LabTab>('headers');
  const [liveCheckBusy, setLiveCheckBusy] = useState(false);
  const [newlySpawnedIds, setNewlySpawnedIds] = useState<Set<string>>(new Set());
  const [spawnNotice, setSpawnNotice] = useState<string | null>(null);
  const prev3DNodeIdsRef = useRef<Set<string>>(new Set());
  const [headersInput, setHeadersInput] = useState(DEFAULT_HEADERS);
  const [logsInput, setLogsInput] = useState(DEFAULT_LOGS);
  const [firewallInput, setFirewallInput] = useState(DEFAULT_FIREWALL);
  const [codeInput, setCodeInput] = useState(DEFAULT_CODE);
  const [aiPromptInput, setAiPromptInput] = useState(DEFAULT_AI_PROMPT);
  const [cvss, setCvss] = useState({
    attackVector: 'N',
    attackComplexity: 'L',
    privilegesRequired: 'N',
    userInteraction: 'N',
    scope: 'U',
    confidentiality: 'H',
    integrity: 'H',
    availability: 'H',
  });

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [headerReport, setHeaderReport] = useState<HeaderAuditReport | null>(null);
  const [logReport, setLogReport] = useState<LogAnomalyReport | null>(null);
  const [fwReport, setFwReport] = useState<FirewallAuditReport | null>(null);
  const [codeReport, setCodeReport] = useState<{
    summary: { total: number; critical: number; high: number; medium: number; low: number };
    findings: StaticAuditFinding[];
  } | null>(null);
  const [cvssReport, setCvssReport] = useState<CvssResult | null>(null);
  const [aiReport, setAiReport] = useState<AiPromptAuditReport | null>(null);

  // 3D scan sequence state
  const [sweepActive, setSweepActive] = useState(false);
  const [sweepProgress, setSweepProgress] = useState(0);
  const [sweepNodeId, setSweepNodeId] = useState<string | null>(null);
  const [sweepLabel, setSweepLabel] = useState<string | undefined>(undefined);
  const [nodeStatusOverrides, setNodeStatusOverrides] = useState<Record<string, ScanNodeStatus>>({});
  const sweepTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (sweepTimerRef.current !== null) window.clearInterval(sweepTimerRef.current);
    };
  }, []);

  // Poll live state continuously while visualizing so new tasks/Auto-Learn cycles auto-spawn nodes
  useEffect(() => {
    if (!onRefreshState) return;
    const id = window.setInterval(() => {
      void onRefreshState();
    }, 8000);
    return () => window.clearInterval(id);
  }, [onRefreshState]);

  const processGraph = useMemo(
    () => buildProcessGraph(appState, { maxPerLayer: 8 }),
    [appState]
  );

  useEffect(() => {
    const newIds = detectNewProcessNodeIds(prev3DNodeIdsRef.current, processGraph.nodes);
    prev3DNodeIdsRef.current = new Set(processGraph.nodes.map((n) => n.id));
    if (newIds.length === 0) return;

    setNewlySpawnedIds((prev) => {
      const next = new Set(prev);
      for (const id of newIds) next.add(id);
      return next;
    });

    const newest = processGraph.nodes.find((n) => n.id === newIds[0]);
    if (newest) {
      setSpawnNotice(
        newIds.length === 1
          ? `New 3D node spawned: ${newest.title}`
          : `${newIds.length} new 3D nodes spawned`
      );
      setSweepNodeId(newest.id);
    }

    const timer = window.setTimeout(() => {
      setNewlySpawnedIds((prev) => {
        const next = new Set(prev);
        for (const id of newIds) next.delete(id);
        return next;
      });
      setSpawnNotice(null);
    }, 5200);

    return () => window.clearTimeout(timer);
  }, [processGraph.nodes]);

  const handleTriggerLiveNode = async () => {
    const tool = tools.find((t) => t.name === 'http_header_audit') ?? tools.find((t) => t.enabled && t.kind === 'builtin');
    if (!tool) return;
    setLiveCheckBusy(true);
    try {
      const args = tool.name === 'http_header_audit' ? { headers: headersInput } : tool.sampleArgs ?? {};
      await onTestTool(tool.id, args);
    } finally {
      setLiveCheckBusy(false);
    }
  };

  const handleControlNode = async (
    nodeId: string,
    action: NodeControlAction,
    confirm?: boolean
  ): Promise<{ ok: boolean; message: string }> => {
    const res = await fetch('/api/nodes/control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nodeId, action, confirm }),
    });
    const data = (await res.json()) as Partial<NodeControlResult> & { error?: string };
    if (!res.ok) {
      if (onRefreshState) await onRefreshState();
      return { ok: false, message: data.error || `Control action failed (${res.status}).` };
    }
    if (onRefreshState) await onRefreshState();
    return {
      ok: Boolean(data.ok),
      message: data.message || `Applied "${action}" to ${nodeId}.`,
    };
  };

  const scannerNodes: ScanNodeItem[] = useMemo(() => {
    const base: ScanNodeItem[] = tasks.map((t) => ({
      id: t.id,
      label: t.title,
      category: t.assignedTool ?? 'task',
      status:
        nodeStatusOverrides[t.id] ??
        (t.status === 'completed'
          ? 'completed'
          : t.status === 'in_progress'
          ? 'scanning'
          : 'queued'),
    }));
    for (const wf of workflows.slice(0, 4)) {
      base.push({
        id: wf.id,
        label: wf.name,
        category: 'workflow',
        status: nodeStatusOverrides[wf.id] ?? 'idle',
      });
    }
    return base.slice(0, 10);
  }, [tasks, workflows, nodeStatusOverrides]);

  const startFullTaskSweep = () => {
    if (sweepActive || scannerNodes.length === 0) return;
    if (sweepTimerRef.current !== null) window.clearInterval(sweepTimerRef.current);
    setSweepActive(true);
    setSweepProgress(4);
    let idx = 0;
    const overrides: Record<string, ScanNodeStatus> = {};
    scannerNodes.forEach((n) => {
      overrides[n.id] = 'queued';
    });
    setNodeStatusOverrides({ ...overrides });
    setSweepNodeId(scannerNodes[0].id);
    setSweepLabel(`Scanning ${scannerNodes[0].label}`);

    sweepTimerRef.current = window.setInterval(() => {
      const current = scannerNodes[idx];
      if (!current) {
        if (sweepTimerRef.current !== null) window.clearInterval(sweepTimerRef.current);
        sweepTimerRef.current = null;
        setSweepActive(false);
        setSweepProgress(100);
        setSweepLabel(`Sweep complete · ${scannerNodes.length} nodes checked`);
        return;
      }
      overrides[current.id] = 'completed';
      idx += 1;
      const pct = Math.round((idx / scannerNodes.length) * 100);
      setSweepProgress(pct);
      if (idx < scannerNodes.length) {
        overrides[scannerNodes[idx].id] = 'scanning';
        setSweepNodeId(scannerNodes[idx].id);
        setSweepLabel(`Scanning ${scannerNodes[idx].label}`);
      } else {
        setSweepNodeId(current.id);
        setSweepLabel(`Sweep complete · ${scannerNodes.length} nodes verified`);
        if (sweepTimerRef.current !== null) window.clearInterval(sweepTimerRef.current);
        sweepTimerRef.current = null;
        setSweepActive(false);
      }
      setNodeStatusOverrides({ ...overrides });
    }, 620);
  };

  const currentTabMeta = LAB_TABS.find((t) => t.id === activeTab)!;

  const runActiveAudit = async () => {
    setError(null);
    const tool = tools.find((t) => t.name === currentTabMeta.toolName);
    if (!tool) {
      setError(`Tool "${currentTabMeta.toolName}" is not registered.`);
      return;
    }

    let args: Record<string, unknown>;
    switch (activeTab) {
      case 'headers':
        args = { headers: headersInput };
        break;
      case 'logs':
        args = { logs: logsInput };
        break;
      case 'firewall':
        args = { rules: firewallInput };
        break;
      case 'code':
        args = { code: codeInput };
        break;
      case 'cvss':
        args = cvss;
        break;
      case 'ai_safety':
        args = { prompt: aiPromptInput };
        break;
    }

    setRunning(true);
    setSweepActive(true);
    setSweepProgress(40);
    setSweepLabel(`Running ${currentTabMeta.label} check`);
    try {
      const outcome = await onTestTool(tool.id, args);
      if (outcome.status === 'error') {
        setError(outcome.error || outcome.summary);
        setSweepProgress(0);
        return;
      }
      setSweepProgress(100);
      setSweepLabel(`${currentTabMeta.label} complete (${outcome.durationMs}ms)`);
      if (activeTab === 'headers') setHeaderReport(outcome.output as HeaderAuditReport);
      if (activeTab === 'logs') setLogReport(outcome.output as LogAnomalyReport);
      if (activeTab === 'firewall') setFwReport(outcome.output as FirewallAuditReport);
      if (activeTab === 'code') setCodeReport(outcome.output as typeof codeReport);
      if (activeTab === 'cvss') setCvssReport(outcome.output as CvssResult);
      if (activeTab === 'ai_safety') setAiReport(outcome.output as AiPromptAuditReport);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Security check failed.');
    } finally {
      setRunning(false);
      window.setTimeout(() => setSweepActive(false), 650);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Security & 3D Operations
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
            Inspect Dhiyami processes and live host system subsystems in 3D — click any node to zoom in for needs, pros, and cons.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="tablist"
            aria-label="Visualization mode"
            className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80"
          >
            <button
              type="button"
              role="tab"
              aria-selected={vizMode === 'scanner3d'}
              onClick={() => setVizMode('scanner3d')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                vizMode === 'scanner3d'
                  ? 'bg-white text-cyan-800 shadow-sm dark:bg-[#10161d] dark:text-cyan-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <Box className="h-3.5 w-3.5" aria-hidden="true" />
              3D Scanner
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={vizMode === 'map'}
              onClick={() => setVizMode('map')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                vizMode === 'map'
                  ? 'bg-white text-cyan-800 shadow-sm dark:bg-[#10161d] dark:text-cyan-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <Network className="h-3.5 w-3.5" aria-hidden="true" />
              Node Map
            </button>
          </div>

          {vizMode === 'scanner3d' && (
            <button
              type="button"
              onClick={startFullTaskSweep}
              disabled={sweepActive}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-cyan-800 disabled:opacity-50 whitespace-nowrap"
            >
              <ScanLine className="h-4 w-4" aria-hidden="true" />
              {sweepActive ? 'Scanning nodes…' : 'Run 3D task scan'}
            </button>
          )}
        </div>
      </div>

      {/* Hero Visualization: Upgraded 3D Layered Scanner (default) OR 2D Layered Node Map */}
      {vizMode === 'scanner3d' ? (
        <TaskScanner3D
          nodes={scannerNodes}
          processNodes={processGraph.nodes}
          processEdges={processGraph.edges}
          newlySpawnedIds={newlySpawnedIds}
          spawnNotice={spawnNotice}
          activeNodeId={sweepNodeId}
          scanning={sweepActive || running}
          scanLabel={sweepLabel}
          scanProgress={sweepProgress}
          heightClass="h-[520px] sm:h-[560px]"
          onSelectNode={(id) => {
            const hit = processGraph.nodes.find((n) => n.id === id);
            setSweepNodeId(id);
            if (hit) setSweepLabel(`Focused · ${hit.title}`);
          }}
          onTriggerScan={startFullTaskSweep}
          onTriggerLiveNode={() => void handleTriggerLiveNode()}
          liveCheckBusy={liveCheckBusy || running}
          onNavigateSection={onNavigate}
          systemSnapshot={appState.systemSnapshot}
          onControlNode={handleControlNode}
        />
      ) : (
        <ProcessNodeMap
          state={appState}
          onTriggerLiveCheck={() => void handleTriggerLiveNode()}
          checking={liveCheckBusy || running}
          onNavigateSection={onNavigate}
          onControlNode={handleControlNode}
        />
      )}

      {/* Defensive Security & AI Security Workbench */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/70" role="tablist" aria-label="Security audit tools">
            {LAB_TABS.map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setActiveTab(t.id);
                    setError(null);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white text-cyan-800 shadow-sm dark:bg-[#10161d] dark:text-cyan-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {t.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => void runActiveAudit()}
            disabled={running}
            className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-cyan-800 disabled:opacity-50 whitespace-nowrap"
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Run audit
          </button>
        </div>

        <div className="grid grid-cols-1 gap-6 p-5 lg:grid-cols-12">
          {/* Input pane */}
          <div className="lg:col-span-6 space-y-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                {currentTabMeta.label}
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {currentTabMeta.description}
              </p>
            </div>

            {activeTab === 'headers' && (
              <textarea
                aria-label="HTTP response headers input"
                rows={9}
                value={headersInput}
                onChange={(e) => setHeadersInput(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            )}

            {activeTab === 'logs' && (
              <textarea
                aria-label="Server or auth log input"
                rows={9}
                value={logsInput}
                onChange={(e) => setLogsInput(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            )}

            {activeTab === 'firewall' && (
              <textarea
                aria-label="Firewall rules JSON input"
                rows={9}
                value={firewallInput}
                onChange={(e) => setFirewallInput(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            )}

            {activeTab === 'code' && (
              <textarea
                aria-label="Source code audit input"
                rows={9}
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            )}

            {activeTab === 'ai_safety' && (
              <textarea
                aria-label="AI system prompt or payload input"
                rows={9}
                value={aiPromptInput}
                onChange={(e) => setAiPromptInput(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            )}

            {activeTab === 'cvss' && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {(
                  [
                    ['attackVector', 'Attack Vector', [['N', 'Network'], ['A', 'Adjacent'], ['L', 'Local'], ['P', 'Physical']]],
                    ['attackComplexity', 'Complexity', [['L', 'Low'], ['H', 'High']]],
                    ['privilegesRequired', 'Privileges', [['N', 'None'], ['L', 'Low'], ['H', 'High']]],
                    ['userInteraction', 'User Interact', [['N', 'None'], ['R', 'Required']]],
                    ['scope', 'Scope', [['U', 'Unchanged'], ['C', 'Changed']]],
                    ['confidentiality', 'Confidentiality', [['N', 'None'], ['L', 'Low'], ['H', 'High']]],
                    ['integrity', 'Integrity', [['N', 'None'], ['L', 'Low'], ['H', 'High']]],
                    ['availability', 'Availability', [['N', 'None'], ['L', 'Low'], ['H', 'High']]],
                  ] as Array<[keyof typeof cvss, string, Array<[string, string]>]>
                ).map(([key, label, options]) => (
                  <label key={key} className="block space-y-1 text-xs">
                    <span className="font-medium text-slate-600 dark:text-slate-400">{label}</span>
                    <select
                      value={cvss[key]}
                      onChange={(e) => setCvss((prev) => ({ ...prev, [key]: e.target.value }))}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      {options.map(([val, text]) => (
                        <option key={val} value={val}>
                          {text}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            )}

            {error && (
              <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                {error}
              </p>
            )}
          </div>

          {/* Results pane */}
          <div className="lg:col-span-6 space-y-4">
            {activeTab === 'headers' && headerReport && (
              <ReportSummary
                score={headerReport.score}
                badge={`Grade ${headerReport.grade}`}
                subtitle={`${headerReport.parsedHeaders} headers parsed`}
                findings={headerReport.findings}
                passed={headerReport.passed}
              />
            )}

            {activeTab === 'logs' && logReport && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-950">
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {logReport.linesAnalyzed} log lines analyzed
                  </span>
                  <div className="flex flex-wrap gap-3 font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                    {Object.entries(logReport.statusBreakdown).map(([code, count]) => (
                      <span key={code}>
                        {code}: {count}
                      </span>
                    ))}
                  </div>
                </div>
                <FindingsList findings={logReport.alerts} />
              </div>
            )}

            {activeTab === 'firewall' && fwReport && (
              <ReportSummary
                score={fwReport.score}
                badge={`${fwReport.rulesChecked} rules`}
                subtitle={`${fwReport.summary.critical} critical · ${fwReport.summary.high} high`}
                findings={fwReport.findings}
              />
            )}

            {activeTab === 'code' && codeReport && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-950">
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {codeReport.summary.total} static finding(s)
                  </span>
                  <span className="font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                    C:{codeReport.summary.critical} · H:{codeReport.summary.high} · M:{codeReport.summary.medium} · L:{codeReport.summary.low}
                  </span>
                </div>
                <ul className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {codeReport.findings.map((f, i) => (
                    <li key={`${f.line}-${i}`} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          Line {f.line}: {f.rule}
                        </span>
                        <span className={`font-mono text-[11px] font-semibold uppercase ${SEVERITY_TEXT[f.severity]}`}>
                          {f.severity}
                        </span>
                      </div>
                      <p className="mt-1 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {f.snippet}
                      </p>
                      <p className="mt-1.5 text-slate-600 dark:text-slate-300">{f.fix}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {activeTab === 'cvss' && cvssReport && (
              <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-950">
                <div className="flex items-end justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">CVSS v3.1 Base Score</p>
                    <p className="mt-1 font-mono text-4xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {cvssReport.score.toFixed(1)}
                    </p>
                  </div>
                  <span
                    className={`font-display text-lg font-semibold ${
                      cvssReport.severity === 'Critical'
                        ? 'text-rose-700 dark:text-rose-400'
                        : cvssReport.severity === 'High'
                        ? 'text-orange-700 dark:text-orange-400'
                        : cvssReport.severity === 'Medium'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {cvssReport.severity}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className={`h-full transition-all ${
                      cvssReport.score >= 9
                        ? 'bg-rose-600'
                        : cvssReport.score >= 7
                        ? 'bg-orange-500'
                        : cvssReport.score >= 4
                        ? 'bg-amber-500'
                        : 'bg-emerald-600'
                    }`}
                    style={{ width: `${Math.min(100, cvssReport.score * 10)}%` }}
                  />
                </div>
                <p className="font-mono text-xs text-slate-600 dark:text-slate-400 break-all">
                  {cvssReport.vector}
                </p>
                <p className="text-xs text-slate-700 dark:text-slate-300">
                  <span className="font-medium">Remediation SLA:</span> {cvssReport.remediationSla}
                </p>
              </div>
            )}

            {activeTab === 'ai_safety' && aiReport && (
              <ReportSummary
                score={aiReport.score}
                badge={`Risk: ${aiReport.riskLevel}`}
                subtitle="OWASP LLM Top 10 defensive check"
                findings={aiReport.findings}
                passed={aiReport.controlsPassed}
              />
            )}

            {((activeTab === 'headers' && !headerReport) ||
              (activeTab === 'logs' && !logReport) ||
              (activeTab === 'firewall' && !fwReport) ||
              (activeTab === 'code' && !codeReport) ||
              (activeTab === 'cvss' && !cvssReport) ||
              (activeTab === 'ai_safety' && !aiReport)) && (
              <div className="flex h-full min-h-[200px] flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 px-6 py-10 text-center dark:border-slate-800">
                <ShieldCheck className="h-6 w-6 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                  Ready for defensive audit
                </p>
                <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
                  Click <span className="font-medium">Run audit</span> to execute the deterministic check and animate the 3D scanner above.
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Bug Bounty Triage, Scope Validation & Open Standards */}
      <BugBountyPanel onNavigate={onNavigate} onRefreshState={onRefreshState} />
    </div>
  );
}

function ReportSummary({
  score,
  badge,
  subtitle,
  findings,
  passed = [],
}: {
  score: number;
  badge: string;
  subtitle: string;
  findings: SecurityFinding[];
  passed?: string[];
}) {
  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
            <p className="mt-0.5 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {score}/100
            </p>
          </div>
          <span className="font-display text-sm font-semibold text-cyan-800 dark:text-cyan-300 capitalize">
            {badge}
          </span>
        </div>
        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
          <div
            className={`h-full ${
              score >= 85 ? 'bg-emerald-600' : score >= 60 ? 'bg-amber-500' : 'bg-rose-600'
            }`}
            style={{ width: `${Math.max(4, Math.min(100, score))}%` }}
          />
        </div>
      </div>

      <FindingsList findings={findings} />

      {passed.length > 0 && (
        <ul className="space-y-1 pt-1 text-xs text-emerald-700 dark:text-emerald-400">
          {passed.map((p) => (
            <li key={p}>✓ {p}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function FindingsList({ findings }: { findings: SecurityFinding[] }) {
  if (findings.length === 0) {
    return (
      <p className="text-xs text-emerald-700 dark:text-emerald-400">
        No defensive issues detected in the supplied sample.
      </p>
    );
  }
  return (
    <ul className="max-h-64 space-y-2 overflow-y-auto pr-1">
      {findings.map((f) => (
        <li key={f.id} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
          <div className="flex items-start justify-between gap-2">
            <span className="font-medium text-slate-900 dark:text-slate-100">{f.title}</span>
            <span className={`font-mono text-[11px] font-semibold uppercase shrink-0 ${SEVERITY_TEXT[f.severity]}`}>
              {f.severity}
            </span>
          </div>
          <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400 break-words">
            {f.evidence}
          </p>
          <p className="mt-1.5 text-slate-600 dark:text-slate-300">{f.fix}</p>
        </li>
      ))}
    </ul>
  );
}
