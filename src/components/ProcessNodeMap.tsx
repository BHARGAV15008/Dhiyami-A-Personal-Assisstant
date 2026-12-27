import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  GitBranch,
  Layers,
  Maximize2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Server,
  ShieldAlert,
  Sparkles,
  Wrench,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import {
  buildProcessGraph,
  detectNewProcessNodeIds,
  getZoomDetailTier,
  type EdgeImpact,
  type ProcessEdge,
  type ProcessLayerId,
  type ProcessNode,
  type ProcessNodeShape,
  type ProcessNodeStatus,
} from '../../shared/processGraph';
import type { AppStatePayload, NodeControlAction } from '../../shared/types';
import { NodeConnectionsPanel } from './NodeConnectionsPanel';
import { NodeControllerPanel } from './NodeControllerPanel';
import { SoftwareAppIcon } from './SoftwareAppIcon';

interface ProcessNodeMapProps {
  state: AppStatePayload;
  onTriggerLiveCheck?: () => void;
  checking?: boolean;
  onNavigateSection?: (section: 'tasks' | 'workflows' | 'agents' | 'learning' | 'logs' | 'tools') => void;
  onControlNode?: (
    nodeId: string,
    action: NodeControlAction,
    confirm?: boolean
  ) => Promise<{ ok: boolean; message: string }>;
}

const MIN_ZOOM = 0.36;
const MAX_ZOOM = 2.4;
const PEAK_FOCUS_ZOOM = 1.78;

const STATUS_STYLE: Record<
  ProcessNodeStatus,
  { border: string; accent: string; text: string; bar: string; stroke: string }
> = {
  running: {
    border: 'border-cyan-500/80 dark:border-cyan-400/80',
    accent: 'text-cyan-700 dark:text-cyan-300',
    text: 'text-cyan-800 dark:text-cyan-300',
    bar: 'bg-cyan-500',
    stroke: '#06b6d4',
  },
  healthy: {
    border: 'border-emerald-500/60 dark:border-emerald-500/50',
    accent: 'text-emerald-700 dark:text-emerald-300',
    text: 'text-emerald-700 dark:text-emerald-300',
    bar: 'bg-emerald-500',
    stroke: '#10b981',
  },
  waiting: {
    border: 'border-amber-500/80 dark:border-amber-400/75',
    accent: 'text-amber-700 dark:text-amber-300',
    text: 'text-amber-700 dark:text-amber-300',
    bar: 'bg-amber-500',
    stroke: '#f59e0b',
  },
  queued: {
    border: 'border-sky-400/65 dark:border-sky-500/55',
    accent: 'text-sky-700 dark:text-sky-300',
    text: 'text-sky-700 dark:text-sky-300',
    bar: 'bg-sky-500',
    stroke: '#38bdf8',
  },
  error: {
    border: 'border-rose-500/80 dark:border-rose-400/80',
    accent: 'text-rose-700 dark:text-rose-300',
    text: 'text-rose-700 dark:text-rose-300',
    bar: 'bg-rose-500',
    stroke: '#f43f5e',
  },
  idle: {
    border: 'border-slate-300 dark:border-slate-700',
    accent: 'text-slate-600 dark:text-slate-400',
    text: 'text-slate-600 dark:text-slate-400',
    bar: 'bg-slate-400',
    stroke: '#64748b',
  },
};

const IMPACT_COLORS: Record<EdgeImpact, string> = {
  critical: '#f43f5e',
  warning: '#f59e0b',
  active: '#06b6d4',
  healthy: '#10b981',
};

const EDGE_COLORS: Record<ProcessEdge['tone'], string> = {
  cyan: '#06b6d4',
  emerald: '#10b981',
  amber: '#f59e0b',
  rose: '#f43f5e',
  indigo: '#6366f1',
  slate: '#94a3b8',
};

const SHAPE_META: Record<ProcessNodeShape, { label: string; icon: typeof Cpu }> = {
  hexagon: { label: 'Core Hub', icon: Cpu },
  diamond: { label: 'Agent', icon: Sparkles },
  orbital: { label: 'Learning', icon: Layers },
  chevron: { label: 'Pipeline', icon: GitBranch },
  shield: { label: 'Gate', icon: ShieldAlert },
  ticket: { label: 'Task', icon: CheckCircle2 },
  chip: { label: 'Process', icon: Wrench },
  server: { label: 'System', icon: Server },
};

const SHAPE_FRAME_CLASSES: Record<ProcessNodeShape, string> = {
  hexagon: 'px-8 py-3',
  diamond: 'px-6 py-3',
  orbital: 'px-6 py-3',
  chevron: 'pl-8 pr-7 py-3',
  shield: 'px-6 py-3 pb-4',
  ticket: 'px-6 py-3',
  chip: 'px-5 py-3',
  server: 'px-5 py-3 pl-6',
};

const SHAPE_FILL_CLASSES: Record<ProcessNodeShape, string> = {
  hexagon: 'fill-cyan-50/95 dark:fill-cyan-950/45',
  diamond: 'fill-indigo-50/95 dark:fill-indigo-950/40',
  orbital: 'fill-emerald-50/95 dark:fill-emerald-950/35',
  chevron: 'fill-sky-50/95 dark:fill-sky-950/35',
  shield: 'fill-amber-50/95 dark:fill-amber-950/35',
  ticket: 'fill-white dark:fill-[#111923]',
  chip: 'fill-slate-50 dark:fill-[#0d141c]',
  server: 'fill-teal-50/95 dark:fill-teal-950/40',
};

/**
 * Distinct SVG frame silhouettes so each process type has an unmistakable
 * geometric identity while keeping HTML text razor-sharp at every zoom level.
 */
function NodeSilhouetteDecoration({
  shape,
  stroke,
  active,
}: {
  shape: ProcessNodeShape;
  stroke: string;
  active: boolean;
}) {
  const fillCls = SHAPE_FILL_CLASSES[shape];

  if (shape === 'hexagon') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 270 118"
        className="pointer-events-none absolute inset-0 h-full w-full drop-shadow-sm"
        preserveAspectRatio="none"
      >
        <polygon
          points="20,2 250,2 268,59 250,116 20,116 2,59"
          className={fillCls}
          stroke={stroke}
          strokeWidth={active ? 2.4 : 1.7}
          strokeOpacity={active ? 0.95 : 0.65}
        />
        <polygon
          points="26,8 244,8 260,59 244,110 26,110 10,59"
          fill="none"
          stroke={stroke}
          strokeWidth="0.9"
          strokeDasharray="6 5"
          strokeOpacity="0.45"
        />
      </svg>
    );
  }

  if (shape === 'diamond') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 236 114"
        className="pointer-events-none absolute inset-0 h-full w-full drop-shadow-sm"
        preserveAspectRatio="none"
      >
        <polygon
          points="16,2 220,2 234,16 234,98 220,112 16,112 2,98 2,16"
          className={fillCls}
          stroke={stroke}
          strokeWidth={active ? 2.2 : 1.5}
          strokeOpacity={active ? 0.95 : 0.6}
        />
        <polygon points="118,0 124,7 118,14 112,7" fill={stroke} fillOpacity="0.78" />
      </svg>
    );
  }

  if (shape === 'orbital') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 232 114"
        className="pointer-events-none absolute inset-0 h-full w-full drop-shadow-sm"
        preserveAspectRatio="none"
      >
        <rect
          x="2"
          y="2"
          width="228"
          height="110"
          rx="28"
          className={fillCls}
          stroke={stroke}
          strokeWidth={active ? 2.2 : 1.5}
          strokeOpacity={active ? 0.95 : 0.6}
        />
        <path
          d="M 28 8 Q 116 -2 204 8"
          fill="none"
          stroke={stroke}
          strokeWidth="1.2"
          strokeDasharray="4 4"
          strokeOpacity="0.55"
        />
      </svg>
    );
  }

  if (shape === 'chevron') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 240 110"
        className="pointer-events-none absolute inset-0 h-full w-full drop-shadow-sm"
        preserveAspectRatio="none"
      >
        <polygon
          points="2,2 222,2 238,55 222,108 2,108 14,55"
          className={fillCls}
          stroke={stroke}
          strokeWidth={active ? 2.2 : 1.5}
          strokeOpacity={active ? 0.95 : 0.6}
        />
      </svg>
    );
  }

  if (shape === 'shield') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 228 114"
        className="pointer-events-none absolute inset-0 h-full w-full drop-shadow-sm"
        preserveAspectRatio="none"
      >
        <path
          d="M 14,2 L 214,2 L 226,14 L 226,74 Q 226,98 114,112 Q 2,98 2,74 L 2,14 Z"
          className={fillCls}
          stroke={stroke}
          strokeWidth={active ? 2.4 : 1.6}
          strokeOpacity={active ? 0.95 : 0.65}
        />
      </svg>
    );
  }

  if (shape === 'chip') {
    // Hardware IC chip pins on left and right edges
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 218 106"
        className="pointer-events-none absolute inset-0 h-full w-full drop-shadow-sm"
        preserveAspectRatio="none"
      >
        <rect
          x="6"
          y="2"
          width="206"
          height="102"
          rx="6"
          className={fillCls}
          stroke={stroke}
          strokeWidth={active ? 2.1 : 1.4}
          strokeOpacity={active ? 0.95 : 0.6}
        />
        {[22, 42, 62, 82].map((py) => (
          <g key={py} stroke={stroke} strokeWidth="2.2" strokeOpacity="0.65">
            <line x1="0" y1={py} x2="6" y2={py} />
            <line x1="212" y1={py} x2="218" y2={py} />
          </g>
        ))}
      </svg>
    );
  }

  if (shape === 'server') {
    // Stacked rack chassis with left status rail & bay dividers
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 232 112"
        className="pointer-events-none absolute inset-0 h-full w-full drop-shadow-sm"
        preserveAspectRatio="none"
      >
        <rect
          x="2"
          y="2"
          width="228"
          height="108"
          rx="10"
          className={fillCls}
          stroke={stroke}
          strokeWidth={active ? 2.3 : 1.6}
          strokeOpacity={active ? 0.95 : 0.65}
        />
        <line x1="12" y1="16" x2="12" y2="96" stroke={stroke} strokeWidth="3" strokeOpacity="0.65" strokeLinecap="round" />
        <line x1="18" y1="38" x2="224" y2="38" stroke={stroke} strokeWidth="0.9" strokeDasharray="3 4" strokeOpacity="0.35" />
        <line x1="18" y1="74" x2="224" y2="74" stroke={stroke} strokeWidth="0.9" strokeDasharray="3 4" strokeOpacity="0.35" />
      </svg>
    );
  }

  // Ticket shape: crisp corner notches on left/right midline
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 226 108"
      className="pointer-events-none absolute inset-0 h-full w-full drop-shadow-sm"
      preserveAspectRatio="none"
    >
      <path
        d="M 10,2 L 216,2 A 8,8 0 0 1 224,10 L 224,44 A 9,9 0 0 0 224,64 L 224,98 A 8,8 0 0 1 216,106 L 10,106 A 8,8 0 0 1 2,98 L 2,64 A 9,9 0 0 0 2,44 L 2,10 A 8,8 0 0 1 10,2 Z"
        className={fillCls}
        stroke={stroke}
        strokeWidth={active ? 2.2 : 1.5}
        strokeOpacity={active ? 0.95 : 0.6}
      />
    </svg>
  );
}

function sectionForNode(node: ProcessNode): 'tasks' | 'workflows' | 'agents' | 'learning' | 'logs' | 'tools' {
  if (node.layer === 'intelligence') return node.shape === 'orbital' ? 'learning' : 'agents';
  if (node.layer === 'orchestration') return 'workflows';
  if (node.layer === 'tasks') return 'tasks';
  if (node.layer === 'executions') return 'logs';
  return 'tools';
}

export function ProcessNodeMap({
  state,
  onTriggerLiveCheck,
  checking = false,
  onNavigateSection,
  onControlNode,
}: ProcessNodeMapProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.78);
  const [pan, setPan] = useState({ x: 24, y: 12 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ clientX: number; clientY: number; panX: number; panY: number } | null>(null);

  const [paused, setPaused] = useState(false);
  const [followNew, setFollowNew] = useState(true);
  const [scopeFilter, setScopeFilter] = useState<'all' | 'dhiyami' | 'system'>('all');
  const [collapsedLayers, setCollapsedLayers] = useState<Partial<Record<ProcessLayerId, boolean>>>({});
  const [selectedId, setSelectedId] = useState<string>('core:dhiyami');
  const [selectedExplicitly, setSelectedExplicitly] = useState(false);
  const [inspectorDismissed, setInspectorDismissed] = useState(false);
  const [recentSpawnIds, setRecentSpawnIds] = useState<Set<string>>(new Set());
  const [spawnNotice, setSpawnNotice] = useState<string | null>(null);
  const prevNodeIdsRef = useRef<Set<string>>(new Set());
  const hasFittedRef = useRef(false);

  // Allow pressing Escape to clear active node link highlight
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && selectedExplicitly) {
        setSelectedExplicitly(false);
        setInspectorDismissed(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedExplicitly]);

  const effectiveCollapsed = useMemo(() => {
    const next: Partial<Record<ProcessLayerId, boolean>> = { ...collapsedLayers };
    if (scopeFilter === 'dhiyami') next.system = true;
    if (scopeFilter === 'system') {
      next.intelligence = true;
      next.orchestration = true;
      next.tasks = true;
      next.executions = true;
      next.system = false;
    }
    return next;
  }, [collapsedLayers, scopeFilter]);

  const graph = useMemo(
    () => buildProcessGraph(state, { maxPerLayer: 8, collapsedLayers: effectiveCollapsed }),
    [state, effectiveCollapsed]
  );

  const detailTier = getZoomDetailTier(scale);
  const selectedNode = useMemo(
    () => graph.nodes.find((n) => n.id === selectedId) ?? graph.nodes[0] ?? null,
    [graph.nodes, selectedId]
  );

  // Fit entire layered map cleanly inside the viewport
  const fitToViewport = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const vw = vp.clientWidth;
    const vh = vp.clientHeight;
    if (vw <= 0 || vh <= 0) return;
    const scaleX = (vw - 36) / graph.width;
    const scaleY = (vh - 54) / graph.height;
    const nextScale = Math.max(MIN_ZOOM, Math.min(0.95, Math.min(scaleX, scaleY)));
    setScale(Number(nextScale.toFixed(2)));
    setPan({
      x: Math.round((vw - graph.width * nextScale) / 2),
      y: Math.max(10, Math.round((vh - 28 - graph.height * nextScale) / 2)),
    });
  }, [graph.width, graph.height]);

  useEffect(() => {
    if (!hasFittedRef.current) {
      hasFittedRef.current = true;
      fitToViewport();
    }
  }, [fitToViewport]);

  // Smoothly focus and zoom straight onto a node at Peak Zoom
  const focusNodeAtPeak = useCallback(
    (node: ProcessNode, targetScale = PEAK_FOCUS_ZOOM) => {
      const vp = viewportRef.current;
      setSelectedId(node.id);
      setSelectedExplicitly(true);
      setInspectorDismissed(false);
      if (!vp) {
        setScale(targetScale);
        return;
      }
      const vw = vp.clientWidth;
      const vh = vp.clientHeight;
      const clampedScale = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, targetScale));
      // Shift slightly left when docked peak inspector is open on wide screens
      const usableCenterX = vw >= 920 ? (vw - 360) / 2 : vw / 2;
      const nodeCx = node.x + node.width / 2;
      const nodeCy = node.y + node.height / 2;
      setScale(Number(clampedScale.toFixed(2)));
      setPan({
        x: Math.round(usableCenterX - nodeCx * clampedScale),
        y: Math.round(vh / 2 - nodeCy * clampedScale),
      });
    },
    []
  );

  // Automatic node spawn detection whenever new tasks/runs/logs arrive
  useEffect(() => {
    const newIds = detectNewProcessNodeIds(prevNodeIdsRef.current, graph.nodes);
    prevNodeIdsRef.current = new Set(graph.nodes.map((n) => n.id));
    if (newIds.length === 0) return;

    setRecentSpawnIds((prev) => {
      const next = new Set(prev);
      for (const id of newIds) next.add(id);
      return next;
    });

    const newest = graph.nodes.find((n) => n.id === newIds[0]);
    if (newest) {
      setSpawnNotice(
        newIds.length === 1
          ? `New node created: ${newest.title}`
          : `${newIds.length} new nodes created (${newest.title}…)`
      );
      if (followNew && !paused) {
        setSelectedId(newest.id);
        setInspectorDismissed(false);
      }
    }

    const timer = window.setTimeout(() => {
      setRecentSpawnIds((prev) => {
        const next = new Set(prev);
        for (const id of newIds) next.delete(id);
        return next;
      });
      setSpawnNotice(null);
    }, 5200);

    return () => window.clearTimeout(timer);
  }, [graph.nodes, followNew, paused]);

  const applyZoom = useCallback(
    (nextScaleRaw: number, anchorX?: number, anchorY?: number) => {
      const vp = viewportRef.current;
      const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(nextScaleRaw.toFixed(2))));
      if (!vp) {
        setScale(clamped);
        return;
      }
      const ax = anchorX ?? vp.clientWidth / 2;
      const ay = anchorY ?? vp.clientHeight / 2;
      setScale((prevScale) => {
        const ratio = clamped / prevScale;
        setPan((prevPan) => ({
          x: Math.round(ax - (ax - prevPan.x) * ratio),
          y: Math.round(ay - (ay - prevPan.y) * ratio),
        }));
        return clamped;
      });
    },
    []
  );

  const handleWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const vp = viewportRef.current;
    if (!vp) return;
    const rect = vp.getBoundingClientRect();
    const ax = e.clientX - rect.left;
    const ay = e.clientY - rect.top;
    const delta = e.deltaY < 0 ? 0.14 : -0.14;
    applyZoom(scale + delta, ax, ay);
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('[data-process-node]') || target.closest('[data-map-hud]')) return;
    setDragging(true);
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.clientX;
    const dy = e.clientY - dragStartRef.current.clientY;
    setPan({
      x: Math.round(dragStartRef.current.panX + dx),
      y: Math.round(dragStartRef.current.panY + dy),
    });
  };

  const handlePointerUp = () => {
    setDragging(false);
    dragStartRef.current = null;
  };

  const toggleLayer = (id: ProcessLayerId) => {
    setCollapsedLayers((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const nodeMap = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph.nodes]);

  // Blast-radius highlight set: selected node + all directly linked upstream/downstream nodes
  const connectedNodeIds = useMemo(() => {
    const set = new Set<string>();
    if (!selectedId) return set;
    set.add(selectedId);
    for (const e of graph.edges) {
      if (e.from === selectedId) set.add(e.to);
      if (e.to === selectedId) set.add(e.from);
    }
    return set;
  }, [graph.edges, selectedId]);

  const shouldFocusDim = selectedExplicitly && Boolean(selectedId);

  const showPeakInspector = detailTier === 'peak' && selectedNode && !inspectorDismissed;

  return (
    <div
      className="relative flex h-[600px] w-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-[#080d12]"
      data-testid="process-node-map"
      data-zoom-tier={detailTier}
      data-zoom-scale={scale.toFixed(2)}
    >
      {/* Clean single-row top control toolbar */}
      <div
        data-map-hud
        className="z-20 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-[#0d141c]"
      >
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <span className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
            Process Map
          </span>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
          <span className="font-mono text-[11px] text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
            {graph.nodes.length} nodes · {graph.edges.length} links
          </span>
          <span className="hidden text-slate-300 xl:inline dark:text-slate-700" aria-hidden="true">·</span>
          <span
            className={`hidden font-mono text-[11px] font-medium xl:inline whitespace-nowrap ${
              detailTier === 'peak'
                ? 'text-cyan-700 dark:text-cyan-300'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {detailTier === 'peak'
              ? 'Peak zoom'
              : detailTier === 'standard'
              ? 'Standard'
              : 'Overview'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 p-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-900">
            {(
              [
                ['all', 'All'],
                ['dhiyami', 'Dhiyami'],
                ['system', 'System'],
              ] as const
            ).map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                onClick={() => setScopeFilter(val)}
                className={`rounded px-2 py-0.5 font-medium transition-colors whitespace-nowrap ${
                  scopeFilter === val
                    ? 'bg-white text-cyan-800 shadow-sm dark:bg-slate-800 dark:text-cyan-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          {onTriggerLiveCheck && (
            <button
              type="button"
              onClick={onTriggerLiveCheck}
              disabled={checking}
              className="inline-flex items-center gap-1.5 rounded-md bg-cyan-700 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-cyan-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {checking ? 'Running…' : 'Run live node'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setFollowNew((f) => !f)}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              followNew
                ? 'border-cyan-600/50 bg-cyan-50 text-cyan-800 dark:border-cyan-500/40 dark:bg-cyan-950/50 dark:text-cyan-300'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
            }`}
          >
            Auto-node {followNew ? 'On' : 'Off'}
          </button>

          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
            {paused ? 'Resume' : 'Pause'}
          </button>

          <div className="ml-1 flex items-center rounded-md border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => applyZoom(scale - 0.22)}
              className="inline-flex h-7 w-7 items-center justify-center text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="w-11 text-center font-mono text-[11px] font-medium text-slate-700 dark:text-slate-200 tabular-nums">
              {Math.round(scale * 100)}%
            </span>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => applyZoom(scale + 0.22)}
              className="inline-flex h-7 w-7 items-center justify-center text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            aria-label="Peak zoom selected node"
            onClick={() => selectedNode && focusNodeAtPeak(selectedNode, PEAK_FOCUS_ZOOM)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <ZoomIn className="h-3 w-3" />
            Peak zoom
          </button>

          <button
            type="button"
            aria-label="Fit entire map"
            onClick={fitToViewport}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Maximize2 className="h-3 w-3" />
            Fit
          </button>
        </div>
      </div>

      {/* Pan & Zoom Interactive Canvas */}
      <div
        ref={viewportRef}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onClick={(e) => {
          const target = e.target as HTMLElement;
          if (!target.closest('[data-process-node]') && !target.closest('[data-map-hud]')) {
            setSelectedExplicitly(false);
          }
        }}
        className={`relative flex-1 overflow-hidden select-none ${
          dragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        style={{
          backgroundImage:
            'radial-gradient(circle, rgba(148,163,184,0.22) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      >
        {/* Spawn Notification Banner */}
        {spawnNotice && (
          <div
            data-map-hud
            role="status"
            className="pointer-events-none absolute left-4 top-3 z-20 inline-flex items-center gap-2 rounded-lg border border-cyan-500/40 bg-white px-3 py-1.5 text-xs font-medium text-cyan-800 shadow-sm dark:border-cyan-400/40 dark:bg-[#0f1722] dark:text-cyan-300"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            {spawnNotice}
          </div>
        )}

        {/* World Stage (GPU transform only) */}
        <div
          className="absolute left-0 top-0 origin-top-left"
          style={{
            width: graph.width,
            height: graph.height,
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale})`,
            transition: dragging ? 'none' : 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          {/* Layer Swimlane Bands */}
          {graph.layers.map((band) => {
            const isCollapsed = Boolean(collapsedLayers[band.id]);
            return (
              <div
                key={band.id}
                style={{
                  left: band.x,
                  top: band.y,
                  width: band.width,
                  height: band.height,
                }}
                className="absolute rounded-2xl border border-slate-200/90 bg-white/70 dark:border-slate-800/90 dark:bg-[#0d141d]/75"
              >
                <div className="flex h-11 items-center justify-between px-4">
                  <button
                    type="button"
                    data-map-hud
                    onClick={() => toggleLayer(band.id)}
                    className="inline-flex items-center gap-2 text-left text-xs font-semibold text-slate-800 hover:text-cyan-700 dark:text-slate-200 dark:hover:text-cyan-300 whitespace-nowrap"
                  >
                    {isCollapsed ? (
                      <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                    )}
                    <span>{band.title}</span>
                    <span className="font-normal text-slate-400 dark:text-slate-500">·</span>
                    <span className="font-normal text-slate-500 dark:text-slate-400">{band.subtitle}</span>
                  </button>

                  <div className="flex items-center gap-2 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                    <span>{band.nodeCount} nodes</span>
                    {band.activeCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-cyan-700 dark:text-cyan-300">{band.activeCount} active</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {/* Color-Coded Multi-Link SVG Edges (impact-colored with graceful arcs) */}
          <svg
            aria-hidden="true"
            width={graph.width}
            height={graph.height}
            className="pointer-events-none absolute inset-0 overflow-visible"
          >
            {graph.edges.map((edge, idx) => {
              const from = nodeMap.get(edge.from);
              const to = nodeMap.get(edge.to);
              if (!from || !to) return null;
              const isDownward = to.y >= from.y + from.height - 6;
              const isUpward = from.y >= to.y + to.height - 6;
              let d: string;
              if (isDownward) {
                const x1 = from.x + from.width / 2;
                const y1 = from.y + from.height;
                const x2 = to.x + to.width / 2;
                const y2 = to.y;
                const midY = (y1 + y2) / 2;
                d = `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
              } else if (isUpward) {
                const x1 = from.x + from.width / 2;
                const y1 = from.y;
                const x2 = to.x + to.width / 2;
                const y2 = to.y + to.height;
                const bow = (idx % 2 === 0 ? 1 : -1) * Math.min(220, 90 + Math.abs(x2 - x1) * 0.22);
                const cX = (x1 + x2) / 2 + bow;
                const midY = (y1 + y2) / 2;
                d = `M ${x1} ${y1} C ${cX} ${midY}, ${cX} ${midY}, ${x2} ${y2}`;
              } else {
                const x1 = from.x + from.width / 2;
                const y1 = from.y;
                const x2 = to.x + to.width / 2;
                const y2 = to.y;
                const arch = Math.min(82, 34 + Math.abs(x2 - x1) * 0.1);
                const cY = Math.min(y1, y2) - arch;
                d = `M ${x1} ${y1} Q ${(x1 + x2) / 2} ${cY}, ${x2} ${y2}`;
              }
              const color = IMPACT_COLORS[edge.impact] ?? EDGE_COLORS[edge.tone];
              const isHighlighted =
                selectedExplicitly && (from.id === selectedId || to.id === selectedId);
              const isCriticalOrWarn = edge.impact === 'critical' || edge.impact === 'warning';
              const strokeWidth = isHighlighted
                ? 3.8
                : isCriticalOrWarn
                ? 2.2
                : edge.active
                ? 1.9
                : 1.4;
              const strokeOpacity = isHighlighted
                ? 1
                : shouldFocusDim
                ? 0.08
                : isCriticalOrWarn
                ? 0.78
                : edge.active
                ? 0.58
                : 0.36;
              const shouldAnimate =
                !paused &&
                (isHighlighted || (!shouldFocusDim && (edge.active || edge.impact === 'critical')));
              const startPt = isDownward
                ? { x: from.x + from.width / 2, y: from.y + from.height }
                : isUpward
                ? { x: from.x + from.width / 2, y: from.y }
                : { x: from.x + from.width / 2, y: from.y };
              const endPt = isDownward
                ? { x: to.x + to.width / 2, y: to.y }
                : isUpward
                ? { x: to.x + to.width / 2, y: to.y + to.height }
                : { x: to.x + to.width / 2, y: to.y };
              return (
                <g
                  key={edge.id}
                  data-edge-impact={edge.impact}
                  data-edge-focused={isHighlighted ? 'true' : 'false'}
                >
                  <title>{edge.reason}</title>
                  {/* Bold dark outer casing on selected node's links so they stand out unmistakably */}
                  {isHighlighted && (
                    <path
                      d={d}
                      fill="none"
                      stroke="#0f172a"
                      strokeWidth={7.2}
                      strokeOpacity={0.82}
                      strokeLinecap="round"
                    />
                  )}
                  <path
                    d={d}
                    fill="none"
                    stroke={color}
                    strokeWidth={strokeWidth}
                    strokeOpacity={strokeOpacity}
                    strokeLinecap="round"
                  />
                  {shouldAnimate && (
                    <path
                      d={d}
                      fill="none"
                      stroke={isHighlighted ? '#ffffff' : color}
                      strokeWidth={isHighlighted ? 2.2 : 2.1}
                      strokeDasharray={edge.impact === 'critical' ? '6 8' : '8 12'}
                      strokeLinecap="round"
                      strokeOpacity={isHighlighted ? 0.92 : 0.85}
                    >
                      <animate
                        attributeName="stroke-dashoffset"
                        from="20"
                        to="0"
                        dur={edge.impact === 'critical' ? '0.6s' : edge.active ? '0.9s' : '1.5s'}
                        repeatCount="indefinite"
                      />
                    </path>
                  )}
                  {isHighlighted && (
                    <>
                      <circle
                        cx={startPt.x}
                        cy={startPt.y}
                        r={4.5}
                        fill={color}
                        stroke="#0f172a"
                        strokeWidth={2}
                      />
                      <circle
                        cx={endPt.x}
                        cy={endPt.y}
                        r={4.5}
                        fill={color}
                        stroke="#0f172a"
                        strokeWidth={2}
                      />
                    </>
                  )}
                </g>
              );
            })}
          </svg>

          {/* Distinct Designed Nodes */}
          {graph.nodes.map((node) => {
            const st = STATUS_STYLE[node.status];
            const shapeInfo = SHAPE_META[node.shape];
            const isSelected = node.id === selectedId;
            const isConnected = connectedNodeIds.has(node.id);
            const isDimmed = shouldFocusDim && !isConnected;
            const isNew = recentSpawnIds.has(node.id);
            const showPeakInline = detailTier === 'peak' && isSelected;

            return (
              <button
                key={node.id}
                type="button"
                data-process-node={node.id}
                data-node-shape={node.shape}
                data-software-app={node.softwareApp?.id ?? ''}
                data-newly-spawned={isNew ? 'true' : 'false'}
                onClick={(e) => {
                  e.stopPropagation();
                  if (isSelected && selectedExplicitly && detailTier !== 'peak') {
                    focusNodeAtPeak(node, PEAK_FOCUS_ZOOM);
                  } else {
                    setSelectedId(node.id);
                    setSelectedExplicitly(true);
                    setInspectorDismissed(false);
                  }
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  focusNodeAtPeak(node, PEAK_FOCUS_ZOOM);
                }}
                style={{
                  left: node.x,
                  top: node.y,
                  width: node.width,
                  height: node.height,
                }}
                className={`group absolute flex flex-col justify-between text-left transition-[transform,opacity] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                  SHAPE_FRAME_CLASSES[node.shape]
                } ${isSelected && selectedExplicitly ? 'scale-[1.04] z-20' : isConnected && shouldFocusDim ? 'z-10' : 'hover:scale-[1.015]'} ${
                  isDimmed ? 'opacity-25 hover:opacity-85' : 'opacity-100'
                }`}
              >
                <NodeSilhouetteDecoration
                  shape={node.shape}
                  stroke={st.stroke}
                  active={isSelected || node.status === 'running' || isNew}
                />

                {/* Top row: software/app icon badge + type label + status */}
                <div className="relative z-10 flex items-center justify-between gap-1.5">
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {node.softwareApp && <SoftwareAppIcon app={node.softwareApp} size="xs" />}
                    <span className="truncate">
                      {isNew ? 'New · ' : ''}
                      {node.softwareApp?.label ?? shapeInfo.label}
                    </span>
                  </span>
                  <span className={`shrink-0 font-mono text-[10px] font-medium whitespace-nowrap ${st.text}`}>
                    {node.statusLabel}
                  </span>
                </div>

                {/* Middle: title + subtitle / activity */}
                <div className="relative z-10 min-w-0">
                  <p className="truncate font-display text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                    {node.title}
                  </p>
                  {detailTier === 'overview' ? (
                    <p className="mt-0.5 truncate text-[10px] text-slate-500 dark:text-slate-400">
                      {node.subtitle}
                    </p>
                  ) : (
                    <p className="mt-0.5 line-clamp-1 text-[10.5px] text-slate-600 dark:text-slate-400">
                      {showPeakInline ? node.activity : node.subtitle}
                    </p>
                  )}
                </div>

                {/* Bottom row: progress bar + compact metrics */}
                <div className="relative z-10">
                  {typeof node.progressPct === 'number' && (
                    <div className="mb-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        className={`h-full ${st.bar}`}
                        style={{ width: `${Math.max(6, Math.min(100, node.progressPct))}%` }}
                      />
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {detailTier === 'overview' ? (
                      <span className="truncate">{node.metrics[0]?.label}: {node.metrics[0]?.value}</span>
                    ) : (
                      <>
                        <span className="truncate">
                          {node.metrics[0]?.label}: <strong className="font-medium text-slate-700 dark:text-slate-200">{node.metrics[0]?.value}</strong>
                        </span>
                        <span className="shrink-0 truncate">
                          {node.metrics[1]?.value}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Peak-Zoom Docked Process Blueprint Inspector (pros, cons, needs, live activity) */}
        {showPeakInspector && selectedNode && (
          <aside
            data-map-hud
            data-testid="peak-node-inspector"
            className="absolute bottom-3 right-3 top-3 z-30 flex w-[min(350px,calc(100%-24px))] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-[#0f161f]"
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div className="flex min-w-0 items-start gap-2.5">
                {selectedNode.softwareApp && (
                  <SoftwareAppIcon app={selectedNode.softwareApp} size="md" />
                )}
                <div className="min-w-0">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-cyan-700 dark:text-cyan-400">
                    Peak Zoom · {SHAPE_META[selectedNode.shape].label}
                  </p>
                  <h4 className="mt-0.5 truncate font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {selectedNode.title}
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {selectedNode.statusLabel} · {selectedNode.subtitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close peak node inspector"
                onClick={() => setInspectorDismissed(true)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {onControlNode && (
              <NodeControllerPanel
                node={selectedNode}
                systemSnapshot={state.systemSnapshot}
                theme="adaptive"
                onControlNode={onControlNode}
              />
            )}

            <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3.5 text-xs">
              <NodeConnectionsPanel
                nodeId={selectedNode.id}
                nodes={graph.nodes}
                edges={graph.edges}
                theme="adaptive"
                onJumpToNode={(id) => {
                  const target = nodeMap.get(id);
                  if (target) focusNodeAtPeak(target, PEAK_FOCUS_ZOOM);
                }}
              />

              <div>
                <p className="font-semibold text-slate-900 dark:text-slate-100">Running process & activity</p>
                <p className="mt-1 leading-relaxed text-slate-600 dark:text-slate-300">
                  {selectedNode.activity}
                </p>
                <div className="mt-2.5 grid grid-cols-3 gap-2">
                  {selectedNode.metrics.map((m) => (
                    <div
                      key={m.label}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-950"
                    >
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">{m.label}</p>
                      <p className="mt-0.5 truncate font-mono text-[11px] font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {m.value}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <p className="font-semibold text-slate-900 dark:text-slate-100">Needs & requirements</p>
                <ul className="mt-1.5 space-y-1 text-slate-600 dark:text-slate-300">
                  {selectedNode.needs.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-cyan-600 dark:bg-cyan-400" aria-hidden="true" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <p className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Pros & strengths
                </p>
                <ul className="mt-1.5 space-y-1 text-slate-600 dark:text-slate-300">
                  {selectedNode.pros.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <span className="text-emerald-600 dark:text-emerald-400" aria-hidden="true">+</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <p className="flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-400">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  Cons & tradeoffs
                </p>
                <ul className="mt-1.5 space-y-1 text-slate-600 dark:text-slate-300">
                  {selectedNode.cons.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <span className="text-amber-600 dark:text-amber-400" aria-hidden="true">−</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-slate-200 px-4 py-2.5 dark:border-slate-800">
              <button
                type="button"
                onClick={fitToViewport}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <RotateCcw className="h-3 w-3" />
                Zoom out
              </button>
              {onNavigateSection && (
                <button
                  type="button"
                  onClick={() => onNavigateSection(sectionForNode(selectedNode))}
                  className="rounded-md bg-cyan-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-800 whitespace-nowrap"
                >
                  Open module
                </button>
              )}
            </div>
          </aside>
        )}

        {/* Bottom-left link-impact legend & zoom hint */}
        <div
          data-map-hud
          data-testid="map-impact-legend"
          className="pointer-events-none absolute bottom-2 left-3 z-10 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-md border border-slate-200/90 bg-white/95 px-2.5 py-1 text-[10.5px] text-slate-600 shadow-sm dark:border-slate-800 dark:bg-[#0d141c]/95 dark:text-slate-400"
        >
          <span className="inline-flex items-center gap-1 font-medium text-rose-700 dark:text-rose-300">
            <span className="h-2 w-2 rounded-full bg-rose-500" aria-hidden="true" />
            Critical
          </span>
          <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-300">
            <span className="h-2 w-2 rounded-full bg-amber-400" aria-hidden="true" />
            Warning
          </span>
          <span className="inline-flex items-center gap-1 font-medium text-cyan-700 dark:text-cyan-300">
            <span className="h-2 w-2 rounded-full bg-cyan-400" aria-hidden="true" />
            Active
          </span>
          <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
            Safe
          </span>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
          <span>
            {selectedExplicitly ? 'Click canvas or Esc to clear' : 'Click node to darken its links'}
          </span>
        </div>
      </div>
    </div>
  );
}
