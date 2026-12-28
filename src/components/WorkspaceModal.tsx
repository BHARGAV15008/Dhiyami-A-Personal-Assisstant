import {
  Activity,
  Check,
  Copy,
  Database,
  Download,
  Flag,
  HardDrive,
  Laptop,
  Mic,
  Moon,
  RefreshCw,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatBytes, formatUptime } from '../../shared/backup';
import { BRIDGE_TOKEN_STORAGE_KEY, normalizeBridgeToken } from '../../shared/pcBridge';
import type { AppStatePayload } from '../../shared/types';
import { api } from '../api';
import { SkeletonLoader } from './SkeletonLoader';

interface WorkspaceModalProps {
  open: boolean;
  onClose: () => void;
  onStateRestored: (state: AppStatePayload) => void;
  onToast: (text: string, tone?: 'ok' | 'error') => void;
  themeMode?: 'light' | 'dark' | 'system';
  onSetThemeMode?: (mode: 'light' | 'dark' | 'system') => void;
  wakeWordEnabled?: boolean;
  wakeWordSupported?: boolean;
  wakeWordListening?: boolean;
  onToggleWakeWord?: () => void;
}

type ModalTab = 'general' | 'backup' | 'ops' | 'bridge';

interface HealthSnapshot {
  ok: boolean;
  uptimeSeconds: number;
  timestamp: string;
  geminiConfigured: boolean;
  elevenlabsConfigured: boolean;
  storeBytes: number;
  backupBytes: number;
  hasBackup: boolean;
  recoveredFromBackup: boolean;
  counts: Record<string, number>;
}

interface BridgeSnapshot {
  connected: boolean;
  os?: string;
  screenWidth?: number;
  screenHeight?: number;
}

interface MetricsSnapshot {
  uptimeSeconds: number;
  totalRequests: number;
  totalErrors: number;
  latency: {
    sampleCount: number;
    avgMs: number;
    p50Ms: number;
    p95Ms: number;
    p99Ms: number;
    maxMs: number;
  };
  cache: {
    backend: 'memory' | 'redis-configured';
    size: number;
    maxEntries: number;
    hits: number;
    misses: number;
    evictions: number;
    hitRate: number;
  };
  circuitBreaker: {
    name: string;
    state: 'closed' | 'open' | 'half_open';
    failures: number;
    failureThreshold: number;
    cooldownMs: number;
    lastFailureAt: string | null;
  };
  featureFlags: Array<{
    key: string;
    label: string;
    description: string;
    enabled: boolean;
    updatedAt: string;
  }>;
  store: { bytes: number; backupBytes: number; hasBackup: boolean };
  memoryMb: number;
  timestamp: string;
}

interface OpsErrorEntry {
  id: string;
  timestamp: string;
  traceId: string;
  method: string;
  path: string;
  statusCode: number;
  message: string;
}

const COUNT_LABELS: Array<{ key: string; label: string }> = [
  { key: 'tools', label: 'Tools' },
  { key: 'workflows', label: 'Workflows' },
  { key: 'agents', label: 'Agents' },
  { key: 'knowledge', label: 'Knowledge' },
  { key: 'playbooks', label: 'Playbooks' },
  { key: 'playbookReports', label: 'Reports' },
  { key: 'memories', label: 'Memories' },
  { key: 'tasks', label: 'Tasks' },
];

export function WorkspaceModal({
  open,
  onClose,
  onStateRestored,
  onToast,
  themeMode = 'system',
  onSetThemeMode,
  wakeWordEnabled = false,
  wakeWordSupported = true,
  wakeWordListening = false,
  onToggleWakeWord,
}: WorkspaceModalProps) {
  const [tab, setTab] = useState<ModalTab>('general');
  const [health, setHealth] = useState<HealthSnapshot | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [bridge, setBridge] = useState<BridgeSnapshot | null>(null);
  const [bridgeLoading, setBridgeLoading] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<{
    fileName: string;
    payload: unknown;
    summary: string;
  } | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const [bridgeToken, setBridgeToken] = useState<string>(() => {
    try {
      return localStorage.getItem(BRIDGE_TOKEN_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [bridgeTokenSaved, setBridgeTokenSaved] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem(BRIDGE_TOKEN_STORAGE_KEY));
    } catch {
      return false;
    }
  });
  const [metrics, setMetrics] = useState<MetricsSnapshot | null>(null);
  const [opsErrors, setOpsErrors] = useState<OpsErrorEntry[]>([]);
  const [opsLoading, setOpsLoading] = useState(false);
  const [probeSummary, setProbeSummary] = useState<string | null>(null);
  const [togglingFlag, setTogglingFlag] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadHealth = useCallback(async () => {
    setHealthLoading(true);
    try {
      const data = await api.getHealth();
      setHealth(data);
    } catch (err) {
      onToast((err as Error).message || 'Could not load workspace health.', 'error');
    } finally {
      setHealthLoading(false);
    }
  }, [onToast]);

  const loadBridge = useCallback(async () => {
    setBridgeLoading(true);
    try {
      const data = await api.getPcBridgeStatus();
      setBridge(data);
    } catch {
      setBridge({ connected: false });
    } finally {
      setBridgeLoading(false);
    }
  }, []);

  const loadOps = useCallback(async () => {
    setOpsLoading(true);
    try {
      const [m, e] = await Promise.all([api.getMetrics(), api.getOpsErrors()]);
      setMetrics(m);
      setOpsErrors(e.errors);
    } catch (err) {
      onToast((err as Error).message || 'Could not load production metrics.', 'error');
    } finally {
      setOpsLoading(false);
    }
  }, [onToast]);

  const handleRunProbes = useCallback(async () => {
    try {
      const [live, ready] = await Promise.all([api.getHealthz(), api.getReadyz()]);
      const summary = `Liveness: ${live.status} · Readiness: ${ready.status} · Store: ${ready.checks.store.ok ? 'ok' : 'pending'}`;
      setProbeSummary(summary);
      onToast(summary);
    } catch (err) {
      setProbeSummary('Probe check failed.');
      onToast((err as Error).message || 'Health probe failed.', 'error');
    }
  }, [onToast]);

  const handleToggleFlag = useCallback(
    async (key: string, nextEnabled: boolean) => {
      setTogglingFlag(key);
      // Optimistic update for instant feedback; revert on failure
      setMetrics((prev) =>
        prev
          ? {
              ...prev,
              featureFlags: prev.featureFlags.map((f) =>
                f.key === key ? { ...f, enabled: nextEnabled } : f
              ),
            }
          : prev
      );
      try {
        const res = await api.setFeatureFlag(key, nextEnabled);
        setMetrics((prev) => (prev ? { ...prev, featureFlags: res.flags } : prev));
        onToast(`${res.flag.label} ${res.flag.enabled ? 'enabled' : 'disabled'}.`);
      } catch (err) {
        setMetrics((prev) =>
          prev
            ? {
                ...prev,
                featureFlags: prev.featureFlags.map((f) =>
                  f.key === key ? { ...f, enabled: !nextEnabled } : f
                ),
              }
            : prev
        );
        onToast((err as Error).message || 'Could not update feature flag.', 'error');
      } finally {
        setTogglingFlag(null);
      }
    },
    [onToast]
  );

  useEffect(() => {
    if (!open) return;
    void loadHealth();
    void loadBridge();
    void loadOps();
  }, [open, loadHealth, loadBridge, loadOps]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleExport = () => {
    const a = document.createElement('a');
    a.href = '/api/backup/export';
    a.download = `dhiyami-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    onToast('Backup download started.');
  };

  const handlePickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        app?: string;
        counts?: Record<string, number>;
        data?: Record<string, unknown>;
      };
      const source = parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
      const toolCount = Array.isArray((source as { tools?: unknown[] }).tools)
        ? (source as { tools: unknown[] }).tools.length
        : 0;
      const kbCount = Array.isArray((source as { knowledge?: unknown[] }).knowledge)
        ? (source as { knowledge: unknown[] }).knowledge.length
        : 0;
      setPendingRestore({
        fileName: file.name,
        payload: parsed,
        summary: `${toolCount} tools, ${kbCount} knowledge items`,
      });
    } catch {
      onToast('Selected file is not valid JSON.', 'error');
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    setRestoring(true);
    try {
      const res = await api.importBackup(pendingRestore.payload);
      onStateRestored(res.state);
      setPendingRestore(null);
      await loadHealth();
      onToast(`Backup restored (${res.counts.tools ?? 0} tools, ${res.counts.knowledge ?? 0} knowledge items).`);
    } catch (err) {
      onToast((err as Error).message || 'Could not restore backup.', 'error');
    } finally {
      setRestoring(false);
    }
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCmd(key);
      setTimeout(() => setCopiedCmd((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      onToast('Could not copy command.', 'error');
    }
  };

  const installCmd = 'pip install pyautogui flask flask-cors';
  const runCmd = 'python dhiyami_pc_bridge.py';

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="workspace-modal-title"
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#10161d]"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Settings className="h-4.5 w-4.5 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
            <h2
              id="workspace-modal-title"
              className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-1 overflow-x-auto border-b border-slate-200 px-5 pt-2 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setTab('general')}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 pb-2.5 pt-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'general'
                ? 'border-cyan-700 text-cyan-800 dark:border-cyan-400 dark:text-cyan-300'
                : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            General
          </button>
          <button
            type="button"
            onClick={() => setTab('backup')}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 pb-2.5 pt-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'backup'
                ? 'border-cyan-700 text-cyan-800 dark:border-cyan-400 dark:text-cyan-300'
                : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Database className="h-3.5 w-3.5" aria-hidden="true" />
            Backup &amp; Health
          </button>
          <button
            type="button"
            onClick={() => setTab('ops')}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 pb-2.5 pt-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'ops'
                ? 'border-cyan-700 text-cyan-800 dark:border-cyan-400 dark:text-cyan-300'
                : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            Production &amp; Flags
          </button>
          <button
            type="button"
            onClick={() => setTab('bridge')}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 pb-2.5 pt-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'bridge'
                ? 'border-cyan-700 text-cyan-800 dark:border-cyan-400 dark:text-cyan-300'
                : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Laptop className="h-3.5 w-3.5" aria-hidden="true" />
            PC Bridge Setup
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'general' && (
            <div className="space-y-4">
              {/* Appearance */}
              <section className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Appearance
                </h3>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Choose light mode, dark mode, or automatically follow your device theme.
                </p>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'light', label: 'Light', icon: Sun },
                      { id: 'dark', label: 'Dark', icon: Moon },
                      { id: 'system', label: 'System', icon: Laptop },
                    ] as const
                  ).map(({ id, label, icon: Icon }) => {
                    const active = themeMode === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onSetThemeMode?.(id)}
                        className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'border-cyan-700 bg-cyan-50 text-cyan-800 dark:border-cyan-500 dark:bg-cyan-950/60 dark:text-cyan-300'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                        {label}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Voice & Wake Word */}
              <section className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Mic className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Hands-Free Wake Word (&ldquo;Hey Dhiyami&rdquo;)
                      </h3>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {!wakeWordSupported
                        ? 'Speech recognition is not supported in this browser. Use the Wake button or Alt+D anytime.'
                        : wakeWordListening
                          ? 'Actively listening in the background for "Hey Dhiyami".'
                          : wakeWordEnabled
                            ? 'Enabled. Waiting for microphone permission or browser focus.'
                            : 'Off. Enable to trigger Dhiyami hands-free by voice, or press Alt+D.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={wakeWordEnabled}
                    aria-label="Toggle Hey Dhiyami wake word"
                    disabled={!wakeWordSupported || !onToggleWakeWord}
                    onClick={() => onToggleWakeWord?.()}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-cyan-600/40 disabled:opacity-50 ${
                      wakeWordEnabled
                        ? 'bg-cyan-700 dark:bg-cyan-500'
                        : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                        wakeWordEnabled ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </section>

              {/* AI & Server Integrations (read-only status; no API key inputs) */}
              <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/40">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      AI &amp; Voice Services (Server-Side)
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadHealth()}
                    disabled={healthLoading}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <RefreshCw className={`h-3 w-3 ${healthLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                    Check
                  </button>
                </div>

                <div className="mt-3 divide-y divide-slate-200/80 rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-[#10161d]">
                  <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100">Gemini AI</p>
                      <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">GEMINI_API_KEY</p>
                    </div>
                    <span
                      className={`text-xs font-medium whitespace-nowrap ${
                        health?.geminiConfigured
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {health ? (health.geminiConfigured ? 'Connected' : 'Not configured') : 'Checking...'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100">ElevenLabs Voice</p>
                      <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">ELEVENLABS_API_KEY</p>
                    </div>
                    <span
                      className={`text-xs font-medium whitespace-nowrap ${
                        health?.elevenlabsConfigured
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {health ? (health.elevenlabsConfigured ? 'Connected' : 'Optional') : 'Checking...'}
                    </span>
                  </div>
                </div>

                <p className="mt-3 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  For security, secret keys are stored strictly on the server and are never shown or editable inside this app. To add or update keys, open your hosting workspace&apos;s environment secrets (or your local <span className="font-mono">.env</span> file when self-hosting).
                </p>
              </section>

              {/* Quick shortcuts to other settings tabs */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => setTab('backup')}
                  className="flex items-center gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800/70"
                >
                  <HardDrive className="h-3.5 w-3.5 shrink-0 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
                  <span>Backup &amp; Health</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('ops')}
                  className="flex items-center gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800/70"
                >
                  <Activity className="h-3.5 w-3.5 shrink-0 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
                  <span>Production &amp; Flags</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('bridge')}
                  className="flex items-center gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800/70"
                >
                  <Laptop className="h-3.5 w-3.5 shrink-0 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
                  <span>PC Bridge Setup</span>
                </button>
              </div>
            </div>
          )}

          {tab === 'backup' && (
            <div className="space-y-5">
              {/* Storage health overview */}
              <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/40">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck
                      className={`h-4 w-4 ${
                        health?.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {health?.ok ? 'Workspace healthy' : 'Checking workspace...'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadHealth()}
                    disabled={healthLoading}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${healthLoading ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    Refresh
                  </button>
                </div>

                {health && (
                  <>
                    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Uptime</p>
                        <p className="mt-0.5 font-mono text-xs font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                          {formatUptime(health.uptimeSeconds)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Store Size</p>
                        <p className="mt-0.5 font-mono text-xs font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                          {formatBytes(health.storeBytes)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Auto Backup</p>
                        <p className="mt-0.5 font-mono text-xs font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                          {health.hasBackup ? formatBytes(health.backupBytes) : 'Pending'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">AI Ready</p>
                        <p className="mt-0.5 text-xs font-medium text-slate-900 dark:text-slate-100">
                          {health.geminiConfigured ? 'Connected' : 'Not configured'}
                        </p>
                      </div>
                    </div>

                    {health.recoveredFromBackup && (
                      <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                        Dhiyami automatically recovered your workspace from the rotating backup snapshot on startup.
                      </p>
                    )}

                    <div className="mt-4 grid grid-cols-4 gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                      {COUNT_LABELS.map(({ key, label }) => (
                        <div key={key}>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">{label}</p>
                          <p className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                            {health.counts[key] ?? 0}
                          </p>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </section>

              {/* Export & Restore */}
              <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Export full backup
                  </h3>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                    Download all tools, agents, workflows, learned knowledge, playbooks, reports, and voice profiles as one JSON file.
                  </p>
                  <div className="mt-auto pt-3">
                    <button
                      type="button"
                      onClick={handleExport}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cyan-700 px-3 text-xs font-medium text-white hover:bg-cyan-800 whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Export JSON
                    </button>
                  </div>
                </div>

                <div className="flex flex-col rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Restore from backup
                  </h3>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                    Import a previous Dhiyami backup JSON. Your current workspace is copied to a rotating backup first.
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={(e) => void handlePickFile(e)}
                    className="hidden"
                  />
                  <div className="mt-auto pt-3">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      Choose file
                    </button>
                  </div>
                </div>
              </section>

              {pendingRestore && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/40">
                  <p className="text-xs font-semibold text-amber-950 dark:text-amber-200">
                    Confirm restore from {pendingRestore.fileName}
                  </p>
                  <p className="mt-1 text-[11px] text-amber-900/90 dark:text-amber-200/80">
                    Detected {pendingRestore.summary}. This replaces the current workspace after saving a local rollback snapshot.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleConfirmRestore()}
                      disabled={restoring}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-amber-700 px-3 text-xs font-medium text-white hover:bg-amber-800 disabled:opacity-60"
                    >
                      {restoring ? 'Restoring...' : 'Restore backup'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingRestore(null)}
                      className="inline-flex h-8 items-center rounded-lg border border-amber-300 px-3 text-xs font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:text-amber-200 dark:hover:bg-amber-900/40"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                Data stays stored locally on this server with atomic writes and a rotating backup copy. Want multi-user accounts and cloud sync across devices? Ask anytime to connect a hosted database.
              </p>
            </div>
          )}

          {tab === 'ops' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Live Latency, Cache &amp; Reliability
                  </h3>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Real-time Node/Express telemetry with one-click feature flag controls.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleRunProbes()}
                    className="inline-flex h-7 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <ShieldCheck className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    Check Probes
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadOps()}
                    disabled={opsLoading}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <RefreshCw className={`h-3 w-3 ${opsLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                    Refresh
                  </button>
                </div>
              </div>

              {probeSummary && (
                <p className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 font-mono text-[11px] text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
                  {probeSummary}
                </p>
              )}

              {!metrics ? (
                <SkeletonLoader variant="cards" count={4} label="Loading metrics" />
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/40">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">P50 / P95 / P99 (ms)</p>
                      <p className="mt-1 whitespace-nowrap font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {metrics.latency.p50Ms} / {metrics.latency.p95Ms} / {metrics.latency.p99Ms}
                      </p>
                      <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                        {metrics.latency.sampleCount} samples
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/40">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Cache Hit Rate</p>
                      <p className="mt-1 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {metrics.cache.hitRate}%
                      </p>
                      <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                        {metrics.cache.backend} · {metrics.cache.size}/{metrics.cache.maxEntries}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/40">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Circuit Breaker</p>
                      <p
                        className={`mt-1 font-mono text-xs font-semibold uppercase ${
                          metrics.circuitBreaker.state === 'closed'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : metrics.circuitBreaker.state === 'open'
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {metrics.circuitBreaker.state}
                      </p>
                      <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                        {metrics.circuitBreaker.failures}/{metrics.circuitBreaker.failureThreshold} fails
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/40">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Memory &amp; Traffic</p>
                      <p className="mt-1 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {metrics.memoryMb} MB
                      </p>
                      <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                        {metrics.totalRequests} req · {metrics.totalErrors} err
                      </p>
                    </div>
                  </div>

                  <section className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                    <div className="mb-3 flex items-center gap-2">
                      <Flag className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
                      <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Feature Flags
                      </h4>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {metrics.featureFlags.map((flag) => (
                        <div
                          key={flag.key}
                          className="flex items-center justify-between gap-4 py-2.5 first:pt-0 last:pb-0"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                              {flag.label}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                              {flag.description}
                            </p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={flag.enabled}
                            aria-label={`Toggle ${flag.label}`}
                            disabled={togglingFlag === flag.key}
                            onClick={() => void handleToggleFlag(flag.key, !flag.enabled)}
                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-cyan-600/40 disabled:opacity-60 ${
                              flag.enabled
                                ? 'bg-cyan-700 dark:bg-cyan-500'
                                : 'bg-slate-300 dark:bg-slate-700'
                            }`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                                flag.enabled ? 'translate-x-4.5' : 'translate-x-1'
                              }`}
                            />
                          </button>
                        </div>
                      ))}
                    </div>
                  </section>

                  <section className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Tracked 5xx Errors
                    </h4>
                    {opsErrors.length === 0 ? (
                      <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                        No server errors tracked.
                      </p>
                    ) : (
                      <ul className="mt-2 space-y-2">
                        {opsErrors.slice(0, 8).map((err) => (
                          <li
                            key={err.id}
                            className="rounded-lg border border-rose-200/80 bg-rose-50/50 px-3 py-2 text-[11px] dark:border-rose-900/50 dark:bg-rose-950/30"
                          >
                            <div className="flex items-center justify-between gap-2 font-mono text-rose-900 dark:text-rose-200">
                              <span>
                                {err.statusCode} {err.method} {err.path}
                              </span>
                              <span className="text-[10px] opacity-80">{err.traceId.slice(0, 10)}</span>
                            </div>
                            <p className="mt-0.5 text-rose-800/90 dark:text-rose-200/80">{err.message}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>

                  <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                    Active inside this runtime: Brotli/Gzip compression, TTL response caching, W3C trace headers, structured JSON logs, Idempotency-Key guard, circuit breaker, P50/P95/P99 latency tracking, and feature flags. External Redis, PostgreSQL/RLS, CDN, load balancing, staging, and Argon2id configs are ready in <span className="font-mono">docker-compose.production.yml</span> and <span className="font-mono">docs/PRODUCTION_CHECKLIST.md</span>.
                  </p>
                </>
              )}
            </div>
          )}

          {tab === 'bridge' && (
            <div className="space-y-4">
              <section className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/40">
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {bridge?.connected ? 'PC Bridge connected' : 'PC Bridge not detected'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                    {bridge?.connected
                      ? `${bridge.os ?? 'Desktop'} (${bridge.screenWidth ?? 0} × ${bridge.screenHeight ?? 0}) on 127.0.0.1:47821`
                      : 'Optional helper for controlling apps outside the browser with hand gestures.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadBridge()}
                  disabled={bridgeLoading}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${bridgeLoading ? 'animate-spin' : ''}`} />
                  Check
                </button>
              </section>

              <ol className="space-y-3 text-xs text-slate-700 dark:text-slate-300">
                <li className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    1. Download the companion script
                  </p>
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                    Binds strictly to your local machine (127.0.0.1) with top-left corner failsafe abort.
                  </p>
                  <a
                    href="/api/pc/bridge-script"
                    download="dhiyami_pc_bridge.py"
                    className="mt-2.5 inline-flex h-8 items-center gap-1.5 rounded-lg bg-cyan-700 px-3 text-xs font-medium text-white hover:bg-cyan-800"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download dhiyami_pc_bridge.py
                  </a>
                </li>

                <li className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    2. Install Python dependencies
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-slate-900 px-3 py-2 font-mono text-[11px] text-slate-100">
                    <span className="truncate">{installCmd}</span>
                    <button
                      type="button"
                      onClick={() => void handleCopy('install', installCmd)}
                      aria-label="Copy install command"
                      className="shrink-0 text-slate-400 hover:text-white"
                    >
                      {copiedCmd === 'install' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </li>

                <li className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    3. Run on your laptop when needed
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-slate-900 px-3 py-2 font-mono text-[11px] text-slate-100">
                    <span className="truncate">{runCmd}</span>
                    <button
                      type="button"
                      onClick={() => void handleCopy('run', runCmd)}
                      aria-label="Copy run command"
                      className="shrink-0 text-slate-400 hover:text-white"
                    >
                      {copiedCmd === 'run' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                  <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                    Press Ctrl+C in the terminal or slam the mouse to the top-left corner to stop immediately.
                  </p>
                </li>

                <li className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      4. Paste the pairing token printed by the script
                    </p>
                    {bridgeTokenSaved && (
                      <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                        Paired
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                    Required for all mouse, drag, zoom, and keyboard actions so unapproved local pages cannot control your PC.
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <input
                      type="password"
                      value={bridgeToken}
                      onChange={(e) => {
                        setBridgeToken(e.target.value);
                        setBridgeTokenSaved(false);
                      }}
                      placeholder="Paste Pairing Token from terminal"
                      aria-label="PC Bridge pairing token"
                      className="h-8 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-cyan-600 focus:outline-none focus:ring-2 focus:ring-cyan-600/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = normalizeBridgeToken(bridgeToken);
                        try {
                          if (clean) {
                            localStorage.setItem(BRIDGE_TOKEN_STORAGE_KEY, clean);
                            setBridgeToken(clean);
                            setBridgeTokenSaved(true);
                            onToast('PC Bridge pairing token saved.');
                          } else {
                            localStorage.removeItem(BRIDGE_TOKEN_STORAGE_KEY);
                            setBridgeTokenSaved(false);
                            onToast('PC Bridge pairing token cleared.');
                          }
                        } catch {
                          onToast('Could not save pairing token in browser storage.', 'error');
                        }
                      }}
                      className="inline-flex h-8 shrink-0 items-center rounded-lg bg-cyan-700 px-3 text-xs font-medium text-white hover:bg-cyan-800 whitespace-nowrap"
                    >
                      Save token
                    </button>
                    {bridgeTokenSaved && (
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            localStorage.removeItem(BRIDGE_TOKEN_STORAGE_KEY);
                          } catch {
                            // Ignore storage errors
                          }
                          setBridgeToken('');
                          setBridgeTokenSaved(false);
                          onToast('PC Bridge pairing token cleared.');
                        }}
                        className="inline-flex h-8 shrink-0 items-center rounded-lg border border-slate-300 px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </li>
              </ol>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
