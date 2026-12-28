import {
  Camera,
  CameraOff,
  Hand,
  MousePointer2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  GESTURE_ACTION_CATALOG,
  GESTURE_CATALOG,
  getActionLabel,
  getGestureMeta,
  type GestureSystemActionId,
  type HandGestureConfig,
  type HandGestureId,
} from '../../shared/handGestures';
import {
  drawHandSkeletons,
  type GestureEngineStatus,
  type GestureEventEntry,
  type LiveHandSnapshot,
} from '../hooks/useHandGestureController';
import { GestureDemoStage, GestureSymbol } from './GestureSymbol';
import { api } from '../api';
import type { PcBridgeStatus } from '../../shared/types';

interface HandGestureViewProps {
  config: HandGestureConfig;
  setConfig: React.Dispatch<React.SetStateAction<HandGestureConfig>>;
  updateMapping: (gesture: HandGestureId, action: GestureSystemActionId) => void;
  resetConfig: () => void;
  status: GestureEngineStatus;
  errorMessage: string | null;
  snapshot: LiveHandSnapshot;
  recentEvents: GestureEventEntry[];
  stream: MediaStream | null;
  workspaceZoom?: number;
  onZoomChange?: (nextZoom: number) => void;
  onStartCamera: () => void;
  onStopCamera: () => void;
  onTogglePause: () => void;
  onSimulateGesture: (gesture: HandGestureId) => void;
}

const FINGER_LABELS: Array<{ key: keyof LiveHandSnapshot['fingers']; label: string }> = [
  { key: 'thumb', label: 'Thumb' },
  { key: 'index', label: 'Index' },
  { key: 'middle', label: 'Middle' },
  { key: 'ring', label: 'Ring' },
  { key: 'pinky', label: 'Pinky' },
];

const QUICK_DEMO_GESTURES: Array<{ id: HandGestureId; shortLabel: string }> = [
  { id: 'index_up', shortLabel: 'Move' },
  { id: 'peace', shortLabel: 'Click' },
  { id: 'closed_fist', shortLabel: 'Drag' },
  { id: 'open_palm', shortLabel: 'Drop' },
  { id: 'pinch_out', shortLabel: 'Zoom +' },
  { id: 'pinch_in', shortLabel: 'Zoom −' },
  { id: 'two_hand_spread', shortLabel: '2-Hand Zoom' },
];

type GestureFilterKind = 'all' | 'pose' | 'motion' | 'two_hand';

export function HandGestureView({
  config,
  setConfig,
  updateMapping,
  resetConfig,
  status,
  errorMessage,
  snapshot,
  recentEvents,
  stream,
  workspaceZoom = 100,
  onZoomChange,
  onStartCamera,
  onStopCamera,
  onTogglePause,
  onSimulateGesture,
}: HandGestureViewProps) {
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const studioStageRef = useRef<HTMLElement | null>(null);
  const [demoGesture, setDemoGesture] = useState<HandGestureId>('index_up');
  const [gestureFilter, setGestureFilter] = useState<GestureFilterKind>('all');
  const [showLiveDemoDrawer, setShowLiveDemoDrawer] = useState(false);
  const [bridge, setBridge] = useState<PcBridgeStatus | null>(null);

  // Poll the OS hand-control bridge so "System-wide" status is always live.
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const next = config.pcBridgeEnabled ? await api.ensurePcBridge() : await api.getPcBridgeStatus();
        if (!cancelled) setBridge(next);
      } catch {
        if (!cancelled) setBridge({ connected: false, managed: false });
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), 10000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [config.pcBridgeEnabled]);

  useEffect(() => {
    if (previewVideoRef.current && stream && previewVideoRef.current.srcObject !== stream) {
      previewVideoRef.current.srcObject = stream;
      void previewVideoRef.current.play().catch(() => {});
    }
  }, [stream]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!config.showSkeleton) {
      canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    drawHandSkeletons(
      canvas,
      snapshot.allLandmarks.length > 0 ? snapshot.allLandmarks : snapshot.landmarks ? [snapshot.landmarks] : [],
      config.mirrorCamera,
      snapshot.gesture,
      snapshot.twoHandDistance
    );
  }, [config.mirrorCamera, config.showSkeleton, snapshot]);

  const filteredCatalog = useMemo(
    () =>
      gestureFilter === 'all'
        ? GESTURE_CATALOG
        : GESTURE_CATALOG.filter((g) => g.kind === gestureFilter),
    [gestureFilter]
  );

  const openDemo = (id: HandGestureId, scrollToStage = false) => {
    setDemoGesture(id);
    if (stream) {
      setShowLiveDemoDrawer(true);
    }
    if (scrollToStage) {
      studioStageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const displayedDemoGesture: HandGestureId = snapshot.gesture ?? demoGesture;
  const cameraRunning = status === 'active' || status === 'paused' || status === 'loading_model';
  const activeMeta = snapshot.gesture ? getGestureMeta(snapshot.gesture) : null;
  const activeActionLabel = snapshot.gesture ? getActionLabel(config.mappings[snapshot.gesture]) : null;
  const ringCircumference = 2 * Math.PI * 22;
  const ringOffset = ringCircumference * (1 - snapshot.holdProgress);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Hand Gesture Control
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Control Dhiyami hands-free using real-time webcam hand landmarks. Video stays 100% local in your browser.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {(status === 'active' || status === 'paused') && (
            <button
              type="button"
              onClick={onTogglePause}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {status === 'active' ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {status === 'active' ? 'Pause' : 'Resume'}
            </button>
          )}
          {cameraRunning ? (
            <button
              type="button"
              onClick={onStopCamera}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-rose-700 px-4 text-xs font-medium text-white hover:bg-rose-800"
            >
              <CameraOff className="h-3.5 w-3.5" aria-hidden="true" />
              Stop Camera
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartCamera}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-cyan-700 px-4 text-xs font-medium text-white hover:bg-cyan-800"
            >
              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              Enable Hand Control
            </button>
          )}
        </div>
      </div>

      {errorMessage && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          {errorMessage}
        </div>
      )}

      {/* Main 2-column Live Studio + Controls */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Camera HUD + Recent Triggers */}
        <div className="flex flex-col gap-4 lg:col-span-7">
        <section
          ref={studioStageRef}
          className="overflow-hidden rounded-2xl border border-slate-200 bg-[#070d14] dark:border-slate-800"
        >
          <div className="relative aspect-[16/10] w-full overflow-hidden bg-gradient-to-br from-[#07111c] via-[#060c13] to-[#0b1824]">
            {stream ? (
              <>
                <video
                  ref={previewVideoRef}
                  muted
                  playsInline
                  className={`h-full w-full object-cover ${config.mirrorCamera ? 'scale-x-[-1]' : ''}`}
                />
                <canvas
                  ref={canvasRef}
                  width={640}
                  height={400}
                  className="pointer-events-none absolute inset-0 h-full w-full"
                />
              </>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 px-6 pb-5 pt-12 text-center">
                {status === 'loading_model' ? (
                  <div className="inline-flex items-center gap-2 text-sm font-medium text-cyan-300">
                    <Sparkles className="h-4 w-4 animate-pulse" />
                    Loading MediaPipe 2-hand tracker…
                  </div>
                ) : (
                  <>
                    <GestureDemoStage
                      gesture={displayedDemoGesture}
                      mappedAction={config.mappings[displayedDemoGesture]}
                      airMouseMode={config.airMouseMode}
                      onTest={() => onSimulateGesture(displayedDemoGesture)}
                    />
                    <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
                      {QUICK_DEMO_GESTURES.map((item) => {
                        const selected = displayedDemoGesture === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setDemoGesture(item.id)}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                              selected
                                ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100'
                                : 'border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-cyan-500/60 hover:text-white'
                            }`}
                          >
                            <GestureSymbol gesture={item.id} className="h-4 w-4 shrink-0" />
                            <span>{item.shortLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Corner Reticles */}
            <div className="pointer-events-none absolute left-3 top-3 h-5 w-5 border-l-2 border-t-2 border-cyan-400/60" />
            <div className="pointer-events-none absolute right-3 top-3 h-5 w-5 border-r-2 border-t-2 border-cyan-400/60" />
            <div className="pointer-events-none absolute bottom-3 left-3 h-5 w-5 border-b-2 border-l-2 border-cyan-400/60" />
            <div className="pointer-events-none absolute bottom-3 right-3 h-5 w-5 border-b-2 border-r-2 border-cyan-400/60" />

            {/* Top HUD Status Bar */}
            <div className="absolute inset-x-4 top-4 flex items-center justify-between gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-950/75 px-2.5 py-1 font-medium text-slate-100 backdrop-blur-sm">
                <span
                  className={`h-2 w-2 rounded-full ${
                    status === 'active'
                      ? 'bg-emerald-400 animate-pulse'
                      : status === 'paused'
                        ? 'bg-amber-400'
                        : status === 'loading_model'
                          ? 'bg-cyan-400 animate-pulse'
                          : 'bg-slate-500'
                  }`}
                />
                {status === 'active'
                  ? 'Tracking live'
                  : status === 'paused'
                    ? 'Paused'
                    : status === 'loading_model'
                      ? 'Loading model'
                      : 'Standby'}
              </span>
              <span className="rounded-full bg-slate-950/75 px-2.5 py-1 font-mono text-slate-300 tabular-nums backdrop-blur-sm">
                {snapshot.fps > 0 ? `${snapshot.fps} FPS` : 'Local · Private'}
              </span>
            </div>
          </div>

          {/* Docked Active Gesture + Hold Ring Bar */}
          <div className="flex items-center justify-between gap-3 border-t border-slate-800/90 bg-slate-950/85 px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="relative h-11 w-11 shrink-0">
                <svg className="h-11 w-11 -rotate-90" viewBox="0 0 52 52" aria-hidden="true">
                  <circle cx="26" cy="26" r="22" stroke="rgba(148,163,184,0.22)" strokeWidth="4" fill="none" />
                  <circle
                    cx="26"
                    cy="26"
                    r="22"
                    stroke="#22d3ee"
                    strokeWidth="4"
                    fill="none"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                  />
                </svg>
                <div className="absolute inset-0 flex items-center justify-center text-cyan-300">
                  {snapshot.gesture ? (
                    <GestureSymbol gesture={snapshot.gesture} className="h-6 w-6" />
                  ) : (
                    <Hand className="h-4 w-4" aria-hidden="true" />
                  )}
                </div>
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white">
                  {activeMeta ? activeMeta.label : snapshot.handDetected ? 'Hold a recognized pose' : 'No hand in view'}
                </p>
                <p className="truncate text-xs text-slate-400">
                  {activeActionLabel ? `Triggers → ${activeActionLabel}` : 'Raise your hand in front of the camera'}
                </p>
              </div>
            </div>
            <span className="hidden shrink-0 font-mono text-xs text-cyan-300 sm:inline tabular-nums">
              {snapshot.handDetected ? `${Math.round(snapshot.confidence * 100)}% conf` : 'Hold to fire'}
            </span>
          </div>

          {/* 5-Finger Telemetry Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 px-4 py-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {FINGER_LABELS.map(({ key, label }) => {
                const up = snapshot.fingers[key];
                return (
                  <span
                    key={key}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                      up
                        ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                        : 'bg-slate-900 text-slate-500'
                    }`}
                  >
                    {label}
                  </span>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-400 tabular-nums">
              <span className="inline-flex items-center gap-1 text-cyan-300">
                <MousePointer2 className="h-3 w-3" aria-hidden="true" />
                {snapshot.cursor.visible
                  ? `${Math.round(snapshot.cursor.x)}, ${Math.round(snapshot.cursor.y)}`
                  : 'Cursor ready'}
              </span>
              <span>Hands: {snapshot.handsDetected}/2</span>
              <span>Pinch: {snapshot.pinchDistance.toFixed(2)}</span>
              {snapshot.handsDetected >= 2 && (
                <span className="text-emerald-300">Spread: {Math.round(snapshot.twoHandDistance * 100)}%</span>
              )}
            </div>
          </div>

          {/* 1-Hand Zoom Spread Gauge + Natural Air Mouse Legend */}
          <div className="space-y-2.5 border-t border-slate-800/80 bg-slate-950/60 px-4 py-3 text-[11px]">
            <div className="flex items-center gap-3">
              <span className="shrink-0 font-medium text-slate-400">1-Hand Zoom</span>
              <span className="shrink-0 text-slate-500">Pinch In</span>
              <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-emerald-400 transition-[width] duration-75"
                  style={{ width: `${Math.max(4, Math.min(100, Math.round(snapshot.pinchDistance * 80)))}%` }}
                />
              </div>
              <span className="shrink-0 text-slate-500">Pinch Out</span>
            </div>

            {config.airMouseMode === 'fist_finger' && (
              <div className="grid grid-cols-2 gap-1.5 text-[11px] sm:grid-cols-4">
                {(
                  [
                    { id: 'index_up', title: '1 Finger', action: 'Move', tone: 'text-cyan-300' },
                    { id: 'peace', title: '2 Fingers', action: 'Click', tone: 'text-emerald-300' },
                    { id: 'closed_fist', title: 'Fist (Mutthi)', action: 'Drag', tone: 'text-amber-300' },
                    { id: 'open_palm', title: 'Open Palm', action: 'Drop', tone: 'text-sky-300' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openDemo(item.id, true)}
                    className={`flex items-center justify-center gap-1.5 rounded-md border px-2 py-1.5 text-slate-300 transition-colors ${
                      displayedDemoGesture === item.id
                        ? 'border-cyan-500/70 bg-cyan-950/50 text-white'
                        : 'border-slate-800 bg-slate-900/80 hover:border-cyan-500/50'
                    }`}
                  >
                    <GestureSymbol gesture={item.id} className={`h-5 w-5 shrink-0 ${item.tone}`} />
                    <span className="truncate">
                      <strong className={item.tone}>{item.title}</strong> · {item.action}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {stream && showLiveDemoDrawer && (
              <div className="rounded-xl border border-cyan-500/30 bg-slate-900/90 p-3">
                <div className="mb-2 flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-cyan-300">
                    Gesture demo: {getGestureMeta(demoGesture).label}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowLiveDemoDrawer(false)}
                    className="text-slate-400 hover:text-white"
                  >
                    Hide
                  </button>
                </div>
                <GestureDemoStage
                  gesture={demoGesture}
                  mappedAction={config.mappings[demoGesture]}
                  airMouseMode={config.airMouseMode}
                  compact
                  onTest={() => onSimulateGesture(demoGesture)}
                />
              </div>
            )}
          </div>
        </section>

        {/* Recent Gesture Triggers */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Recent gesture actions
          </h3>
          {recentEvents.length === 0 ? (
            <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
              No gestures fired yet. Click <span className="font-medium">Test</span> on any gesture card below or enable your camera.
            </p>
          ) : (
            <ul className="mt-3 max-h-40 space-y-2 overflow-y-auto pr-1 text-xs">
              {recentEvents.map((ev) => (
                <li
                  key={ev.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-cyan-50 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300">
                      <GestureSymbol gesture={ev.gesture} className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900 dark:text-slate-100">
                        {getGestureMeta(ev.gesture).label}{' '}
                        <span className="text-slate-400">→</span>{' '}
                        <span className="text-cyan-700 dark:text-cyan-400">{ev.actionLabel}</span>
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {ev.timestamp} · {ev.source === 'camera' ? 'Webcam' : 'Simulator'}
                      </p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        </div>

        {/* Sensitivity Tuning */}
        <section className="flex flex-col gap-4 lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Sensitivity &amp; calibration
              </h3>
              <button
                type="button"
                onClick={resetConfig}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            </div>

            <div className="mt-4 space-y-3.5 text-xs">
              <div className="space-y-1">
                <span className="block text-slate-600 dark:text-slate-400">Air Mouse interaction mode</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfig((c) => ({ ...c, airMouseMode: 'fist_finger' }))}
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                      config.airMouseMode === 'fist_finger'
                        ? 'border-cyan-600 bg-cyan-50 text-cyan-900 dark:border-cyan-500 dark:bg-cyan-950/60 dark:text-cyan-200'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    Fist &amp; Finger
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfig((c) => ({ ...c, airMouseMode: 'classic_pose' }))}
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                      config.airMouseMode === 'classic_pose'
                        ? 'border-cyan-600 bg-cyan-50 text-cyan-900 dark:border-cyan-500 dark:bg-cyan-950/60 dark:text-cyan-200'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    Pinch Classic
                  </button>
                </div>
              </div>

              <label className="block space-y-1">
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                  <span>Hold-to-confirm duration</span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">{config.holdMs}ms</span>
                </div>
                <input
                  type="range"
                  min={200}
                  max={1200}
                  step={50}
                  value={config.holdMs}
                  onChange={(e) => setConfig((c) => ({ ...c, holdMs: Number(e.target.value) }))}
                  className="w-full accent-cyan-600"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                  <span>Cooldown between triggers</span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">{config.cooldownMs}ms</span>
                </div>
                <input
                  type="range"
                  min={400}
                  max={3000}
                  step={100}
                  value={config.cooldownMs}
                  onChange={(e) => setConfig((c) => ({ ...c, cooldownMs: Number(e.target.value) }))}
                  className="w-full accent-cyan-600"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                  <span>Scroll step distance</span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">{config.scrollStepPx}px</span>
                </div>
                <input
                  type="range"
                  min={120}
                  max={900}
                  step={40}
                  value={config.scrollStepPx}
                  onChange={(e) => setConfig((c) => ({ ...c, scrollStepPx: Number(e.target.value) }))}
                  className="w-full accent-cyan-600"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                  <span>Move Cursor speed (smoothing)</span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">{Math.round(config.cursorSmoothing * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={0.85}
                  step={0.05}
                  value={config.cursorSmoothing}
                  onChange={(e) => setConfig((c) => ({ ...c, cursorSmoothing: Number(e.target.value) }))}
                  className="w-full accent-cyan-600"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                  <span>Cursor corner reach padding</span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">{Math.round(config.cursorMargin * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.04}
                  max={0.22}
                  step={0.02}
                  value={config.cursorMargin}
                  onChange={(e) => setConfig((c) => ({ ...c, cursorMargin: Number(e.target.value) }))}
                  className="w-full accent-cyan-600"
                />
              </label>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800">
                  <input
                    type="checkbox"
                    checked={config.mirrorCamera}
                    onChange={(e) => setConfig((c) => ({ ...c, mirrorCamera: e.target.checked }))}
                    className="h-3.5 w-3.5 accent-cyan-600"
                  />
                  <span className="text-slate-700 dark:text-slate-300">Mirror feed</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800">
                  <input
                    type="checkbox"
                    checked={config.showSkeleton}
                    onChange={(e) => setConfig((c) => ({ ...c, showSkeleton: e.target.checked }))}
                    className="h-3.5 w-3.5 accent-cyan-600"
                  />
                  <span className="text-slate-700 dark:text-slate-300">Skeleton HUD</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800">
                  <input
                    type="checkbox"
                    checked={config.airCursorEnabled}
                    onChange={(e) => setConfig((c) => ({ ...c, airCursorEnabled: e.target.checked }))}
                    className="h-3.5 w-3.5 accent-cyan-600"
                  />
                  <span className="text-slate-700 dark:text-slate-300">Move Cursor</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800">
                  <input
                    type="checkbox"
                    checked={config.twoHandEnabled}
                    onChange={(e) => setConfig((c) => ({ ...c, twoHandEnabled: e.target.checked }))}
                    className="h-3.5 w-3.5 accent-cyan-600"
                  />
                  <span className="text-slate-700 dark:text-slate-300">Two-Hand mode</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800">
                  <input
                    type="checkbox"
                    checked={config.backgroundMode}
                    onChange={(e) => setConfig((c) => ({ ...c, backgroundMode: e.target.checked }))}
                    className="h-3.5 w-3.5 accent-cyan-600"
                  />
                  <span className="text-slate-700 dark:text-slate-300">Background mode</span>
                </label>
                <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800">
                  <span className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={config.pcBridgeEnabled}
                      onChange={(e) => setConfig((c) => ({ ...c, pcBridgeEnabled: e.target.checked }))}
                      className="h-3.5 w-3.5 accent-cyan-600"
                    />
                    System-wide
                  </span>
                </label>
              </div>

              {/* System-wide bridge status */}
              <div
                className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-[11px] ${
                  bridge?.connected
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                    : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    bridge?.connected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                  }`}
                />
                <span className="font-medium">
                  {bridge?.connected
                    ? `System-wide control active — ${
                        bridge.backend ?? bridge.os ?? 'bridge'
                      } · ${bridge.screenWidth ?? 0}×${bridge.screenHeight ?? 0}`
                    : config.pcBridgeEnabled
                      ? (bridge?.error || 'Starting system-wide bridge…')
                      : 'System-wide control off — gestures only work inside this tab.'}
                </span>
                {!config.pcBridgeEnabled && (
                  <button
                    type="button"
                    onClick={() => setConfig((c) => ({ ...c, pcBridgeEnabled: true }))}
                    className="ml-auto shrink-0 rounded-md border border-amber-300 bg-white/70 px-2 py-0.5 font-semibold text-amber-900 hover:bg-white dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-100"
                  >
                    Enable system-wide
                  </button>
                )}
              </div>

              {onZoomChange && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
                  <span className="font-medium text-slate-700 dark:text-slate-300">Workspace Zoom</span>
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onZoomChange(Math.max(60, workspaceZoom - 10))}
                      aria-label="Zoom out"
                      className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-200 bg-white text-slate-700 hover:border-cyan-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <ZoomOut className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onZoomChange(100)}
                      className="min-w-[48px] rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-slate-800 tabular-nums hover:border-cyan-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      {workspaceZoom}%
                    </button>
                    <button
                      type="button"
                      onClick={() => onZoomChange(Math.min(160, workspaceZoom + 10))}
                      aria-label="Zoom in"
                      className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-200 bg-white text-slate-700 hover:border-cyan-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <ZoomIn className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              )}

              <a
                href="/api/pc/bridge-script"
                download="dhiyami_pc_bridge.py"
                className="inline-block text-[11px] font-medium text-cyan-700 hover:underline dark:text-cyan-400"
              >
                System-wide gestures run automatically via the built-in bridge helper. Advanced: download the script for manual setup or another laptop.
              </a>
            </div>
          </div>
        </section>
      </div>

      {/* Interactive Gesture Mapping & Practice Pad */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Gesture symbols, demos &amp; mappings
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Each card shows the hand symbol. Click <span className="font-medium">Demo</span> to watch how to perform it, or <span className="font-medium">Test</span> to trigger it right away.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-800 dark:bg-slate-950">
            {(
              [
                { id: 'all', label: `All (${GESTURE_CATALOG.length})` },
                { id: 'pose', label: '1-Hand Pose' },
                { id: 'motion', label: 'Motion & Zoom' },
                { id: 'two_hand', label: '2-Hand' },
              ] as Array<{ id: GestureFilterKind; label: string }>
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setGestureFilter(f.id)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  gestureFilter === f.id
                    ? 'bg-white text-cyan-800 shadow-sm dark:bg-cyan-950/70 dark:text-cyan-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filteredCatalog.map((g) => {
            const isMatched = snapshot.gesture === g.id || displayedDemoGesture === g.id;
            return (
              <div
                key={g.id}
                className={`flex flex-col justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                  isMatched
                    ? 'border-cyan-500 bg-cyan-50/70 dark:border-cyan-500/80 dark:bg-cyan-950/35'
                    : 'border-slate-200 bg-slate-50/40 dark:border-slate-800 dark:bg-slate-950/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-cyan-200/80 bg-cyan-50 text-cyan-800 dark:border-cyan-900/70 dark:bg-cyan-950/80 dark:text-cyan-300">
                      <GestureSymbol gesture={g.id} className="h-9 w-9" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {g.label}
                      </p>
                      <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {g.cue} · {g.kind === 'two_hand' ? '2-Hand' : g.kind === 'motion' ? 'Motion' : 'Pose'}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openDemo(g.id, true)}
                      className="rounded-md border border-cyan-200 bg-cyan-50 px-2 py-1 text-[11px] font-medium text-cyan-800 hover:border-cyan-500 hover:bg-cyan-100 dark:border-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300 dark:hover:border-cyan-500"
                    >
                      Demo
                    </button>
                    <button
                      type="button"
                      onClick={() => onSimulateGesture(g.id)}
                      className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-cyan-500 hover:text-cyan-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-cyan-500"
                    >
                      Test
                    </button>
                  </div>
                </div>

                <select
                  aria-label={`Action for ${g.label}`}
                  value={config.mappings[g.id]}
                  onChange={(e) => updateMapping(g.id, e.target.value as GestureSystemActionId)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  {GESTURE_ACTION_CATALOG.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
