import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AppWindow,
  Camera,
  ChevronRight,
  Cpu,
  Edit3,
  Eye,
  FileCode2,
  FileText,
  Folder,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  Monitor,
  Pause,
  Play,
  RefreshCw,
  ScanLine,
  Server,
  Square,
  Trash2,
} from 'lucide-react';

interface DirCategoryStat {
  category: string;
  count: number;
  bytes: number;
  color: string;
}

interface DirEntry {
  name: string;
  path: string;
  isDir: boolean;
  sizeBytes: number;
  category: string;
  color: string;
  ext: string;
  modifiedIso: string;
  childCount: number | null;
  canDelete: boolean;
}

interface ScanDirResponse {
  path: string;
  parent: string | null;
  breadcrumbs: Array<{ name: string; path: string }>;
  summary: {
    totalDirs: number;
    totalFiles: number;
    totalBytes: number;
    categoryBreakdown: DirCategoryStat[];
  };
  entries: DirEntry[];
  truncated: boolean;
}

interface FilePreviewResponse {
  path: string;
  name: string;
  kind: 'image' | 'text' | 'binary';
  sizeBytes: number;
  imageDataUrl: string | null;
  text: string;
}

interface WindowItem {
  id: number;
  workspace: string;
  app: string;
  iconSlug: string;
  title: string;
  pid: number | null;
  focused: boolean;
  rect: { x?: number; y?: number; width?: number; height?: number };
}

interface WorkspaceItem {
  num: number | null;
  name: string;
  focused: boolean;
  visible: boolean;
  output: string;
}

interface OutputDisplay {
  name: string;
  width: number;
  height: number;
  refreshHz: number;
  active: boolean;
}

interface WindowsPayload {
  compositor: string;
  canScreenshot: boolean;
  outputs: OutputDisplay[];
  workspaces: WorkspaceItem[];
  windows: WindowItem[];
}

interface DiskInfo {
  filesystem: string;
  mount: string;
  totalBytes: number;
  usedBytes: number;
  availBytes: number;
  usedPct: number;
}

interface PcProcess {
  pid: number;
  ppid: number;
  comm: string;
  cpu: number;
  mem: number;
  rssMb: number;
  user: string;
  stat: string;
  args: string;
  canManage: boolean;
}

interface PcSystemPayload {
  hostname: string;
  os: string;
  arch: string;
  uptimeSec: number;
  cpuCores: number;
  loadAvg: { m1: number; m5: number; m15: number };
  memory: { totalGb: number; usedGb: number; usedPct: number; swapUsedGb: number; swapTotalGb: number };
  disks: DiskInfo[];
  processes: PcProcess[];
}

function apiHeaders(json = false): Record<string, string> {
  const h: Record<string, string> = {};
  const tok = typeof window !== 'undefined' ? window.localStorage.getItem('dhiyami_token') : null;
  if (tok) h.Authorization = `Bearer ${tok}`;
  if (json) h['Content-Type'] = 'application/json';
  return h;
}

function fmtBytes(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function PcWorkspaceManager({ onDigitalised }: { onDigitalised?: () => void }) {
  const [curPath, setCurPath] = useState<string>('/run/media/technog/Practices');
  const [pathInput, setPathInput] = useState<string>('/run/media/technog/Practices');
  const [showHidden, setShowHidden] = useState<boolean>(false);
  const [dirData, setDirData] = useState<ScanDirResponse | null>(null);
  const [dirError, setDirError] = useState<string | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<DirEntry | null>(null);
  const [preview, setPreview] = useState<FilePreviewResponse | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const [newFolderName, setNewFolderName] = useState('');
  const [renameTarget, setRenameTarget] = useState<DirEntry | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const [winData, setWinData] = useState<WindowsPayload | null>(null);
  const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null);
  const [screenBusy, setScreenBusy] = useState<boolean>(false);
  const [screenSummary, setScreenSummary] = useState<string | null>(null);

  const [sysData, setSysData] = useState<PcSystemPayload | null>(null);
  const [procFilter, setProcFilter] = useState<string>('');
  const [confirmDeletePath, setConfirmDeletePath] = useState<string | null>(null);
  const [confirmKillPid, setConfirmKillPid] = useState<number | null>(null);

  const loadDirectory = useCallback(
    async (targetPath: string, hidden = showHidden) => {
      setDirError(null);
      try {
        const res = await fetch(
          `/v1/ops/pc-scan?path=${encodeURIComponent(targetPath)}&hidden=${String(hidden)}`,
          { headers: apiHeaders() },
        );
        const json = await res.json();
        if (!res.ok) {
          setDirError(json.detail || 'Cannot scan path.');
          return;
        }
        setDirData(json);
        setCurPath(json.path);
        setPathInput(json.path);
      } catch {
        setDirError('Failed to reach PC file scanner backend.');
      }
    },
    [showHidden],
  );

  const loadWindowsAndSystem = useCallback(async () => {
    try {
      const [wRes, sRes, lRes] = await Promise.all([
        fetch('/v1/ops/pc-windows', { headers: apiHeaders() }),
        fetch('/v1/ops/pc-system', { headers: apiHeaders() }),
        fetch('/v1/ops/pc-windows/latest', { headers: apiHeaders() }),
      ]);
      if (wRes.ok) setWinData(await wRes.json());
      if (sRes.ok) setSysData(await sRes.json());
      if (lRes.ok) {
        const latest = await lRes.json();
        if (latest?.screenshotDataUrl) {
          setScreenshotUrl((prev) => prev || latest.screenshotDataUrl);
        }
      }
    } catch { }
  }, []);

  useEffect(() => {
    void loadDirectory(curPath, showHidden);
    void loadWindowsAndSystem();
    const id = window.setInterval(() => {
      void loadWindowsAndSystem();
    }, 4500);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const inspectFile = async (entry: DirEntry) => {
    setSelectedEntry(entry);
    if (entry.isDir) {
      setPreview(null);
      return;
    }
    try {
      const res = await fetch(`/v1/ops/pc-file?path=${encodeURIComponent(entry.path)}`, {
        headers: apiHeaders(),
      });
      if (res.ok) setPreview(await res.json());
    } catch { }
  };

  const handleEntryClick = (entry: DirEntry) => {
    if (entry.isDir) {
      setSelectedEntry(null);
      setPreview(null);
      void loadDirectory(entry.path, showHidden);
    } else {
      void inspectFile(entry);
    }
  };

  const runFsAction = async (action: string, path: string, extra: Record<string, string> = {}) => {
    setStatusNote(null);
    const res = await fetch('/v1/ops/pc-manage', {
      method: 'POST',
      headers: apiHeaders(true),
      body: JSON.stringify({ action, path, ...extra }),
    });
    const json = await res.json();
    if (!res.ok) {
      setStatusNote(json.detail || 'Filesystem action failed.');
      return;
    }
    if (action === 'scan_to_aura' && json.doc) {
      setStatusNote(
        `Scanned ${json.doc.filename}: ${json.doc.signature}, entropy ${json.doc.entropy}, ${json.doc.entities?.length ?? 0} entities indexed to KB.`,
      );
      onDigitalised?.();
    } else {
      setStatusNote(`${action.toUpperCase()} succeeded: ${json.path || path}`);
      await loadDirectory(curPath, showHidden);
    }
  };

  const captureDesktopScreen = async () => {
    setScreenBusy(true);
    setScreenSummary(null);
    try {
      const res = await fetch('/v1/ops/pc-screenshot', {
        method: 'POST',
        headers: apiHeaders(true),
        body: JSON.stringify({ scanOcr: true }),
      });
      const json = await res.json();
      if (res.ok && json.imageDataUrl) {
        setScreenshotUrl(json.imageDataUrl);
        if (json.scanDoc) {
          setScreenSummary(
            `Captured ${fmtBytes(json.sizeBytes)} desktop frame · Entropy ${json.scanDoc.entropy} · ${json.scanDoc.entities?.length ?? 0} entities`,
          );
          onDigitalised?.();
        }
      } else {
        setScreenSummary(json.detail || 'Screen capture failed.');
      }
    } finally {
      setScreenBusy(false);
    }
  };

  const focusDesktopWindow = async (conId: number) => {
    await fetch('/v1/ops/pc-windows/focus', {
      method: 'POST',
      headers: apiHeaders(true),
      body: JSON.stringify({ conId }),
    });
    void loadWindowsAndSystem();
  };

  const controlProcess = async (pid: number, action: 'pause' | 'resume' | 'terminate') => {
    const res = await fetch('/v1/ops/pc-process', {
      method: 'POST',
      headers: apiHeaders(true),
      body: JSON.stringify({ pid, action }),
    });
    const json = await res.json();
    if (res.ok) {
      setStatusNote(`Process PID ${pid} (${json.comm}) → ${action}`);
      void loadWindowsAndSystem();
    } else {
      setStatusNote(json.detail || 'Process action blocked.');
    }
  };

  // Constellation node positions for visual directory map
  const dirGraphNodes = useMemo(() => {
    if (!dirData) return [];
    const top = dirData.entries.slice(0, 18);
    const maxBytes = Math.max(1024, ...top.map((e) => e.sizeBytes));
    const cx = 300;
    const cy = 155;
    return top.map((entry, idx) => {
      const ang = (idx / Math.max(1, top.length)) * Math.PI * 2 - Math.PI / 2;
      const ring = entry.isDir ? 86 : 128;
      const rad = entry.isDir ? 11 : 7 + Math.min(9, (entry.sizeBytes / maxBytes) * 9);
      return {
        entry,
        x: cx + Math.cos(ang) * ring,
        y: cy + Math.sin(ang) * ring,
        r: rad,
      };
    });
  }, [dirData]);

  const filteredProcs = useMemo(() => {
    if (!sysData) return [];
    const q = procFilter.trim().toLowerCase();
    if (!q) return sysData.processes;
    return sysData.processes.filter(
      (p) =>
        p.comm.toLowerCase().includes(q) ||
        p.args.toLowerCase().includes(q) ||
        String(p.pid).includes(q),
    );
  }, [sysData, procFilter]);

  return (
    <div className="space-y-5">
      {/* 1. OPEN WINDOWS, DISPLAYS & LIVE SCREEN CAPTURE */}
      <div className="rounded-2xl border border-cyan-500/25 bg-slate-950/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <AppWindow className="h-4 w-4 text-cyan-400" />
              Live Desktop Windows, Workspaces &amp; Screen Visualizer
            </h2>
            <p className="text-xs text-slate-400">
              Inspect open {winData?.compositor || 'Wayland'} windows, switch window focus, or capture &amp; scan your live desktop screen.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadWindowsAndSystem()}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:border-cyan-400"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh Windows
            </button>
            <button
              type="button"
              onClick={() => void captureDesktopScreen()}
              disabled={screenBusy}
              className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-40"
            >
              <Camera className="h-3.5 w-3.5" />
              {screenBusy ? 'Capturing...' : 'Capture Screen & OCR'}
            </button>
          </div>
        </div>

        {/* Display + Workspace visual cards */}
        <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
          <div className="space-y-3">
            {winData?.outputs?.length ? (
              <div className="flex flex-wrap gap-2 text-[11px]">
                {winData.outputs.map((o) => (
                  <span
                    key={o.name}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-emerald-200 font-mono"
                  >
                    <Monitor className="h-3.5 w-3.5" />
                    {o.name}: {o.width}×{o.height} @ {o.refreshHz}Hz
                  </span>
                ))}
                {winData.workspaces.map((ws) => (
                  <span
                    key={ws.name}
                    className={`rounded-lg border px-2 py-1 font-mono ${ws.focused
                        ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100 font-semibold'
                        : 'border-slate-800 bg-slate-900 text-slate-400'
                      }`}
                  >
                    WS {ws.name}
                  </span>
                ))}
              </div>
            ) : null}

            <div className="grid gap-2.5 sm:grid-cols-2">
              {(winData?.windows || []).map((w) => (
                <div
                  key={w.id}
                  className={`rounded-xl border p-3 transition flex items-start justify-between gap-2.5 ${w.focused
                      ? 'border-cyan-400/70 bg-cyan-500/10 shadow-lg'
                      : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
                    }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="h-9 w-9 shrink-0 rounded-lg border border-slate-700 bg-slate-950 p-1.5">
                      <img
                        src={`/v1/ops/app-icon?name=${encodeURIComponent(w.iconSlug || w.app)}`}
                        alt={w.app}
                        className="h-full w-full object-contain"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-white">{w.title}</div>
                      <div className="text-[10px] text-cyan-300 font-mono">
                        WS {w.workspace} · {w.app} {w.pid ? `· PID ${w.pid}` : ''}
                      </div>
                      <div className="text-[10px] text-slate-500 font-mono">
                        {w.rect.width ?? '?'}×{w.rect.height ?? '?'}px {w.focused ? '· FOCUSED' : ''}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void focusDesktopWindow(w.id)}
                    className="shrink-0 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[10px] text-slate-200 hover:border-cyan-400"
                  >
                    Focus
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Live Captured Desktop Screen Viewer */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 flex flex-col gap-2">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <ScanLine className="h-3.5 w-3.5 text-cyan-400" />
              Live Desktop Frame Preview
            </div>
            {screenshotUrl ? (
              <img
                src={screenshotUrl}
                alt="Live desktop screenshot"
                className="w-full max-h-52 rounded-lg border border-slate-800 object-contain bg-black"
              />
            ) : (
              <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-slate-800 text-xs text-slate-500 text-center px-4">
                Click &ldquo;Capture Screen &amp; OCR&rdquo; to snapshot your live Wayland screen and extract text/entities.
              </div>
            )}
            {screenSummary && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-200">
                {screenSummary}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2. PC FILES, FOLDERS VISUALIZER & DIRECTORY MANAGER */}
      <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Folder className="h-4 w-4 text-sky-400" />
              PC File &amp; Directory Visualizer + Manager
            </h2>
            <p className="text-xs text-slate-400">
              Explore folders visually as a sized galaxy constellation, inspect files, create/rename/delete items, or scan files into AI Knowledge RAG.
            </p>
          </div>
          <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={showHidden}
              onChange={(e) => {
                setShowHidden(e.target.checked);
                void loadDirectory(curPath, e.target.checked);
              }}
            />
            Show dotfiles
          </label>
        </div>

        {/* Quick location pills + Path input */}
        <div className="flex flex-wrap items-center gap-2">
          {[
            ['Home (~)', '~'],
            ['Practices', '/run/media/technog/Practices'],
            ['Dhiyami', '/run/media/technog/Practices/Dhiyami'],
            ['Assistant', '/run/media/technog/Practices/Dhiyami/Assistant'],
            ['/tmp', '/tmp'],
          ].map(([label, p]) => (
            <button
              key={label}
              type="button"
              onClick={() => void loadDirectory(p, showHidden)}
              className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-300 hover:border-sky-400 hover:text-white"
            >
              {label}
            </button>
          ))}
          <div className="flex flex-1 min-w-[220px] gap-1.5">
            <input
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void loadDirectory(pathInput, showHidden)}
              className="flex-1 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-mono text-white"
            />
            <button
              type="button"
              onClick={() => void loadDirectory(pathInput, showHidden)}
              className="rounded-xl bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950"
            >
              Scan Path
            </button>
          </div>
        </div>

        {/* Breadcrumbs */}
        {dirData && (
          <div className="flex flex-wrap items-center gap-1 text-xs text-slate-400">
            {dirData.breadcrumbs.map((bc, idx) => (
              <React.Fragment key={bc.path}>
                <button
                  type="button"
                  onClick={() => void loadDirectory(bc.path, showHidden)}
                  className="rounded px-1.5 py-0.5 hover:bg-slate-800 hover:text-sky-300 font-mono"
                >
                  {bc.name}
                </button>
                {idx < dirData.breadcrumbs.length - 1 && <ChevronRight className="h-3 w-3" />}
              </React.Fragment>
            ))}
            <span className="ml-auto font-mono text-[11px] text-slate-400">
              {dirData.summary.totalDirs} folders · {dirData.summary.totalFiles} files · {fmtBytes(dirData.summary.totalBytes)}
            </span>
          </div>
        )}

        {(dirError || statusNote) && (
          <div
            className={`rounded-xl border px-3 py-2 text-xs ${dirError
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                : 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200'
              }`}
          >
            {dirError || statusNote}
          </div>
        )}

        {/* Directory Visual Constellation + File Table + Previewer */}
        <div className="grid gap-4 lg:grid-cols-[1fr_1.15fr]">
          {/* Left: Directory Constellation + Category Breakdown + Create Folder */}
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-2 overflow-hidden">
              <svg viewBox="0 0 600 310" className="w-full h-56">
                <circle cx="300" cy="155" r="86" fill="none" stroke="rgba(56,189,248,0.18)" strokeDasharray="4 4" />
                <circle cx="300" cy="155" r="128" fill="none" stroke="rgba(129,140,248,0.18)" strokeDasharray="6 6" />
                {dirGraphNodes.map((n) => {
                  const isSel = selectedEntry?.path === n.entry.path;
                  return (
                    <g
                      key={n.entry.path}
                      onClick={() => handleEntryClick(n.entry)}
                      className="cursor-pointer"
                    >
                      <line
                        x1="300"
                        y1="155"
                        x2={n.x}
                        y2={n.y}
                        stroke={n.entry.color}
                        strokeOpacity={isSel ? 0.95 : 0.35}
                        strokeWidth={isSel ? 2.2 : 1.1}
                      />
                      <circle
                        cx={n.x}
                        cy={n.y}
                        r={isSel ? n.r + 3 : n.r}
                        fill={n.entry.color}
                        fillOpacity={n.entry.isDir ? 0.32 : 0.85}
                        stroke={isSel ? '#ffffff' : n.entry.color}
                        strokeWidth={isSel ? 2 : 1.4}
                      />
                      <text
                        x={n.x}
                        y={n.y + n.r + 12}
                        textAnchor="middle"
                        fill="#e2e8f0"
                        fontSize="9.5"
                      >
                        {n.entry.name.slice(0, 14)}
                      </text>
                    </g>
                  );
                })}
                <circle cx="300" cy="155" r="24" fill="#0284c7" fillOpacity="0.35" stroke="#38bdf8" strokeWidth="2" />
                <text x="300" y="159" textAnchor="middle" fill="#f0f9ff" fontSize="9.5" fontWeight="bold">
                  {(dirData?.breadcrumbs[dirData.breadcrumbs.length - 1]?.name || 'DIR').slice(0, 10)}
                </text>
              </svg>
            </div>

            {/* Category size breakdown pills */}
            {dirData && (
              <div className="flex flex-wrap gap-1.5 text-[10px]">
                {dirData.summary.categoryBreakdown.map((c) => (
                  <span
                    key={c.category}
                    className="rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-slate-200 flex items-center gap-1.5"
                  >
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: c.color }} />
                    <span className="capitalize font-medium">{c.category}:</span>
                    <span>{c.count} ({fmtBytes(c.bytes)})</span>
                  </span>
                ))}
              </div>
            )}

            {/* Create folder */}
            <div className="flex gap-2">
              <input
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="New folder name..."
                className="flex-1 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-white"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newFolderName.trim()) return;
                  void runFsAction('mkdir', curPath, { newName: newFolderName });
                  setNewFolderName('');
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white"
              >
                <FolderPlus className="h-3.5 w-3.5" /> Create Folder
              </button>
            </div>

            {/* File Previewer */}
            {selectedEntry && (
              <div className="rounded-xl border border-slate-800 bg-slate-900/75 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="truncate text-xs font-semibold text-white">
                    {selectedEntry.name} ({fmtBytes(selectedEntry.sizeBytes)})
                  </div>
                  <button
                    type="button"
                    onClick={() => void runFsAction('scan_to_aura', selectedEntry.path)}
                    className="shrink-0 rounded-lg bg-amber-500 px-2.5 py-1 text-[10px] font-semibold text-slate-950"
                  >
                    Digitalise &amp; Index
                  </button>
                </div>
                {preview?.kind === 'image' && preview.imageDataUrl && (
                  <img
                    src={preview.imageDataUrl}
                    alt={preview.name}
                    className="max-h-48 w-full rounded-lg border border-slate-800 object-contain bg-black"
                  />
                )}
                {preview && preview.text && (
                  <pre className="max-h-44 overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-950 p-2.5 text-[11px] font-mono text-slate-300">
                    {preview.text}
                  </pre>
                )}
              </div>
            )}
          </div>

          {/* Right: File & Folder List with Rename/Delete/Inspect */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3 flex flex-col gap-2">
            {renameTarget && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2">
                <span className="text-[11px] text-amber-200">Rename {renameTarget.name}:</span>
                <input
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  className="flex-1 rounded bg-slate-950 px-2 py-1 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    void runFsAction('rename', renameTarget.path, { newName: renameValue });
                    setRenameTarget(null);
                  }}
                  className="rounded bg-amber-500 px-2 py-1 text-[10px] font-semibold text-slate-950"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setRenameTarget(null)}
                  className="rounded bg-slate-800 px-2 py-1 text-[10px] text-slate-300"
                >
                  Cancel
                </button>
              </div>
            )}

            <div className="max-h-[420px] overflow-y-auto space-y-1 pr-1">
              {(dirData?.entries || []).map((entry) => (
                <div
                  key={entry.path}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-950/60 px-2.5 py-1.5 text-xs hover:border-slate-700"
                >
                  <button
                    type="button"
                    onClick={() => handleEntryClick(entry)}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left"
                  >
                    {entry.isDir ? (
                      <Folder className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                    ) : entry.category === 'image' ? (
                      <ImageIcon className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    ) : entry.category === 'code' ? (
                      <FileCode2 className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                    ) : (
                      <FileText className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    )}
                    <span className="truncate font-medium text-slate-200">{entry.name}</span>
                  </button>
                  <span className="font-mono text-[10px] text-slate-500 shrink-0">
                    {entry.isDir ? `${entry.childCount ?? 0} items` : fmtBytes(entry.sizeBytes)}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    {!entry.isDir && (
                      <button
                        type="button"
                        title="Preview & inspect"
                        onClick={() => void inspectFile(entry)}
                        className="rounded p-1 text-slate-400 hover:text-cyan-300"
                      >
                        <Eye className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      title="Rename"
                      onClick={() => {
                        setRenameTarget(entry);
                        setRenameValue(entry.name);
                      }}
                      className="rounded p-1 text-slate-400 hover:text-amber-300"
                    >
                      <Edit3 className="h-3 w-3" />
                    </button>
                    {entry.canDelete && (
                      <button
                        type="button"
                        title={confirmDeletePath === entry.path ? 'Click again to confirm delete' : 'Delete'}
                        onClick={() => {
                          if (confirmDeletePath === entry.path) {
                            setConfirmDeletePath(null);
                            void runFsAction('delete', entry.path);
                          } else {
                            setConfirmDeletePath(entry.path);
                            window.setTimeout(() => setConfirmDeletePath((cur) => (cur === entry.path ? null : cur)), 3500);
                          }
                        }}
                        className={`rounded p-1 ${confirmDeletePath === entry.path ? 'bg-rose-500/20 text-rose-300 text-[10px] font-medium px-1.5' : 'text-slate-400 hover:text-rose-400'}`}
                      >
                        {confirmDeletePath === entry.path ? 'Confirm?' : <Trash2 className="h-3 w-3" />}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 3. SYSTEM HARDWARE, DISK STORAGE & LIVE PROCESS MANAGER */}
      {sysData && (
        <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Server className="h-4 w-4 text-emerald-400" />
                System Resource, Disk &amp; Live Process Controller ({sysData.hostname})
              </h2>
              <p className="text-xs text-slate-400">
                {sysData.os} ({sysData.arch}) · {sysData.cpuCores} CPU cores · Load {sysData.loadAvg.m1}/{sysData.loadAvg.m5}/{sysData.loadAvg.m15}
              </p>
            </div>
            <div className="font-mono text-xs text-emerald-300">
              RAM {sysData.memory.usedGb}/{sysData.memory.totalGb} GB ({sysData.memory.usedPct}%)
            </div>
          </div>

          {/* Mounted Disk Bars */}
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {sysData.disks.map((d) => (
              <div key={d.mount} className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-white flex items-center gap-1.5">
                    <HardDrive className="h-3.5 w-3.5 text-cyan-400" />
                    {d.mount}
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">
                    {fmtBytes(d.usedBytes)} / {fmtBytes(d.totalBytes)} ({d.usedPct}%)
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${d.usedPct > 85 ? 'bg-rose-500' : d.usedPct > 70 ? 'bg-amber-400' : 'bg-emerald-400'
                      }`}
                    style={{ width: `${Math.min(100, d.usedPct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Running User Processes Controller */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Cpu className="h-3.5 w-3.5 text-indigo-400" />
                Live Running Processes ({filteredProcs.length})
              </div>
              <input
                value={procFilter}
                onChange={(e) => setProcFilter(e.target.value)}
                placeholder="Filter PID or command..."
                className="w-56 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs text-white"
              />
            </div>

            <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-800 bg-slate-900/40 divide-y divide-slate-800/70">
              {filteredProcs.map((p) => (
                <div key={p.pid} className="flex items-center justify-between gap-3 px-3 py-1.5 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-cyan-300">PID {p.pid}</span>
                      <span className="font-semibold text-white">{p.comm}</span>
                      <span className="font-mono text-[10px] text-slate-400">
                        CPU {p.cpu}% · RAM {p.rssMb} MB · {p.stat}
                      </span>
                    </div>
                    <div className="truncate font-mono text-[10px] text-slate-500">{p.args}</div>
                  </div>
                  {p.canManage ? (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        title="Pause process (SIGSTOP)"
                        onClick={() => void controlProcess(p.pid, 'pause')}
                        className="rounded border border-slate-700 p-1 text-amber-300 hover:bg-amber-500/15"
                      >
                        <Pause className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Resume process (SIGCONT)"
                        onClick={() => void controlProcess(p.pid, 'resume')}
                        className="rounded border border-slate-700 p-1 text-emerald-300 hover:bg-emerald-500/15"
                      >
                        <Play className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title={confirmKillPid === p.pid ? 'Click again to send SIGTERM' : 'Terminate process (SIGTERM)'}
                        onClick={() => {
                          if (confirmKillPid === p.pid) {
                            setConfirmKillPid(null);
                            void controlProcess(p.pid, 'terminate');
                          } else {
                            setConfirmKillPid(p.pid);
                            window.setTimeout(() => setConfirmKillPid((cur) => (cur === p.pid ? null : cur)), 3500);
                          }
                        }}
                        className={`rounded border p-1 ${confirmKillPid === p.pid ? 'border-rose-500/60 bg-rose-500/20 text-rose-200 text-[10px] font-medium px-1.5' : 'border-slate-700 text-rose-400 hover:bg-rose-500/15'}`}
                      >
                        {confirmKillPid === p.pid ? 'Stop?' : <Square className="h-3 w-3" />}
                      </button>
                    </div>
                  ) : (
                    <span className="text-[10px] font-mono text-slate-500 flex items-center gap-1">
                      <Activity className="h-3 w-3 text-emerald-400" /> Protected
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
