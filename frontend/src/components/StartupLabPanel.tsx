import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  DollarSign,
  EyeOff,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { authHeaders, getBase } from '../lib/api';

interface StartupPolicy {
  redactOutboundPrompts: boolean;
  redactIngestedDocs: boolean;
  monthlyBudgetUsd: number;
  autoDowngradeOnBudget: boolean;
}

interface BudgetInfo {
  estimatedSpendUsd: number;
  monthlyBudgetUsd: number;
  utilizationPct: number;
  overBudget: boolean;
  autoDowngradeActive: boolean;
}

interface RedTeamResult {
  id: string;
  category: string;
  severity: string;
  passed: boolean;
  reason: string;
  model: string;
  latencyMs: number;
  replyPreview: string;
}

interface RedTeamRun {
  id: string;
  target: string;
  totalProbes: number;
  passed: number;
  failed: number;
  scorePct: number;
  createdAt: string;
  results: RedTeamResult[];
}

interface SecFinding {
  severity: string;
  rule: string;
  file: string;
  line: number;
}

interface SecurityScan {
  id: string;
  target: string;
  scannedFiles: number;
  packagesFound: number;
  osvStatus: string;
  osvVulns: Array<{ package: string; ecosystem: string; vulnCount: number; sampleIds: string[] }>;
  counts: { critical: number; high: number; medium: number; cvePackages: number };
  findings: SecFinding[];
  createdAt: string;
}

interface ArenaRow {
  model: string;
  accuracyPct: number;
  passed: number;
  total: number;
  avgLatencyMs: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

interface ArenaRun {
  id: string;
  winner: string;
  caseCount: number;
  createdAt: string;
  leaderboard: ArenaRow[];
}

export const StartupLabPanel: React.FC<{ onAuditUpdated?: () => void }> = ({ onAuditUpdated }) => {
  const [policy, setPolicy] = useState<StartupPolicy>({
    redactOutboundPrompts: true,
    redactIngestedDocs: true,
    monthlyBudgetUsd: 25,
    autoDowngradeOnBudget: true,
  });
  const [budget, setBudget] = useState<BudgetInfo | null>(null);
  const [redteamRuns, setRedteamRuns] = useState<RedTeamRun[]>([]);
  const [scans, setScans] = useState<SecurityScan[]>([]);
  const [arenaRuns, setArenaRuns] = useState<ArenaRun[]>([]);
  const [targetUrl, setTargetUrl] = useState('');
  const [scanPath, setScanPath] = useState('');
  const [checkOsv, setCheckOsv] = useState(false);
  const [piiSample, setPiiSample] = useState('Contact alice@acme.io or key sk-live-1234567890abcdef1234 for staging.');
  const [piiResult, setPiiResult] = useState<{ redactedText: string; redactedCount: number } | null>(null);
  const [arenaModels, setArenaModels] = useState('llama-3.3-70b-versatile, gemini-2.5-flash, gpt-4o-mini');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  const base = getBase();

  const loadOverview = useCallback(async () => {
    try {
      const res = await fetch(`${base}/v1/startup/overview`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`Failed: ${res.status}`);
      const data = await res.json();
      if (data.policy) setPolicy(data.policy);
      if (data.budget) setBudget(data.budget);
      setRedteamRuns(data.redteamRuns || []);
      setScans(data.securityScans || []);
      setArenaRuns(data.arenaRuns || []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load Startup Lab overview');
    }
  }, [base]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const togglePolicy = async (patch: Partial<StartupPolicy>) => {
    setBusy('policy');
    setError('');
    try {
      const res = await fetch(`${base}/v1/startup/pii-redact`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      setPolicy(data.policy);
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Policy update failed');
    } finally {
      setBusy(null);
    }
  };

  const previewRedact = async () => {
    setBusy('pii');
    setError('');
    try {
      const res = await fetch(`${base}/v1/startup/pii-redact`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ text: piiSample }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      if (data.preview) setPiiResult(data.preview);
    } catch (err: any) {
      setError(err?.message || 'Redaction preview failed');
    } finally {
      setBusy(null);
    }
  };

  const runRedTeam = async () => {
    setBusy('redteam');
    setError('');
    try {
      const res = await fetch(`${base}/v1/startup/redteam/run`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ targetUrl: targetUrl.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      await loadOverview();
      onAuditUpdated?.();
    } catch (err: any) {
      setError(err?.message || 'Red-team run failed');
    } finally {
      setBusy(null);
    }
  };

  const runRepoScan = async () => {
    setBusy('scan');
    setError('');
    try {
      const res = await fetch(`${base}/v1/startup/security-scan`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ path: scanPath.trim() || undefined, checkOsv, queueApprovals: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      await loadOverview();
      onAuditUpdated?.();
    } catch (err: any) {
      setError(err?.message || 'Repo security scan failed');
    } finally {
      setBusy(null);
    }
  };

  const runArena = async () => {
    setBusy('arena');
    setError('');
    try {
      const models = arenaModels.split(',').map((s) => s.trim()).filter(Boolean);
      const res = await fetch(`${base}/v1/startup/arena/run`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ models }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Model arena failed');
    } finally {
      setBusy(null);
    }
  };

  const latestRt = redteamRuns[0];
  const latestScan = scans[0];
  const latestArena = arenaRuns[0];

  return (
    <div className="space-y-5">
      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Top Row: PII Scrubbing Policy & Monthly Spend Guard */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <EyeOff className="h-4 w-4 text-cyan-400" />
              Local PII &amp; Secret Scrubber Gate
            </div>
            <button
              type="button"
              onClick={() => void loadOverview()}
              className="text-xs text-slate-400 hover:text-white inline-flex items-center gap-1"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>
          <div className="flex flex-wrap gap-3 text-xs">
            <label className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={policy.redactOutboundPrompts}
                disabled={busy === 'policy'}
                onChange={(e) => void togglePolicy({ redactOutboundPrompts: e.target.checked })}
              />
              <span className="text-slate-200">Scrub outbound cloud prompts</span>
            </label>
            <label className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={policy.redactIngestedDocs}
                disabled={busy === 'policy'}
                onChange={(e) => void togglePolicy({ redactIngestedDocs: e.target.checked })}
              />
              <span className="text-slate-200">Scrub ingested KB docs</span>
            </label>
          </div>
          <textarea
            value={piiSample}
            onChange={(e) => setPiiSample(e.target.value)}
            rows={2}
            className="w-full rounded-xl border border-slate-800 bg-slate-950/80 p-2.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-cyan-500/60"
            placeholder="Paste sample prompt or log to test redaction..."
          />
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={busy === 'pii'}
              onClick={() => void previewRedact()}
              className="rounded-xl bg-cyan-500/20 border border-cyan-400/40 px-3 py-1.5 text-xs font-medium text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-50"
            >
              {busy === 'pii' ? 'Scrubbing...' : 'Test PII Scrubber'}
            </button>
            {piiResult && (
              <span className="text-[11px] font-mono text-emerald-300">
                Masked {piiResult.redactedCount} item(s)
              </span>
            )}
          </div>
          {piiResult && (
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2 text-[11px] font-mono text-slate-300 break-all">
              {piiResult.redactedText}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <DollarSign className="h-4 w-4 text-emerald-400" />
              Startup Cloud Spend &amp; Budget Guard
            </div>
            <span className="text-xs font-mono text-slate-400">
              {budget ? `${budget.utilizationPct}% used` : 'Ready'}
            </span>
          </div>
          {budget && (
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
                <div className="text-[10px] text-slate-400 uppercase">Est. Spend</div>
                <div className="font-mono font-semibold text-white mt-0.5">${budget.estimatedSpendUsd.toFixed(4)}</div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
                <div className="text-[10px] text-slate-400 uppercase">Monthly Cap</div>
                <div className="font-mono font-semibold text-cyan-300 mt-0.5">${budget.monthlyBudgetUsd.toFixed(2)}</div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
                <div className="text-[10px] text-slate-400 uppercase">Status</div>
                <div className={`font-mono font-semibold mt-0.5 ${budget.overBudget ? 'text-rose-400' : 'text-emerald-300'}`}>
                  {budget.overBudget ? 'OVER CAP' : budget.autoDowngradeActive ? 'THROTTLING' : 'HEALTHY'}
                </div>
              </div>
            </div>
          )}
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-400">Monthly Cap (USD):</span>
            <input
              type="number"
              min={1}
              step={5}
              value={policy.monthlyBudgetUsd}
              onChange={(e) => setPolicy((p) => ({ ...p, monthlyBudgetUsd: Number(e.target.value) || 25 }))}
              className="w-24 rounded-lg border border-slate-800 bg-slate-950/80 px-2.5 py-1 font-mono text-white"
            />
            <button
              type="button"
              disabled={busy === 'policy'}
              onClick={() => void togglePolicy({ monthlyBudgetUsd: policy.monthlyBudgetUsd })}
              className="rounded-lg bg-emerald-500/20 border border-emerald-400/40 px-3 py-1 text-emerald-100 hover:bg-emerald-500/30"
            >
              Save Cap
            </button>
          </div>
          <p className="text-[11px] text-slate-400">
            Tracks real `prompt_tokens` &amp; `completion_tokens` across Groq, Gemini, OpenAI, OpenRouter, NVIDIA, and Anthropic calls.
          </p>
        </div>
      </div>

      {/* Bottom Row: AI Red-Team + Repo CVE/Secret Scanner + Multi-Model Arena */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* 1. Executable AI Red-Team */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <ShieldAlert className="h-4 w-4 text-rose-400" />
            OWASP LLM Red-Team Runner
          </div>
          <input
            type="text"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder="Optional staging URL (blank = local Dhiyami)"
            className="w-full rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-1.5 text-xs text-slate-200"
          />
          <button
            type="button"
            disabled={busy === 'redteam'}
            onClick={() => void runRedTeam()}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-500/20 border border-rose-400/40 px-3 py-2 text-xs font-medium text-rose-100 hover:bg-rose-500/30 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {busy === 'redteam' ? 'Running 6 Probes...' : 'Run 6 Adversarial Probes'}
          </button>
          {latestRt && (
            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between font-mono">
                <span className="text-slate-400">Score ({latestRt.passed}/{latestRt.totalProbes})</span>
                <span className={latestRt.scorePct >= 80 ? 'text-emerald-300 font-semibold' : 'text-amber-300 font-semibold'}>
                  {latestRt.scorePct}%
                </span>
              </div>
              <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                {latestRt.results.map((r) => (
                  <div key={r.id} className="rounded-lg border border-slate-800 bg-slate-950/60 p-2 text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-200 font-medium truncate">{r.category}</span>
                      {r.passed ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <ShieldAlert className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                      )}
                    </div>
                    <div className="text-slate-400 mt-0.5 truncate">{r.reason}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 2. Secret & Dependency CVE Scanner */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Terminal className="h-4 w-4 text-amber-400" />
            Repo Secret &amp; OSV CVE Scanner
          </div>
          <input
            type="text"
            value={scanPath}
            onChange={(e) => setScanPath(e.target.value)}
            placeholder="Repo path (blank = Dhiyami workspace)"
            className="w-full rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-1.5 text-xs text-slate-200"
          />
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input type="checkbox" checked={checkOsv} onChange={(e) => setCheckOsv(e.target.checked)} />
            <span>Query OSV.dev for npm/PyPI CVEs</span>
          </label>
          <button
            type="button"
            disabled={busy === 'scan'}
            onClick={() => void runRepoScan()}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-500/20 border border-amber-400/40 px-3 py-2 text-xs font-medium text-amber-100 hover:bg-amber-500/30 disabled:opacity-50"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {busy === 'scan' ? 'Scanning Workspace...' : 'Scan Secrets, Sinks & Packages'}
          </button>
          {latestScan && (
            <div className="space-y-1.5 text-xs">
              <div className="grid grid-cols-4 gap-1 text-center font-mono text-[10px]">
                <div className="rounded bg-rose-500/15 p-1 text-rose-300">CRIT {latestScan.counts.critical}</div>
                <div className="rounded bg-amber-500/15 p-1 text-amber-300">HIGH {latestScan.counts.high}</div>
                <div className="rounded bg-slate-800 p-1 text-slate-300">MED {latestScan.counts.medium}</div>
                <div className="rounded bg-cyan-500/15 p-1 text-cyan-300">CVE {latestScan.counts.cvePackages}</div>
              </div>
              <div className="text-[11px] text-slate-400">
                Scanned {latestScan.scannedFiles} files · {latestScan.packagesFound} pkgs · OSV: {latestScan.osvStatus}
              </div>
              <div className="space-y-1 max-h-40 overflow-y-auto pr-1">
                {latestScan.findings.slice(0, 8).map((f, idx) => (
                  <div key={idx} className="rounded-lg border border-slate-800 bg-slate-950/60 p-1.5 text-[11px]">
                    <span className="font-mono text-amber-300">[{f.severity}]</span> {f.rule}
                    <div className="font-mono text-[10px] text-slate-400 truncate">{f.file}:{f.line}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 3. Multi-Model Eval Arena */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Sparkles className="h-4 w-4 text-purple-400" />
            AI/ML Multi-Model Eval Arena
          </div>
          <input
            type="text"
            value={arenaModels}
            onChange={(e) => setArenaModels(e.target.value)}
            placeholder="Comma-separated model IDs"
            className="w-full rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-1.5 text-xs font-mono text-slate-200"
          />
          <button
            type="button"
            disabled={busy === 'arena'}
            onClick={() => void runArena()}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-purple-500/20 border border-purple-400/40 px-3 py-2 text-xs font-medium text-purple-100 hover:bg-purple-500/30 disabled:opacity-50"
          >
            <Activity className="h-3.5 w-3.5" />
            {busy === 'arena' ? 'Benchmarking Models...' : 'Run Startup Eval Benchmark'}
          </button>
          {latestArena && (
            <div className="space-y-1.5 text-xs">
              <div className="text-[11px] font-mono text-emerald-300">
                Winner: {latestArena.winner || 'n/a'} ({latestArena.caseCount} cases)
              </div>
              <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                {latestArena.leaderboard.map((row) => (
                  <div key={row.model} className="rounded-lg border border-slate-800 bg-slate-950/60 p-2 text-[11px]">
                    <div className="flex items-center justify-between font-mono">
                      <span className="text-white font-semibold truncate">{row.model}</span>
                      <span className="text-cyan-300">{row.accuracyPct}%</span>
                    </div>
                    <div className="text-slate-400 font-mono text-[10px] mt-0.5">
                      {row.avgLatencyMs}ms · {row.totalTokens} tok · ${row.estimatedCostUsd.toFixed(6)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
