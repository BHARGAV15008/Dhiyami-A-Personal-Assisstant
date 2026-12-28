import { useMemo, useState } from 'react';
import {
  Shield,
  Brain,
  Wrench,
  FileSearch,
  FileText,
  Search,
  ChevronDown,
  ChevronRight,
  Play,
  Plus,
  Check,
  Download,
  Printer,
  Trash2,
  AlertTriangle,
  Loader2,
  Copy,
  Sparkles,
  Layers,
  Globe,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  ALL_SECURITY_AGENTS,
  ALL_SECURITY_TOOLS,
  AGENT_BY_ID,
  AIML_AGENT_GROUPS,
  AIML_TOOL_GROUPS,
  CATALOG_COUNTS,
  CYBER_AGENT_GROUPS,
  CYBER_TOOL_GROUPS,
  TOOL_BY_ID,
  type CatalogAgent,
  type CatalogTool,
  type SuiteDomain,
} from '../data/securityCatalog';
import {
  countFindings,
  formatReportMarkdown,
  loadScanReports,
  runLocalStaticScan,
  saveScanReports,
  scoreFindings,
  triggerFileDownload,
  type FindingSeverity,
  type ScanFinding,
  type ScanReport,
} from '../lib/securityScanner';
import { createManagedAgent } from '../lib/api';
import { useDebouncedValue } from '../hooks/useDebouncedValue';

type HubTab = 'agents' | 'tools' | 'scanner' | 'reports';

const SEVERITY_COLORS: Record<FindingSeverity, string> = {
  critical: '#ef4444',
  high: '#f97316',
  medium: '#f59e0b',
  low: '#38bdf8',
  info: '#94a3b8',
};

const SAMPLE_SNIPPETS: Array<{ label: string; domain: SuiteDomain; target: string; code: string }> = [
  {
    label: 'Express API (Secrets + SQLi + CORS)',
    domain: 'cyber',
    target: 'api/users.ts',
    code: `import express from 'express';
import cors from 'cors';
const app = express();
const API_KEY = "sk-live-example1234567890secret";
app.use(cors({ origin: '*', credentials: true }));

app.get('/users', async (req, res) => {
  try {
    const q = "SELECT * FROM users WHERE email = '" + req.query.email + "'";
    const rows = await db.query(q);
    res.json(rows);
  } catch (err) {
    res.status(500).send(err.stack);
  }
});`,
  },
  {
    label: 'Dockerfile + Kubernetes',
    domain: 'cyber',
    target: 'deploy/app-k8s.yaml',
    code: `FROM node:latest
USER root
EXPOSE 8080
---
apiVersion: v1
kind: Pod
spec:
  hostNetwork: true
  containers:
    - name: web
      image: myorg/web:latest
      securityContext:
        privileged: true
        runAsUser: 0`,
  },
  {
    label: 'Cloud IAM + Network ACL',
    domain: 'cyber',
    target: 'infra/iam-policy.json',
    code: `{
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "*",
      "Resource": "*"
    }
  ],
  "IngressCidr": "0.0.0.0/0",
  "TlsEndpoint": "http://internal-api.example.com/v1/sync"
}`,
  },
  {
    label: 'Python AI/ML Pipeline',
    domain: 'aiml',
    target: 'ml/train_pipeline.py',
    code: `import torch, pickle, requests
model = torch.load("weights.pt")
system_prompt = f"You are helpful. User said: {user_input}"
sample_email = "alice.johnson@example.com"
resp = requests.get("http://metrics.internal/log", verify=False)
# AutoModel.from_pretrained("org/model", trust_remote_code=True)`,
  },
  {
    label: 'HTTP Headers & HTML Markup',
    domain: 'cyber',
    target: 'response-headers.txt',
    code: `Server: nginx/1.18.0
X-Powered-By: Express 4.18.2
Content-Security-Policy: default-src 'self' 'unsafe-inline'
Access-Control-Allow-Origin: *
Set-Cookie: session=abc123; Path=/
<script src="https://cdn.example.com/lib.js"></script>
<a href="https://external.example.com" target="_blank">External</a>
<form action="http://example.com/login"></form>`,
  },
];

export function SecurityHubPage() {
  const [tab, setTab] = useState<HubTab>('agents');
  const [domainFilter, setDomainFilter] = useState<'all' | SuiteDomain>('all');
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [deployingId, setDeployingId] = useState<string | null>(null);
  const [deployedIds, setDeployedIds] = useState<Record<string, boolean>>({});

  // Scanner state
  const [selectedAgentId, setSelectedAgentId] = useState<string>(ALL_SECURITY_AGENTS[0].id);
  const [selectedToolIds, setSelectedToolIds] = useState<string[]>(
    ALL_SECURITY_AGENTS[0].recommendedToolIds,
  );
  const [targetName, setTargetName] = useState('api/users.ts');
  const [scanInput, setScanInput] = useState(SAMPLE_SNIPPETS[0].code);
  const [scanMode, setScanMode] = useState<'artifact' | 'url'>('artifact');
  const [siteUrl, setSiteUrl] = useState('');
  const [siteAuthorized, setSiteAuthorized] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const debouncedSearch = useDebouncedValue(search, 180);

  // Reports state
  const [reports, setReports] = useState<ScanReport[]>(() => loadScanReports());
  const [activeReportId, setActiveReportId] = useState<string | null>(
    () => loadScanReports()[0]?.id || null,
  );

  const selectedAgent = AGENT_BY_ID[selectedAgentId] || ALL_SECURITY_AGENTS[0];
  const activeReport = reports.find((r) => r.id === activeReportId) || reports[0] || null;

  const toggleGroup = (key: string) => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const agentGroups = useMemo(() => {
    const base =
      domainFilter === 'cyber'
        ? CYBER_AGENT_GROUPS
        : domainFilter === 'aiml'
          ? AIML_AGENT_GROUPS
          : [...CYBER_AGENT_GROUPS, ...AIML_AGENT_GROUPS];
    const q = debouncedSearch.trim().toLowerCase();
    if (!q) return base;
    return base
      .map((g) => ({
        ...g,
        items: g.items.filter(
          (a) =>
            a.name.toLowerCase().includes(q) ||
            a.category.toLowerCase().includes(q) ||
            a.role.toLowerCase().includes(q) ||
            a.description.toLowerCase().includes(q) ||
            a.focusAreas.some((f) => f.toLowerCase().includes(q)),
        ),
      }))
      .filter((g) => g.items.length > 0);
  }, [domainFilter, debouncedSearch]);

  const toolGroups = useMemo(() => {
    const base =
      domainFilter === 'cyber'
        ? CYBER_TOOL_GROUPS
        : domainFilter === 'aiml'
          ? AIML_TOOL_GROUPS
          : [...CYBER_TOOL_GROUPS, ...AIML_TOOL_GROUPS];
    const q = debouncedSearch.trim().toLowerCase();
    if (!q) return base;
    return base
      .map((g) => ({
        ...g,
        items: g.items.filter(
          (t) =>
            t.name.toLowerCase().includes(q) ||
            t.category.toLowerCase().includes(q) ||
            t.purpose.toLowerCase().includes(q) ||
            t.tags.some((tag) => tag.toLowerCase().includes(q)) ||
            t.checks.some((c) => c.toLowerCase().includes(q)),
        ),
      }))
      .filter((g) => g.items.length > 0);
  }, [domainFilter, debouncedSearch]);

  const openScannerWithAgent = (agent: CatalogAgent) => {
    setSelectedAgentId(agent.id);
    setSelectedToolIds(agent.recommendedToolIds);
    setTab('scanner');
  };

  const addToolToScanner = (tool: CatalogTool) => {
    setSelectedToolIds((prev) => (prev.includes(tool.id) ? prev : [...prev, tool.id]));
    setTab('scanner');
    toast.success(`Added ${tool.name} to Live Scanner`);
  };

  const handleDeployAgent = async (agent: CatalogAgent) => {
    setDeployingId(agent.id);
    try {
      await createManagedAgent({
        name: agent.name,
        agent_type: agent.domain === 'cyber' ? 'cybersecurity' : 'aiml',
        template_id: agent.id,
        config: {
          category: agent.category,
          role: agent.role,
          description: agent.description,
          focus_areas: agent.focusAreas,
          tools: agent.recommendedToolIds,
          model: 'gemini-3.5-flash-lite',
          system_prompt: `You are ${agent.name} (${agent.role}). Focus areas: ${agent.focusAreas.join(', ')}. Operate strictly defensively and return structured findings with remediation steps.`,
        },
      });
      setDeployedIds((prev) => ({ ...prev, [agent.id]: true }));
      toast.success(`Deployed "${agent.name}" to Agents`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not deploy agent');
    } finally {
      setDeployingId(null);
    }
  };

  const runScan = async (useAi: boolean) => {
    const content = scanInput.trim();
    if (!content) {
      toast.error('Paste code, config, logs, or prompts to scan.');
      return;
    }

    setScanning(true);
    try {
      const staticFindings = runLocalStaticScan(content);
      const toolNames = selectedToolIds.map((id) => TOOL_BY_ID[id]?.name).filter(Boolean) as string[];
      let combinedFindings: ScanFinding[] = [...staticFindings];
      let summary = staticFindings.length
        ? `Local static scan detected ${staticFindings.length} defensive finding${staticFindings.length > 1 ? 's' : ''} across the provided artifact.`
        : 'Local static scan found no known risky patterns in the provided artifact.';
      let recommendations: string[] = staticFindings.length
        ? Array.from(new Set(staticFindings.slice(0, 5).map((f) => f.remediation)))
        : ['Maintain regular static analysis, dependency pinning, and least-privilege reviews.'];
      let engine: ScanReport['engine'] = 'static';
      let modelUsed: string | undefined;
      let aiNote: string | undefined;

      if (useAi) {
        try {
          const res = await fetch('/api/security-suite/scan', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              content,
              targetName: targetName.trim() || 'Provided Artifact',
              agentName: selectedAgent.name,
              agentRole: selectedAgent.role,
              domain: selectedAgent.domain,
              tools: toolNames,
            }),
          });
          if (res.ok) {
            const data = (await res.json()) as {
              modelUsed?: string;
              summary?: string;
              findings?: Array<Partial<ScanFinding>>;
              recommendations?: string[];
            };
            engine = 'ai+static';
            modelUsed = data.modelUsed;
            if (data.summary) summary = data.summary;
            if (Array.isArray(data.recommendations) && data.recommendations.length) {
              recommendations = data.recommendations;
            }
            const aiFindings: ScanFinding[] = (data.findings || []).map((f, idx) => ({
              id: `ai-${idx + 1}`,
              severity: (['critical', 'high', 'medium', 'low', 'info'].includes(String(f.severity))
                ? f.severity
                : 'medium') as FindingSeverity,
              title: String(f.title || 'AI Audit Finding'),
              category: String(f.category || selectedAgent.category),
              cwe: f.cwe ? String(f.cwe) : undefined,
              owasp: f.owasp ? String(f.owasp) : undefined,
              line: typeof f.line === 'number' && f.line > 0 ? f.line : undefined,
              snippet: f.snippet ? String(f.snippet).slice(0, 140) : undefined,
              impact: String(f.impact || 'Review and harden this section.'),
              remediation: String(f.remediation || 'Apply defensive best practices.'),
              toolName: String(f.toolName || selectedAgent.name),
              source: 'ai',
            }));
            // Deduplicate titles against static findings
            const existingTitles = new Set(staticFindings.map((s) => `${s.line || 0}:${s.title.toLowerCase()}`));
            const uniqueAi = aiFindings.filter(
              (a) => !existingTitles.has(`${a.line || 0}:${a.title.toLowerCase()}`),
            );
            const order: Record<FindingSeverity, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
            combinedFindings = [...staticFindings, ...uniqueAi].sort(
              (a, b) => order[a.severity] - order[b.severity],
            );
          } else {
            const errBody = await res.json().catch(() => ({} as { error?: string }));
            aiNote = errBody.error || 'AI scan unavailable — showing deterministic static findings.';
          }
        } catch {
          aiNote = 'Could not reach AI scan endpoint — showing deterministic static findings.';
        }
      }

      const { score, grade } = scoreFindings(combinedFindings);
      const report: ScanReport = {
        id: `rpt-${Date.now().toString(36)}`,
        createdAt: Date.now(),
        targetName: targetName.trim() || 'Provided Artifact',
        agentId: selectedAgent.id,
        agentName: selectedAgent.name,
        domain: selectedAgent.domain,
        toolsUsed: toolNames,
        engine,
        modelUsed,
        score,
        grade,
        summary,
        findings: combinedFindings,
        counts: countFindings(combinedFindings),
        recommendations,
        aiNote,
      };

      const next = [report, ...reports].slice(0, 40);
      setReports(next);
      saveScanReports(next);
      setActiveReportId(report.id);
      setTab('reports');
      toast.success(`Scan complete: Grade ${grade} (${score}/100) · ${combinedFindings.length} finding(s)`);
    } finally {
      setScanning(false);
    }
  };

  const runPassiveWebsiteAudit = async () => {
    const cleanUrl = siteUrl.trim();
    if (!cleanUrl || !/^https?:\/\/\S+/i.test(cleanUrl)) {
      const msg = 'Enter a valid public website URL starting with https:// or http://';
      setUrlError(msg);
      toast.error(msg);
      return;
    }
    if (!siteAuthorized) {
      const msg = 'Confirm ownership or written permission before running the passive check.';
      setUrlError(msg);
      toast.error(msg);
      return;
    }
    setUrlError(null);
    setScanning(true);
    try {
      const res = await fetch('/api/security-suite/passive-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: cleanUrl, authorized: true }),
      });
      const data = await res.json().catch(() => ({} as Record<string, unknown>));
      if (!res.ok) {
        const msg = String((data as { error?: string }).error || `Audit failed (${res.status})`);
        setUrlError(msg);
        toast.error(msg);
        return;
      }
      const typed = data as {
        targetUrl: string;
        httpStatus: number;
        headersObserved: Record<string, string>;
        score: number;
        grade: ScanReport['grade'];
        summary: string;
        findings: ScanFinding[];
        recommendations: string[];
      };
      const report: ScanReport = {
        id: `web-${Date.now().toString(36)}`,
        createdAt: Date.now(),
        targetName: typed.targetUrl,
        agentId: 'cyber-agent-security-headers-inspector',
        agentName: 'Security Headers Inspector',
        domain: 'cyber',
        toolsUsed: ['Security Headers Auditor', 'CSP Policy Linter', 'Cookie Flag Auditor', 'CDN SRI Integrity Checker'],
        engine: 'static',
        score: typed.score,
        grade: typed.grade,
        summary: typed.summary,
        findings: typed.findings || [],
        counts: countFindings(typed.findings || []),
        recommendations: typed.recommendations || [],
        headersObserved: typed.headersObserved,
      };
      const next = [report, ...reports].slice(0, 40);
      setReports(next);
      saveScanReports(next);
      setActiveReportId(report.id);
      setTab('reports');
      toast.success(`Passive audit complete: Grade ${report.grade} (${report.score}/100)`);
    } catch {
      const msg = 'Could not reach passive audit endpoint.';
      setUrlError(msg);
      toast.error(msg);
    } finally {
      setScanning(false);
    }
  };

  const deleteReport = (id: string) => {
    const prev = reports;
    const removed = prev.find((r) => r.id === id);
    const next = prev.filter((r) => r.id !== id);
    setReports(next);
    saveScanReports(next);
    if (activeReportId === id) setActiveReportId(next[0]?.id || null);
    if (removed) {
      toast('Report deleted', {
        description: removed.targetName,
        action: {
          label: 'Undo',
          onClick: () => {
            setReports(prev);
            saveScanReports(prev);
            setActiveReportId(removed.id);
          },
        },
      });
    }
  };

  const copyText = (text: string, label: string) => {
    navigator.clipboard?.writeText(text).then(
      () => toast.success(`Copied ${label}`),
      () => toast.error('Copy failed'),
    );
  };

  const toggleToolSelection = (id: string) => {
    setSelectedToolIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const domainAccent = (d: SuiteDomain) => (d === 'cyber' ? '#22d3ee' : '#a78bfa');

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8">
      <div className="max-w-7xl mx-auto space-y-5 pb-10">
        {/* Header & KPI Totals */}
        <div
          className="rounded-2xl p-5 md:p-6 space-y-4"
          style={{
            background: 'linear-gradient(135deg, color-mix(in srgb, var(--color-accent) 12%, var(--color-surface)), var(--color-surface))',
            border: '1px solid var(--color-border)',
          }}
        >
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--color-accent)' }}>
                <Shield size={14} />
                <span>Grouped Defensive Security &amp; AI/ML Suite</span>
              </div>
              <h1 className="text-2xl font-bold tracking-tight mt-0.5" style={{ color: 'var(--color-text)' }}>
                Security &amp; AI Hub
              </h1>
              <p className="text-xs sm:text-sm max-w-2xl mt-1" style={{ color: 'var(--color-text-secondary)' }}>
                Browse grouped defensive cybersecurity and AI/ML agents and tools, run real static + AI audits on code, configs, Dockerfiles, logs, or prompts, and export structured scan reports.
              </p>
            </div>
            <button
              onClick={() => setTab('scanner')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold cursor-pointer shrink-0 self-start md:self-auto"
              style={{ background: 'var(--color-accent)', color: 'var(--color-on-accent)' }}
            >
              <FileSearch size={15} />
              Launch Live Scanner
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {[
              { label: 'Cybersecurity Agents', value: CATALOG_COUNTS.cyberAgents, sub: `${CATALOG_COUNTS.cyberAgentGroups} groups`, color: '#22d3ee' },
              { label: 'AI / ML Agents', value: CATALOG_COUNTS.aimlAgents, sub: `${CATALOG_COUNTS.aimlAgentGroups} groups`, color: '#a78bfa' },
              { label: 'Cybersecurity Tools', value: CATALOG_COUNTS.cyberTools, sub: `${CATALOG_COUNTS.cyberToolGroups} groups`, color: '#34d399' },
              { label: 'AI / ML Tools', value: CATALOG_COUNTS.aimlTools, sub: `${CATALOG_COUNTS.aimlToolGroups} groups`, color: '#f472b6' },
              { label: 'Saved Scan Reports', value: reports.length, sub: 'Export MD / JSON', color: '#f59e0b' },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="rounded-xl px-3.5 py-2.5"
                style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
              >
                <div className="text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>
                  {kpi.label}
                </div>
                <div className="text-xl font-bold mt-0.5" style={{ color: kpi.color }}>
                  {kpi.value}
                </div>
                <div className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>
                  {kpi.sub}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Navigation Tabs + Filters */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div
            className="inline-flex flex-wrap rounded-xl p-1 gap-1"
            style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
          >
            {(
              [
                { id: 'agents', icon: Shield, label: `Agents (${ALL_SECURITY_AGENTS.length})` },
                { id: 'tools', icon: Wrench, label: `Tools (${ALL_SECURITY_TOOLS.length})` },
                { id: 'scanner', icon: FileSearch, label: 'Live Scanner' },
                { id: 'reports', icon: FileText, label: `Reports (${reports.length})` },
              ] as Array<{ id: HubTab; icon: typeof Shield; label: string }>
            ).map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors"
                  style={{
                    background: active ? 'var(--color-accent)' : 'transparent',
                    color: active ? 'var(--color-on-accent)' : 'var(--color-text-secondary)',
                  }}
                >
                  <t.icon size={13} />
                  {t.label}
                </button>
              );
            })}
          </div>

          {(tab === 'agents' || tab === 'tools') && (
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex rounded-xl p-0.5 text-xs"
                style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
              >
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'cyber', label: 'Cybersecurity' },
                    { id: 'aiml', label: 'AI / ML' },
                  ] as Array<{ id: 'all' | SuiteDomain; label: string }>
                ).map((d) => (
                  <button
                    key={d.id}
                    onClick={() => setDomainFilter(d.id)}
                    className="px-3 py-1.5 rounded-lg font-medium cursor-pointer"
                    style={{
                      background: domainFilter === d.id ? 'var(--color-surface)' : 'transparent',
                      color: domainFilter === d.id ? 'var(--color-text)' : 'var(--color-text-secondary)',
                    }}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
              <div
                className="flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs min-w-[210px]"
                style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
              >
                <Search size={13} style={{ color: 'var(--color-text-tertiary)' }} />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={`Search ${tab}...`}
                  className="bg-transparent outline-none flex-1"
                  style={{ color: 'var(--color-text)' }}
                />
              </div>
            </div>
          )}
        </div>

        {/* ── AGENTS TAB (Grouped) ─────────────────────────────────────────── */}
        {tab === 'agents' && (
          <div className="space-y-3">
            {agentGroups.length === 0 ? (
              <p className="text-sm py-8 text-center" style={{ color: 'var(--color-text-tertiary)' }}>
                No agents matched &ldquo;{search}&rdquo;.
              </p>
            ) : (
              agentGroups.map((group) => {
                const key = `ag-${group.domain}-${group.category}`;
                const isCollapsed = Boolean(collapsed[key]);
                const accent = domainAccent(group.domain);
                return (
                  <section
                    key={key}
                    className="rounded-2xl overflow-hidden"
                    style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
                  >
                    <button
                      onClick={() => toggleGroup(key)}
                      className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer"
                      style={{ background: 'var(--color-bg-secondary)' }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {isCollapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                        {group.domain === 'cyber' ? (
                          <Shield size={15} style={{ color: accent }} />
                        ) : (
                          <Brain size={15} style={{ color: accent }} />
                        )}
                        <span className="text-sm font-semibold truncate" style={{ color: 'var(--color-text)' }}>
                          {group.category}
                        </span>
                        <span
                          className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                          style={{ background: `color-mix(in srgb, ${accent} 16%, transparent)`, color: accent }}
                        >
                          {group.domain === 'cyber' ? 'Cyber' : 'AI/ML'} · {group.items.length}
                        </span>
                      </div>
                    </button>

                    {!isCollapsed && (
                      <div className="p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                        {group.items.map((agent) => {
                          const deployed = deployedIds[agent.id];
                          return (
                            <div
                              key={agent.id}
                              className="rounded-xl p-3.5 flex flex-col justify-between gap-3"
                              style={{
                                background: 'var(--color-bg-secondary)',
                                border: '1px solid var(--color-border)',
                              }}
                            >
                              <div className="space-y-1.5">
                                <div className="flex items-start justify-between gap-2">
                                  <div>
                                    <div className="text-xs font-bold" style={{ color: 'var(--color-text)' }}>
                                      {agent.name}
                                    </div>
                                    <div className="text-[11px]" style={{ color: accent }}>
                                      {agent.role}
                                    </div>
                                  </div>
                                  {agent.severityScope === 'critical-first' && (
                                    <span
                                      className="text-[9px] font-semibold px-1.5 py-0.5 rounded shrink-0"
                                      style={{
                                        background: 'rgba(239,68,68,0.14)',
                                        color: '#ef4444',
                                      }}
                                    >
                                      CRITICAL
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
                                  {agent.description}
                                </p>
                                <div className="flex flex-wrap gap-1 pt-0.5">
                                  {agent.focusAreas.map((f) => (
                                    <span
                                      key={f}
                                      className="text-[10px] px-1.5 py-0.5 rounded"
                                      style={{
                                        background: 'var(--color-surface)',
                                        color: 'var(--color-text-secondary)',
                                        border: '1px solid var(--color-border)',
                                      }}
                                    >
                                      {f}
                                    </span>
                                  ))}
                                </div>
                              </div>

                              <div className="flex items-center gap-2 pt-1">
                                <button
                                  onClick={() => openScannerWithAgent(agent)}
                                  className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer"
                                  style={{
                                    background: `color-mix(in srgb, ${accent} 18%, transparent)`,
                                    color: accent,
                                  }}
                                >
                                  <Play size={11} />
                                  Run Scan
                                </button>
                                <button
                                  onClick={() => void handleDeployAgent(agent)}
                                  disabled={deployingId === agent.id || deployed}
                                  className="flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer disabled:opacity-60"
                                  style={{
                                    background: 'var(--color-surface)',
                                    color: deployed ? 'var(--color-success)' : 'var(--color-text-secondary)',
                                    border: '1px solid var(--color-border)',
                                  }}
                                >
                                  {deployed ? (
                                    <>
                                      <Check size={11} />
                                      Added
                                    </>
                                  ) : deployingId === agent.id ? (
                                    <Loader2 size={11} className="animate-spin" />
                                  ) : (
                                    <>
                                      <Plus size={11} />
                                      Deploy
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })
            )}
          </div>
        )}

        {/* ── TOOLS TAB (Grouped) ──────────────────────────────────────────── */}
        {tab === 'tools' && (
          <div className="space-y-3">
            {toolGroups.length === 0 ? (
              <p className="text-sm py-8 text-center" style={{ color: 'var(--color-text-tertiary)' }}>
                No tools matched &ldquo;{search}&rdquo;.
              </p>
            ) : (
              toolGroups.map((group) => {
                const key = `tl-${group.domain}-${group.category}`;
                const isCollapsed = Boolean(collapsed[key]);
                const accent = domainAccent(group.domain);
                return (
                  <section
                    key={key}
                    className="rounded-2xl overflow-hidden"
                    style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
                  >
                    <button
                      onClick={() => toggleGroup(key)}
                      className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer"
                      style={{ background: 'var(--color-bg-secondary)' }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {isCollapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                        <Layers size={15} style={{ color: accent }} />
                        <span className="text-sm font-semibold truncate" style={{ color: 'var(--color-text)' }}>
                          {group.category}
                        </span>
                        <span
                          className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                          style={{ background: `color-mix(in srgb, ${accent} 16%, transparent)`, color: accent }}
                        >
                          {group.domain === 'cyber' ? 'Cyber' : 'AI/ML'} · {group.items.length}
                        </span>
                      </div>
                    </button>

                    {!isCollapsed && (
                      <div className="p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                        {group.items.map((tool) => (
                          <div
                            key={tool.id}
                            className="rounded-xl p-3.5 flex flex-col justify-between gap-2.5"
                            style={{
                              background: 'var(--color-bg-secondary)',
                              border: '1px solid var(--color-border)',
                            }}
                          >
                            <div className="space-y-1.5">
                              <div className="flex items-start justify-between gap-2">
                                <div className="text-xs font-bold" style={{ color: 'var(--color-text)' }}>
                                  {tool.name}
                                </div>
                                <span
                                  className="text-[9px] uppercase font-mono px-1.5 py-0.5 rounded shrink-0"
                                  style={{ background: 'var(--color-surface)', color: 'var(--color-text-tertiary)' }}
                                >
                                  {tool.scanMode}
                                </span>
                              </div>
                              <p className="text-[11px] leading-snug" style={{ color: 'var(--color-text-secondary)' }}>
                                {tool.purpose}
                              </p>
                              <ul className="text-[10px] space-y-0.5 pl-3 list-disc" style={{ color: 'var(--color-text-tertiary)' }}>
                                {tool.checks.map((c) => (
                                  <li key={c}>{c}</li>
                                ))}
                              </ul>
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {tool.tags.map((tag) => (
                                  <span
                                    key={tag}
                                    className="text-[10px] px-1.5 py-0.5 rounded font-mono"
                                    style={{ background: `color-mix(in srgb, ${accent} 12%, transparent)`, color: accent }}
                                  >
                                    {tag}
                                  </span>
                                ))}
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-1.5" style={{ borderTop: '1px solid var(--color-border)' }}>
                              <span className="text-[10px] truncate" style={{ color: 'var(--color-text-tertiary)' }} title={tool.workflowHint}>
                                {tool.workflowHint}
                              </span>
                              <button
                                onClick={() => addToolToScanner(tool)}
                                className="px-2.5 py-1 rounded-lg text-[10px] font-semibold cursor-pointer shrink-0"
                                style={{
                                  background: `color-mix(in srgb, ${accent} 18%, transparent)`,
                                  color: accent,
                                }}
                              >
                                Use Tool
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                );
              })
            )}
          </div>
        )}

        {/* ── LIVE SCANNER TAB ─────────────────────────────────────────────── */}
        {tab === 'scanner' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 space-y-4">
              <div
                className="rounded-2xl p-5 space-y-4"
                style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    className="inline-flex rounded-xl p-0.5 text-xs"
                    style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
                  >
                    <button
                      onClick={() => setScanMode('artifact')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium cursor-pointer"
                      style={{
                        background: scanMode === 'artifact' ? 'var(--color-accent)' : 'transparent',
                        color: scanMode === 'artifact' ? 'var(--color-on-accent)' : 'var(--color-text-secondary)',
                      }}
                    >
                      <FileSearch size={13} />
                      Code / Headers / Config
                    </button>
                    <button
                      onClick={() => setScanMode('url')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium cursor-pointer"
                      style={{
                        background: scanMode === 'url' ? 'var(--color-accent)' : 'transparent',
                        color: scanMode === 'url' ? 'var(--color-on-accent)' : 'var(--color-text-secondary)',
                      }}
                    >
                      <Globe size={13} />
                      Passive Website Check (URL)
                    </button>
                  </div>

                  {scanMode === 'artifact' && (
                    <input
                      type="text"
                      value={targetName}
                      onChange={(e) => setTargetName(e.target.value)}
                      placeholder="Filename or label..."
                      className="rounded-lg px-2.5 py-1 text-xs outline-none w-48"
                      style={{
                        background: 'var(--color-bg-secondary)',
                        color: 'var(--color-text)',
                        border: '1px solid var(--color-border)',
                      }}
                    />
                  )}
                </div>

                {scanMode === 'url' ? (
                  <div className="space-y-4">
                    <div
                      className="rounded-xl p-3 text-xs leading-relaxed"
                      style={{
                        background: 'var(--color-accent-subtle)',
                        color: 'var(--color-text-secondary)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      Performs a <strong>single passive HTTP request</strong> (similar to Mozilla Observatory) to inspect HTTPS, HSTS, CSP, X-Frame-Options, CORS, cookie flags, version banners, and HTML SRI/mixed-content posture. No exploit payloads, fuzzing, crawling, or internal/private IPs are allowed.
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="passive-url" className="text-xs font-medium" style={{ color: 'var(--color-text)' }}>
                        Public Website URL (HTTPS recommended)
                      </label>
                      <input
                        id="passive-url"
                        type="url"
                        value={siteUrl}
                        onChange={(e) => {
                          setSiteUrl(e.target.value);
                          if (urlError) setUrlError(null);
                        }}
                        aria-invalid={Boolean(urlError)}
                        aria-describedby={urlError ? 'passive-url-error' : undefined}
                        placeholder="https://your-owned-site.example"
                        className="w-full rounded-xl px-3 py-2.5 text-xs outline-none font-mono"
                        style={{
                          background: 'var(--color-bg-secondary)',
                          color: 'var(--color-text)',
                          border: urlError ? '1px solid #ef4444' : '1px solid var(--color-border)',
                        }}
                      />
                      {urlError && (
                        <p id="passive-url-error" role="alert" className="text-[11px] font-medium text-red-400">
                          {urlError}
                        </p>
                      )}
                    </div>

                    <label className="flex items-start gap-2.5 text-xs cursor-pointer" style={{ color: 'var(--color-text-secondary)' }}>
                      <input
                        type="checkbox"
                        checked={siteAuthorized}
                        onChange={(e) => {
                          setSiteAuthorized(e.target.checked);
                          if (urlError) setUrlError(null);
                        }}
                        className="mt-0.5 accent-cyan-400"
                      />
                      <span>I own this website or have written permission to run a passive security header &amp; posture check on it.</span>
                    </label>

                    <button
                      onClick={() => void runPassiveWebsiteAudit()}
                      disabled={scanning || !siteUrl.trim() || !siteAuthorized}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
                      style={{ background: 'var(--color-accent)', color: 'var(--color-on-accent)' }}
                    >
                      {scanning ? <Loader2 size={14} className="animate-spin" /> : <Globe size={14} />}
                      {scanning ? 'Checking Headers & Posture…' : 'Run Passive Posture Audit'}
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-1.5">
                      {SAMPLE_SNIPPETS.map((s) => (
                        <button
                          key={s.label}
                          onClick={() => {
                            setTargetName(s.target);
                            setScanInput(s.code);
                            const matchAgent = ALL_SECURITY_AGENTS.find((a) => a.domain === s.domain);
                            if (matchAgent) {
                              setSelectedAgentId(matchAgent.id);
                              setSelectedToolIds(matchAgent.recommendedToolIds);
                            }
                          }}
                          className="text-[11px] px-2.5 py-1 rounded-full cursor-pointer"
                          style={{
                            background: 'var(--color-bg-secondary)',
                            color: 'var(--color-text-secondary)',
                            border: '1px solid var(--color-border)',
                          }}
                        >
                          Load: {s.label}
                        </button>
                      ))}
                    </div>

                    <textarea
                      value={scanInput}
                      onChange={(e) => setScanInput(e.target.value)}
                      rows={14}
                      placeholder="Paste code, curl -I HTTP headers, HTML, Dockerfile, IAM policy, Kubernetes YAML, logs, or prompt pipeline..."
                      className="w-full rounded-xl p-3 font-mono text-xs outline-none resize-y"
                      style={{
                        background: 'var(--color-code-bg)',
                        color: 'var(--color-text)',
                        border: '1px solid var(--color-border)',
                      }}
                    />

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        onClick={() => void runScan(true)}
                        disabled={scanning}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-60"
                        style={{ background: 'var(--color-accent)', color: 'var(--color-on-accent)' }}
                      >
                        {scanning ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                        {scanning ? 'Scanning & Building Report…' : 'Run Deep AI + Static Scan'}
                      </button>
                      <button
                        onClick={() => void runScan(false)}
                        disabled={scanning}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                        style={{
                          background: 'var(--color-bg-secondary)',
                          color: 'var(--color-text)',
                          border: '1px solid var(--color-border)',
                        }}
                      >
                        <Play size={13} />
                        Instant Static Scan
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Agent & Tools Selector */}
            <div
              className="rounded-2xl p-5 space-y-4 h-fit"
              style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
            >
              <div className="space-y-1.5">
                <label htmlFor="scan-agent" className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                  Assigned Agent
                </label>
                <select
                  id="scan-agent"
                  value={selectedAgentId}
                  onChange={(e) => {
                    const a = AGENT_BY_ID[e.target.value];
                    setSelectedAgentId(e.target.value);
                    if (a) setSelectedToolIds(a.recommendedToolIds);
                  }}
                  className="w-full rounded-xl px-3 py-2 text-xs outline-none"
                  style={{
                    background: 'var(--color-bg-secondary)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <optgroup label={`Cybersecurity Agents (${CATALOG_COUNTS.cyberAgents})`}>
                    {CYBER_AGENT_GROUPS.flatMap((g) => g.items).map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} — {a.category}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label={`AI / ML Agents (${CATALOG_COUNTS.aimlAgents})`}>
                    {AIML_AGENT_GROUPS.flatMap((g) => g.items).map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} — {a.category}
                      </option>
                    ))}
                  </optgroup>
                </select>
                <p className="text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>
                  {selectedAgent.description}
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                  <span>Selected Tools ({selectedToolIds.length})</span>
                  <button
                    onClick={() => setSelectedToolIds(selectedAgent.recommendedToolIds)}
                    className="text-[10px] font-medium cursor-pointer"
                    style={{ color: 'var(--color-accent)' }}
                  >
                    Reset defaults
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                  {selectedToolIds.map((id) => {
                    const tool = TOOL_BY_ID[id];
                    if (!tool) return null;
                    return (
                      <button
                        key={id}
                        onClick={() => toggleToolSelection(id)}
                        className="text-[10px] px-2 py-1 rounded-full cursor-pointer"
                        style={{
                          background: 'var(--color-accent-subtle)',
                          color: 'var(--color-accent)',
                          border: '1px solid var(--color-border)',
                        }}
                      >
                        {tool.name} ×
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>
                  Tip: Click &ldquo;Use Tool&rdquo; on any of the {ALL_SECURITY_TOOLS.length} tools in the Tools tab to attach it here.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* ── REPORTS TAB ──────────────────────────────────────────────────── */}
        {tab === 'reports' && (
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
            {/* History List */}
            <div
              className="rounded-2xl p-3 space-y-2 h-fit"
              style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
            >
              <div className="text-xs font-semibold px-1" style={{ color: 'var(--color-text)' }}>
                Scan History ({reports.length})
              </div>
              {reports.length === 0 ? (
                <p className="text-xs px-1 py-4" style={{ color: 'var(--color-text-tertiary)' }}>
                  Run a scan in Live Scanner to generate your first audit report.
                </p>
              ) : (
                reports.map((r) => {
                  const active = activeReport?.id === r.id;
                  return (
                    <div
                      key={r.id}
                      onClick={() => setActiveReportId(r.id)}
                      className="rounded-xl p-2.5 cursor-pointer transition-colors"
                      style={{
                        background: active ? 'var(--color-accent-subtle)' : 'var(--color-bg-secondary)',
                        border: `1px solid ${active ? 'var(--color-accent)' : 'var(--color-border)'}`,
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold truncate" style={{ color: 'var(--color-text)' }}>
                          {r.targetName}
                        </span>
                        <span
                          className="text-xs font-bold shrink-0"
                          style={{
                            color:
                              r.grade === 'A'
                                ? '#22c55e'
                                : r.grade === 'B'
                                  ? '#38bdf8'
                                  : r.grade === 'C'
                                    ? '#f59e0b'
                                    : '#ef4444',
                          }}
                        >
                          {r.grade}
                        </span>
                      </div>
                      <div className="text-[10px] truncate mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                        {r.agentName} · {r.findings.length} finding(s)
                      </div>
                      <div className="flex items-center justify-between mt-1">
                        <span className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>
                          {new Date(r.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteReport(r.id);
                          }}
                          aria-label={`Delete report ${r.targetName}`}
                          className="p-0.5 cursor-pointer"
                          style={{ color: 'var(--color-text-tertiary)' }}
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Active Report Detail */}
            <div className="lg:col-span-3 space-y-4">
              {!activeReport ? (
                <div
                  className="rounded-2xl p-10 text-center space-y-3"
                  style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
                >
                  <FileText size={28} className="mx-auto" style={{ color: 'var(--color-text-tertiary)' }} />
                  <p className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>
                    No scan report selected yet.
                  </p>
                  <button
                    onClick={() => setTab('scanner')}
                    className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                    style={{ background: 'var(--color-accent)', color: 'var(--color-on-accent)' }}
                  >
                    Run Your First Scan
                  </button>
                </div>
              ) : (
                <div
                  className="rounded-2xl p-5 md:p-6 space-y-5"
                  style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
                >
                  {/* Report Top Bar */}
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div>
                      <div className="text-xs font-medium" style={{ color: 'var(--color-accent)' }}>
                        {activeReport.agentName} · {activeReport.engine === 'ai+static' ? `Gemini AI + Static` : 'Local Static Engine'}
                      </div>
                      <h2 className="text-xl font-bold mt-0.5" style={{ color: 'var(--color-text)' }}>
                        {activeReport.targetName}
                      </h2>
                      <p className="text-xs mt-1" style={{ color: 'var(--color-text-secondary)' }}>
                        {activeReport.summary}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div
                        className="rounded-2xl px-4 py-2 text-center"
                        style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
                      >
                        <div className="text-2xl font-black" style={{ color: 'var(--color-text)' }}>
                          {activeReport.score}
                        </div>
                        <div className="text-[10px] font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                          GRADE {activeReport.grade}
                        </div>
                      </div>
                    </div>
                  </div>

                  {activeReport.aiNote && (
                    <div
                      className="rounded-xl px-3 py-2 text-xs flex items-center gap-2"
                      style={{ background: 'rgba(245,158,11,0.12)', color: '#f59e0b' }}
                    >
                      <AlertTriangle size={14} />
                      <span>{activeReport.aiNote}</span>
                    </div>
                  )}

                  {/* Severity Counts + Export Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap gap-2">
                      {(['critical', 'high', 'medium', 'low', 'info'] as FindingSeverity[]).map((sev) => (
                        <span
                          key={sev}
                          className="text-[11px] font-semibold px-2.5 py-1 rounded-full uppercase"
                          style={{
                            background: `${SEVERITY_COLORS[sev]}20`,
                            color: SEVERITY_COLORS[sev],
                          }}
                        >
                          {sev}: {activeReport.counts[sev]}
                        </span>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        onClick={() =>
                          triggerFileDownload(
                            `dhiyami-report-${activeReport.id}.md`,
                            formatReportMarkdown(activeReport),
                            'text/markdown',
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer"
                        style={{
                          background: 'var(--color-bg-secondary)',
                          color: 'var(--color-text)',
                          border: '1px solid var(--color-border)',
                        }}
                      >
                        <Download size={12} />
                        Markdown
                      </button>
                      <button
                        onClick={() =>
                          triggerFileDownload(
                            `dhiyami-report-${activeReport.id}.json`,
                            JSON.stringify(activeReport, null, 2),
                            'application/json',
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer"
                        style={{
                          background: 'var(--color-bg-secondary)',
                          color: 'var(--color-text)',
                          border: '1px solid var(--color-border)',
                        }}
                      >
                        <Download size={12} />
                        JSON
                      </button>
                      <button
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer"
                        style={{
                          background: 'var(--color-bg-secondary)',
                          color: 'var(--color-text)',
                          border: '1px solid var(--color-border)',
                        }}
                      >
                        <Printer size={12} />
                        Print
                      </button>
                    </div>
                  </div>

                  {/* Findings List */}
                  <div className="space-y-3">
                    {activeReport.findings.length === 0 ? (
                      <div
                        className="rounded-xl p-6 text-center text-xs"
                        style={{ background: 'var(--color-bg-secondary)', color: 'var(--color-success)' }}
                      >
                        No risky patterns detected in this scan.
                      </div>
                    ) : (
                      activeReport.findings.map((f) => (
                        <div
                          key={f.id}
                          className="rounded-xl p-4 space-y-2"
                          style={{
                            background: 'var(--color-bg-secondary)',
                            borderLeft: `3px solid ${SEVERITY_COLORS[f.severity]}`,
                            borderTop: '1px solid var(--color-border)',
                            borderRight: '1px solid var(--color-border)',
                            borderBottom: '1px solid var(--color-border)',
                          }}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span
                                className="text-[10px] font-bold uppercase px-2 py-0.5 rounded"
                                style={{
                                  background: `${SEVERITY_COLORS[f.severity]}22`,
                                  color: SEVERITY_COLORS[f.severity],
                                }}
                              >
                                {f.severity}
                              </span>
                              <span className="text-xs font-bold" style={{ color: 'var(--color-text)' }}>
                                {f.title}
                              </span>
                            </div>
                            <span className="text-[10px] font-mono" style={{ color: 'var(--color-text-tertiary)' }}>
                              {f.source === 'ai' ? 'AI Audit' : 'Static'}
                              {f.line ? ` · Line ${f.line}` : ''}
                              {f.cwe ? ` · ${f.cwe}` : ''}
                              {f.owasp ? ` · ${f.owasp}` : ''}
                            </span>
                          </div>
                          {f.snippet && (
                            <pre
                              className="text-[11px] font-mono rounded-lg px-3 py-1.5 overflow-x-auto"
                              style={{ background: 'var(--color-code-bg)', color: 'var(--color-text)' }}
                            >
                              {f.snippet}
                            </pre>
                          )}
                          <p className="text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>
                            <strong>Impact:</strong> {f.impact}
                          </p>
                          <div className="flex items-start justify-between gap-2 text-[11px]" style={{ color: 'var(--color-success)' }}>
                            <span>
                              <strong>Fix:</strong> {f.remediation}
                            </span>
                            <button
                              onClick={() => copyText(f.remediation, 'fix')}
                              className="p-1 cursor-pointer shrink-0"
                              aria-label="Copy fix"
                            >
                              <Copy size={12} />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Observed HTTP Headers (from Passive Website Check) */}
                  {activeReport.headersObserved && Object.keys(activeReport.headersObserved).length > 0 && (
                    <div
                      className="rounded-xl p-4 space-y-2"
                      style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
                    >
                      <div className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                        Observed Response Headers
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mono text-[10px]">
                        {Object.entries(activeReport.headersObserved).map(([k, v]) => (
                          <div
                            key={k}
                            className="rounded px-2 py-1 truncate"
                            style={{ background: 'var(--color-code-bg)', color: 'var(--color-text-secondary)' }}
                            title={`${k}: ${v}`}
                          >
                            <span style={{ color: 'var(--color-accent)' }}>{k}:</span> {v}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Recommendations */}
                  {activeReport.recommendations.length > 0 && (
                    <div
                      className="rounded-xl p-4 space-y-1.5"
                      style={{ background: 'var(--color-accent-subtle)', border: '1px solid var(--color-border)' }}
                    >
                      <div className="text-xs font-semibold" style={{ color: 'var(--color-accent)' }}>
                        Priority Recommendations
                      </div>
                      <ul className="list-disc pl-4 text-xs space-y-1" style={{ color: 'var(--color-text-secondary)' }}>
                        {activeReport.recommendations.map((rec, i) => (
                          <li key={i}>{rec}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
