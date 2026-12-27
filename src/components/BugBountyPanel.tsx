import {
  AlertTriangle,
  BookOpen,
  Boxes,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  Loader2,
  Network,
  PackageCheck,
  Save,
  Shield,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  OPEN_SECURITY_STANDARDS,
  auditCorsAndCookies,
  buildBugBountyMarkdownReport,
  evaluateAssetScope,
  gradeFindingReport,
  type BugBountyReportInput,
  type CorsCookieAuditReport,
} from '../../shared/bugBounty';
import { scoreCvssVector, type CvssInput, type SecurityFinding } from '../../shared/rules';
import { api } from '../api';
import { ConnectedSpecialistsStrip, ModernAuditPane } from './ModernAuditsTab';

interface BugBountyPanelProps {
  onNavigate?: (section: 'tasks' | 'workflows' | 'agents' | 'learning' | 'logs' | 'tools') => void;
  onRefreshState?: () => Promise<void>;
}

type BountyTab =
  | 'scope'
  | 'cors'
  | 'openapi'
  | 'graphql'
  | 'sbom'
  | 'container_k8s'
  | 'report'
  | 'standards';

const DEFAULT_IN_SCOPE = `*.example.com
api.example.com/v1/*`;

const DEFAULT_OUT_OF_SCOPE = `admin.example.com
status.example.com
blog.example.com`;

const DEFAULT_CANDIDATES = `https://app.example.com/dashboard
https://api.example.com/v1/profile
https://admin.example.com/login
https://docs.other-vendor.org/guide`;

const DEFAULT_CORS_HEADERS = `HTTP/2 200
Access-Control-Allow-Origin: *
Access-Control-Allow-Credentials: true
Access-Control-Allow-Headers: *
Set-Cookie: session=redacted; Path=/
Set-Cookie: __Host-csrf=redacted; Secure; HttpOnly; SameSite=Lax; Path=/`;

const CATEGORY_PRESETS = [
  'CWE-639 / API1: Broken Object Level Authorization',
  'CWE-942 / Permissive Cross-domain Policy (CORS)',
  'CWE-614 / Sensitive Cookie Without Secure/HttpOnly',
  'CWE-918 / Server-Side Request Forgery (SSRF)',
  'CWE-79 / Cross-Site Scripting (XSS)',
  'CWE-89 / SQL Injection',
  'CWE-287 / Improper Authentication',
  'CWE-200 / Exposure of Sensitive Information',
  'OWASP LLM01 / Prompt Injection',
  'OWASP LLM06 / Excessive Agency',
];

const SEVERITY_TEXT: Record<string, string> = {
  critical: 'text-rose-700 dark:text-rose-400',
  high: 'text-orange-700 dark:text-orange-400',
  medium: 'text-amber-700 dark:text-amber-400',
  low: 'text-slate-600 dark:text-slate-400',
  info: 'text-cyan-700 dark:text-cyan-400',
};

function parseCvssVectorString(raw: string): CvssInput | null {
  const cleaned = raw.trim().toUpperCase();
  const match = cleaned.match(
    /^CVSS:3\.[01]\/AV:([NALP])\/AC:([LH])\/PR:([NLH])\/UI:([NR])\/S:([UC])\/C:([NLH])\/I:([NLH])\/A:([NLH])$/
  );
  if (!match) return null;
  return {
    attackVector: match[1] as CvssInput['attackVector'],
    attackComplexity: match[2] as CvssInput['attackComplexity'],
    privilegesRequired: match[3] as CvssInput['privilegesRequired'],
    userInteraction: match[4] as CvssInput['userInteraction'],
    scope: match[5] as CvssInput['scope'],
    confidentiality: match[6] as CvssInput['confidentiality'],
    integrity: match[7] as CvssInput['integrity'],
    availability: match[8] as CvssInput['availability'],
  };
}

function parseLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function BugBountyPanel({ onNavigate, onRefreshState }: BugBountyPanelProps) {
  const [activeTab, setActiveTab] = useState<BountyTab>('scope');

  // Scope Checker state
  const [inScopeText, setInScopeText] = useState(DEFAULT_IN_SCOPE);
  const [outOfScopeText, setOutOfScopeText] = useState(DEFAULT_OUT_OF_SCOPE);
  const [candidatesText, setCandidatesText] = useState(DEFAULT_CANDIDATES);

  // CORS & Cookie Auditor state
  const [corsInput, setCorsInput] = useState(DEFAULT_CORS_HEADERS);
  const [corsReport, setCorsReport] = useState<CorsCookieAuditReport | null>(() =>
    auditCorsAndCookies(DEFAULT_CORS_HEADERS)
  );

  // Finding Report Builder state
  const [reportInput, setReportInput] = useState<BugBountyReportInput>({
    title: 'Missing SameSite & Secure flags on session cookie',
    asset: 'https://api.example.com/v1/session',
    category: 'CWE-614 / Sensitive Cookie Without Secure/HttpOnly',
    cvssVector: 'CVSS:3.1/AV:N/AC:H/PR:N/UI:R/S:U/C:L/I:L/A:N',
    summary:
      'Observed API session cookie returned without Secure, HttpOnly, or SameSite attributes during routine staging header inspection.',
    impact:
      'Without Secure and HttpOnly flags, session tokens risk exposure over downgraded connections or client-side script reads; missing SameSite increases CSRF exposure.',
    verificationNotes:
      'Confirmed strictly via passive curl -I response header review on authorized staging endpoint; no active exploitation performed.',
    remediation:
      'Configure Set-Cookie with Secure, HttpOnly, and SameSite=Lax (or Strict for privileged actions), and rotate session IDs on login.',
    retestCriteria:
      'Repeat authorized header check and verify Set-Cookie contains Secure, HttpOnly, and SameSite attributes across login and refresh routes.',
  });
  const [copied, setCopied] = useState(false);
  const [savingKnowledge, setSavingKnowledge] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const inScopeRules = useMemo(() => parseLines(inScopeText), [inScopeText]);
  const outOfScopeRules = useMemo(() => parseLines(outOfScopeText), [outOfScopeText]);
  const candidateAssets = useMemo(() => parseLines(candidatesText), [candidatesText]);

  const scopeResults = useMemo(
    () =>
      candidateAssets.map((asset) =>
        evaluateAssetScope({
          asset,
          inScopePatterns: inScopeRules,
          outOfScopePatterns: outOfScopeRules,
        })
      ),
    [candidateAssets, inScopeRules, outOfScopeRules]
  );

  const scopeCounts = useMemo(() => {
    let inScope = 0;
    let outOfScope = 0;
    let unmatched = 0;
    for (const r of scopeResults) {
      if (r.status === 'in_scope') inScope += 1;
      else if (r.status === 'out_of_scope') outOfScope += 1;
      else unmatched += 1;
    }
    return { inScope, outOfScope, unmatched };
  }, [scopeResults]);

  const reportScope = useMemo(
    () =>
      evaluateAssetScope({
        asset: reportInput.asset,
        inScopePatterns: inScopeRules,
        outOfScopePatterns: outOfScopeRules,
      }),
    [reportInput.asset, inScopeRules, outOfScopeRules]
  );

  const parsedCvss = useMemo(
    () => parseCvssVectorString(reportInput.cvssVector),
    [reportInput.cvssVector]
  );

  const cvssResult = useMemo(
    () => (parsedCvss ? scoreCvssVector(parsedCvss) : null),
    [parsedCvss]
  );

  const readiness = useMemo(
    () => gradeFindingReport(reportInput, reportScope.status),
    [reportInput, reportScope.status]
  );

  const markdownPreview = useMemo(
    () =>
      buildBugBountyMarkdownReport({
        input: reportInput,
        scope: reportScope,
        cvssScore: cvssResult?.score ?? 0,
        cvssSeverity: cvssResult?.severity ?? 'Unscored',
        readiness,
      }),
    [reportInput, reportScope, cvssResult, readiness]
  );

  const handleRunCorsAudit = () => {
    setCorsReport(auditCorsAndCookies(corsInput));
  };

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(markdownPreview);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setSaveMessage({ kind: 'err', text: 'Clipboard copy failed — download the .md file instead.' });
    }
  };

  const handleDownloadMarkdown = () => {
    const slug = (reportInput.title || 'security-finding')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48);
    const blob = new Blob([markdownPreview], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug || 'security-finding'}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleSaveToKnowledge = async () => {
    setSaveMessage(null);
    setSavingKnowledge(true);
    try {
      await api.learnFromDocument({
        title: reportInput.title.trim() || 'Authorized Security Finding',
        author: 'Dhiyami Bug Bounty Triage',
        sourceType: 'article',
        sourceRef: reportInput.asset.trim() || undefined,
        domain: 'cybersecurity',
        content: markdownPreview,
        extractPlaybook: false,
        indexToKb: true,
      });
      if (onRefreshState) await onRefreshState();
      setSaveMessage({
        kind: 'ok',
        text: 'Saved to Self-Learning Knowledge and indexed for search.',
      });
    } catch (err) {
      setSaveMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to save finding to Knowledge.',
      });
    } finally {
      setSavingKnowledge(false);
    }
  };

  const tabs: Array<{ id: BountyTab; label: string; icon: typeof ShieldCheck }> = [
    { id: 'scope', label: 'Scope Checker', icon: ShieldCheck },
    { id: 'cors', label: 'CORS & Cookies', icon: ShieldAlert },
    { id: 'openapi', label: 'OpenAPI', icon: FileCode2 },
    { id: 'graphql', label: 'GraphQL', icon: Network },
    { id: 'sbom', label: 'SBOM', icon: PackageCheck },
    { id: 'container_k8s', label: 'K8s / Docker', icon: Boxes },
    { id: 'report', label: 'Finding Report', icon: FileText },
    { id: 'standards', label: `Open Standards (${OPEN_SECURITY_STANDARDS.length})`, icon: BookOpen },
  ];

  return (
    <section
      aria-label="Bug Bounty Triage & Defensive Standards"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
        <div>
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Bug Bounty Triage &amp; Defensive Standards
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Authorized-only scope validation, passive CORS/cookie checks, report grading, and open security standards.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Bug bounty triage tools"
          className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/70"
        >
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(t.id)}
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
      </div>

      <div className="p-5">
        {/* SCOPE CHECKER */}
        {activeTab === 'scope' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-5">
              <label className="block space-y-1 text-xs">
                <span className="font-medium text-emerald-700 dark:text-emerald-400">
                  In-Scope Rules (one per line · supports *.wildcards &amp; /path/*)
                </span>
                <textarea
                  rows={3}
                  value={inScopeText}
                  onChange={(e) => setInScopeText(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-mono text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-rose-700 dark:text-rose-400">
                  Out-of-Scope Exclusions (always take precedence)
                </span>
                <textarea
                  rows={3}
                  value={outOfScopeText}
                  onChange={(e) => setOutOfScopeText(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-mono text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Candidate Assets / URLs to Verify
                </span>
                <textarea
                  rows={4}
                  value={candidatesText}
                  onChange={(e) => setCandidatesText(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-mono text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>
            </div>

            <div className="space-y-4 lg:col-span-7">
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/70 px-3.5 py-2.5 dark:border-emerald-900/50 dark:bg-emerald-950/30">
                  <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">In Scope</p>
                  <p className="font-mono text-xl font-semibold text-emerald-900 dark:text-emerald-200 tabular-nums">
                    {scopeCounts.inScope}
                  </p>
                </div>
                <div className="rounded-lg border border-rose-200/80 bg-rose-50/70 px-3.5 py-2.5 dark:border-rose-900/50 dark:bg-rose-950/30">
                  <p className="text-[11px] font-medium text-rose-700 dark:text-rose-400">Out of Scope</p>
                  <p className="font-mono text-xl font-semibold text-rose-900 dark:text-rose-200 tabular-nums">
                    {scopeCounts.outOfScope}
                  </p>
                </div>
                <div className="rounded-lg border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 dark:border-amber-900/50 dark:bg-amber-950/30">
                  <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">Needs Review</p>
                  <p className="font-mono text-xl font-semibold text-amber-900 dark:text-amber-200 tabular-nums">
                    {scopeCounts.unmatched}
                  </p>
                </div>
              </div>

              <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
                {scopeResults.length === 0 ? (
                  <p className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    Enter one or more candidate hosts or URLs to verify against program rules.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                    {scopeResults.map((res, idx) => (
                      <li key={`${res.rawAsset}-${idx}`} className="flex items-start justify-between gap-3 px-4 py-3 text-xs">
                        <div className="min-w-0">
                          <p className="truncate font-mono font-medium text-slate-900 dark:text-slate-100">
                            {res.rawAsset}
                          </p>
                          <p className="mt-0.5 text-slate-600 dark:text-slate-400">{res.reason}</p>
                        </div>
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-semibold uppercase ${
                            res.status === 'in_scope'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : res.status === 'out_of_scope'
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {res.status === 'in_scope' && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                          {res.status === 'out_of_scope' && <XCircle className="h-3.5 w-3.5" aria-hidden="true" />}
                          {res.status === 'unmatched' && <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}
                          {res.status === 'in_scope'
                            ? 'In Scope'
                            : res.status === 'out_of_scope'
                            ? 'Out of Scope'
                            : 'Needs Review'}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}

        {/* CORS & COOKIE AUDITOR */}
        {activeTab === 'cors' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-3 lg:col-span-6">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Paste HTTP Response Headers (Passive Review)
                  </h4>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Checks CORS origin/credential rules, Vary: Origin caching safety, and Set-Cookie flags locally.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleRunCorsAudit}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-cyan-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-cyan-800 whitespace-nowrap"
                >
                  <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                  Audit headers
                </button>
              </div>
              <textarea
                aria-label="CORS and cookie headers input"
                rows={10}
                value={corsInput}
                onChange={(e) => setCorsInput(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div className="space-y-3 lg:col-span-6">
              {corsReport && (
                <>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {corsReport.cookiesReviewed} cookie(s) reviewed ·{' '}
                          {corsReport.corsHeaderPresent ? 'CORS headers present' : 'No CORS headers'}
                        </p>
                        <p className="mt-0.5 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          {corsReport.score}/100
                        </p>
                      </div>
                      <span className="font-display text-sm font-semibold text-cyan-800 dark:text-cyan-300">
                        Grade {corsReport.grade}
                      </span>
                    </div>
                    <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        className={`h-full transition-all ${
                          corsReport.score >= 85
                            ? 'bg-emerald-600'
                            : corsReport.score >= 60
                            ? 'bg-amber-500'
                            : 'bg-rose-600'
                        }`}
                        style={{ width: `${Math.max(4, Math.min(100, corsReport.score))}%` }}
                      />
                    </div>
                  </div>

                  <CorsFindingsList findings={corsReport.findings} />

                  {corsReport.passed.length > 0 && (
                    <ul className="space-y-1 pt-1 text-xs text-emerald-700 dark:text-emerald-400">
                      {corsReport.passed.map((p) => (
                        <li key={p}>✓ {p}</li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* MODERN APPSEC, GRAPHQL, SBOM & CLOUD-NATIVE AUDIT TABS */}
        {(activeTab === 'openapi' ||
          activeTab === 'graphql' ||
          activeTab === 'sbom' ||
          activeTab === 'container_k8s') && (
          <ModernAuditPane kind={activeTab} />
        )}

        {/* FINDING REPORT BUILDER */}
        {activeTab === 'report' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-3 lg:col-span-6">
              <label className="block space-y-1 text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">Finding Title</span>
                <input
                  type="text"
                  value={reportInput.title}
                  onChange={(e) => setReportInput((p) => ({ ...p, title: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>

              <div className="space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="bb-asset" className="font-medium text-slate-700 dark:text-slate-300">
                    Affected Asset (live-checked vs Scope Checker)
                  </label>
                  <span
                    className={`font-mono text-[10px] font-semibold uppercase ${
                      reportScope.status === 'in_scope'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : reportScope.status === 'out_of_scope'
                        ? 'text-rose-700 dark:text-rose-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {reportScope.status === 'in_scope'
                      ? 'IN SCOPE'
                      : reportScope.status === 'out_of_scope'
                      ? 'OUT OF SCOPE'
                      : 'UNVERIFIED'}
                  </span>
                </div>
                <input
                  id="bb-asset"
                  type="text"
                  value={reportInput.asset}
                  onChange={(e) => setReportInput((p) => ({ ...p, asset: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 gap-3">
                <label className="block space-y-1 text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-300">CWE / OWASP Category</span>
                  <input
                    list="bb-category-presets"
                    type="text"
                    value={reportInput.category}
                    onChange={(e) => setReportInput((p) => ({ ...p, category: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  <datalist id="bb-category-presets">
                    {CATEGORY_PRESETS.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </label>

                <label className="block space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-700 dark:text-slate-300">CVSS v3.1 Vector</span>
                    {cvssResult ? (
                      <span className="font-mono text-[10px] font-semibold text-cyan-800 dark:text-cyan-300 tabular-nums">
                        {cvssResult.score.toFixed(1)} · {cvssResult.severity}
                      </span>
                    ) : (
                      <span className="font-mono text-[10px] text-rose-600 dark:text-rose-400">Invalid vector</span>
                    )}
                  </div>
                  <input
                    type="text"
                    value={reportInput.cvssVector}
                    onChange={(e) => setReportInput((p) => ({ ...p, cvssVector: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-[11px] text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>
              </div>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">Summary</span>
                <textarea
                  rows={2}
                  value={reportInput.summary}
                  onChange={(e) => setReportInput((p) => ({ ...p, summary: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">Security &amp; Business Impact</span>
                <textarea
                  rows={2}
                  value={reportInput.impact}
                  onChange={(e) => setReportInput((p) => ({ ...p, impact: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">Safe Verification Notes</span>
                <textarea
                  rows={2}
                  value={reportInput.verificationNotes}
                  onChange={(e) => setReportInput((p) => ({ ...p, verificationNotes: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">Recommended Remediation</span>
                <textarea
                  rows={2}
                  value={reportInput.remediation}
                  onChange={(e) => setReportInput((p) => ({ ...p, remediation: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">Retest Criteria</span>
                <textarea
                  rows={2}
                  value={reportInput.retestCriteria}
                  onChange={(e) => setReportInput((p) => ({ ...p, retestCriteria: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>
            </div>

            <div className="flex flex-col gap-3 lg:col-span-6">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Report Readiness Grade
                    </p>
                    <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {readiness.score}/100
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 font-display text-sm font-semibold ${
                      readiness.grade === 'Ready'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : readiness.grade === 'Needs polish'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                    {readiness.grade}
                  </span>
                </div>
                {cvssResult && (
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                    SLA guidance: {cvssResult.remediationSla}
                  </p>
                )}
                {readiness.missing.length > 0 && (
                  <ul className="mt-2 space-y-1 border-t border-slate-200 pt-2 text-[11px] text-amber-800 dark:border-slate-800 dark:text-amber-300">
                    {readiness.missing.map((item) => (
                      <li key={item}>• {item}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyMarkdown()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy Markdown'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadMarkdown}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download .md
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveToKnowledge()}
                  disabled={savingKnowledge || reportScope.status === 'out_of_scope'}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-cyan-800 disabled:opacity-50"
                >
                  {savingKnowledge ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  Save to Self-Learning
                </button>
              </div>

              {saveMessage && (
                <p
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    saveMessage.kind === 'ok'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                      : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200'
                  }`}
                >
                  {saveMessage.text}
                </p>
              )}

              <pre className="max-h-[360px] flex-1 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 whitespace-pre-wrap">
                {markdownPreview}
              </pre>
            </div>
          </div>
        )}

        {/* OPEN STANDARDS LIBRARY */}
        {activeTab === 'standards' && (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 rounded-lg border border-cyan-200/80 bg-cyan-50/60 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-cyan-900/50 dark:bg-cyan-950/30">
              <div className="text-xs text-slate-700 dark:text-slate-300">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  {OPEN_SECURITY_STANDARDS.length} free, official defensive security standards are preloaded in Self-Learning.
                </p>
                <p className="mt-1">
                  Includes OWASP WSTG, API Top 10, ASVS, LLM &amp; Agentic Top 10, SLSA v1.0, OpenSSF Scorecard, CIS Kubernetes, NIST SP 800-115, MITRE CWE Top 25, and FIRST CVSS v3.1. Upload any legally owned PDFs or books anytime via Self-Learning &rarr; Learn &amp; Ingest.
                </p>
              </div>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('learning')}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-cyan-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-cyan-800 whitespace-nowrap"
                >
                  <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  Open Self-Learning
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {OPEN_SECURITY_STANDARDS.map((std) => (
                <article
                  key={std.id}
                  className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-wide text-cyan-800 dark:text-cyan-300">
                        {std.category}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {std.licenseNote}
                      </span>
                    </div>
                    <h4 className="mt-1 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {std.title}
                    </h4>
                    <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {std.publisher}
                    </p>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {std.summary}
                    </p>
                    <ul className="mt-2.5 space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                      {std.keyTakeaways.map((tip) => (
                        <li key={tip}>• {tip}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-slate-200/80 pt-3 dark:border-slate-800">
                    <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                      Seeded in Knowledge Base
                    </span>
                    <a
                      href={std.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-cyan-700 hover:text-cyan-800 dark:text-cyan-400 dark:hover:text-cyan-300"
                    >
                      Official reference
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}
      </div>

      <ConnectedSpecialistsStrip onNavigate={onNavigate} />
    </section>
  );
}

function CorsFindingsList({ findings }: { findings: SecurityFinding[] }) {
  if (findings.length === 0) {
    return (
      <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
        No CORS or Set-Cookie weaknesses detected in the supplied headers.
      </p>
    );
  }
  return (
    <ul className="max-h-64 space-y-2 overflow-y-auto pr-1">
      {findings.map((f) => (
        <li key={f.id} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
          <div className="flex items-start justify-between gap-2">
            <span className="font-medium text-slate-900 dark:text-slate-100">{f.title}</span>
            <span className={`shrink-0 font-mono text-[11px] font-semibold uppercase ${SEVERITY_TEXT[f.severity]}`}>
              {f.severity}
            </span>
          </div>
          <p className="mt-1 break-words font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {f.evidence}
          </p>
          <p className="mt-1.5 text-slate-600 dark:text-slate-300">{f.fix}</p>
        </li>
      ))}
    </ul>
  );
}
