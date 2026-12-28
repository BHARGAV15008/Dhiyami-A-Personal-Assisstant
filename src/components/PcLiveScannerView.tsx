import {
  Activity,
  AppWindow,
  BookOpen,
  ChevronRight,
  Eye,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  Lock,
  Monitor,
  Pencil,
  Radar,
  RefreshCw,
  Scan,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LiveOsWindowsReport, PcDirectoryEntry, PcDirectoryReport } from '../../server/pcScanner';
import {
  computeFrameActivityStats,
  formatFileSize,
  type FileCategory,
  type FrameActivityStats,
} from '../../shared/pcScanner';
import type { AppStatePayload } from '../../shared/types';
import { api } from '../api';
import { AnimatedMarkdown } from './AnimatedMarkdown';
import { SoftwareAppIcon } from './SoftwareAppIcon';

export type PcScannerTab = 'window' | 'system' | 'files';

interface PcLiveScannerViewProps {
  initialTab?: PcScannerTab;
  geminiConfigured: boolean;
  onStateUpdate: (next: AppStatePayload) => void;
  onToast: (text: string, tone?: 'ok' | 'error') => void;
}

const CATEGORY_COLORS: Record<FileCategory, string> = {
  folder: 'bg-cyan-600 dark:bg-cyan-500',
  code: 'bg-indigo-600 dark:bg-indigo-400',
  config: 'bg-amber-500 dark:bg-amber-400',
  data: 'bg-emerald-600 dark:bg-emerald-400',
  docs: 'bg-sky-500 dark:bg-sky-400',
  media: 'bg-rose-500 dark:bg-rose-400',
  other: 'bg-slate-400 dark:bg-slate-500',
};

const CATEGORY_LABELS: Record<FileCategory, string> = {
  folder: 'Folders',
  code: 'Code',
  config: 'Config',
  data: 'Data',
  docs: 'Docs',
  media: 'Media',
  other: 'Other',
};

function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function FileCategoryIcon({ entry }: { entry: PcDirectoryEntry }) {
  if (entry.isDir) return <Folder className="h-4 w-4 shrink-0 text-cyan-600 dark:text-cyan-400" aria-hidden="true" />;
  if (entry.category === 'code') return <FileCode2 className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />;
  if (entry.category === 'data') return <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />;
  if (entry.category === 'media') return <ImageIcon className="h-4 w-4 shrink-0 text-rose-500 dark:text-rose-400" aria-hidden="true" />;
  return <FileText className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />;
}

export function PcLiveScannerView({
  initialTab = 'window',
  geminiConfigured,
  onStateUpdate,
  onToast,
}: PcLiveScannerViewProps) {
  const [tab, setTab] = useState<PcScannerTab>(initialTab);

  // Sync when navigated from Assistant / Command Palette
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  // ---------------------------------------------------------------------------
  // 1. Live Screen / Active Window Scanner State
  // ---------------------------------------------------------------------------
  const videoRef = useRef<HTMLVideoElement>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const prevLumaRef = useRef<Uint8Array | null>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);

  const [captureActive, setCaptureActive] = useState(false);
  const [captureLabel, setCaptureLabel] = useState<string>('');
  const [captureDims, setCaptureDims] = useState<{ w: number; h: number } | null>(null);
  const [staticImageUrl, setStaticImageUrl] = useState<string | null>(null);
  const [staticImageBase64, setStaticImageBase64] = useState<string | null>(null);
  const [staticImageMime, setStaticImageMime] = useState<'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'>('image/png');
  const [watchMode, setWatchMode] = useState(false);
  const [scanPulse, setScanPulse] = useState(false);
  const [frameStats, setFrameStats] = useState<Omit<FrameActivityStats, 'lumaSnapshot'> | null>(null);
  const [lastMotionAlert, setLastMotionAlert] = useState<string | null>(null);
  const [screenError, setScreenError] = useState<string | null>(null);
  const [scanCount, setScanCount] = useState(0);
  const [aiAuditBusy, setAiAuditBusy] = useState(false);
  const [aiAuditPrompt, setAiAuditPrompt] = useState(
    'Identify the active application/window, summarize visible content or errors, and highlight anything that needs attention.'
  );
  const [aiAuditResult, setAiAuditResult] = useState<{ text: string; durationMs: number } | null>(null);

  // ---------------------------------------------------------------------------
  // 2. OS Windows & Processes Scanner State
  // ---------------------------------------------------------------------------
  const [osReport, setOsReport] = useState<LiveOsWindowsReport | null>(null);
  const [osLoading, setOsLoading] = useState(false);
  const [osError, setOsError] = useState<string | null>(null);
  const [osFilter, setOsFilter] = useState('');

  // ---------------------------------------------------------------------------
  // 3. Files & Directory Explorer / Manager State
  // ---------------------------------------------------------------------------
  const [dirReport, setDirReport] = useState<PcDirectoryReport | null>(null);
  const [dirLoading, setDirLoading] = useState(false);
  const [dirError, setDirError] = useState<string | null>(null);
  const [dirSearch, setDirSearch] = useState('');
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeletePath, setConfirmDeletePath] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{
    name: string;
    relativePath: string;
    sizeBytes: number;
    content: string;
    truncated: boolean;
  } | null>(null);

  const stopScreenCapture = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    prevLumaRef.current = null;
    setCaptureActive(false);
    setWatchMode(false);
  }, []);

  useEffect(() => {
    return () => stopScreenCapture();
  }, [stopScreenCapture]);

  const analyzeCurrentSourceFrame = useCallback(
    (source: HTMLVideoElement | HTMLImageElement, labelForAlert?: string) => {
      const srcW = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
      const srcH = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
      if (!srcW || !srcH) return;

      const sampleW = 64;
      const sampleH = Math.max(18, Math.round((srcH / srcW) * sampleW));
      if (!sampleCanvasRef.current) {
        sampleCanvasRef.current = document.createElement('canvas');
      }
      const canvas = sampleCanvasRef.current;
      canvas.width = sampleW;
      canvas.height = sampleH;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(source, 0, 0, sampleW, sampleH);
      const img = ctx.getImageData(0, 0, sampleW, sampleH);
      const stats = computeFrameActivityStats(prevLumaRef.current, img.data, sampleW, sampleH);
      prevLumaRef.current = stats.lumaSnapshot;
      setCaptureDims({ w: srcW, h: srcH });
      setFrameStats({
        avgLuminance: stats.avgLuminance,
        contrastEnergy: stats.contrastEnergy,
        motionDeltaPct: stats.motionDeltaPct,
        dominantTone: stats.dominantTone,
        hotBoxes: stats.hotBoxes,
      });
      setScanCount((c) => c + 1);
      if (stats.motionDeltaPct >= 18 && labelForAlert) {
        setLastMotionAlert(`Window change detected (${stats.motionDeltaPct}% delta) at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`);
      }
    },
    []
  );

  const captureSnapshotBase64 = useCallback((): { data: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' } | null => {
    if (captureActive && videoRef.current && videoRef.current.videoWidth > 0) {
      const video = videoRef.current;
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(video.videoWidth, 1280);
      canvas.height = Math.round((video.videoHeight / video.videoWidth) * canvas.width);
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL('image/jpeg', 0.86);
      return { data: url.slice(url.indexOf(',') + 1), mimeType: 'image/jpeg' };
    }
    if (staticImageBase64) {
      return { data: staticImageBase64, mimeType: staticImageMime };
    }
    return null;
  }, [captureActive, staticImageBase64, staticImageMime]);

  const startLiveWindowScan = async () => {
    setScreenError(null);
    setAiAuditResult(null);
    setLastMotionAlert(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setScreenError(
        'Live OS window capture (getDisplayMedia) is blocked in this browser frame. Upload a screenshot below to run the exact same live HUD scan.'
      );
      return;
    }
    try {
      stopScreenCapture();
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 15, max: 30 } },
        audio: false,
      });
      streamRef.current = stream;
      setStaticImageUrl(null);
      setStaticImageBase64(null);
      setCaptureActive(true);
      const track = stream.getVideoTracks()[0];
      const settings = track?.getSettings?.();
      const surface = (settings as { displaySurface?: string } | undefined)?.displaySurface;
      setCaptureLabel(
        surface === 'window'
          ? 'Active OS Window'
          : surface === 'browser'
          ? 'Active Browser Tab'
          : surface === 'monitor'
          ? 'Entire PC Screen'
          : track?.label || 'Shared Display'
      );
      if (track) {
        track.onended = () => {
          stopScreenCapture();
        };
      }
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().then(() => {
            setScanPulse(true);
            window.setTimeout(() => {
              if (videoRef.current) analyzeCurrentSourceFrame(videoRef.current, 'Active stream');
              setScanPulse(false);
            }, 450);
          });
        }
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Screen capture was cancelled.';
      setScreenError(
        msg.toLowerCase().includes('denied') || msg.toLowerCase().includes('cancel')
          ? 'Window sharing was cancelled or blocked by permissions. Click again to select a window/tab, or upload a screenshot.'
          : msg
      );
    }
  };

  // Continuous live frame telemetry while capture is active (faster in Watch Mode)
  useEffect(() => {
    if (!captureActive) return;
    const intervalMs = watchMode ? 1200 : 2800;
    const timer = window.setInterval(() => {
      if (videoRef.current && videoRef.current.videoWidth > 0) {
        analyzeCurrentSourceFrame(videoRef.current, watchMode ? 'Watch mode' : undefined);
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [analyzeCurrentSourceFrame, captureActive, watchMode]);

  const handleUploadScreenshot = async (file: File | undefined) => {
    if (!file) return;
    setScreenError(null);
    setAiAuditResult(null);
    stopScreenCapture();
    if (file.size > 6 * 1024 * 1024) {
      setScreenError('Please pick a screenshot under 6 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const comma = dataUrl.indexOf(',');
      const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
      const mime =
        file.type === 'image/jpeg' || file.type === 'image/webp' || file.type === 'image/gif'
          ? file.type
          : 'image/png';
      setStaticImageUrl(dataUrl);
      setStaticImageBase64(b64);
      setStaticImageMime(mime);
      setCaptureLabel(file.name);
      prevLumaRef.current = null;
      const img = new Image();
      img.onload = () => {
        setScanPulse(true);
        analyzeCurrentSourceFrame(img, file.name);
        window.setTimeout(() => setScanPulse(false), 1400);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleRunManualPulse = () => {
    setScanPulse(true);
    if (captureActive && videoRef.current) {
      analyzeCurrentSourceFrame(videoRef.current, 'Manual scan');
    } else if (staticImageUrl) {
      const img = new Image();
      img.onload = () => analyzeCurrentSourceFrame(img, captureLabel);
      img.src = staticImageUrl;
    }
    window.setTimeout(() => setScanPulse(false), 1400);
  };

  const handleAiVisionAudit = async () => {
    const snap = captureSnapshotBase64();
    if (!snap) {
      setScreenError('Start scanning a live window/tab or upload a screenshot first.');
      return;
    }
    setAiAuditBusy(true);
    setScreenError(null);
    setScanPulse(true);
    try {
      const res = await api.analyzeVision({
        data: snap.data,
        mimeType: snap.mimeType,
        prompt: aiAuditPrompt.trim() || undefined,
      });
      setAiAuditResult({ text: res.analysis, durationMs: res.durationMs });
      onStateUpdate(res.state);
    } catch (err) {
      setScreenError(err instanceof Error ? err.message : 'AI screen inspection failed.');
    } finally {
      setAiAuditBusy(false);
      setScanPulse(false);
    }
  };

  // Load OS Windows report
  const refreshOsWindows = useCallback(async () => {
    setOsLoading(true);
    setOsError(null);
    try {
      const rep = await api.pcScanWindows();
      setOsReport(rep);
    } catch (err) {
      setOsError(err instanceof Error ? err.message : 'Could not scan OS windows.');
    } finally {
      setOsLoading(false);
    }
  }, []);

  // Load Directory report
  const loadDirectory = useCallback(async (relPath = '') => {
    setDirLoading(true);
    setDirError(null);
    try {
      const rep = await api.pcListFiles(relPath);
      setDirReport(rep);
      setConfirmDeletePath(null);
      setRenamingPath(null);
    } catch (err) {
      setDirError(err instanceof Error ? err.message : 'Could not scan directory.');
    } finally {
      setDirLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'system' && !osReport && !osLoading) void refreshOsWindows();
    if (tab === 'files' && !dirReport && !dirLoading) void loadDirectory('');
  }, [dirLoading, dirReport, loadDirectory, osLoading, osReport, refreshOsWindows, tab]);

  const filteredProcesses = useMemo(() => {
    const q = osFilter.trim().toLowerCase();
    const list = osReport?.processes ?? [];
    if (!q) return list;
    return list.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        String(p.pid).includes(q) ||
        p.badge.label.toLowerCase().includes(q)
    );
  }, [osFilter, osReport]);

  const filteredEntries = useMemo(() => {
    const q = dirSearch.trim().toLowerCase();
    const list = dirReport?.entries ?? [];
    if (!q) return list;
    return list.filter((e) => e.name.toLowerCase().includes(q) || e.category.includes(q));
  }, [dirReport, dirSearch]);

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setDirError(null);
    try {
      const res = await api.pcMkdir(dirReport?.currentPath ?? '', newFolderName.trim());
      setDirReport(res.report);
      setNewFolderName('');
      setNewFolderOpen(false);
      onToast(`Created folder "${res.relativePath}".`);
    } catch (err) {
      setDirError(err instanceof Error ? err.message : 'Could not create folder.');
    }
  };

  const handleRenameSubmit = async (oldPath: string) => {
    if (!renameValue.trim()) return;
    setDirError(null);
    try {
      const res = await api.pcRename(oldPath, renameValue.trim());
      setDirReport(res.report);
      setRenamingPath(null);
      onToast(`Renamed to "${res.relativePath}".`);
    } catch (err) {
      setDirError(err instanceof Error ? err.message : 'Could not rename item.');
    }
  };

  const handleDeleteConfirm = async (relPath: string) => {
    setDirError(null);
    try {
      const res = await api.pcDelete(relPath);
      setDirReport(res.report);
      setConfirmDeletePath(null);
      onToast(`Deleted "${res.relativePath}".`);
    } catch (err) {
      setDirError(err instanceof Error ? err.message : 'Could not delete item.');
    }
  };

  const handlePreviewFile = async (relPath: string) => {
    setDirError(null);
    try {
      const preview = await api.pcPreviewFile(relPath);
      setPreviewDoc(preview);
    } catch (err) {
      setDirError(err instanceof Error ? err.message : 'Could not preview file.');
    }
  };

  const handleSendPreviewToKb = async () => {
    if (!previewDoc) return;
    try {
      const res = await api.addKbDoc({
        title: previewDoc.name,
        filename: previewDoc.relativePath,
        content: previewDoc.content,
        tags: ['workspace-scan'],
      });
      onStateUpdate(res.state);
      onToast(`Indexed "${previewDoc.name}" into Knowledge Base.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to index file.', 'error');
    }
  };

  const hasLiveVisual = captureActive || Boolean(staticImageUrl);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            PC &amp; screen scanner
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Live visual scanning for active OS windows, browser tabs, running processes, and workspace directories.
          </p>
        </div>

        <div className="flex w-fit shrink-0 items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/70">
          <button
            type="button"
            onClick={() => setTab('window')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'window'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-[#10161d] dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
            Live Screen
          </button>
          <button
            type="button"
            onClick={() => setTab('system')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'system'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-[#10161d] dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <AppWindow className="h-3.5 w-3.5" aria-hidden="true" />
            OS Windows
          </button>
          <button
            type="button"
            onClick={() => setTab('files')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'files'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-[#10161d] dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
            Files &amp; Folders
          </button>
        </div>
      </div>

      {/* =================================================================== */}
      {/* TAB 1: LIVE SCREEN / ACTIVE WINDOW SCANNER                          */}
      {/* =================================================================== */}
      {tab === 'window' && (
        <div className="space-y-5">
          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-[#10161d]">
            <div className="flex flex-wrap items-center gap-2">
              {captureActive ? (
                <button
                  type="button"
                  onClick={stopScreenCapture}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-rose-800"
                >
                  <Square className="h-3.5 w-3.5" aria-hidden="true" />
                  Stop Live Scan
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void startLiveWindowScan()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-cyan-800"
                >
                  <Scan className="h-3.5 w-3.5" aria-hidden="true" />
                  Scan Active Window / Tab
                </button>
              )}

              <input
                ref={uploadInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={(e) => {
                  void handleUploadScreenshot(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => uploadInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Upload Screenshot
              </button>

              {hasLiveVisual && (
                <button
                  type="button"
                  onClick={handleRunManualPulse}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-300 bg-cyan-50 px-3 py-2 text-xs font-medium text-cyan-800 hover:bg-cyan-100 dark:border-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-300"
                >
                  <Radar className="h-3.5 w-3.5" aria-hidden="true" />
                  Re-scan Frame
                </button>
              )}
            </div>

            <div className="flex items-center gap-3">
              {captureActive && (
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={watchMode}
                    onChange={(e) => setWatchMode(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-cyan-700 focus:ring-cyan-600"
                  />
                  Background Watch
                </label>
              )}
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {captureActive
                  ? `LIVE · ${captureLabel}`
                  : staticImageUrl
                  ? `SNAPSHOT · ${captureLabel}`
                  : 'STANDBY'}
              </span>
            </div>
          </div>

          {screenError && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              {screenError}
            </div>
          )}

          {/* Futuristic HUD Live Scan Stage */}
          <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-[#070d14] shadow-lg">
            {/* Subtle tactical grid background */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-20"
              style={{
                backgroundImage:
                  'linear-gradient(to right, rgba(34,211,238,0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(34,211,238,0.22) 1px, transparent 1px)',
                backgroundSize: '42px 42px',
              }}
            />

            {/* Corner Targeting Reticles */}
            <div aria-hidden="true" className="pointer-events-none absolute left-4 top-4 h-7 w-7 border-l-2 border-t-2 border-cyan-400/80" />
            <div aria-hidden="true" className="pointer-events-none absolute right-4 top-4 h-7 w-7 border-r-2 border-t-2 border-cyan-400/80" />
            <div aria-hidden="true" className="pointer-events-none absolute bottom-4 left-4 h-7 w-7 border-b-2 border-l-2 border-cyan-400/80" />
            <div aria-hidden="true" className="pointer-events-none absolute bottom-4 right-4 h-7 w-7 border-b-2 border-r-2 border-cyan-400/80" />

            <div className="relative flex aspect-[16/9] max-h-[500px] w-full items-center justify-center overflow-hidden">
              {captureActive ? (
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="h-full w-full object-contain"
                />
              ) : staticImageUrl ? (
                <img
                  src={staticImageUrl}
                  alt="Scanned screen snapshot"
                  className="h-full w-full object-contain"
                />
              ) : (
                <div className="relative z-10 max-w-md px-6 text-center">
                  <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-cyan-500/40 bg-cyan-500/10 text-cyan-300">
                    <Radar className="h-8 w-8 animate-scan-pulse" aria-hidden="true" />
                  </div>
                  <h3 className="mt-4 font-display text-lg font-semibold text-white">
                    Ready to scan your live screen or active window
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                    Click <span className="font-semibold text-cyan-300">Scan Active Window / Tab</span> to choose any running PC window, application, or browser tab. Dhiyami runs live laser-sweep analysis, motion tracking, active UI region detection, and optional AI inspection.
                  </p>
                  <button
                    type="button"
                    onClick={() => void startLiveWindowScan()}
                    className="mt-5 inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white shadow transition-colors hover:bg-cyan-500"
                  >
                    <Scan className="h-4 w-4" aria-hidden="true" />
                    Start Live Window Scan
                  </button>
                </div>
              )}

              {/* Data-driven active UI / motion bounding boxes */}
              {hasLiveVisual &&
                frameStats?.hotBoxes.map((box, idx) => (
                  <div
                    key={`${idx}-${box.x}-${box.y}`}
                    aria-hidden="true"
                    className="pointer-events-none absolute border border-cyan-400/75 bg-cyan-400/8 transition-all duration-500"
                    style={{
                      left: `${box.x * 100}%`,
                      top: `${box.y * 100}%`,
                      width: `${box.w * 100}%`,
                      height: `${box.h * 100}%`,
                    }}
                  >
                    <span className="absolute left-1 top-1 rounded bg-[#070d14]/85 px-1.5 py-0.5 font-mono text-[10px] font-medium text-cyan-300">
                      {box.label} · {Math.round(box.intensity * 100)}%
                    </span>
                  </div>
                ))}

              {/* Sweeping laser scan beam */}
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-x-0 h-16 bg-gradient-to-b from-transparent via-cyan-400/25 to-transparent ${
                  scanPulse || watchMode ? 'animate-scan-sweep-fast' : 'animate-scan-sweep'
                }`}
              >
                <div className="h-[2px] w-full bg-cyan-300 shadow-[0_0_16px_rgba(34,211,238,0.95)]" />
              </div>

              {/* Compact HUD status strip */}
              <div className="pointer-events-none absolute left-6 top-5 flex items-center gap-2 rounded bg-[#070d14]/80 px-2.5 py-1 font-mono text-[11px] text-cyan-300">
                <span className={`h-2 w-2 rounded-full ${hasLiveVisual ? 'bg-emerald-400 animate-scan-pulse' : 'bg-cyan-400/70'}`} />
                {scanPulse ? 'SWEEPING FRAME…' : captureActive ? 'LIVE HUD LOCKED' : staticImageUrl ? 'FRAME ANALYZED' : 'HUD STANDBY'}
                {captureDims && ` · ${captureDims.w}×${captureDims.h}`}
              </div>

              <div className="pointer-events-none absolute bottom-5 right-6 rounded bg-[#070d14]/80 px-2.5 py-1 font-mono text-[11px] text-slate-300 tabular-nums">
                SCANS {scanCount}
              </div>
            </div>
          </div>

          {lastMotionAlert && (
            <div className="flex items-center justify-between rounded-lg border border-cyan-200 bg-cyan-50 px-4 py-2 text-xs text-cyan-900 dark:border-cyan-900/60 dark:bg-cyan-950/40 dark:text-cyan-200">
              <span>{lastMotionAlert}</span>
              <button
                type="button"
                onClick={() => setLastMotionAlert(null)}
                className="text-cyan-700 hover:text-cyan-900 dark:text-cyan-300"
                aria-label="Dismiss alert"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Live Pixel Telemetry Strip */}
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Luminance</dt>
              <dd className="mt-1 font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {frameStats ? `${frameStats.avgLuminance}%` : '—'}
              </dd>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">UI contrast density</dt>
              <dd className="mt-1 font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {frameStats ? `${frameStats.contrastEnergy}%` : '—'}
              </dd>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Motion delta</dt>
              <dd className="mt-1 font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {frameStats ? `${frameStats.motionDeltaPct}%` : '—'}
              </dd>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Detected zones</dt>
              <dd className="mt-1 font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {frameStats ? `${frameStats.hotBoxes.length} · ${frameStats.dominantTone}` : '—'}
              </dd>
            </div>
          </dl>

          {/* Optional AI Vision Inspection of the Live Window */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  AI inspection on current window
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Captures the current live frame and identifies visible app content, text, or errors.
                </p>
              </div>
              <button
                type="button"
                disabled={aiAuditBusy || !hasLiveVisual || !geminiConfigured}
                onClick={() => void handleAiVisionAudit()}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                {aiAuditBusy ? 'Inspecting frame…' : 'Inspect with AI'}
              </button>
            </div>
            <input
              type="text"
              value={aiAuditPrompt}
              onChange={(e) => setAiAuditPrompt(e.target.value)}
              aria-label="Inspection prompt"
              className="mt-3 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            {aiAuditResult && (
              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="mb-2 flex items-center justify-between text-[11px] font-mono text-slate-500">
                  <span>Inspection complete</span>
                  <span>{aiAuditResult.durationMs}ms</span>
                </div>
                <div className="prose prose-sm max-w-none dark:prose-invert">
                  <AnimatedMarkdown content={aiAuditResult.text} animate={false} />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: OS WINDOWS & RUNNING PROCESSES                               */}
      {/* =================================================================== */}
      {tab === 'system' && (
        <div className="space-y-5">
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-[#10161d]">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {osReport ? `${osReport.hostname} · ${osReport.platform} (${osReport.arch})` : 'Scanning host OS…'}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {osReport?.displayNote ?? 'Probing display server windows and live OS processes…'}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setTab('window');
                  void startLiveWindowScan();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-800"
              >
                <Scan className="h-3.5 w-3.5" aria-hidden="true" />
                Scan PC Window
              </button>
              <button
                type="button"
                disabled={osLoading}
                onClick={() => void refreshOsWindows()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${osLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                Rescan
              </button>
            </div>
          </div>

          {osError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
              {osError}
            </div>
          )}

          {osReport && (
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
                <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">CPU load</dt>
                <dd className="mt-1 font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {osReport.cpuUsagePct}%
                </dd>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
                <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Memory</dt>
                <dd className="mt-1 font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {osReport.memoryUsagePct}%
                </dd>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
                <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Running processes</dt>
                <dd className="mt-1 font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {osReport.processes.length}
                </dd>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
                <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Host uptime</dt>
                <dd className="mt-1 font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatUptime(osReport.uptimeSeconds)}
                </dd>
              </div>
            </dl>
          )}

          {/* Spatial X11 Desktop Windows Map if real X11 windows exist */}
          {osReport && osReport.desktopWindows.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]">
              <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                Detected OS windows
              </h3>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {osReport.desktopWindows.map((win) => (
                  <div
                    key={win.id}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {win.title}
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                      {win.appClass} · {win.width}×{win.height}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Live Running Processes with Authentic Brand Logos */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
            <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Live running processes &amp; services
                </h3>
              </div>
              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={osFilter}
                  onChange={(e) => setOsFilter(e.target.value)}
                  placeholder="Filter by app name or PID…"
                  className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="px-5 py-2.5 font-medium">Software / Process</th>
                    <th className="px-4 py-2.5 font-medium">PID</th>
                    <th className="px-4 py-2.5 font-medium text-right">CPU</th>
                    <th className="px-4 py-2.5 font-medium text-right">RAM</th>
                    <th className="px-4 py-2.5 font-medium text-right">RSS</th>
                    <th className="px-5 py-2.5 font-medium text-right">Uptime</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredProcesses.map((proc) => (
                    <tr key={proc.pid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="px-5 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <SoftwareAppIcon app={proc.badge} size="sm" />
                          <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                            {proc.name}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        {proc.pid}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {proc.cpuPct.toFixed(1)}%
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {proc.memPct.toFixed(1)}%
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {formatFileSize(proc.rssBytes)}
                      </td>
                      <td className="px-5 py-2.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {proc.elapsed}
                      </td>
                    </tr>
                  ))}
                  {filteredProcesses.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                        {osLoading ? 'Scanning OS processes…' : 'No matching processes.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: FILES & DIRECTORIES VISUALIZER & MANAGER                     */}
      {/* =================================================================== */}
      {tab === 'files' && (
        <div className="space-y-5">
          {/* Category Visual Space Bar */}
          {dirReport && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Directory space map
                  </h3>
                  <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {dirReport.totalDirs} folders · {dirReport.totalFiles} files · {formatFileSize(dirReport.totalBytes)} · scanned in {dirReport.scanDurationMs}ms
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setNewFolderOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    New Folder
                  </button>
                  <button
                    type="button"
                    disabled={dirLoading}
                    onClick={() => void loadDirectory(dirReport.currentPath)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${dirLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                    Rescan
                  </button>
                </div>
              </div>

              <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                {dirReport.categoryBreakdown.map((seg) => (
                  <div
                    key={seg.category}
                    className={`${CATEGORY_COLORS[seg.category]} h-full transition-all duration-300`}
                    style={{ width: `${Math.max(seg.pct > 0 ? 1.5 : 0, seg.pct)}%` }}
                    title={`${CATEGORY_LABELS[seg.category]}: ${formatFileSize(seg.bytes)} (${seg.pct}%)`}
                  />
                ))}
              </div>

              <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                {dirReport.categoryBreakdown.map((seg) => (
                  <span key={seg.category} className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                    <span className={`h-2.5 w-2.5 rounded-sm ${CATEGORY_COLORS[seg.category]}`} />
                    {CATEGORY_LABELS[seg.category]} · {formatFileSize(seg.bytes)} ({seg.pct}%)
                  </span>
                ))}
              </div>
            </div>
          )}

          {newFolderOpen && (
            <form
              onSubmit={handleCreateFolder}
              className="flex flex-col gap-2 rounded-xl border border-cyan-200 bg-cyan-50/60 p-3 sm:flex-row sm:items-center dark:border-cyan-900/60 dark:bg-cyan-950/30"
            >
              <input
                type="text"
                autoFocus
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="New folder name…"
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="rounded-lg bg-cyan-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-800"
                >
                  Create
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewFolderOpen(false);
                    setNewFolderName('');
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {dirError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
              {dirError}
            </div>
          )}

          {/* Explorer Table */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
            <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
              <nav aria-label="Directory path" className="flex flex-wrap items-center gap-1 text-xs">
                {(dirReport?.breadcrumbs ?? [{ label: 'Workspace', path: '' }]).map((crumb, idx, arr) => (
                  <span key={crumb.path || 'root'} className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void loadDirectory(crumb.path)}
                      className={`rounded px-1.5 py-0.5 font-mono transition-colors ${
                        idx === arr.length - 1
                          ? 'font-semibold text-slate-900 dark:text-slate-100'
                          : 'text-cyan-700 hover:bg-cyan-50 dark:text-cyan-400 dark:hover:bg-cyan-950/40'
                      }`}
                    >
                      {crumb.label}
                    </button>
                    {idx < arr.length - 1 && <ChevronRight className="h-3.5 w-3.5 text-slate-400" />}
                  </span>
                ))}
              </nav>

              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={dirSearch}
                  onChange={(e) => setDirSearch(e.target.value)}
                  placeholder="Filter files or folders…"
                  className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="px-5 py-2.5 font-medium">Name</th>
                    <th className="px-4 py-2.5 font-medium">Type</th>
                    <th className="px-4 py-2.5 font-medium text-right">Size</th>
                    <th className="px-5 py-2.5 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredEntries.map((entry) => {
                    const isRenaming = renamingPath === entry.relativePath;
                    const isConfirmingDel = confirmDeletePath === entry.relativePath;
                    return (
                      <tr key={entry.relativePath} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="px-5 py-2.5">
                          {isRenaming ? (
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                autoFocus
                                value={renameValue}
                                onChange={(e) => setRenameValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') void handleRenameSubmit(entry.relativePath);
                                  if (e.key === 'Escape') setRenamingPath(null);
                                }}
                                className="rounded border border-cyan-500 bg-white px-2 py-1 font-mono text-xs dark:bg-slate-950"
                              />
                              <button
                                type="button"
                                onClick={() => void handleRenameSubmit(entry.relativePath)}
                                className="rounded bg-cyan-700 px-2 py-1 text-[11px] font-medium text-white"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setRenamingPath(null)}
                                className="text-[11px] text-slate-500"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                entry.isDir
                                  ? void loadDirectory(entry.relativePath)
                                  : void handlePreviewFile(entry.relativePath)
                              }
                              className="flex min-w-0 items-center gap-2 text-left hover:text-cyan-700 dark:hover:text-cyan-400"
                            >
                              <FileCategoryIcon entry={entry} />
                              <span className="truncate font-mono font-medium text-slate-900 dark:text-slate-100">
                                {entry.name}
                              </span>
                              {entry.protected && (
                                <span title="Protected workspace item">
                                  <Lock className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                                </span>
                              )}
                            </button>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">
                          {entry.isDir
                            ? `Folder${entry.childrenCount !== undefined ? ` (${entry.childrenCount})` : ''}`
                            : entry.ext || CATEGORY_LABELS[entry.category]}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                          {entry.skippedDeep ? 'Skipped' : formatFileSize(entry.sizeBytes)}
                        </td>
                        <td className="px-5 py-2.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            {!entry.isDir && !entry.sensitive && (
                              <button
                                type="button"
                                onClick={() => void handlePreviewFile(entry.relativePath)}
                                aria-label={`Preview ${entry.name}`}
                                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                              >
                                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                            {!entry.protected && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenamingPath(entry.relativePath);
                                    setRenameValue(entry.name);
                                  }}
                                  aria-label={`Rename ${entry.name}`}
                                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                                >
                                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                {isConfirmingDel ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteConfirm(entry.relativePath)}
                                      className="rounded bg-rose-700 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-rose-800"
                                    >
                                      Confirm
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeletePath(null)}
                                      className="rounded border border-slate-200 px-1.5 py-0.5 text-[11px] text-slate-500"
                                    >
                                      No
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeletePath(entry.relativePath)}
                                    aria-label={`Delete ${entry.name}`}
                                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredEntries.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-5 py-8 text-center text-slate-500">
                        {dirLoading ? 'Scanning directory…' : 'Empty or no matching items.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Safe File Preview Drawer */}
          {previewDoc && (
            <div
              className="fixed inset-0 z-50 flex justify-end bg-slate-950/45"
              role="dialog"
              aria-modal="true"
              aria-label={`Preview ${previewDoc.name}`}
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setPreviewDoc(null);
              }}
            >
              <div className="flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
                <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
                  <div className="min-w-0">
                    <h3 className="truncate font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {previewDoc.name}
                    </h3>
                    <p className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {previewDoc.relativePath} · {formatFileSize(previewDoc.sizeBytes)}
                      {previewDoc.truncated ? ' · first 260 lines' : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSendPreviewToKb()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-800"
                    >
                      <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      Add to KB
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewDoc(null)}
                      aria-label="Close preview"
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <pre className="flex-1 overflow-auto p-5 font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                  {previewDoc.content}
                </pre>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
