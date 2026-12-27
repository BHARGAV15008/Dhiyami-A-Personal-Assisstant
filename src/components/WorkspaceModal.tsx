import {
  Check,
  Copy,
  Database,
  Download,
  HardDrive,
  Laptop,
  RefreshCw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatBytes, formatUptime } from '../../shared/backup';
import { BRIDGE_TOKEN_STORAGE_KEY, normalizeBridgeToken } from '../../shared/pcBridge';
import type { AppStatePayload } from '../../shared/types';
import { api } from '../api';

interface WorkspaceModalProps {
  open: boolean;
  onClose: () => void;
  onStateRestored: (state: AppStatePayload) => void;
  onToast: (text: string, tone?: 'ok' | 'error') => void;
}

type ModalTab = 'backup' | 'bridge';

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

export function WorkspaceModal({ open, onClose, onStateRestored, onToast }: WorkspaceModalProps) {
  const [tab, setTab] = useState<ModalTab>('backup');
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

  useEffect(() => {
    if (!open) return;
    void loadHealth();
    void loadBridge();
  }, [open, loadHealth, loadBridge]);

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
            <HardDrive className="h-4.5 w-4.5 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
            <h2
              id="workspace-modal-title"
              className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Backup, Health &amp; PC Bridge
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

        <div className="flex gap-1 border-b border-slate-200 px-5 pt-2 dark:border-slate-800">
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
