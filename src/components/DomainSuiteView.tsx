import {
  ArrowRight,
  BookOpen,
  Bot,
  BrainCircuit,
  Check,
  ClipboardCheck,
  Copy,
  FileCode,
  FileText,
  FlaskConical,
  KeyRound,
  Layers,
  MailCheck,
  Plus,
  Scale,
  Shield,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  analyzeCspPolicy,
  analyzeRagChunking,
  auditEmailAuthRecords,
  buildRoeDocument,
  computeClassificationMetrics,
  estimateTokenAndCost,
  evaluateLiteratureEvidence,
  evaluatePasswordPolicy,
  formatAcademicCitations,
  inspectJwtHygiene,
  OWASP_CONTROLS,
  scoreOwaspChecklist,
  scoreStrideRisk,
  type ControlStatus,
  type FindingSeverity,
  type GradeLetter,
  type StrideThreatEntry,
} from '../../shared/domainSuite';

type DomainId = 'research' | 'aiml' | 'security' | 'ethical';

type SuiteToolId =
  | 'citations'
  | 'evidence'
  | 'tokens'
  | 'confusion'
  | 'rag'
  | 'jwt'
  | 'csp'
  | 'email_auth'
  | 'password'
  | 'owasp'
  | 'stride'
  | 'roe';

interface SuiteToolMeta {
  id: SuiteToolId;
  domain: DomainId;
  label: string;
  subtitle: string;
  icon: typeof BookOpen;
}

const DOMAIN_META: Array<{
  id: DomainId;
  label: string;
  tagline: string;
  icon: typeof BookOpen;
  accentActive: string;
  iconColor: string;
  agentId: string;
  agentName: string;
  agentNote: string;
}> = [
  {
    id: 'research',
    label: 'Research Lab',
    tagline: 'Citations & evidence rigor',
    icon: FlaskConical,
    accentActive: 'border-sky-500 bg-sky-50/70 dark:border-sky-500/80 dark:bg-sky-950/30',
    iconColor: 'text-sky-600 dark:text-sky-400',
    agentId: 'agent-research-analyst',
    agentName: 'Research Lab Analyst',
    agentNote: 'Citations, evidence scoring & grounded search',
  },
  {
    id: 'aiml',
    label: 'AI / ML Studio',
    tagline: 'Tokens, metrics & RAG',
    icon: BrainCircuit,
    accentActive: 'border-indigo-500 bg-indigo-50/70 dark:border-indigo-500/80 dark:bg-indigo-950/30',
    iconColor: 'text-indigo-600 dark:text-indigo-400',
    agentId: 'agent-ml-eval-engineer',
    agentName: 'ML Evaluation Engineer',
    agentNote: 'Confusion matrix, token cost & VRAM sizing',
  },
  {
    id: 'security',
    label: 'Security Defense',
    tagline: 'JWT, CSP, DNS & auth hygiene',
    icon: ShieldCheck,
    accentActive: 'border-emerald-500 bg-emerald-50/70 dark:border-emerald-500/80 dark:bg-emerald-950/30',
    iconColor: 'text-emerald-600 dark:text-emerald-400',
    agentId: 'agent-sec-defense-engineer',
    agentName: 'Security Defense Engineer',
    agentNote: 'JWT, CSP, SPF/DKIM/DMARC & password audits',
  },
  {
    id: 'ethical',
    label: 'Ethical Assessment',
    tagline: 'OWASP, STRIDE & RoE planning',
    icon: Scale,
    accentActive: 'border-amber-500 bg-amber-50/70 dark:border-amber-500/80 dark:bg-amber-950/30',
    iconColor: 'text-amber-600 dark:text-amber-400',
    agentId: 'agent-ethical-assessor',
    agentName: 'Authorized Assessment Lead',
    agentNote: 'OWASP, STRIDE, CVSS & RoE',
  },
];

const SUITE_TOOLS: SuiteToolMeta[] = [
  { id: 'citations', domain: 'research', label: 'Citation Formatter', subtitle: 'APA 7, IEEE, MLA 9 & BibTeX', icon: BookOpen },
  { id: 'evidence', domain: 'research', label: 'Evidence Scorer', subtitle: 'Study quality & reproducibility', icon: FlaskConical },
  { id: 'tokens', domain: 'aiml', label: 'Token & Cost Estimator', subtitle: 'Compare tiers & context share', icon: BrainCircuit },
  { id: 'confusion', domain: 'aiml', label: 'Classification Metrics', subtitle: 'Confusion matrix heatmap & F1', icon: Layers },
  { id: 'rag', domain: 'aiml', label: 'RAG Chunk Visualizer', subtitle: 'Boundary, overlap & term view', icon: FileText },
  { id: 'jwt', domain: 'security', label: 'JWT Hygiene Inspector', subtitle: 'Offline decode & claim audit', icon: KeyRound },
  { id: 'csp', domain: 'security', label: 'CSP Hardening Analyzer', subtitle: 'XSS & framing directive grader', icon: FileCode },
  { id: 'email_auth', domain: 'security', label: 'SPF / DKIM / DMARC', subtitle: 'Email spoofing DNS auditor', icon: MailCheck },
  { id: 'password', domain: 'security', label: 'Password Policy Audit', subtitle: 'Entropy bits & strength guide', icon: Shield },
  { id: 'owasp', domain: 'ethical', label: 'OWASP Web & LLM Audit', subtitle: 'Interactive readiness scorecard', icon: ClipboardCheck },
  { id: 'stride', domain: 'ethical', label: 'STRIDE Threat Model', subtitle: 'Likelihood × Impact matrix', icon: Scale },
  { id: 'roe', domain: 'ethical', label: 'RoE Scope Planner', subtitle: 'Authorized engagement checklist', icon: FileText },
];

const SEV_CLASSES: Record<FindingSeverity, string> = {
  critical: 'text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30',
  high: 'text-orange-700 dark:text-orange-400 border-orange-200 dark:border-orange-900/60 bg-orange-50/70 dark:bg-orange-950/30',
  medium: 'text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30',
  low: 'text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50',
  info: 'text-cyan-700 dark:text-cyan-400 border-cyan-200 dark:border-cyan-900/60 bg-cyan-50/70 dark:bg-cyan-950/30',
};

function ScoreRing({ score, grade, label }: { score: number; grade: GradeLetter; label: string }) {
  const radius = 34;
  const circ = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const offset = circ - (clamped / 100) * circ;
  const strokeClass =
    clamped >= 80
      ? 'stroke-emerald-500'
      : clamped >= 60
      ? 'stroke-amber-500'
      : 'stroke-rose-500';

  return (
    <div className="flex items-center gap-4">
      <div className="relative h-20 w-20 shrink-0">
        <svg viewBox="0 0 84 84" className="h-full w-full -rotate-90" aria-hidden="true">
          <circle
            cx="42"
            cy="42"
            r={radius}
            fill="none"
            className="stroke-slate-200 dark:stroke-slate-800"
            strokeWidth="7"
          />
          <circle
            cx="42"
            cy="42"
            r={radius}
            fill="none"
            className={`${strokeClass} transition-all duration-300`}
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={offset}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-display text-lg font-bold leading-none text-slate-900 dark:text-slate-100">
            {grade}
          </span>
          <span className="mt-0.5 font-mono text-[10px] text-slate-500 tabular-nums">{clamped}</span>
        </div>
      </div>
      <div>
        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{label}</p>
        <p className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          Score {clamped} / 100
        </p>
      </div>
    </div>
  );
}

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(text);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      }}
      className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
    >
      {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
      {copied ? 'Copied' : label}
    </button>
  );
}

export function DomainSuiteView({
  onOpenSecurity3D,
  onOpenAgent,
}: {
  onOpenSecurity3D?: () => void;
  onOpenAgent?: (agentId: string) => void;
}) {
  const [activeDomain, setActiveDomain] = useState<DomainId>('research');
  const [activeTool, setActiveTool] = useState<SuiteToolId>('citations');
  const activeDomainMeta = DOMAIN_META.find((d) => d.id === activeDomain) ?? DOMAIN_META[0];

  // Research state
  const [citeForm, setCiteForm] = useState({
    authors: 'Vaswani, A., Shazeer, N. and Parmar, N.',
    year: '2017',
    title: 'Attention Is All You Need',
    venue: 'NeurIPS',
    urlOrDoi: 'https://arxiv.org/abs/1706.03762',
  });
  const [evForm, setEvForm] = useState({
    title: 'Zero-Trust Tool Auditing for Autonomous Agents',
    year: 2026,
    sampleSize: 480,
    peerReviewed: true,
    hasReplication: true,
    openDataAvailable: true,
    clearMethodology: true,
  });

  // AI/ML state
  const [tokenPrompt, setTokenPrompt] = useState(
    'Analyze the following application architecture and highlight security bottlenecks, latency risks, and RAG grounding improvements.'
  );
  const [tokenOut, setTokenOut] = useState(400);
  const [tokenRpd, setTokenRpd] = useState(1200);
  const [cm, setCm] = useState({ tp: 142, fp: 11, fn: 8, tn: 189 });
  const [ragText, setRagText] = useState(
    'Zero-trust operations treat every tool invocation as untrusted until verified. Dhiyami isolates destructive actions behind human approval gates and records every operation in a SHA-256 tamper-evident audit chain.\n\nRetrieval-augmented generation splits reference documents into overlapping chunks so semantic keywords near boundaries are preserved during search. Well-tuned overlap typically falls between 12% and 20% of chunk size.'
  );
  const [ragChunkSize, setRagChunkSize] = useState(260);
  const [ragOverlap, setRagOverlap] = useState(50);

  // Security Defense state
  const [jwtInput, setJwtInput] = useState(
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJvcGVyYXRvcl8wMSIsImlzcyI6ImRoaXlhbWkiLCJpYXQiOjE3NjAwMDAwMDAsImV4cCI6MTc5MDAwMDAwMH0.signature-placeholder'
  );
  const [cspInput, setCspInput] = useState(
    "default-src 'self'; script-src 'self' 'unsafe-inline'; img-src * data:; style-src 'self' 'unsafe-inline'"
  );
  const [emailForm, setEmailForm] = useState({
    spfRecord: 'v=spf1 include:_spf.example.com ~all',
    dmarcRecord: 'v=DMARC1; p=none; rua=mailto:dmarc@example.com',
    dkimRecord: '',
  });
  const [pwInput, setPwInput] = useState('Cedar!Harbor#92-Quartz');

  // Ethical Assessment state
  const [owaspStatus, setOwaspStatus] = useState<Record<string, ControlStatus>>({
    w1: 'pass',
    w2: 'pass',
    w3: 'pass',
    w4: 'partial',
    w5: 'partial',
    w6: 'pass',
    l1: 'pass',
    l2: 'pass',
    l3: 'pass',
    l4: 'partial',
  });
  const [threats, setThreats] = useState<StrideThreatEntry[]>([
    {
      id: 't1',
      category: 'Spoofing',
      asset: 'API Auth Tokens',
      likelihood: 2,
      impact: 5,
      mitigation: 'Short-lived ES256 JWTs with audience check and rotation.',
    },
    {
      id: 't2',
      category: 'Tampering',
      asset: 'Audit Log Store',
      likelihood: 2,
      impact: 4,
      mitigation: 'SHA-256 hash chain verification on Operations Log.',
    },
    {
      id: 't3',
      category: 'Elevation of Privilege',
      asset: 'Agent Tool Runner',
      likelihood: 3,
      impact: 5,
      mitigation: 'Human-in-the-loop approval gates for destructive actions.',
    },
  ]);
  const [newThreat, setNewThreat] = useState<{
    category: StrideThreatEntry['category'];
    asset: string;
    likelihood: 1 | 2 | 3 | 4 | 5;
    impact: 1 | 2 | 3 | 4 | 5;
    mitigation: string;
  }>({
    category: 'Info Disclosure',
    asset: '',
    likelihood: 3,
    impact: 4,
    mitigation: '',
  });
  const [roeForm, setRoeForm] = useState({
    orgName: 'Dhiyami Labs',
    engagementName: 'Quarterly Defensive Security Review',
    inScope: '- https://staging.app.example\n- Local API workspace services',
    outOfScope: '- Production customer PII\n- Third-party SaaS endpoints\n- Stress/DoS testing',
    windowLabel: 'Mon–Fri, 09:00–17:00 UTC',
    emergencyContact: 'security@example.com',
  });

  const domainTools = useMemo(
    () => SUITE_TOOLS.filter((t) => t.domain === activeDomain),
    [activeDomain]
  );

  const selectDomain = (domain: DomainId) => {
    setActiveDomain(domain);
    const first = SUITE_TOOLS.find((t) => t.domain === domain);
    if (first) setActiveTool(first.id);
  };

  // Computed outputs
  const citations = useMemo(() => formatAcademicCitations(citeForm), [citeForm]);
  const evidence = useMemo(() => evaluateLiteratureEvidence(evForm), [evForm]);
  const tokenCost = useMemo(
    () =>
      estimateTokenAndCost({
        promptText: tokenPrompt,
        expectedOutputTokens: tokenOut,
        requestsPerDay: tokenRpd,
      }),
    [tokenOut, tokenPrompt, tokenRpd]
  );
  const cmMetrics = useMemo(() => computeClassificationMetrics(cm), [cm]);
  const ragPreview = useMemo(
    () => analyzeRagChunking(ragText, ragChunkSize, ragOverlap),
    [ragChunkSize, ragOverlap, ragText]
  );
  const jwtReport = useMemo(() => inspectJwtHygiene(jwtInput), [jwtInput]);
  const cspReport = useMemo(() => analyzeCspPolicy(cspInput), [cspInput]);
  const emailReport = useMemo(() => auditEmailAuthRecords(emailForm), [emailForm]);
  const pwReport = useMemo(() => evaluatePasswordPolicy(pwInput), [pwInput]);
  const owaspReport = useMemo(() => scoreOwaspChecklist(owaspStatus), [owaspStatus]);
  const roeDoc = useMemo(() => buildRoeDocument(roeForm), [roeForm]);

  const maxMonthlyCost = Math.max(...tokenCost.models.map((m) => m.monthlyCostUsd), 0.01);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Research, AI/ML &amp; security suite
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Unified offline workbench for academic research, ML evaluation, defensive hardening, and authorized assessment planning.
          </p>
        </div>
        {onOpenSecurity3D && (
          <button
            type="button"
            onClick={onOpenSecurity3D}
            className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Open 3D Ops &amp; Header Lab
          </button>
        )}
      </div>

      {/* 4 Visual Domain Selector Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {DOMAIN_META.map((dom) => {
          const Icon = dom.icon;
          const active = activeDomain === dom.id;
          const count = SUITE_TOOLS.filter((t) => t.domain === dom.id).length;
          return (
            <button
              key={dom.id}
              type="button"
              onClick={() => selectDomain(dom.id)}
              className={`flex items-start justify-between gap-3 rounded-xl border p-4 text-left transition-all ${
                active
                  ? `${dom.accentActive} shadow-sm`
                  : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-[#10161d] dark:hover:border-slate-700'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Icon className={`h-4 w-4 shrink-0 ${dom.iconColor}`} aria-hidden="true" />
                  <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {dom.label}
                  </span>
                </div>
                <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
                  {dom.tagline}
                </p>
              </div>
              <span className="shrink-0 font-mono text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Main 2-Column Studio */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left tool rail */}
        <div className="space-y-2 lg:col-span-3">
          {domainTools.map((tool) => {
            const Icon = tool.icon;
            const selected = activeTool === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => setActiveTool(tool.id)}
                className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                  selected
                    ? 'border-cyan-600 bg-cyan-50/70 dark:border-cyan-500/80 dark:bg-cyan-950/35'
                    : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-[#10161d] dark:hover:bg-slate-800/40'
                }`}
              >
                <Icon
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    selected ? 'text-cyan-700 dark:text-cyan-400' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {tool.label}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {tool.subtitle}
                  </p>
                </div>
              </button>
            );
          })}

          {onOpenAgent && (
            <button
              type="button"
              onClick={() => onOpenAgent(activeDomainMeta.agentId)}
              className="group flex w-full items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-left transition-colors hover:border-cyan-500 hover:bg-cyan-50/60 dark:border-slate-800 dark:bg-slate-900/50 dark:hover:border-cyan-500/70 dark:hover:bg-cyan-950/30"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <Bot className="mt-0.5 h-4 w-4 shrink-0 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Paired AI agent
                  </p>
                  <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {activeDomainMeta.agentName}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {activeDomainMeta.agentNote}
                  </p>
                </div>
              </div>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-cyan-700 dark:group-hover:text-cyan-400" aria-hidden="true" />
            </button>
          )}

          {(activeDomain === 'security' || activeDomain === 'ethical') && (
            <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
              Defensive &amp; authorized assessment only. All checks run locally offline with zero active target probing or exploit payloads.
            </p>
          )}
        </div>

        {/* Right interactive workbench */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-9 dark:border-slate-800 dark:bg-[#10161d]">
          {/* RESEARCH: CITATIONS */}
          {activeTool === 'citations' && (
            <div className="space-y-5">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Academic Citation Formatter
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  value={citeForm.authors}
                  onChange={(e) => setCiteForm((f) => ({ ...f, authors: e.target.value }))}
                  placeholder="Authors"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  value={citeForm.year}
                  onChange={(e) => setCiteForm((f) => ({ ...f, year: e.target.value }))}
                  placeholder="Year"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  value={citeForm.title}
                  onChange={(e) => setCiteForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="Title"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:col-span-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  value={citeForm.venue}
                  onChange={(e) => setCiteForm((f) => ({ ...f, venue: e.target.value }))}
                  placeholder="Venue / Journal"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  value={citeForm.urlOrDoi}
                  onChange={(e) => setCiteForm((f) => ({ ...f, urlOrDoi: e.target.value }))}
                  placeholder="DOI or URL"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div className="space-y-3">
                {(
                  [
                    ['APA 7', citations.apa],
                    ['IEEE', citations.ieee],
                    ['MLA 9', citations.mla],
                    ['BibTeX', citations.bibtex],
                  ] as const
                ).map(([label, val]) => (
                  <div key={label} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">{label}</span>
                      <CopyButton text={val} />
                    </div>
                    <pre className="whitespace-pre-wrap break-all font-mono text-xs text-slate-800 dark:text-slate-200">{val}</pre>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* RESEARCH: EVIDENCE SCORER */}
          {activeTool === 'evidence' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
                <ScoreRing score={evidence.score} grade={evidence.grade} label="Evidence quality grade" />
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-500">Year</span>
                    <input
                      type="number"
                      value={evForm.year}
                      onChange={(e) => setEvForm((f) => ({ ...f, year: Number(e.target.value) }))}
                      className="w-24 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-950"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-500">Sample size (n)</span>
                    <input
                      type="number"
                      value={evForm.sampleSize}
                      onChange={(e) => setEvForm((f) => ({ ...f, sampleSize: Number(e.target.value) }))}
                      className="w-28 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-950"
                    />
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                {(
                  [
                    ['peerReviewed', 'Peer-reviewed'],
                    ['hasReplication', 'Replicated'],
                    ['openDataAvailable', 'Open data'],
                    ['clearMethodology', 'Clear method'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2 rounded-lg border border-slate-200 p-2.5 dark:border-slate-800">
                    <input
                      type="checkbox"
                      checked={evForm[key]}
                      onChange={(e) => setEvForm((f) => ({ ...f, [key]: e.target.checked }))}
                      className="h-4 w-4 rounded border-slate-300 text-cyan-700"
                    />
                    {label}
                  </label>
                ))}
              </div>

              <div className="space-y-2.5">
                {evidence.dimensions.map((d) => (
                  <div key={d.label} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-slate-700 dark:text-slate-300">{d.label}</span>
                      <span className="font-mono text-slate-500 tabular-nums">{d.score}%</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div className="h-full rounded-full bg-sky-600 dark:bg-sky-400" style={{ width: `${d.score}%` }} />
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                  <p className="font-semibold text-emerald-800 dark:text-emerald-300">Strengths</p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-700 dark:text-slate-300">
                    {evidence.strengths.map((s, i) => <li key={i}>{s}</li>)}
                  </ul>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 dark:border-amber-900/50 dark:bg-amber-950/20">
                  <p className="font-semibold text-amber-800 dark:text-amber-300">Limitations</p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-700 dark:text-slate-300">
                    {evidence.limitations.length ? evidence.limitations.map((s, i) => <li key={i}>{s}</li>) : <li>None flagged.</li>}
                  </ul>
                </div>
              </div>
            </div>
          )}

          {/* AI/ML: TOKENS & COST */}
          {activeTool === 'tokens' && (
            <div className="space-y-5">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                LLM Token &amp; Monthly Cost Estimator
              </h3>
              <textarea
                rows={4}
                value={tokenPrompt}
                onChange={(e) => setTokenPrompt(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 text-xs">
                <label className="flex flex-col gap-1">
                  <span className="text-slate-500">Est. input tokens</span>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono font-semibold dark:border-slate-800 dark:bg-slate-950">
                    {tokenCost.inputTokens.toLocaleString()}
                  </div>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-slate-500">Output tokens / req</span>
                  <input
                    type="number"
                    value={tokenOut}
                    onChange={(e) => setTokenOut(Number(e.target.value))}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-slate-500">Requests / day</span>
                  <input
                    type="number"
                    value={tokenRpd}
                    onChange={(e) => setTokenRpd(Number(e.target.value))}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
              </div>
              <div className="space-y-3">
                {tokenCost.models.map((m) => (
                  <div key={m.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {m.name} <span className="text-slate-400">· {m.tier}</span>
                      </span>
                      <span className="font-mono font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                        ${m.monthlyCostUsd.toFixed(2)}/mo · {m.contextSharePct}% ctx
                      </span>
                    </div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-indigo-600 dark:bg-indigo-400"
                        style={{ width: `${Math.max(2, (m.monthlyCostUsd / maxMonthlyCost) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* AI/ML: CONFUSION MATRIX */}
          {activeTool === 'confusion' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  ML Classification Metrics &amp; Confusion Matrix
                </h3>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  n = {cmMetrics.total} · Click quadrants to edit
                </span>
              </div>
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <div className="grid grid-cols-2 gap-3">
                  {(
                    [
                      ['tp', 'True Positive', 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30'],
                      ['fp', 'False Positive', 'border-amber-300 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/30'],
                      ['fn', 'False Negative', 'border-rose-300 bg-rose-50/70 dark:border-rose-800 dark:bg-rose-950/30'],
                      ['tn', 'True Negative', 'border-cyan-300 bg-cyan-50/70 dark:border-cyan-800 dark:bg-cyan-950/30'],
                    ] as const
                  ).map(([key, label, cls]) => (
                    <label key={key} className={`rounded-xl border p-3.5 ${cls}`}>
                      <span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">{label}</span>
                      <input
                        type="number"
                        min={0}
                        value={cm[key]}
                        onChange={(e) => setCm((prev) => ({ ...prev, [key]: Number(e.target.value) }))}
                        className="mt-1.5 w-full bg-transparent font-mono text-2xl font-bold text-slate-900 focus:outline-none dark:text-slate-100"
                      />
                    </label>
                  ))}
                </div>
                <dl className="grid grid-cols-2 gap-3">
                  {[
                    ['Accuracy', `${cmMetrics.accuracy}%`],
                    ['F1 Score', `${cmMetrics.f1}%`],
                    ['Precision', `${cmMetrics.precision}%`],
                    ['Recall', `${cmMetrics.recall}%`],
                    ['Specificity', `${cmMetrics.specificity}%`],
                    ['MCC', String(cmMetrics.mcc)],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                      <dt className="text-[11px] text-slate-500">{k}</dt>
                      <dd className="mt-1 font-mono text-lg font-semibold text-slate-900 dark:text-slate-100 tabular-nums">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          )}

          {/* AI/ML: RAG CHUNK VISUALIZER */}
          {activeTool === 'rag' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  RAG Chunk &amp; Overlap Visualizer
                </h3>
                <div className="flex items-center gap-3 text-xs font-mono">
                  <label className="flex items-center gap-1.5">
                    size
                    <input
                      type="number"
                      min={120}
                      max={1200}
                      value={ragChunkSize}
                      onChange={(e) => setRagChunkSize(Math.max(120, Number(e.target.value)))}
                      className="w-16 rounded border border-slate-200 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-950"
                    />
                  </label>
                  <label className="flex items-center gap-1.5">
                    overlap
                    <input
                      type="number"
                      min={0}
                      max={300}
                      value={ragOverlap}
                      onChange={(e) => setRagOverlap(Math.max(0, Number(e.target.value)))}
                      className="w-16 rounded border border-slate-200 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-950"
                    />
                  </label>
                </div>
              </div>
              <textarea
                rows={4}
                value={ragText}
                onChange={(e) => setRagText(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <p className="font-mono text-xs text-slate-500 tabular-nums">
                {ragPreview.chunkCount} chunks · avg {ragPreview.avgChars} chars (~{ragPreview.estTokensPerChunk} tokens) · {ragPreview.overlapPct}% overlap
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {ragPreview.chunks.map((c) => (
                  <div key={c.index} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="mb-1 flex justify-between font-mono text-[11px] text-indigo-700 dark:text-indigo-400">
                      <span>Chunk #{c.index}</span>
                      <span>{c.chars} chars</span>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300">{c.preview}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SECURITY: JWT HYGIENE */}
          {activeTool === 'jwt' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <ScoreRing score={jwtReport.score} grade={jwtReport.grade} label={jwtReport.expiresInLabel} />
              </div>
              <textarea
                rows={3}
                value={jwtInput}
                onChange={(e) => setJwtInput(e.target.value)}
                placeholder="Paste JWT (decoded strictly offline in memory)…"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              {jwtReport.header && jwtReport.payload && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
                    <div className="border-b border-slate-200 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      Header
                    </div>
                    <pre className="overflow-auto p-3 font-mono text-xs text-slate-800 dark:text-slate-200">
                      {JSON.stringify(jwtReport.header, null, 2)}
                    </pre>
                  </div>
                  <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
                    <div className="border-b border-slate-200 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      Payload
                    </div>
                    <pre className="overflow-auto p-3 font-mono text-xs text-slate-800 dark:text-slate-200">
                      {JSON.stringify(jwtReport.payload, null, 2)}
                    </pre>
                  </div>
                </div>
              )}
              <div className="space-y-2">
                {jwtReport.findings.map((f, i) => (
                  <div key={i} className={`rounded-lg border p-3 text-xs ${SEV_CLASSES[f.severity]}`}>
                    <p className="font-semibold uppercase tracking-wide text-[10px]">{f.severity} · {f.title}</p>
                    <p className="mt-1 opacity-90">{f.detail} {f.remediation}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SECURITY: CSP ANALYZER */}
          {activeTool === 'csp' && (
            <div className="space-y-5">
              <ScoreRing score={cspReport.score} grade={cspReport.grade} label="CSP hardening grade" />
              <textarea
                rows={3}
                value={cspInput}
                onChange={(e) => setCspInput(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <div className="space-y-2">
                {cspReport.findings.map((f, i) => (
                  <div key={i} className={`rounded-lg border p-3 text-xs ${SEV_CLASSES[f.severity]}`}>
                    <p className="font-semibold">{f.title}</p>
                    <p className="mt-0.5 opacity-90">{f.detail} {f.remediation}</p>
                  </div>
                ))}
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">Recommended hardened CSP</span>
                  <CopyButton text={cspReport.recommendedPolicy} />
                </div>
                <code className="break-all font-mono text-xs text-slate-800 dark:text-slate-200">{cspReport.recommendedPolicy}</code>
              </div>
            </div>
          )}

          {/* SECURITY: EMAIL AUTH */}
          {activeTool === 'email_auth' && (
            <div className="space-y-5">
              <ScoreRing score={emailReport.score} grade={emailReport.grade} label={`SPF: ${emailReport.spfStatus} · DMARC: ${emailReport.dmarcStatus}`} />
              <div className="space-y-3 text-xs">
                <input
                  value={emailForm.spfRecord}
                  onChange={(e) => setEmailForm((f) => ({ ...f, spfRecord: e.target.value }))}
                  placeholder="SPF TXT record (v=spf1 ...)"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  value={emailForm.dmarcRecord}
                  onChange={(e) => setEmailForm((f) => ({ ...f, dmarcRecord: e.target.value }))}
                  placeholder="DMARC TXT record (v=DMARC1; ...)"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  value={emailForm.dkimRecord}
                  onChange={(e) => setEmailForm((f) => ({ ...f, dkimRecord: e.target.value }))}
                  placeholder="Optional DKIM TXT record (v=DKIM1; p=...)"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div className="space-y-2">
                {emailReport.findings.map((f, i) => (
                  <div key={i} className={`rounded-lg border p-3 text-xs ${SEV_CLASSES[f.severity]}`}>
                    <p className="font-semibold">{f.title}</p>
                    <p className="mt-0.5 opacity-90">{f.remediation}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SECURITY: PASSWORD POLICY */}
          {activeTool === 'password' && (
            <div className="space-y-5">
              <ScoreRing
                score={pwReport.score}
                grade={pwReport.grade}
                label={`${pwReport.label} · ${pwReport.entropyBits} bits entropy`}
              />
              <input
                type="text"
                value={pwInput}
                onChange={(e) => setPwInput(e.target.value)}
                placeholder="Test a sample password policy candidate (never stored)…"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <dl className="grid grid-cols-3 gap-3 text-xs">
                <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                  <dt className="text-slate-500">Length</dt>
                  <dd className="mt-1 font-mono text-lg font-semibold tabular-nums">{pwReport.length}</dd>
                </div>
                <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                  <dt className="text-slate-500">Charset pool</dt>
                  <dd className="mt-1 font-mono text-lg font-semibold tabular-nums">{pwReport.charsetSize}</dd>
                </div>
                <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                  <dt className="text-slate-500">Est. defense</dt>
                  <dd className="mt-1 font-mono text-lg font-semibold">{pwReport.defensiveCrackEstimate}</dd>
                </div>
              </dl>
              {pwReport.suggestions.length > 0 && (
                <ul className="list-disc space-y-1 pl-5 text-xs text-slate-700 dark:text-slate-300">
                  {pwReport.suggestions.map((s, i) => <li key={i}>{s}</li>)}
                </ul>
              )}
            </div>
          )}

          {/* ETHICAL ASSESSMENT: OWASP CHECKLIST */}
          {activeTool === 'owasp' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
                <ScoreRing
                  score={owaspReport.score}
                  grade={owaspReport.grade}
                  label={`${owaspReport.passed} passed · ${owaspReport.partial} partial · ${owaspReport.failed} failing`}
                />
                <CopyButton
                  label="Copy report"
                  text={`# OWASP Readiness Report (${owaspReport.score}% · Grade ${owaspReport.grade})\n\n${OWASP_CONTROLS.map((c) => `- [${(owaspStatus[c.id] ?? 'na').toUpperCase()}] ${c.code} ${c.title}: ${c.guidance}`).join('\n')}`}
                />
              </div>
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {OWASP_CONTROLS.map((ctrl) => {
                  const st = owaspStatus[ctrl.id] ?? 'na';
                  return (
                    <div key={ctrl.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          <span className="mr-2 font-mono text-cyan-700 dark:text-cyan-400">{ctrl.code}</span>
                          {ctrl.title}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{ctrl.guidance}</p>
                      </div>
                      <select
                        value={st}
                        aria-label={`Status for ${ctrl.code}`}
                        onChange={(e) =>
                          setOwaspStatus((prev) => ({ ...prev, [ctrl.id]: e.target.value as ControlStatus }))
                        }
                        className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value="pass">Pass</option>
                        <option value="partial">Partial</option>
                        <option value="fail">Fail</option>
                        <option value="na">N/A</option>
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ETHICAL ASSESSMENT: STRIDE THREAT MODEL */}
          {activeTool === 'stride' && (
            <div className="space-y-4">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                STRIDE Threat Modeling Matrix
              </h3>
              <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-12 dark:border-slate-800 dark:bg-slate-950/60">
                <select
                  value={newThreat.category}
                  onChange={(e) =>
                    setNewThreat((t) => ({ ...t, category: e.target.value as StrideThreatEntry['category'] }))
                  }
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs sm:col-span-3 dark:border-slate-700 dark:bg-slate-900"
                >
                  {['Spoofing', 'Tampering', 'Repudiation', 'Info Disclosure', 'Denial of Service', 'Elevation of Privilege'].map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <input
                  value={newThreat.asset}
                  onChange={(e) => setNewThreat((t) => ({ ...t, asset: e.target.value }))}
                  placeholder="Asset"
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs sm:col-span-2 dark:border-slate-700 dark:bg-slate-900"
                />
                <input
                  value={newThreat.mitigation}
                  onChange={(e) => setNewThreat((t) => ({ ...t, mitigation: e.target.value }))}
                  placeholder="Defensive mitigation"
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs sm:col-span-5 dark:border-slate-700 dark:bg-slate-900"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newThreat.asset.trim()) return;
                    setThreats((prev) => [...prev, { ...newThreat, id: `t-${Date.now()}` }]);
                    setNewThreat((t) => ({ ...t, asset: '', mitigation: '' }));
                  }}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-cyan-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-800 sm:col-span-2"
                >
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
              </div>
              <div className="space-y-2">
                {threats.map((th) => {
                  const risk = scoreStrideRisk(th.likelihood, th.impact);
                  return (
                    <div key={th.id} className={`flex items-start justify-between gap-3 rounded-lg border p-3 text-xs ${SEV_CLASSES[risk.severity]}`}>
                      <div className="min-w-0">
                        <p className="font-semibold">
                          {th.category} · {th.asset} <span className="font-mono opacity-80">(risk {risk.score}/25 · {risk.severity})</span>
                        </p>
                        <p className="mt-0.5 opacity-90">{th.mitigation || 'Mitigation pending.'}</p>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${th.asset}`}
                        onClick={() => setThreats((prev) => prev.filter((x) => x.id !== th.id))}
                        className="shrink-0 opacity-70 hover:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ETHICAL ASSESSMENT: ROE PLANNER */}
          {activeTool === 'roe' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Authorized Rules-of-Engagement (RoE) Planner
                </h3>
                <CopyButton text={roeDoc} label="Copy Markdown" />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                <input
                  value={roeForm.orgName}
                  onChange={(e) => setRoeForm((f) => ({ ...f, orgName: e.target.value }))}
                  placeholder="Organization"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  value={roeForm.engagementName}
                  onChange={(e) => setRoeForm((f) => ({ ...f, engagementName: e.target.value }))}
                  placeholder="Engagement title"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  value={roeForm.windowLabel}
                  onChange={(e) => setRoeForm((f) => ({ ...f, windowLabel: e.target.value }))}
                  placeholder="Approved testing window"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  value={roeForm.emergencyContact}
                  onChange={(e) => setRoeForm((f) => ({ ...f, emergencyContact: e.target.value }))}
                  placeholder="Emergency contact"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <textarea
                  rows={2}
                  value={roeForm.inScope}
                  onChange={(e) => setRoeForm((f) => ({ ...f, inScope: e.target.value }))}
                  placeholder="Authorized in-scope assets"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-950"
                />
                <textarea
                  rows={2}
                  value={roeForm.outOfScope}
                  onChange={(e) => setRoeForm((f) => ({ ...f, outOfScope: e.target.value }))}
                  placeholder="Strictly out-of-scope assets"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                {roeDoc}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
