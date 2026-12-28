import {
  Activity,
  Bot,
  Clipboard,
  Copy,
  Download,
  FlaskConical,
  GripVertical,
  Hand,
  Laptop,
  LayoutDashboard,
  Maximize2,
  Minimize2,
  Minus,
  Monitor,
  MonitorPlay,
  Pause,
  Play,
  RefreshCw,
  ScanLine,
  Scissors,
  ShieldCheck,
  Square,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { NavSection } from './Layout';
import { SoftwareAppIcon } from './SoftwareAppIcon';
import type { SoftwareAppBadge } from '../../shared/softwareIcons';
import type { GestureEngineStatus } from '../hooks/useHandGestureController';

interface DesktopWindowInfo {
  id: string;
  title: string;
  appClass: string;
  active: boolean;
}

interface LiveProcessRow {
  pid: number;
  name: string;
  cpuPct: number;
  memPct: number;
  elapsed: string;
  badge: SoftwareAppBadge;
}

interface PcWindowsPayload {
  platform: string;
  hostname: string;
  displayServer?: 'x11' | 'wayland' | 'headless';
  displayNote?: string;
  cpuUsagePct?: number;
  memoryUsagePct?: number;
  desktopWindows?: DesktopWindowInfo[];
  processes?: LiveProcessRow[];
}

interface DesktopWindowState {
  id: 'windows' | 'clipboard' | 'mirror';
  title: string;
  open: boolean;
  minimized: boolean;
  maximized: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
}

interface DesktopShellViewProps {
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onExitDesktop: () => void;
  onNavigate: (section: NavSection) => void;
  gestureStatus: GestureEngineStatus;
  onStartGestures: () => void;
  onTogglePauseGestures: () => void;
  onStopGestures: () => void;
  onEditCommand: (cmd: 'edit_copy' | 'edit_cut' | 'edit_paste' | 'edit_select_all' | 'edit_undo') => void;
  workspaceZoom?: number;
  onZoomChange?: (nextZoom: number) => void;
  onToast: (msg: string, tone?: 'ok' | 'error') => void;
}

interface BridgeStatus {
  connected: boolean;
  os?: string;
  screenWidth?: number;
  screenHeight?: number;
}

const INITIAL_WINDOWS: DesktopWindowState[] = [
  { id: 'windows', title: 'OS Windows & Live Processes', open: true, minimized: false, maximized: false, x: 126, y: 54, w: 540, h: 520, z: 2 },
  { id: 'clipboard', title: 'Clipboard & Edit Scratchpad', open: true, minimized: false, maximized: false, x: 690, y: 70, w: 470, h: 430, z: 3 },
  { id: 'mirror', title: 'Live Laptop Screen Mirror', open: false, minimized: false, maximized: false, x: 240, y: 92, w: 680, h: 440, z: 1 },
];

export function DesktopShellView({
  isFullscreen,
  onToggleFullscreen,
  onExitDesktop,
  onNavigate,
  gestureStatus,
  onStartGestures,
  onTogglePauseGestures,
  onStopGestures,
  onEditCommand,
  workspaceZoom = 100,
  onZoomChange,
  onToast,
}: DesktopShellViewProps) {
  const [windows, setWindows] = useState<DesktopWindowState[]>(INITIAL_WINDOWS);
  const [zCounter, setZCounter] = useState(4);
  const [startOpen, setStartOpen] = useState(false);
  const [bridgeModalOpen, setBridgeModalOpen] = useState(false);
  const [bridgeStatus, setBridgeStatus] = useState<BridgeStatus>({ connected: false });
  const [pcData, setPcData] = useState<PcWindowsPayload | null>(null);
  const [loadingPc, setLoadingPc] = useState(false);
  const [scanningAll, setScanningAll] = useState(false);
  const [clock, setClock] = useState(() => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
  const [scratchText, setScratchText] = useState(
    'Dhiyami Hand-Gesture Workspace\n\nSelect text here or drag any live process row into this box:\n• Pinch tap → Left Click / Select\n• Pinch + hold & move → Drag & Drop windows or items\n• Peace Sign → Copy (Ctrl+C)\n• Three Fingers → Cut (Ctrl+X)\n• Rock / Call → Paste (Ctrl+V)\n• Swipe Left / Right → Switch Window\n'
  );
  const [dropActive, setDropActive] = useState(false);
  const [mirrorStream, setMirrorStream] = useState<MediaStream | null>(null);
  const scratchRef = useRef<HTMLTextAreaElement | null>(null);
  const mirrorVideoRef = useRef<HTMLVideoElement | null>(null);
  const dragRef = useRef<{ id: DesktopWindowState['id']; offsetX: number; offsetY: number } | null>(null);

  const fetchWindows = useCallback(async () => {
    setLoadingPc(true);
    try {
      const r = await fetch('/api/pc/windows');
      if (r.ok) {
        const data = (await r.json()) as PcWindowsPayload;
        setPcData(data);
      }
    } catch {
      // Ignore transient poll errors
    } finally {
      setLoadingPc(false);
    }
  }, []);

  const checkBridge = useCallback(async () => {
    try {
      const r = await fetch('/api/pc/bridge-status');
      if (r.ok) setBridgeStatus((await r.json()) as BridgeStatus);
    } catch {
      setBridgeStatus({ connected: false });
    }
  }, []);

  useEffect(() => {
    void fetchWindows();
    void checkBridge();
    const t = window.setInterval(() => {
      setClock(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 15_000);
    return () => window.clearInterval(t);
  }, [checkBridge, fetchWindows]);

  useEffect(() => {
    if (mirrorVideoRef.current && mirrorStream && mirrorVideoRef.current.srcObject !== mirrorStream) {
      mirrorVideoRef.current.srcObject = mirrorStream;
      void mirrorVideoRef.current.play().catch(() => {});
    }
  }, [mirrorStream]);

  useEffect(() => {
    return () => {
      if (mirrorStream) {
        for (const tr of mirrorStream.getTracks()) tr.stop();
      }
    };
  }, [mirrorStream]);

  // Drag handler
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      setWindows((prev) =>
        prev.map((w) =>
          w.id === d.id && !w.maximized
            ? {
                ...w,
                x: Math.max(8, Math.min(window.innerWidth - 160, e.clientX - d.offsetX)),
                y: Math.max(44, Math.min(window.innerHeight - 100, e.clientY - d.offsetY)),
              }
            : w
        )
      );
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (bridgeModalOpen) setBridgeModalOpen(false);
        else if (startOpen) setStartOpen(false);
      }
    };
    const onAirDrop = (e: Event) => {
      const detail = (e as CustomEvent<{ source?: HTMLElement; target?: Element }>).detail;
      if (!detail?.source || !detail?.target) return;
      const srcRow = detail.source.closest('[data-air-drop-text]') as HTMLElement | null;
      const dropZone = detail.target.closest('[data-drop-zone="scratchpad"]');
      if (srcRow && dropZone) {
        const text = srcRow.getAttribute('data-air-drop-text') ?? '';
        if (text) {
          setScratchText((prev) => `${prev.trimEnd()}\n${text}\n`);
          onToast(`Dropped into Scratchpad: ${text}`);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('dhiyami-air-drop', onAirDrop);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('dhiyami-air-drop', onAirDrop);
    };
  }, [bridgeModalOpen, onToast, startOpen]);

  const focusWindow = (id: DesktopWindowState['id']) => {
    const nextZ = zCounter + 1;
    setZCounter(nextZ);
    setWindows((prev) => prev.map((w) => (w.id === id ? { ...w, open: true, minimized: false, z: nextZ } : w)));
  };

  const toggleMinimize = (id: DesktopWindowState['id']) => {
    setWindows((prev) => prev.map((w) => (w.id === id ? { ...w, minimized: !w.minimized } : w)));
  };

  const toggleMaximize = (id: DesktopWindowState['id']) => {
    setWindows((prev) => prev.map((w) => (w.id === id ? { ...w, maximized: !w.maximized, minimized: false } : w)));
  };

  const closeWindow = (id: DesktopWindowState['id']) => {
    setWindows((prev) => prev.map((w) => (w.id === id ? { ...w, open: false, maximized: false } : w)));
  };

  const triggerScanAll = async () => {
    setScanningAll(true);
    focusWindow('windows');
    await Promise.all([fetchWindows(), checkBridge()]);
    window.setTimeout(() => {
      setScanningAll(false);
      onToast('Live OS window & process scan complete.');
    }, 1500);
  };

  const startScreenMirror = async () => {
    focusWindow('mirror');
    if (!navigator.mediaDevices?.getDisplayMedia) {
      onToast('Screen capture is not supported in this browser.', 'error');
      return;
    }
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      s.getVideoTracks()[0]?.addEventListener('ended', () => setMirrorStream(null));
      setMirrorStream(s);
      onToast('Live laptop screen mounted in OS Desktop.');
    } catch {
      onToast('Screen share canceled or blocked.');
    }
  };

  const stopScreenMirror = () => {
    if (mirrorStream) {
      for (const tr of mirrorStream.getTracks()) tr.stop();
    }
    setMirrorStream(null);
  };

  const desktopIcons: Array<{ id: string; label: string; icon: typeof Monitor; onClick: () => void }> = [
    { id: 'ic-windows', label: 'OS Windows', icon: Monitor, onClick: () => focusWindow('windows') },
    { id: 'ic-mirror', label: 'Screen Mirror', icon: MonitorPlay, onClick: () => focusWindow('mirror') },
    { id: 'ic-clip', label: 'Clipboard Pad', icon: Clipboard, onClick: () => focusWindow('clipboard') },
    { id: 'ic-gestures', label: 'Hand Control', icon: Hand, onClick: () => onNavigate('gestures') },
    { id: 'ic-suite', label: 'Tool Suite', icon: FlaskConical, onClick: () => onNavigate('suite') },
    { id: 'ic-agents', label: 'AI Agents', icon: Bot, onClick: () => onNavigate('agents') },
    { id: 'ic-sec', label: '3D Security', icon: ShieldCheck, onClick: () => onNavigate('security') },
  ];

  const liveProcs = pcData?.processes ?? [];
  const liveDesktopWins = pcData?.desktopWindows ?? [];
  const activeWinId = [...windows].filter((w) => w.open && !w.minimized).sort((a, b) => b.z - a.z)[0]?.id ?? null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#060d15] text-slate-100 select-none">
      {/* Subtle architectural wallpaper */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'radial-gradient(circle at 20% 25%, rgba(6,182,212,0.16), transparent 42%), radial-gradient(circle at 82% 72%, rgba(56,189,248,0.12), transparent 45%), linear-gradient(rgba(148,163,184,0.045) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.045) 1px, transparent 1px)',
          backgroundSize: '100% 100%, 100% 100%, 40px 40px, 40px 40px',
        }}
      />

      {/* Sweeping live scan beam */}
      {scanningAll && (
        <div
          className="pointer-events-none absolute inset-x-0 top-0 z-[60] h-1 bg-gradient-to-r from-transparent via-cyan-400 to-transparent shadow-[0_0_24px_rgba(34,211,238,0.9)]"
          style={{ animation: 'dhiyami-scan-sweep 1.4s ease-in-out infinite' }}
        />
      )}

      {/* Top OS Bar */}
      <header className="relative z-40 flex h-10 shrink-0 items-center justify-between gap-3 border-b border-slate-800/80 bg-slate-950/75 px-3 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <Laptop className="h-4 w-4 shrink-0 text-cyan-400" aria-hidden="true" />
          <span className="truncate font-semibold tracking-tight text-white">Dhiyami OS Desktop</span>
          <span className="hidden text-slate-500 sm:inline">·</span>
          <span className="hidden truncate font-mono text-[11px] text-slate-400 sm:inline">
            {pcData?.hostname ? `${pcData.hostname} (${pcData.platform})` : 'Host telemetry ready'}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {onZoomChange && (
            <div className="hidden items-center gap-0.5 rounded-md border border-slate-700 bg-slate-900 px-1 py-0.5 sm:inline-flex">
              <button
                type="button"
                onClick={() => onZoomChange(Math.max(60, workspaceZoom - 10))}
                aria-label="Zoom out desktop"
                className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <ZoomOut className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => onZoomChange(100)}
                title="Reset zoom to 100%"
                className="min-w-[40px] rounded px-1 font-mono text-[10px] font-medium text-cyan-300 tabular-nums hover:bg-slate-800"
              >
                {workspaceZoom}%
              </button>
              <button
                type="button"
                onClick={() => onZoomChange(Math.min(160, workspaceZoom + 10))}
                aria-label="Zoom in desktop"
                className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <ZoomIn className="h-3 w-3" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => void triggerScanAll()}
            className="inline-flex h-7 items-center gap-1.5 rounded-md bg-cyan-700 px-2.5 text-[11px] font-medium text-white hover:bg-cyan-600"
          >
            <ScanLine className="h-3.5 w-3.5" aria-hidden="true" />
            {scanningAll ? 'Scanning…' : 'Scan All Windows'}
          </button>

          <button
            type="button"
            onClick={() => setBridgeModalOpen(true)}
            className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium transition-colors ${
              bridgeStatus.connected
                ? 'border-emerald-500/50 bg-emerald-950/60 text-emerald-300'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${bridgeStatus.connected ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`} />
            {bridgeStatus.connected ? 'PC Bridge Live' : 'Laptop PC Bridge'}
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={onExitDesktop}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 text-[11px] font-medium text-slate-200 hover:bg-slate-800"
          >
            <LayoutDashboard className="h-3 w-3" aria-hidden="true" />
            Dashboard
          </button>
        </div>
      </header>

      {/* Main Desktop Canvas */}
      <div
        className="relative flex-1 overflow-auto"
        style={workspaceZoom !== 100 ? { zoom: `${workspaceZoom}%` } : undefined}
      >
        {/* Desktop Icon Column */}
        <div className="absolute left-3 top-3 z-10 flex flex-col gap-2">
          {desktopIcons.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className="group flex w-20 flex-col items-center gap-1 rounded-xl p-2 text-center transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
              >
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-500/30 bg-slate-900/80 text-cyan-300 shadow-lg transition-transform group-hover:scale-105">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="text-[11px] font-medium leading-tight text-slate-200 drop-shadow">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Floating OS Windows */}
        {windows.map((win) => {
          if (!win.open || win.minimized) return null;
          const isFocused = activeWinId === win.id;
          const style: React.CSSProperties = win.maximized
            ? { inset: '8px', zIndex: win.z }
            : { left: `${win.x}px`, top: `${win.y}px`, width: `${win.w}px`, height: `${win.h}px`, zIndex: win.z };

          return (
            <section
              key={win.id}
              onPointerDown={() => focusWindow(win.id)}
              style={style}
              className={`absolute flex flex-col overflow-hidden rounded-xl border bg-[#0d1620]/95 shadow-2xl backdrop-blur-md transition-shadow ${
                isFocused ? 'border-cyan-500/60 shadow-cyan-950/50' : 'border-slate-700/80'
              }`}
            >
              {/* Title bar (drag handle) */}
              <div
                onPointerDown={(e) => {
                  if ((e.target as HTMLElement).closest('button')) return;
                  focusWindow(win.id);
                  if (!win.maximized) {
                    dragRef.current = {
                      id: win.id,
                      offsetX: e.clientX - win.x,
                      offsetY: e.clientY - win.y,
                    };
                  }
                }}
                className="flex h-9 shrink-0 cursor-move items-center justify-between border-b border-slate-800 bg-slate-950/85 px-3"
              >
                <span className="truncate text-xs font-semibold text-slate-100">{win.title}</span>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label={`Minimize ${win.title}`}
                    onClick={() => toggleMinimize(win.id)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded hover:bg-slate-800 text-slate-400 hover:text-white"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Maximize ${win.title}`}
                    onClick={() => toggleMaximize(win.id)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded hover:bg-slate-800 text-slate-400 hover:text-white"
                  >
                    <Square className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Close ${win.title}`}
                    onClick={() => closeWindow(win.id)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded hover:bg-rose-800 text-slate-400 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Window body */}
              <div className="flex-1 overflow-auto p-3.5 select-text">
                {win.id === 'windows' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span>
                        {pcData?.displayServer === 'headless'
                          ? `Headless host · ${liveProcs.length} live OS processes (CPU ${pcData.cpuUsagePct?.toFixed(0) ?? 0}% · RAM ${pcData.memoryUsagePct?.toFixed(0) ?? 0}%)`
                          : `${liveDesktopWins.length} GUI windows · ${liveProcs.length} live processes`}
                      </span>
                      <button
                        type="button"
                        onClick={() => void fetchWindows()}
                        className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-0.5 text-slate-200 hover:bg-slate-800"
                      >
                        <RefreshCw className={`h-3 w-3 ${loadingPc ? 'animate-spin' : ''}`} />
                        Refresh
                      </button>
                    </div>

                    {liveDesktopWins.length > 0 && (
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {liveDesktopWins.slice(0, 6).map((dw) => (
                          <div
                            key={dw.id}
                            className={`rounded-lg border px-2.5 py-2 text-xs ${
                              dw.active
                                ? 'border-cyan-500/60 bg-cyan-950/35 text-cyan-100'
                                : 'border-slate-800 bg-slate-950/60 text-slate-300'
                            }`}
                          >
                            <p className="truncate font-medium">{dw.title}</p>
                            <p className="truncate font-mono text-[10px] text-slate-500">{dw.appClass}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="divide-y divide-slate-800/80 rounded-lg border border-slate-800 bg-slate-950/60">
                      {liveProcs.length === 0 ? (
                        <p className="p-4 text-xs text-slate-500">Click Scan All Windows to inspect live host processes.</p>
                      ) : (
                        liveProcs.slice(0, 14).map((proc) => {
                          const summary = `${proc.name} (PID ${proc.pid} · ${proc.cpuPct.toFixed(1)}% CPU · ${proc.memPct.toFixed(1)}% MEM)`;
                          return (
                            <div
                              key={`${proc.pid}-${proc.name}`}
                              draggable
                              data-air-drop-text={summary}
                              onDragStart={(e) => {
                                e.dataTransfer.setData('text/plain', summary);
                                e.dataTransfer.effectAllowed = 'copy';
                              }}
                              title="Drag into Clipboard Scratchpad (mouse or pinch-hold)"
                              className="flex cursor-grab items-center justify-between gap-3 px-3 py-2 text-xs hover:bg-slate-900/70 active:cursor-grabbing"
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-600" aria-hidden="true" />
                                <SoftwareAppIcon app={proc.badge} size="sm" dark={true} />
                                <div className="min-w-0">
                                  <p className="truncate font-medium text-slate-100">{proc.name}</p>
                                  <p className="font-mono text-[10px] text-slate-500">PID {proc.pid} · {proc.elapsed}</p>
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-3 font-mono text-[11px] tabular-nums">
                                <span className="text-cyan-300">{proc.cpuPct.toFixed(1)}% CPU</span>
                                <span className="text-slate-400">{proc.memPct.toFixed(1)}% MEM</span>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {win.id === 'clipboard' && (
                  <div
                    data-drop-zone="scratchpad"
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'copy';
                      if (!dropActive) setDropActive(true);
                    }}
                    onDragLeave={() => setDropActive(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDropActive(false);
                      const dropped = e.dataTransfer.getData('text/plain');
                      if (dropped) {
                        setScratchText((prev) => `${prev.trimEnd()}\n${dropped}\n`);
                        onToast(`Dropped into Scratchpad: ${dropped.slice(0, 44)}`);
                      }
                    }}
                    className={`flex h-full flex-col gap-2.5 rounded-lg transition-colors ${
                      dropActive ? 'ring-2 ring-cyan-400 bg-cyan-950/20' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          scratchRef.current?.focus();
                          onEditCommand('edit_select_all');
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-cyan-500"
                      >
                        Select All
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          scratchRef.current?.focus();
                          onEditCommand('edit_copy');
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-cyan-500"
                      >
                        <Copy className="h-3 w-3" /> Copy
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          scratchRef.current?.focus();
                          onEditCommand('edit_cut');
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-cyan-500"
                      >
                        <Scissors className="h-3 w-3" /> Cut
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          scratchRef.current?.focus();
                          onEditCommand('edit_paste');
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-cyan-500"
                      >
                        <Clipboard className="h-3 w-3" /> Paste
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          scratchRef.current?.focus();
                          onEditCommand('edit_undo');
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-cyan-500"
                      >
                        <Undo2 className="h-3 w-3" /> Undo
                      </button>
                    </div>
                    <textarea
                      ref={scratchRef}
                      aria-label="OS Desktop Clipboard Scratchpad"
                      value={scratchText}
                      onChange={(e) => setScratchText(e.target.value)}
                      className={`flex-1 resize-none rounded-lg border bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-200 focus:border-cyan-500 focus:outline-none ${
                        dropActive ? 'border-cyan-400' : 'border-slate-800'
                      }`}
                    />
                    <p className="text-[10px] text-slate-400">
                      {dropActive
                        ? 'Release to drop process details into the scratchpad.'
                        : 'Tip: Drag any live process row here, or hold Pinch over a title bar / row to drag with your hand.'}
                    </p>
                  </div>
                )}

                {win.id === 'mirror' && (
                  <div className="flex h-full flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-400">
                        Share your real laptop desktop or active OS window right inside Dhiyami.
                      </span>
                      {mirrorStream ? (
                        <button
                          type="button"
                          onClick={stopScreenMirror}
                          className="rounded-md bg-rose-700 px-3 py-1 font-medium text-white hover:bg-rose-800"
                        >
                          Stop Mirror
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void startScreenMirror()}
                          className="rounded-md bg-cyan-700 px-3 py-1 font-medium text-white hover:bg-cyan-600"
                        >
                          Share Laptop Screen
                        </button>
                      )}
                    </div>
                    <div className="relative flex-1 overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
                      {mirrorStream ? (
                        <video ref={mirrorVideoRef} muted playsInline className="h-full w-full object-contain" />
                      ) : (
                        <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-slate-400">
                          <MonitorPlay className="h-10 w-10 text-cyan-500/60" />
                          <p className="font-medium text-slate-200">Mount your entire laptop OS screen here</p>
                          <p className="max-w-sm text-slate-400">
                            Click <span className="text-cyan-300">Share Laptop Screen</span> to view any running OS app live inside this fullscreen Dhiyami window.
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </section>
          );
        })}

        {/* Start / App Launcher Drawer */}
        {startOpen && (
          <div className="absolute bottom-2 left-2 z-50 w-64 rounded-xl border border-slate-700 bg-slate-950/95 p-2 shadow-2xl backdrop-blur-md">
            <p className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Dhiyami Applications
            </p>
            {[
              { label: 'OS Windows & Processes', icon: Monitor, run: () => focusWindow('windows') },
              { label: 'Live Laptop Screen Mirror', icon: MonitorPlay, run: () => focusWindow('mirror') },
              { label: 'Clipboard & Edit Scratchpad', icon: Clipboard, run: () => focusWindow('clipboard') },
              { label: 'PC & Screen Scan', icon: Activity, run: () => onNavigate('pc') },
              { label: 'Hand Gesture Studio', icon: Hand, run: () => onNavigate('gestures') },
              { label: 'Research, AI/ML & Security', icon: FlaskConical, run: () => onNavigate('suite') },
              { label: 'Multi-Agent Hub', icon: Bot, run: () => onNavigate('agents') },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => {
                    item.run();
                    setStartOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"
                >
                  <Icon className="h-4 w-4 text-cyan-400" />
                  {item.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Laptop PC Bridge Companion Setup Modal */}
        {bridgeModalOpen && (
          <div
            role="dialog"
            aria-modal="true"
            className="absolute inset-0 z-[70] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setBridgeModalOpen(false);
            }}
          >
            <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-[#0d1620] p-5 text-slate-100 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-white">Laptop PC Hand-Control Bridge</h3>
                  <p className="mt-1 text-xs text-slate-400">
                    Browsers sandbox clicks inside this tab. Run this optional loopback-only helper on your laptop to control external OS apps (click, cut, copy, paste, Alt+Tab) with hand gestures.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setBridgeModalOpen(false)}
                  aria-label="Close bridge modal"
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs">
                <p className="font-semibold text-cyan-300">
                  Status: {bridgeStatus.connected ? `Connected (${bridgeStatus.os} · ${bridgeStatus.screenWidth}×${bridgeStatus.screenHeight})` : 'Not connected (Browser-only Air Cursor active)'}
                </p>
                <pre className="mt-2 overflow-x-auto rounded bg-slate-900 p-2.5 font-mono text-[11px] text-slate-200">
{`Auto-started by Dhiyami — nothing to install.
Manual (optional): python3 scripts/dhiyami_pc_bridge.py`}
                </pre>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <a
                  href="/api/pc/bridge-script"
                  download="dhiyami_pc_bridge.py"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-cyan-600"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download dhiyami_pc_bridge.py
                </a>
                <button
                  type="button"
                  onClick={() => void checkBridge()}
                  className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
                >
                  Re-check connection
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom OS Taskbar */}
      <footer className="relative z-40 flex h-12 shrink-0 items-center justify-between gap-3 border-t border-slate-800 bg-slate-950/90 px-3 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setStartOpen((v) => !v)}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-cyan-700/90 px-3 text-xs font-semibold text-white hover:bg-cyan-600"
          >
            <Laptop className="h-3.5 w-3.5" aria-hidden="true" />
            Start
          </button>

          <div className="mx-1 h-5 w-px bg-slate-800" aria-hidden="true" />

          {windows.filter((w) => w.open).map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => (activeWinId === w.id && !w.minimized ? toggleMinimize(w.id) : focusWindow(w.id))}
              className={`h-8 max-w-[235px] truncate rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                activeWinId === w.id && !w.minimized
                  ? 'border-cyan-500/60 bg-cyan-950/60 text-cyan-200'
                  : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-white'
              }`}
            >
              {w.title}
            </button>
          ))}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {gestureStatus === 'active' || gestureStatus === 'paused' ? (
            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px]">
              <span className={`h-2 w-2 rounded-full ${gestureStatus === 'active' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
              <span className="hidden sm:inline">{gestureStatus === 'active' ? 'Hand Live' : 'Paused'}</span>
              <button
                type="button"
                aria-label={gestureStatus === 'active' ? 'Pause hand control' : 'Resume hand control'}
                onClick={onTogglePauseGestures}
                className="ml-1 rounded p-0.5 hover:bg-slate-800"
              >
                {gestureStatus === 'active' ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              </button>
              <button
                type="button"
                aria-label="Stop hand control"
                onClick={onStopGestures}
                className="rounded p-0.5 text-rose-300 hover:bg-rose-950"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onStartGestures}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-cyan-700/60 bg-cyan-950/40 px-2.5 text-xs font-medium text-cyan-300 hover:bg-cyan-900/60"
            >
              <Hand className="h-3.5 w-3.5" />
              Enable Hand
            </button>
          )}
          <span className="min-w-[54px] text-right font-mono text-xs text-slate-300 tabular-nums">
            {clock}
          </span>
        </div>
      </footer>
    </div>
  );
}
