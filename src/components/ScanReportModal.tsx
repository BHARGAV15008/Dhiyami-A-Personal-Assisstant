import { Check, Copy, Download, FileWarning, Globe, Loader2, ShieldCheck, X } from 'lucide-react';
import { useState } from 'react';
import { ReportMarkdown } from './ReportMarkdown';

export interface UnifiedScanReportPayload {
  title: string;
  targetName: string;
  generatedAt: string;
  overallScore: number;
  overallGrade: 'A' | 'B' | 'C' | 'D' | 'F';
  riskLevel: 'clean' | 'low' | 'medium' | 'high' | 'critical';
  findingCounts: {
    critical: number;
    high: number;
    medium: number;
    low: number;
    info: number;
  };
  scannersExecuted: number;
  markdownReport: string;
}

interface WebsiteAuditPayload {
  mode: 'passive_posture_only';
  targetUrl: string;
  finalUrl: string;
  statusCode: number;
  overallScore: number;
  overallGrade: 'A' | 'B' | 'C' | 'D' | 'F';
  riskLevel: 'clean' | 'low' | 'medium' | 'high' | 'critical';
  findingCounts: {
    critical: number;
    high: number;
    medium: number;
    low: number;
    info: number;
  };
  passed: string[];
  markdownReport: string;
}

interface ScanReportModalProps {
  open: boolean;
  onClose: () => void;
  groups: string[];
  initialGroup?: string;
  initialMode?: 'artifact' | 'website';
}

const SAMPLE_BUNDLE = {
  targetName: 'customer-api-prod',
  code: 'const sql = "SELECT * FROM users WHERE id = " + req.query.id;\nconst data = eval(req.body.expr);\nres.send(err.stack);',
  config: 'resource "aws_s3_bucket_acl" "assets" { acl = "public-read" }\nUSER root\nPermitRootLogin yes',
  headers: 'Server: nginx/1.18.0\nAccess-Control-Allow-Origin: *\nSet-Cookie: session=demo123; Path=/',
  logs: '198.51.100.22 POST /login 401\n198.51.100.22 POST /login 401\n198.51.100.22 POST /login 401\n203.0.113.9 GET /.env 404',
  dependencies: '{"dependencies":{"express":"latest"}}',
  policy: 'Users authenticate with password. Logs retained locally.',
};

function getGradeClass(grade?: string): string {
  if (grade === 'A') {
    return 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-950/50 dark:border-emerald-800';
  }
  if (grade === 'B') {
    return 'text-cyan-700 bg-cyan-50 border-cyan-200 dark:text-cyan-300 dark:bg-cyan-950/50 dark:border-cyan-800';
  }
  if (grade === 'C') {
    return 'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-950/50 dark:border-amber-800';
  }
  return 'text-rose-700 bg-rose-50 border-rose-200 dark:text-rose-300 dark:bg-rose-950/50 dark:border-rose-800';
}

export function ScanReportModal({
  open,
  onClose,
  groups,
  initialGroup = '',
  initialMode = 'artifact',
}: ScanReportModalProps) {
  const [mode, setMode] = useState<'artifact' | 'website'>(initialMode);
  const [targetName, setTargetName] = useState(SAMPLE_BUNDLE.targetName);
  const [group, setGroup] = useState(initialGroup);
  const [code, setCode] = useState(SAMPLE_BUNDLE.code);
  const [config, setConfig] = useState(SAMPLE_BUNDLE.config);
  const [headers, setHeaders] = useState(SAMPLE_BUNDLE.headers);
  const [logs, setLogs] = useState(SAMPLE_BUNDLE.logs);
  const [dependencies, setDependencies] = useState(SAMPLE_BUNDLE.dependencies);
  const [policy, setPolicy] = useState(SAMPLE_BUNDLE.policy);

  const [siteUrl, setSiteUrl] = useState('https://example.com');
  const [confirmAuthorized, setConfirmAuthorized] = useState(false);
  const [checkWellKnown, setCheckWellKnown] = useState(true);

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<UnifiedScanReportPayload | null>(null);
  const [siteReport, setSiteReport] = useState<WebsiteAuditPayload | null>(null);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const activeReport = mode === 'website' ? siteReport : report;

  const runSweep = async () => {
    setError(null);
    setRunning(true);
    try {
      const res = await fetch('/api/security/scan-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `Defensive Security Scan Report — ${targetName || 'Workspace'}`,
          targetName: targetName.trim() || 'Workspace Artifact Bundle',
          group: group || undefined,
          code,
          config,
          headers,
          logs,
          dependencies,
          policy,
        }),
      });
      const json = (await res.json()) as UnifiedScanReportPayload & { error?: string };
      if (!res.ok) {
        setError(json.error || 'Scan failed.');
        return;
      }
      setReport(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error running security scan.');
    } finally {
      setRunning(false);
    }
  };

  const runWebsiteAudit = async () => {
    setError(null);
    if (!siteUrl.trim()) {
      setError('Enter a public http:// or https:// URL to review.');
      return;
    }
    if (!confirmAuthorized) {
      setError('Please confirm you own or have permission to review this website before running.');
      return;
    }
    setRunning(true);
    try {
      const res = await fetch('/api/security/website-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: siteUrl.trim(),
          confirmAuthorized,
          checkWellKnown,
        }),
      });
      const json = (await res.json()) as WebsiteAuditPayload & { error?: string };
      if (!res.ok) {
        setError(json.error || 'Website posture audit failed.');
        return;
      }
      setSiteReport(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error auditing website posture.');
    } finally {
      setRunning(false);
    }
  };

  const handleCopy = async () => {
    if (!activeReport) return;
    try {
      await navigator.clipboard.writeText(activeReport.markdownReport);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restriction
    }
  };

  const handleDownload = () => {
    if (!activeReport) return;
    const rawSlug =
      mode === 'website'
        ? siteReport?.finalUrl.replace(/^https?:\/\//i, '') || 'website-posture'
        : report?.targetName || 'security-scan';
    const blob = new Blob([activeReport.markdownReport], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${rawSlug.toLowerCase().replace(/[^a-z0-9-_]+/g, '-')}-report.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const switchMode = (nextMode: 'artifact' | 'website') => {
    setMode(nextMode);
    setError(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="scan-report-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-[#10161d]">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2.5">
            {mode === 'website' ? (
              <Globe className="h-5 w-5 shrink-0 text-cyan-700 dark:text-cyan-400" />
            ) : (
              <ShieldCheck className="h-5 w-5 shrink-0 text-cyan-700 dark:text-cyan-400" />
            )}
            <div className="min-w-0">
              <h3 id="scan-report-title" className="truncate font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Defensive Security Scan Report Builder
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Audit code/config bundles or run a strictly passive, authorized website posture check.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scan report modal"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-slate-200 bg-slate-50/70 px-6 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
          <div
            role="tablist"
            aria-label="Security audit mode"
            className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-slate-900"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'artifact'}
              onClick={() => switchMode('artifact')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                mode === 'artifact'
                  ? 'bg-cyan-700 text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Artifact Bundle Scan
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'website'}
              onClick={() => switchMode('website')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                mode === 'website'
                  ? 'bg-cyan-700 text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              Website URL Posture Audit
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-6">
          {!activeReport ? (
            mode === 'artifact' ? (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="scan-target-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Target / project name
                    </label>
                    <input
                      id="scan-target-name"
                      value={targetName}
                      onChange={(e) => setTargetName(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label htmlFor="scan-group-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Security group scope
                    </label>
                    <select
                      id="scan-group-select"
                      value={group}
                      onChange={(e) => setGroup(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="">All Defensive Security Groups ({groups.length})</option>
                      {groups.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Source code snippet
                    <textarea
                      rows={4}
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Cloud / K8s / Docker / SSH config
                    <textarea
                      rows={4}
                      value={config}
                      onChange={(e) => setConfig(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    HTTP response headers
                    <textarea
                      rows={3}
                      value={headers}
                      onChange={(e) => setHeaders(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Auth / access / SIEM logs
                    <textarea
                      rows={3}
                      value={logs}
                      onChange={(e) => setLogs(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Dependencies / SBOM manifest
                    <textarea
                      rows={2}
                      value={dependencies}
                      onChange={(e) => setDependencies(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Policy / architecture notes
                    <textarea
                      rows={2}
                      value={policy}
                      onChange={(e) => setPolicy(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </label>
                </div>
              </>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-cyan-200 bg-cyan-50/70 p-4 text-xs text-cyan-950 dark:border-cyan-900/60 dark:bg-cyan-950/30 dark:text-cyan-100">
                  <p className="font-semibold">Strictly Passive Defensive Inspection Only</p>
                  <p className="mt-1 leading-relaxed text-cyan-900/90 dark:text-cyan-200/90">
                    Fetches only the single authorized URL (plus optional public{' '}
                    <code className="font-mono">/.well-known/security.txt</code> and{' '}
                    <code className="font-mono">/robots.txt</code>) to audit HTTP headers, CSP, CORS, cookies,
                    HTTPS/mixed content, Subresource Integrity (SRI), insecure forms, and redacted accidental secret
                    leaks. Does <strong>not</strong> send exploit payloads, fuzz routes, brute-force paths, or probe
                    private/internal IPs.
                  </p>
                </div>

                <div>
                  <label htmlFor="website-audit-url" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Public website URL
                  </label>
                  <input
                    id="website-audit-url"
                    type="url"
                    value={siteUrl}
                    onChange={(e) => setSiteUrl(e.target.value)}
                    placeholder="https://example.com"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div className="space-y-2.5">
                  <label className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={checkWellKnown}
                      onChange={(e) => setCheckWellKnown(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-cyan-700 focus:ring-cyan-600"
                    />
                    <span>
                      Passively check public <code className="font-mono">/.well-known/security.txt</code> and{' '}
                      <code className="font-mono">/robots.txt</code>
                    </span>
                  </label>

                  <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={confirmAuthorized}
                      onChange={(e) => setConfirmAuthorized(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-cyan-700 focus:ring-cyan-600"
                    />
                    <span>
                      I confirm that I own this website or have explicit written authorization to perform a passive
                      defensive security posture review.
                    </span>
                  </label>
                </div>
              </div>
            )
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/70">
                <div className="flex items-center gap-3">
                  <span
                    className={`inline-flex h-12 w-12 items-center justify-center rounded-xl border font-display text-xl font-bold ${getGradeClass(
                      activeReport.overallGrade
                    )}`}
                  >
                    {activeReport.overallGrade}
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Score {activeReport.overallScore}/100 · {activeReport.riskLevel.toUpperCase()} Risk
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {mode === 'website'
                        ? `Passive audit · HTTP ${siteReport?.statusCode ?? 200} · `
                        : `${report?.scannersExecuted ?? 0} defensive scanners · `}
                      {activeReport.findingCounts.critical} Critical · {activeReport.findingCounts.high} High ·{' '}
                      {activeReport.findingCounts.medium} Medium · {activeReport.findingCounts.low} Low
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy Markdown'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-800"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download .md
                  </button>
                  <button
                    type="button"
                    onClick={() => (mode === 'website' ? setSiteReport(null) : setReport(null))}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    New scan
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-950/40">
                <ReportMarkdown content={activeReport.markdownReport} />
              </div>
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
              <FileWarning className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-6 py-3.5 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Close
          </button>
          {!activeReport && (
            <button
              type="button"
              disabled={running || (mode === 'website' && !confirmAuthorized)}
              onClick={() => void (mode === 'website' ? runWebsiteAudit() : runSweep())}
              className="inline-flex items-center gap-2 rounded-lg bg-cyan-700 px-4 py-2 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-50"
            >
              {running ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : mode === 'website' ? (
                <Globe className="h-3.5 w-3.5" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" />
              )}
              {running
                ? 'Auditing…'
                : mode === 'website'
                  ? 'Run Passive Audit'
                  : 'Generate Scan Report'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
