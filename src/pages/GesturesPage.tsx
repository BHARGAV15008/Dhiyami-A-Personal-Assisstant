import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Activity,
  AudioLines,
  Camera,
  Check,
  Hand,
  Info,
  Play,
  RotateCcw,
  Search,
  Sliders,
  Sparkles,
  Users,
} from 'lucide-react';
import { authHeaders } from '../lib/api';
import { hub } from '../lib/phone';
import {
  DEFAULT_MAPPINGS,
  type GestureActionMeta,
  type GestureConfig,
  type SystemGestureStatus,
} from '../lib/handGestures';
import { GESTURE_CATALOG, type GestureGroup, type GestureSpec } from '../lib/gestureCatalog';
import { GestureDemoPreview } from '../components/GestureDemoPreview';
import { HandGestureController } from '../components/HandGestureController';

type FilterTab = 'all' | GestureGroup;

const FALLBACK_ACTIONS: GestureActionMeta[] = [
  { id: 'cursor_click', label: 'Left Mouse Click', category: 'Mouse' },
  { id: 'cursor_double_click', label: 'Double Click', category: 'Mouse' },
  { id: 'cursor_right_click', label: 'Right Click', category: 'Mouse' },
  { id: 'zoom_in', label: 'Zoom In / Pinch Out (Ctrl+=)', category: 'Zoom' },
  { id: 'zoom_out', label: 'Zoom Out / Pinch In (Ctrl+-)', category: 'Zoom' },
  { id: 'zoom_reset', label: 'Zoom Reset 100% (Ctrl+0)', category: 'Zoom' },
  { id: 'point_zoom_loupe', label: 'Point Magnifier / Zoom at Cursor', category: 'Zoom' },
  { id: 'scroll_up', label: 'Scroll Up', category: 'Mouse' },
  { id: 'scroll_down', label: 'Scroll Down', category: 'Mouse' },
  { id: 'edit_select_all', label: 'Select All (Ctrl+A)', category: 'Edit' },
  { id: 'edit_copy', label: 'Copy Selection (Ctrl+C)', category: 'Edit' },
  { id: 'edit_cut', label: 'Cut Selection (Ctrl+X)', category: 'Edit' },
  { id: 'edit_paste', label: 'Paste Clipboard (Ctrl+V)', category: 'Edit' },
  { id: 'edit_undo', label: 'Undo (Ctrl+Z)', category: 'Edit' },
  { id: 'tab_next', label: 'Next Browser/App Tab', category: 'Navigation' },
  { id: 'tab_prev', label: 'Previous Browser/App Tab', category: 'Navigation' },
  { id: 'browser_back', label: 'Back (Alt+Left)', category: 'Navigation' },
  { id: 'browser_forward', label: 'Forward (Alt+Right)', category: 'Navigation' },
  { id: 'volume_up', label: 'Volume Up (+6%)', category: 'Audio' },
  { id: 'volume_down', label: 'Volume Down (-6%)', category: 'Audio' },
  { id: 'volume_mute', label: 'Mute / Unmute Audio', category: 'Audio' },
  { id: 'brightness_up', label: 'Brightness Up (+8%)', category: 'Display' },
  { id: 'brightness_down', label: 'Brightness Down (-8%)', category: 'Display' },
  { id: 'media_play_pause', label: 'Media Play / Pause', category: 'Media' },
  { id: 'workspace_next', label: 'Next Workspace', category: 'Windows' },
  { id: 'workspace_prev', label: 'Previous Workspace', category: 'Windows' },
  { id: 'window_next', label: 'Switch Next Window / App', category: 'Windows' },
  { id: 'window_fullscreen', label: 'Toggle Window Fullscreen', category: 'Windows' },
  { id: 'window_scan', label: 'Live Window Scan', category: 'Dhiyami' },
  { id: 'screenshot', label: 'Capture Screen Snapshot', category: 'Dhiyami' },
  { id: 'toggle_nodes', label: 'Show / Hide Process Nodes', category: 'Dhiyami' },
  { id: 'dhiyami_ask', label: 'Ask Dhiyami (Camera)', category: 'Dhiyami' },
  { id: 'dhiyami_stop', label: 'Stop Dhiyami Speech', category: 'Dhiyami' },
  { id: 'pause_gestures', label: 'Pause / Resume Gestures', category: 'Safety' },
  { id: 'none', label: 'Disabled (No Action)', category: 'Safety' },
];

export function GesturesPage() {
  const navigate = useNavigate();
  const [filter, setFilter] = useState<FilterTab>('all');
  const [search, setSearch] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [liveGesture, setLiveGesture] = useState<string>('');
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);

  const [status, setStatus] = useState<SystemGestureStatus | null>(null);
  const [config, setConfig] = useState<GestureConfig>({
    enabled: true,
    osControlEnabled: true,
    airMouseEnabled: true,
    twoHandEnabled: true,
    singleHandPinchZoom: true,
    fistDragEnabled: true,
    zoomTarget: 'wheel',
    cursorAnchor: 'palm',
    sensitivity: 1.15,
    holdMs: 700,
    cooldownMs: 1000,
    pinchMode: 'zoom',
    mappings: { ...DEFAULT_MAPPINGS },
  });

  const notify = useCallback((text: string, ok = true) => {
    setToast({ text, ok });
  }, []);

  const loadStatus = useCallback(async () => {
    try {
      const r = await fetch(`${hub()}/v1/ops/hand-gesture/status`, { headers: authHeaders() });
      if (!r.ok) return;
      const d = (await r.json()) as SystemGestureStatus;
      setStatus(d);
      if (d.config) {
        setConfig((prev) => ({
          ...prev,
          ...d.config,
          mappings: { ...DEFAULT_MAPPINGS, ...(d.config.mappings || {}) },
        }));
      }
    } catch {
      /* backend offline */
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const saveConfig = useCallback(
    async (patch: Partial<GestureConfig> & { reset?: boolean }) => {
      if (patch.reset) {
        try {
          const r = await fetch(`${hub()}/v1/ops/hand-gesture/config`, {
            method: 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ reset: true }),
          });
          if (r.ok) {
            const d = (await r.json()) as { config?: GestureConfig };
            if (d.config) setConfig(d.config);
          }
          notify('Restored all default gesture commands & settings.', true);
        } catch {
          notify('Could not reach backend to reset defaults.', false);
        }
        return;
      }

      setConfig((prev) => ({
        ...prev,
        ...patch,
        mappings: patch.mappings ? { ...prev.mappings, ...patch.mappings } : prev.mappings,
      }));
      try {
        const r = await fetch(`${hub()}/v1/ops/hand-gesture/config`, {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(patch),
        });
        if (r.ok) {
          const d = (await r.json()) as { config?: GestureConfig };
          if (d.config) setConfig(d.config);
          notify('Saved gesture setting.', true);
        }
      } catch {
        notify('Updated locally (backend offline).', false);
      }
    },
    [notify],
  );

  const testAction = useCallback(
    async (actionId: string) => {
      if (!actionId || actionId === 'none') {
        notify('Gesture is currently set to Disabled.', false);
        return;
      }
      if (actionId === 'toggle_nodes') {
        try {
          const ch = new BroadcastChannel('dhiyami-gesture-sync');
          ch.postMessage({ type: 'toggle_nodes', ts: Date.now() });
          ch.close();
        } catch {
          /* ignore */
        }
        notify('Sent toggle_nodes signal to Dhiyami orb.', true);
        return;
      }
      if (actionId === 'dhiyami_ask' || actionId === 'dhiyami_stop' || actionId === 'pause_gestures') {
        notify(`HUD action "${actionId}" works inside Dhiyami Voice & Hand Control.`, true);
        return;
      }
      try {
        const r = await fetch(`${hub()}/v1/ops/hand-gesture/execute`, {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ action: actionId, params: {} }),
        });
        const d = (await r.json().catch(() => ({}))) as { ok?: boolean; detail?: string };
        notify(d.detail || `Executed ${actionId}`, !!d.ok);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Execution failed', false);
      }
    },
    [notify],
  );

  const actions = status?.supportedActions?.length ? status.supportedActions : FALLBACK_ACTIONS;

  const groupedActions = useMemo(() => {
    const map = new Map<string, GestureActionMeta[]>();
    for (const a of actions) {
      const cat = a.category || 'System';
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat)!.push(a);
    }
    return Array.from(map.entries());
  }, [actions]);

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return GESTURE_CATALOG.filter((g) => {
      if (filter !== 'all' && g.group !== filter) return false;
      if (!q) return true;
      const mapped = (config.mappings[g.id] || g.defaultAction).toLowerCase();
      return (
        g.name.toLowerCase().includes(q) ||
        g.id.toLowerCase().includes(q) ||
        g.fingersBadge.toLowerCase().includes(q) ||
        g.howToPerform.toLowerCase().includes(q) ||
        mapped.includes(q)
      );
    });
  }, [filter, search, config.mappings]);

  const singleList = filteredCatalog.filter((g) => g.group === 'single');
  const bothList = filteredCatalog.filter((g) => g.group === 'both');

  const renderCard = (spec: GestureSpec) => {
    const currentCmd = config.mappings[spec.id] ?? spec.defaultAction;
    const isLive = liveGesture === spec.id;
    return (
      <div
        key={spec.id}
        className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 transition ${
          isLive
            ? 'border-emerald-400 bg-emerald-500/10 shadow-[0_0_24px_rgba(52,211,153,0.22)]'
            : 'border-white/10 bg-slate-900/75 hover:border-cyan-500/40'
        }`}
      >
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-11 w-11 rounded-xl border border-white/15 bg-black/50 flex items-center justify-center text-2xl shrink-0">
                {spec.icon}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h3 className="text-sm font-bold text-white">{spec.name}</h3>
                  {isLive && (
                    <span className="rounded-full bg-emerald-400 px-2 py-0.5 text-[9.5px] font-bold text-black">
                      LIVE NOW
                    </span>
                  )}
                </div>
                <span className="inline-block mt-0.5 rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-mono text-cyan-200">
                  {spec.fingersBadge}
                </span>
              </div>
            </div>
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[9.5px] font-semibold border ${
                spec.group === 'single'
                  ? 'border-rose-400/40 bg-rose-500/15 text-rose-200'
                  : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
              }`}
            >
              {spec.group === 'single' ? '1-Hand' : '2-Hand'}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <GestureDemoPreview gestureId={spec.id} />
            <div className="flex-1 min-w-0 rounded-xl border border-white/10 bg-black/35 p-2.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300 mb-0.5">
                Small Demo · How To Perform
              </div>
              <p className="text-slate-200 leading-relaxed text-[11.5px]">{spec.howToPerform}</p>
            </div>
          </div>

          <div className="space-y-1.5 text-xs">
            <div className="rounded-xl border border-white/10 bg-black/25 p-2.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-300 mb-0.5 flex items-center gap-1">
                <Info className="h-3 w-3" /> How It Works (MediaPipe &amp; Math)
              </div>
              <p className="text-slate-300 leading-relaxed text-[11px]">{spec.howItWorks}</p>
            </div>
          </div>
        </div>

        {/* Manual Command Binding */}
        <div className="pt-2 border-t border-white/10 flex items-center gap-2">
          {spec.configurable ? (
            <select
              aria-label={`Command for ${spec.name}`}
              value={currentCmd}
              onChange={(e) =>
                void saveConfig({
                  mappings: { ...config.mappings, [spec.id]: e.target.value },
                })
              }
              className="flex-1 min-w-0 rounded-xl border border-white/15 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
            >
              {groupedActions.map(([category, items]) => (
                <optgroup key={category} label={category}>
                  {items.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          ) : (
            <div className="flex-1 rounded-xl border border-white/10 bg-slate-950/70 px-2.5 py-1.5 text-xs text-slate-300">
              Built-in Cooperative Aim + Click/Drag
            </div>
          )}

          <button
            type="button"
            onClick={() => void testAction(currentCmd)}
            className="shrink-0 inline-flex items-center gap-1 rounded-xl border border-cyan-400/50 bg-cyan-500/15 hover:bg-cyan-500/25 px-3 py-1.5 text-xs font-semibold text-cyan-100"
            title={`Test ${currentCmd}`}
          >
            <Play className="h-3.5 w-3.5" /> Test
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-950 text-slate-100 p-4 md:p-6 space-y-5">
      {/* Header */}
      <div className="rounded-2xl border border-cyan-500/30 bg-slate-900/85 p-5 shadow-xl flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-widest text-cyan-300">
            <Hand className="h-3.5 w-3.5" />
            Dhiyami MediaPipe Gesture Studio
          </div>
          <h1 className="mt-1 text-xl md:text-2xl font-bold text-white">
            All Single-Hand &amp; Both-Hand Gestures · Custom Commands &amp; How It Works
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Inspect every supported 1-hand and 2-hand gesture, understand its kinematic math &amp; smoothing pipeline,
            manually change any command, and test live with your camera.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCameraOpen((o) => !o)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold ${
              cameraOpen
                ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                : 'border-cyan-400/50 bg-cyan-500/15 text-cyan-100 hover:bg-cyan-500/25'
            }`}
          >
            <Camera className="h-3.5 w-3.5" />
            {cameraOpen ? 'Close Live Camera Tester' : 'Test Live with Camera'}
          </button>
          <button
            type="button"
            onClick={() => {
              const popup = window.open(
                `${window.location.origin}/hand-bg`,
                'DhiyamiHandBg',
                'popup=yes,width=318,height=252,resizable=yes',
              );
              if (popup) {
                setCameraOpen(false);
                notify('Sticky All-Apps Float opened — works over every app & workspace.', true);
              } else {
                notify('Popup blocked — allow popups to float over all windows.', false);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-100 hover:bg-amber-500/25"
            title="Float a tiny sticky hand tracker across every OS window, terminal, IDE, and workspace"
          >
            📌 Float Across All Apps
          </button>
          <button
            type="button"
            onClick={() => navigate('/dhiyami?gestures=1')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-200 hover:bg-rose-500/25"
          >
            <AudioLines className="h-3.5 w-3.5" /> Voice &amp; HUD
          </button>
          <button
            type="button"
            onClick={() => navigate('/unified')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/10"
          >
            <Sparkles className="h-3.5 w-3.5" /> Unified Studio
          </button>
        </div>
      </div>

      {/* Global Gesture Engine Parameters */}
      <div className="rounded-2xl border border-white/10 bg-slate-900/65 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-white">
            <Sliders className="h-4 w-4 text-cyan-400" /> Global Engine &amp; Tuning Controls
          </div>
          <div className="flex items-center gap-2">
            {toast && (
              <span
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] ${
                  toast.ok
                    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                    : 'border-rose-400/40 bg-rose-500/15 text-rose-200'
                }`}
              >
                {toast.ok ? <Check className="h-3 w-3" /> : <Activity className="h-3 w-3" />}
                {toast.text}
              </span>
            )}
            <button
              type="button"
              onClick={() => void saveConfig({ reset: true })}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/10 hover:bg-amber-500/20 px-3 py-1.5 text-xs font-medium text-amber-200"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset All Defaults
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 text-xs">
          <label className="rounded-xl border border-white/10 bg-black/35 p-3 flex items-center justify-between gap-2 cursor-pointer">
            <div>
              <div className="font-semibold text-white">OS System Execution</div>
              <div className="text-[10.5px] text-slate-400">Run real clicks, zoom &amp; keys</div>
            </div>
            <input
              type="checkbox"
              checked={config.osControlEnabled}
              onChange={(e) => void saveConfig({ osControlEnabled: e.target.checked })}
              className="h-4 w-4 accent-cyan-400"
            />
          </label>

          <label className="rounded-xl border border-white/10 bg-black/35 p-3 flex items-center justify-between gap-2 cursor-pointer">
            <div>
              <div className="font-semibold text-white">Two-Hand Gestures</div>
              <div className="text-[10.5px] text-slate-400">Dual zoom, claps &amp; combos</div>
            </div>
            <input
              type="checkbox"
              checked={config.twoHandEnabled}
              onChange={(e) => void saveConfig({ twoHandEnabled: e.target.checked })}
              className="h-4 w-4 accent-emerald-400"
            />
          </label>

          <label className="rounded-xl border border-white/10 bg-black/35 p-3 flex items-center justify-between gap-2 cursor-pointer">
            <div>
              <div className="font-semibold text-white">Thumb+Index Zoom</div>
              <div className="text-[10.5px] text-slate-400">1-hand pinch out/in zoom</div>
            </div>
            <input
              type="checkbox"
              checked={config.singleHandPinchZoom}
              onChange={(e) => void saveConfig({ singleHandPinchZoom: e.target.checked })}
              className="h-4 w-4 accent-cyan-400"
            />
          </label>

          <label className="rounded-xl border border-white/10 bg-black/35 p-3 flex items-center justify-between gap-2 cursor-pointer">
            <div>
              <div className="font-semibold text-white">✊ Fist Grab &amp; Open Drop</div>
              <div className="text-[10.5px] text-slate-400">Close fist to drag · Open hand to drop</div>
            </div>
            <input
              type="checkbox"
              checked={config.fistDragEnabled !== false}
              onChange={(e) => void saveConfig({ fistDragEnabled: e.target.checked })}
              className="h-4 w-4 accent-amber-400"
            />
          </label>

          <div className="rounded-xl border border-white/10 bg-black/35 p-3 flex items-center justify-between gap-2">
            <div>
              <div className="font-semibold text-white">Cursor Anchor</div>
              <div className="text-[10.5px] text-slate-400">Where cursor locks on hand</div>
            </div>
            <select
              value={config.cursorAnchor}
              onChange={(e) => void saveConfig({ cursorAnchor: e.target.value as 'palm' | 'tip' })}
              className="rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-xs text-white"
            >
              <option value="palm">Hand Center (Palm)</option>
              <option value="tip">Index Fingertip</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl border border-white/10 bg-black/35 p-3 space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-300">Pinch Mode</span>
            </div>
            <select
              value={config.pinchMode}
              onChange={(e) =>
                void saveConfig({ pinchMode: e.target.value as GestureConfig['pinchMode'] })
              }
              className="w-full rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-xs text-white"
            >
              <option value="zoom">Zoom In / Out (Thumb+Idx)</option>
              <option value="click">Left Click / Drag &amp; Drop</option>
              <option value="volume">Continuous Volume %</option>
              <option value="brightness">Continuous Brightness %</option>
            </select>
            <div className="pt-1 flex justify-between">
              <span className="text-slate-300">Zoom Target</span>
            </div>
            <select
              value={config.zoomTarget || 'wheel'}
              onChange={(e) =>
                void saveConfig({ zoomTarget: e.target.value as 'wheel' | 'ctrl_wheel' | 'page' })
              }
              className="w-full rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-xs text-white"
            >
              <option value="wheel">Inner Canvas / Map / 3D Wheel</option>
              <option value="ctrl_wheel">Ctrl + Wheel (PDF / Figma / Docs)</option>
              <option value="page">Entire Browser Tab (Ctrl+±)</option>
            </select>
          </div>

          <div className="rounded-xl border border-white/10 bg-black/35 p-3 space-y-1">
            <div className="flex justify-between text-slate-300">
              <span>Cursor Sensitivity</span>
              <span className="font-mono text-cyan-300">{config.sensitivity.toFixed(2)}x</span>
            </div>
            <input
              type="range"
              min="0.7"
              max="2.2"
              step="0.05"
              value={config.sensitivity}
              onChange={(e) => void saveConfig({ sensitivity: parseFloat(e.target.value) })}
              className="w-full accent-cyan-400"
            />
          </div>

          <div className="rounded-xl border border-white/10 bg-black/35 p-3 space-y-1">
            <div className="flex justify-between text-slate-300">
              <span>Hold Charge Time</span>
              <span className="font-mono text-amber-300">{config.holdMs} ms</span>
            </div>
            <input
              type="range"
              min="200"
              max="1200"
              step="40"
              value={config.holdMs}
              onChange={(e) => void saveConfig({ holdMs: parseInt(e.target.value, 10) })}
              className="w-full accent-amber-400"
            />
          </div>

          <div className="rounded-xl border border-white/10 bg-black/35 p-3 space-y-1">
            <div className="flex justify-between text-slate-300">
              <span>Cooldown Delay</span>
              <span className="font-mono text-emerald-300">{config.cooldownMs} ms</span>
            </div>
            <input
              type="range"
              min="300"
              max="2000"
              step="50"
              value={config.cooldownMs}
              onChange={(e) => void saveConfig({ cooldownMs: parseInt(e.target.value, 10) })}
              className="w-full accent-emerald-400"
            />
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(
            [
              ['all', `All Gestures (${GESTURE_CATALOG.length})`, Sparkles],
              ['single', `Single-Hand (${GESTURE_CATALOG.filter((g) => g.group === 'single').length})`, Hand],
              ['both', `Both-Hand (${GESTURE_CATALOG.filter((g) => g.group === 'both').length})`, Users],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-semibold transition ${
                filter === id
                  ? 'border-cyan-400 bg-cyan-500/20 text-white'
                  : 'border-white/10 bg-slate-900/70 text-slate-300 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search gesture, finger, or command…"
            className="w-full rounded-xl border border-white/15 bg-slate-900 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500"
          />
        </div>
      </div>

      {/* Single-Hand Gestures Section */}
      {singleList.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Hand className="h-4 w-4 text-rose-400" />
            <h2 className="text-sm font-bold uppercase tracking-wider text-rose-200">
              Single-Hand Gestures ({singleList.length})
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {singleList.map(renderCard)}
          </div>
        </section>
      )}

      {/* Both-Hand Gestures Section */}
      {bothList.length > 0 && (
        <section className="space-y-3 pb-8">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-bold uppercase tracking-wider text-emerald-200">
              Both-Hand (Dual) Gestures ({bothList.length})
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {bothList.map(renderCard)}
          </div>
        </section>
      )}

      {/* Live Camera Tester Overlay */}
      {cameraOpen && (
        <HandGestureController
          accent="#22d3ee"
          initialAirMouse={config.airMouseEnabled}
          onClose={() => {
            setCameraOpen(false);
            setLiveGesture('');
          }}
          onDetectedGesture={setLiveGesture}
        />
      )}
    </div>
  );
}
