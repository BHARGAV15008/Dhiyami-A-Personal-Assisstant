import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Compass,
  Cpu,
  Layers,
  Maximize2,
  Minimize2,
  Move,
  Orbit,
  Plus,
  Minus,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import {
  CAMERA_PRESETS,
  type Camera3D,
  type CameraPresetId,
  applyPreset,
  createCamera3D,
  drawUniverseBackdrop,
  fibonacciSpherePoint,
  generateStarfield,
  projectPoint3D,
  rotatePoint3D,
  stepCamera3D,
} from '../lib/universe3d';

export type ScannerMode = 'idle' | 'scan' | 'compute' | 'research' | 'alert';
export type ScannerTopology =
  | 'idle'
  | 'globe'
  | 'shield'
  | 'neural'
  | 'torus'
  | 'constellation'
  | 'alert';

export function scannerModeForTool(toolName?: string | null): ScannerMode {
  const t = (toolName || '').toLowerCase();
  if (!t) return 'idle';
  if (t.includes('alert') || t.includes('error') || t.includes('fail') || t.includes('kill')) {
    return 'alert';
  }
  if (t.includes('search') || t.includes('web') || t.includes('research') || t.includes('fetch')) {
    return 'research';
  }
  if (t.includes('scan') || t.includes('inspect') || t.includes('read') || t.includes('list')) {
    return 'scan';
  }
  return 'compute';
}

export function topologyForTool(
  toolName?: string | null,
  fallbackMode: ScannerMode = 'idle',
): ScannerTopology {
  const t = (toolName || '').toLowerCase();
  if (t.includes('alert') || t.includes('error') || fallbackMode === 'alert') return 'alert';
  if (t.includes('web') || t.includes('browser') || t.includes('globe') || fallbackMode === 'research') {
    return 'globe';
  }
  if (t.includes('sec') || t.includes('auth') || t.includes('shield') || t.includes('guard')) {
    return 'shield';
  }
  if (t.includes('neural') || t.includes('llm') || t.includes('agent') || t.includes('brain')) {
    return 'neural';
  }
  if (t.includes('graph') || t.includes('cluster') || t.includes('system')) {
    return 'constellation';
  }
  if (fallbackMode === 'compute') return 'torus';
  if (fallbackMode === 'scan') return 'constellation';
  return 'idle';
}

export type ImpactLevel = 'critical' | 'warning' | 'safe';
export type NodeShape = 'sphere' | 'hex' | 'card' | 'diamond';

export interface GraphNode {
  id: string;
  name: string;
  layer: 0 | 1 | 2 | 3;
  shape: NodeShape;
  group: string;
  color?: string;
  parentId?: string;
  iconSlug: string;
  pid: number | null;
  ppid?: number | null;
  cpu: number;
  mem: number;
  rssMb?: number;
  instances?: number;
  status: string;
  impactIfStopped: ImpactLevel;
  looksLike: string;
  needs: string[];
  pros: string[];
  cons: string[];
}

export interface GraphLink {
  source: string;
  target: string;
  impact: ImpactLevel;
  reason: string;
}

export interface GraphLayerInfo {
  layer: 0 | 1 | 2 | 3;
  name: string;
}

export interface SystemGraphResponse {
  ts: number;
  layers: GraphLayerInfo[];
  nodes: GraphNode[];
  links: GraphLink[];
}

interface SoftwareProfile {
  name: string;
  looksLike: string;
  needs: string[];
  pros: string[];
  cons: string[];
  source?: string;
}

interface ProjectedNode {
  node: GraphNode;
  x: number;
  y: number;
  z: number;
  scale: number;
  radius: number;
  spawnProgress: number;
}

export interface TaskScanner3DProps {
  mode?: ScannerMode;
  topology?: ScannerTopology;
  activeTask?: string;
  stage?: 0 | 1 | 2 | 3;
  compact?: boolean;
  className?: string;
}

const IMPACT_COLOR: Record<ImpactLevel, string> = {
  critical: '#ff4d5e',
  warning: '#fbbf24',
  safe: '#3dffa8',
};

const LAYER_LABELS: Record<0 | 1 | 2 | 3, string> = {
  0: 'Big Bang Core',
  1: 'System Processes',
  2: 'Running Software',
  3: 'Tasks & Activities',
};

const LAYER_ACCENT: Record<0 | 1 | 2 | 3, string> = {
  0: '#22d3ee',
  1: '#818cf8',
  2: '#38bdf8',
  3: '#34d399',
};

const DEFAULT_LAYERS: GraphLayerInfo[] = [
  { layer: 0, name: LAYER_LABELS[0] },
  { layer: 1, name: LAYER_LABELS[1] },
  { layer: 2, name: LAYER_LABELS[2] },
  { layer: 3, name: LAYER_LABELS[3] },
];

const FALLBACK_GRAPH: SystemGraphResponse = {
  ts: Date.now() / 1000,
  layers: DEFAULT_LAYERS,
  nodes: [
    {
      id: 'core:dhiyami',
      name: 'Dhiyami AI Core',
      layer: 0,
      shape: 'sphere',
      group: 'core',
      iconSlug: 'brain',
      pid: null,
      cpu: 1.2,
      mem: 2.1,
      status: 'active',
      impactIfStopped: 'critical',
      looksLike: 'Big Bang central singularity orchestrating live OS processes and applications',
      needs: ['Python 3 runtime', 'WebSocket / HTTP IPC'],
      pros: ['Real-time orchestration', 'Low latency telemetry'],
      cons: ['Central coordinator dependency'],
    },
  ],
  links: [],
};

function apiHeaders(): Record<string, string> {
  const token = typeof window !== 'undefined' ? window.localStorage.getItem('dhiyami_token') : null;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  sides: number,
  rotation = 0,
) {
  ctx.beginPath();
  for (let i = 0; i < sides; i += 1) {
    const a = rotation + (i / sides) * Math.PI * 2;
    const vx = x + Math.cos(a) * radius;
    const vy = y + Math.sin(a) * radius;
    if (i === 0) ctx.moveTo(vx, vy);
    else ctx.lineTo(vx, vy);
  }
  ctx.closePath();
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export function TaskScanner3D({
  mode = 'idle',
  topology = 'idle',
  activeTask,
  stage = 0,
  compact = false,
  className = '',
}: TaskScanner3DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [graph, setGraph] = useState<SystemGraphResponse>(FALLBACK_GRAPH);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [layerFilter, setLayerFilter] = useState<'all' | 1 | 2 | 3>('all');
  const [zoom, setZoom] = useState<number>(compact ? 0.85 : 1.0);
  const [expanded, setExpanded] = useState<boolean>(false);
  const [simulateStop, setSimulateStop] = useState<boolean>(false);
  const [autoSpin, setAutoSpin] = useState<boolean>(true);
  const [dragTool, setDragTool] = useState<'rotate' | 'move'>('rotate');
  const [activePreset, setActivePreset] = useState<CameraPresetId | null>('universe');
  const [searchText, setSearchText] = useState<string>('');
  const [fetchedProfiles, setFetchedProfiles] = useState<Record<string, SoftwareProfile>>({});
  const [profileLoading, setProfileLoading] = useState<boolean>(false);

  const cameraRef = useRef<Camera3D>(createCamera3D(compact ? 0.85 : 1.0));
  const starsRef = useRef(generateStarfield(260, '#38bdf8'));
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    mode: 'rotate' | 'move';
    lastX: number;
    lastY: number;
  }>({
    active: false,
    moved: false,
    mode: 'rotate',
    lastX: 0,
    lastY: 0,
  });
  const projectedRef = useRef<ProjectedNode[]>([]);
  const knownNodeIdsRef = useRef<Map<string, number>>(new Map());
  const iconImagesRef = useRef<Map<string, { img: HTMLImageElement; loaded: boolean }>>(new Map());
  const stateRef = useRef({
    selectedId: null as string | null,
    hoveredId: null as string | null,
    simulateStop: false,
    autoSpin: true,
    searchText: '',
    compact,
    expanded: false,
    mode,
    topology,
    stage,
  });

  useEffect(() => {
    cameraRef.current.zoom = zoom;
  }, [zoom]);

  useEffect(() => {
    const applyGestureZoom = (act?: string) => {
      if (!act) return;
      setZoom((prev) => {
        const next =
          act === 'zoom_in' || act === 'pinch_out'
            ? Math.min(4.0, +(prev + 0.28).toFixed(2))
            : act === 'zoom_out' || act === 'pinch_in'
              ? Math.max(0.35, +(prev - 0.28).toFixed(2))
              : compact
                ? 0.85
                : 1.0;
        cameraRef.current.zoom = next;
        cameraRef.current.targetZoom = null;
        return next;
      });
    };
    const onGestureZoom = (e: Event) => {
      const act = (e as CustomEvent<{ action?: string }>).detail?.action;
      if (!act) return;
      e.preventDefault();
      applyGestureZoom(act);
    };
    window.addEventListener('dhiyami-gesture-zoom', onGestureZoom);
    let ch: BroadcastChannel | null = null;
    try {
      ch = new BroadcastChannel('dhiyami-gesture-sync');
      ch.onmessage = (ev) => {
        if (ev.data?.type === 'point_zoom') applyGestureZoom(ev.data?.action);
      };
    } catch {
      /* ignore BroadcastChannel unsupported */
    }
    return () => {
      window.removeEventListener('dhiyami-gesture-zoom', onGestureZoom);
      ch?.close();
    };
  }, [compact]);

  useEffect(() => {
    stateRef.current = {
      selectedId,
      hoveredId,
      simulateStop,
      autoSpin,
      searchText,
      compact,
      expanded,
      mode,
      topology,
      stage,
    };
  }, [selectedId, hoveredId, simulateStop, autoSpin, searchText, compact, expanded, mode, topology, stage]);

  // Poll /v1/ops/system-graph every 3s
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const res = await fetch('/v1/ops/system-graph', { headers: apiHeaders() });
        if (!res.ok) return;
        const data: SystemGraphResponse = await res.json();
        if (!alive || !Array.isArray(data.nodes)) return;
        const now = performance.now();
        for (const n of data.nodes) {
          if (!knownNodeIdsRef.current.has(n.id)) {
            knownNodeIdsRef.current.set(n.id, now);
          }
        }
        setGraph(data);
      } catch {
        // Keep last valid graph
      }
    };
    void poll();
    const id = window.setInterval(poll, 3000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);

  // Merge live activeTask into outer Layer 3 orbit
  const effectiveGraph = useMemo<SystemGraphResponse>(() => {
    if (!activeTask || !activeTask.trim()) return graph;
    const trimmed = activeTask.trim();
    const exists = graph.nodes.some((n) => n.name.toLowerCase() === trimmed.toLowerCase());
    if (exists) return graph;

    const liveTaskId = `task:live:${trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32)}`;
    if (!knownNodeIdsRef.current.has(liveTaskId)) {
      knownNodeIdsRef.current.set(liveTaskId, performance.now());
    }
    const coreId = graph.nodes.find((n) => n.layer === 0)?.id || 'core:dhiyami';
    const liveNode: GraphNode = {
      id: liveTaskId,
      name: trimmed.slice(0, 36),
      layer: 3,
      shape: 'diamond',
      group: 'active-task',
      iconSlug: 'zap',
      pid: null,
      cpu: 0.6,
      mem: 0.4,
      status: mode === 'alert' ? 'warning' : 'running',
      impactIfStopped: mode === 'alert' ? 'critical' : 'warning',
      looksLike: 'Live execution comet orbiting in the outer Big Bang task shell',
      needs: ['Dhiyami Orchestrator', 'Active Tool Runner'],
      pros: ['Real-time task visibility', 'Linked impact trace'],
      cons: ['Depends on parent process availability'],
    };
    return {
      ...graph,
      nodes: [...graph.nodes, liveNode],
      links: [
        ...graph.links,
        {
          source: coreId,
          target: liveTaskId,
          impact: mode === 'alert' ? 'critical' : 'warning',
          reason: 'Active orchestrated task stream',
        },
      ],
    };
  }, [graph, activeTask, mode]);

  // Preload real software icons via /v1/ops/app-icon
  useEffect(() => {
    for (const node of effectiveGraph.nodes) {
      const slug = (node.iconSlug || node.name).toLowerCase().trim();
      if (!slug || iconImagesRef.current.has(slug)) continue;
      const img = new Image();
      const entry = { img, loaded: false };
      iconImagesRef.current.set(slug, entry);
      img.onload = () => {
        entry.loaded = true;
      };
      img.src = `/v1/ops/app-icon?name=${encodeURIComponent(slug)}`;
    }
  }, [effectiveGraph.nodes]);

  const nodeMap = useMemo(() => {
    const m = new Map<string, GraphNode>();
    for (const n of effectiveGraph.nodes) m.set(n.id, n);
    return m;
  }, [effectiveGraph.nodes]);

  const selectedNode = selectedId ? nodeMap.get(selectedId) ?? null : null;

  useEffect(() => {
    if (!selectedNode) return;
    if (fetchedProfiles[selectedNode.id]) return;
    let alive = true;
    setProfileLoading(true);
    fetch(`/v1/ops/software-profile?name=${encodeURIComponent(selectedNode.name)}`, {
      headers: apiHeaders(),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((prof: SoftwareProfile | null) => {
        if (alive && prof) setFetchedProfiles((prev) => ({ ...prev, [selectedNode.id]: prof }));
      })
      .catch(() => { })
      .finally(() => {
        if (alive) setProfileLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [selectedNode, fetchedProfiles]);

  const selectedConnections = useMemo(() => {
    if (!selectedNode) return { links: [] as GraphLink[], neighborIds: new Set<string>() };
    const connected = effectiveGraph.links.filter(
      (l) => l.source === selectedNode.id || l.target === selectedNode.id,
    );
    const neighbors = new Set<string>([selectedNode.id]);
    for (const l of connected) {
      neighbors.add(l.source);
      neighbors.add(l.target);
    }
    return { links: connected, neighborIds: neighbors };
  }, [selectedNode, effectiveGraph.links]);

  const visibleGraph = useMemo(() => {
    const allowedIds = new Set<string>();
    const filteredNodes = effectiveGraph.nodes.filter((n) => {
      const st = (n.status || 'running').toLowerCase();
      if (st === 'stopped' || st === 'dead' || st === 'offline' || st === 'exited') return false;
      if (layerFilter === 'all' || n.layer === 0 || n.layer === layerFilter) {
        allowedIds.add(n.id);
        return true;
      }
      return false;
    });
    const filteredLinks = effectiveGraph.links.filter(
      (l) => allowedIds.has(l.source) && allowedIds.has(l.target),
    );
    return { ...effectiveGraph, nodes: filteredNodes, links: filteredLinks };
  }, [effectiveGraph, layerFilter]);

  useEffect(() => {
    setSimulateStop(false);
  }, [selectedId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedId) setSelectedId(null);
        else if (expanded) setExpanded(false);
      }
      // Keyboard free-flight movement when hovered/expanded (Arrow keys / WASD when not typing)
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const step = 28;
      if (e.key === 'ArrowLeft') cameraRef.current.panX += step;
      if (e.key === 'ArrowRight') cameraRef.current.panX -= step;
      if (e.key === 'ArrowUp') cameraRef.current.panY += step;
      if (e.key === 'ArrowDown') cameraRef.current.panY -= step;
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedId, expanded]);

  // Wheel zoom (0.35x deep wide universe -> 4.0x close fly-in)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 1.12 : 0.89;
      setZoom((prev) => {
        const next = Math.min(4.0, Math.max(0.35, Number((prev * delta).toFixed(2))));
        cameraRef.current.zoom = next;
        cameraRef.current.targetZoom = null;
        return next;
      });
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [expanded]);

  const adjustZoom = useCallback((factor: number) => {
    setZoom((prev) => {
      const next = Math.min(4.0, Math.max(0.35, Number((prev * factor).toFixed(2))));
      cameraRef.current.zoom = next;
      cameraRef.current.targetZoom = null;
      return next;
    });
  }, []);

  const selectPreset = useCallback(
    (preset: CameraPresetId) => {
      const baseZ = compact && !expanded ? 0.85 : 1.0;
      applyPreset(cameraRef.current, preset, baseZ);
      if (preset === 'universe') setZoom(baseZ);
      setActivePreset(preset);
    },
    [compact, expanded],
  );

  const resetCamera = useCallback(() => {
    selectPreset('universe');
    setSelectedId(null);
    setSimulateStop(false);
    setAutoSpin(true);
  }, [selectPreset]);

  // 60fps 3D Big Bang Universe render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;

    const render = (nowMs: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(240, rect.width);
      const h = Math.max(180, rect.height);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      const cam = cameraRef.current;
      stepCamera3D(cam);

      const {
        selectedId: curSelected,
        hoveredId: curHovered,
        simulateStop: curSimulate,
        autoSpin: curAutoSpin,
        searchText: curSearch,
        mode: curMode,
      } = stateRef.current;

      if (curAutoSpin && !dragRef.current.active && !curSelected && cam.targetYaw === null) {
        cam.yaw += 0.0018;
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Deep space cosmos void
      const voidGrad = ctx.createRadialGradient(
        w * 0.5 + cam.panX,
        h * 0.5 + cam.panY,
        10,
        w * 0.5 + cam.panX,
        h * 0.5 + cam.panY,
        Math.max(w, h) * 0.78,
      );
      voidGrad.addColorStop(0, curMode === 'alert' ? 'rgba(69, 10, 20, 0.95)' : 'rgba(8, 22, 46, 0.95)');
      voidGrad.addColorStop(0.55, 'rgba(5, 9, 20, 0.98)');
      voidGrad.addColorStop(1, 'rgba(2, 4, 10, 1)');
      ctx.fillStyle = voidGrad;
      ctx.fillRect(0, 0, w, h);

      const timeSec = nowMs * 0.001;
      const accent = curMode === 'alert' ? '#ff4d5e' : '#38bdf8';
      const dimFactor = curSelected ? 0.35 : 1;

      drawUniverseBackdrop(ctx, starsRef.current, cam, w, h, timeSec, accent, dimFactor, true);

      const cx = w * 0.5 + cam.panX;
      const cy = h * 0.5 + cam.panY;
      const baseScale = (Math.min(w, h) / 720) * cam.zoom;

      // Hierarchical 3D galaxy layout: Core (0) -> Software Planets (2) -> Child Process Satellites (1) -> Outer Task Crystals (3)
      const byLayer: Record<number, GraphNode[]> = { 0: [], 1: [], 2: [], 3: [] };
      for (const n of visibleGraph.nodes) (byLayer[n.layer] ??= []).push(n);

      const worldCoords = new Map<string, { lx: number; ly: number; lz: number }>();
      const projectedMap = new Map<string, ProjectedNode>();
      const projectedList: ProjectedNode[] = [];

      // 1. Place Layer 0 Core at center
      (byLayer[0] || []).forEach((node, idx) => {
        worldCoords.set(node.id, { lx: idx === 0 ? 0 : (idx - 0.5) * 42, ly: 0, lz: 0 });
      });

      // 2. Place Layer 2 Software Worlds on primary tilted galactic shell (r = 198)
      const swList = [...(byLayer[2] || [])].sort(
        (a, b) => (b.instances || 1) - (a.instances || 1) || a.name.localeCompare(b.name),
      );
      swList.forEach((node, idx) => {
        const pt = fibonacciSpherePoint(idx, swList.length, 198, -timeSec * 0.045 + 1.8);
        worldCoords.set(node.id, { lx: pt.x, ly: pt.y * 0.72, lz: pt.z });
      });

      // 3. Place Layer 1 Process Satellites tightly orbiting their parent Software World!
      const procsByParent = new Map<string, GraphNode[]>();
      for (const proc of byLayer[1] || []) {
        const pidKey = proc.parentId && worldCoords.has(proc.parentId) ? proc.parentId : '__orphan__';
        const bucket = procsByParent.get(pidKey) ?? [];
        bucket.push(proc);
        procsByParent.set(pidKey, bucket);
      }
      procsByParent.forEach((satellites, pidKey) => {
        const parentPos = worldCoords.get(pidKey);
        satellites.forEach((node, idx) => {
          if (parentPos) {
            const satRing = 36 + Math.min(36, Math.sqrt(satellites.length) * 6);
            const ang = (idx / Math.max(1, satellites.length)) * Math.PI * 2 + timeSec * 0.28 + idx * 0.3;
            const tilt = ((idx % 3) - 1) * 14;
            worldCoords.set(node.id, {
              lx: parentPos.lx + Math.cos(ang) * satRing,
              ly: parentPos.ly + tilt + Math.sin(ang * 2) * 8,
              lz: parentPos.lz + Math.sin(ang) * satRing,
            });
          } else {
            const pt = fibonacciSpherePoint(idx, satellites.length, 128, timeSec * 0.08);
            worldCoords.set(node.id, { lx: pt.x, ly: pt.y * 0.75, lz: pt.z });
          }
        });
      });

      // 4. Place Layer 3 Tasks & Unified Activities on outer orbital frontier (r = 325)
      const taskList = byLayer[3] || [];
      taskList.forEach((node, idx) => {
        const pt = fibonacciSpherePoint(idx, taskList.length, 325, timeSec * 0.065 + 2.7);
        worldCoords.set(node.id, { lx: pt.x, ly: pt.y * 0.72, lz: pt.z });
      });

      for (const node of visibleGraph.nodes) {
        const wc = worldCoords.get(node.id) ?? { lx: 0, ly: 0, lz: 0 };
        const rot = rotatePoint3D(wc.lx, wc.ly, wc.lz, cam.yaw, cam.pitch);
        const p = projectPoint3D(rot.x, rot.y, rot.z, cx, cy, baseScale);
        if (!p.visible) continue;

        const instBoost = node.layer === 2 ? Math.min(9, Math.sqrt(node.instances || 1) * 2.1) : 0;
        const cpuBoost = node.layer === 1 ? Math.min(4.5, (node.cpu || 0) * 0.06) : 0;
        const baseR =
          node.layer === 0 ? 25 : node.layer === 2 ? 12.5 + instBoost : node.layer === 1 ? 5.6 + cpuBoost : 10.5;
        const radius = Math.max(4.5, Math.min(54, baseR * p.scale));
        const seenAt = knownNodeIdsRef.current.get(node.id) ?? 0;
        const spawnProgress = seenAt > 0 ? Math.min(1, (nowMs - seenAt) / 1600) : 1;

        const proj: ProjectedNode = {
          node,
          x: p.x,
          y: p.y,
          z: p.z,
          scale: p.scale,
          radius,
          spawnProgress,
        };
        projectedMap.set(node.id, proj);
        projectedList.push(proj);
      }

      // Compute connected highlight set
      const activeSet = new Set<string>();
      const activeEdgeKeys = new Set<string>();
      if (curSelected && projectedMap.has(curSelected)) {
        activeSet.add(curSelected);
        for (const l of visibleGraph.links) {
          if (l.source === curSelected || l.target === curSelected) {
            activeSet.add(l.source);
            activeSet.add(l.target);
            activeEdgeKeys.add(`${l.source}->${l.target}`);
          }
        }
      }

      // Draw curved 3D cosmic filaments / dependency links
      for (let i = 0; i < visibleGraph.links.length; i += 1) {
        const link = visibleGraph.links[i];
        const s = projectedMap.get(link.source);
        const t = projectedMap.get(link.target);
        if (!s || !t) continue;

        const isConnected = !curSelected || activeEdgeKeys.has(`${link.source}->${link.target}`);
        const linkColor = IMPACT_COLOR[link.impact] || accent;
        const depthAlpha = Math.max(0.45, Math.min(1, 1 - (s.z + t.z) / 1600));

        ctx.save();
        if (curSelected) {
          ctx.globalAlpha = isConnected ? 0.96 : 0.08;
        } else {
          ctx.globalAlpha =
            (link.impact === 'critical' ? 0.74 : link.impact === 'warning' ? 0.56 : 0.42) *
            depthAlpha;
        }

        const midX = (s.x + t.x) * 0.5;
        const midY = (s.y + t.y) * 0.5;
        const dx = t.x - s.x;
        const dy = t.y - s.y;
        const dist = Math.max(1, Math.hypot(dx, dy));
        const bend = (i % 2 === 0 ? 1 : -1) * Math.min(40, dist * 0.16);
        const ctrlX = midX - (dy / dist) * bend;
        const ctrlY = midY + (dx / dist) * bend;

        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.quadraticCurveTo(ctrlX, ctrlY, t.x, t.y);
        ctx.strokeStyle = linkColor;

        const simFlash =
          curSimulate && isConnected && (link.impact === 'critical' || link.impact === 'warning');
        if (simFlash) {
          ctx.lineWidth = 3 + Math.sin(timeSec * 8) * 1;
          ctx.shadowColor = linkColor;
          ctx.shadowBlur = 14;
        } else {
          ctx.lineWidth = isConnected && curSelected ? 2.2 : link.impact === 'critical' ? 1.5 : 1.1;
        }
        ctx.stroke();

        // Traveling plasma packet along the link
        if (isConnected) {
          const pt = (timeSec * (link.impact === 'critical' ? 0.58 : 0.36) + i * 0.19) % 1;
          const omt = 1 - pt;
          const px = omt * omt * s.x + 2 * omt * pt * ctrlX + pt * pt * t.x;
          const py = omt * omt * s.y + 2 * omt * pt * ctrlY + pt * pt * t.y;
          ctx.beginPath();
          ctx.arc(px, py, isConnected && curSelected ? 3.2 : 2.1, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
        }
        ctx.restore();
      }

      // Painter's sort: farthest Z first, nearest Z last
      projectedList.sort((a, b) => b.z - a.z);
      projectedRef.current = projectedList;
      const isPeakZoom = cam.zoom >= 1.65;
      const searchQ = curSearch.trim().toLowerCase();

      for (const item of projectedList) {
        const { node, x, y, z, radius, spawnProgress } = item;
        const isSelected = curSelected === node.id;
        const isHovered = curHovered === node.id;
        const isRelated = !curSelected || activeSet.has(node.id);
        const isMatch =
          !searchQ ||
          node.name.toLowerCase().includes(searchQ) ||
          node.group.toLowerCase().includes(searchQ) ||
          String(node.pid ?? '').includes(searchQ);
        const nodeAccent = node.color || LAYER_ACCENT[node.layer];
        const impactCol = IMPACT_COLOR[node.impactIfStopped] || nodeAccent;
        const depthFade = Math.max(0.5, Math.min(1, 1 - z / 900));

        ctx.save();
        let nodeAlpha = curSelected ? (isRelated ? 1 : 0.12) : depthFade;
        if (searchQ && !isMatch && !isSelected) nodeAlpha *= 0.22;
        ctx.globalAlpha = nodeAlpha;

        // Big Bang supernova wave when a new node spawns
        if (spawnProgress < 1) {
          ctx.beginPath();
          ctx.arc(x, y, radius * (1 + spawnProgress * 3.2), 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(56, 189, 248, ${1 - spawnProgress})`;
          ctx.lineWidth = 2.2;
          ctx.stroke();
        }

        if (curSimulate && curSelected && isRelated && node.id !== curSelected && node.impactIfStopped !== 'safe') {
          ctx.beginPath();
          ctx.arc(x, y, radius + 7 + Math.sin(timeSec * 8) * 2.5, 0, Math.PI * 2);
          ctx.strokeStyle = impactCol;
          ctx.lineWidth = 2;
          ctx.stroke();
        }

        if (isSelected || isHovered) {
          ctx.beginPath();
          ctx.arc(x, y, radius + 6, 0, Math.PI * 2);
          ctx.strokeStyle = isSelected ? '#ffffff' : impactCol;
          ctx.lineWidth = isSelected ? 2.4 : 1.5;
          ctx.shadowColor = impactCol;
          ctx.shadowBlur = 16;
          ctx.stroke();
          ctx.shadowBlur = 0;
        }

        if (node.shape === 'sphere') {
          // Big Bang Central Singularity Core with cosmic starburst rays
          for (let ray = 0; ray < 8; ray += 1) {
            const ang = (ray / 8) * Math.PI * 2 + timeSec * 0.35;
            const len = radius * (1.7 + Math.sin(timeSec * 2 + ray) * 0.35);
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
            ctx.strokeStyle = 'rgba(103, 232, 249, 0.36)';
            ctx.lineWidth = 1.4;
            ctx.stroke();
          }

          const cg = ctx.createRadialGradient(x - radius * 0.25, y - radius * 0.25, 2, x, y, radius * 1.15);
          cg.addColorStop(0, '#ffffff');
          cg.addColorStop(0.35, '#67e8f9');
          cg.addColorStop(0.75, '#0284c7');
          cg.addColorStop(1, 'rgba(8, 47, 73, 0.9)');
          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fillStyle = cg;
          ctx.shadowColor = '#22d3ee';
          ctx.shadowBlur = 22;
          ctx.fill();
          ctx.shadowBlur = 0;
        } else if (node.shape === 'hex') {
          // Layer 1 Process Satellite: neon sphere + CPU% gauge arc ring!
          const outer = radius + Math.max(2, radius * 0.4);
          const cpuFrac = Math.max(0.04, Math.min(1, (node.cpu || 0) / 100));
          ctx.beginPath();
          ctx.arc(x, y, outer, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
          ctx.lineWidth = 1.3;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(x, y, outer, -Math.PI / 2, -Math.PI / 2 + cpuFrac * Math.PI * 2);
          ctx.strokeStyle = impactCol;
          ctx.lineWidth = Math.max(1.6, radius * 0.24);
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fillStyle = nodeAccent;
          ctx.globalAlpha *= 0.42;
          ctx.fill();
          ctx.globalAlpha = nodeAlpha;
          ctx.strokeStyle = nodeAccent;
          ctx.lineWidth = 1.2;
          ctx.stroke();
        } else if (node.shape === 'card') {
          // Layer 2 Planetary Software World: neon halo glow + rounded card + REAL app icon + ×N badge!
          const halo = ctx.createRadialGradient(x, y, radius * 0.2, x, y, radius * 1.85);
          halo.addColorStop(0, `${nodeAccent}55`);
          halo.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(x, y, radius * 1.85, 0, Math.PI * 2);
          ctx.fill();

          const size = radius * 1.9;
          drawRoundedRect(ctx, x - size / 2, y - size / 2, size, size, Math.max(5, radius * 0.35));
          ctx.fillStyle = 'rgba(8, 14, 28, 0.96)';
          ctx.shadowBlur = isSelected ? 22 : 12;
          ctx.shadowColor = nodeAccent;
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.strokeStyle = isSelected || isHovered ? '#ffffff' : nodeAccent;
          ctx.lineWidth = isSelected || isHovered ? 2.1 : 1.5;
          ctx.stroke();

          const iconEntry = iconImagesRef.current.get((node.iconSlug || node.name).toLowerCase());
          if (iconEntry && iconEntry.loaded && iconEntry.img.complete && iconEntry.img.naturalWidth > 0) {
            const pad = size * 0.16;
            ctx.save();
            drawRoundedRect(ctx, x - size / 2 + pad, y - size / 2 + pad, size - pad * 2, size - pad * 2, 5);
            ctx.clip();
            ctx.drawImage(iconEntry.img, x - size / 2 + pad, y - size / 2 + pad, size - pad * 2, size - pad * 2);
            ctx.restore();
          } else {
            ctx.beginPath();
            ctx.arc(x, y, radius * 0.42, 0, Math.PI * 2);
            ctx.strokeStyle = nodeAccent;
            ctx.lineWidth = 1.6;
            ctx.stroke();
          }

          // Impact status dot bottom-right
          ctx.beginPath();
          ctx.arc(x + size * 0.39, y + size * 0.39, Math.max(2.6, radius * 0.17), 0, Math.PI * 2);
          ctx.fillStyle = impactCol;
          ctx.fill();
          ctx.lineWidth = 1.2;
          ctx.strokeStyle = '#050914';
          ctx.stroke();

          // ×N instance badge top-left when cluster has multiple processes!
          if ((node.instances || 1) > 1) {
            const badge = `×${node.instances}`;
            ctx.font = '700 9px system-ui, sans-serif';
            const bw = ctx.measureText(badge).width + 8;
            const bx = x - size / 2 - 4;
            const by = y - size / 2 - 7;
            drawRoundedRect(ctx, bx, by, bw, 13, 5);
            ctx.fillStyle = 'rgba(5, 10, 22, 0.94)';
            ctx.fill();
            ctx.strokeStyle = nodeAccent;
            ctx.lineWidth = 0.9;
            ctx.stroke();
            ctx.fillStyle = '#f8fafc';
            ctx.textAlign = 'center';
            ctx.fillText(badge, bx + bw / 2, by + 9.5);
            ctx.textAlign = 'start';
          }
        } else {
          // Outer Task Crystal Comet
          drawPolygon(ctx, x, y, radius, 4, timeSec * 0.4);
          ctx.fillStyle = 'rgba(6, 78, 59, 0.92)';
          ctx.fill();
          ctx.strokeStyle = impactCol;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }

        // Peak zoom telemetry card
        if (isPeakZoom && isRelated && node.layer !== 0) {
          const cw = 166;
          const ch = 74;
          const cxCard = x + radius + 8;
          const cyCard = y - ch * 0.5;
          drawRoundedRect(ctx, cxCard, cyCard, cw, ch, 6);
          ctx.fillStyle = 'rgba(6, 10, 22, 0.94)';
          ctx.fill();
          ctx.strokeStyle = impactCol;
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.fillStyle = '#f8fafc';
          ctx.font = '600 10px ui-monospace, SFMono-Regular, monospace';
          ctx.fillText(node.name.slice(0, 22), cxCard + 7, cyCard + 13);

          ctx.fillStyle = '#94a3b8';
          ctx.font = '10px ui-monospace, SFMono-Regular, monospace';
          const pidStr = node.pid ? `PID ${node.pid} · ` : '';
          ctx.fillText(`${pidStr}CPU ${node.cpu}% · MEM ${node.mem}%`, cxCard + 7, cyCard + 26);

          ctx.fillStyle = '#38bdf8';
          ctx.fillText(`Need: ${(node.needs[0] || 'Runtime').slice(0, 22)}`, cxCard + 7, cyCard + 40);
          ctx.fillStyle = '#34d399';
          ctx.fillText(`Pro: ${(node.pros[0] || 'Active').slice(0, 23)}`, cxCard + 7, cyCard + 53);
          ctx.fillStyle = '#fbbf24';
          ctx.fillText(`Con: ${(node.cons[0] || 'None').slice(0, 23)}`, cxCard + 7, cyCard + 66);
        } else if (
          isSelected ||
          isHovered ||
          (searchQ && isMatch) ||
          node.layer === 0 ||
          (node.layer === 2 && ((node.instances || 1) >= 2 || node.cpu >= 3 || cam.zoom >= 1.3)) ||
          (node.layer === 1 && cam.zoom >= 1.5) ||
          (node.layer === 3 && cam.zoom >= 1.25)
        ) {
          ctx.font = isSelected ? '600 11px system-ui, sans-serif' : '500 9.5px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = isSelected ? '#ffffff' : 'rgba(226, 232, 240, 0.92)';
          ctx.fillText(node.name.slice(0, 18), x, y + radius + 12);
          ctx.textAlign = 'start';
        }

        ctx.restore();
      }

      ctx.restore();
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [visibleGraph]);

  const hitTest = useCallback((clientX: number, clientY: number): GraphNode | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const list = projectedRef.current;
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const p = list[i];
      if (Math.hypot(x - p.x, y - p.y) <= Math.max(16, p.radius + 6)) {
        return p.node;
      }
    }
    return null;
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const useMove = e.button === 2 || e.shiftKey || dragTool === 'move';
    dragRef.current = {
      active: true,
      moved: false,
      mode: useMove ? 'move' : 'rotate',
      lastX: e.clientX,
      lastY: e.clientY,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.lastX;
      const dy = e.clientY - dragRef.current.lastY;
      if (Math.hypot(dx, dy) > 3) dragRef.current.moved = true;
      dragRef.current.lastX = e.clientX;
      dragRef.current.lastY = e.clientY;
      if (dragRef.current.mode === 'move') {
        cameraRef.current.targetPanX = null;
        cameraRef.current.targetPanY = null;
        cameraRef.current.panX += dx;
        cameraRef.current.panY += dy;
      } else {
        // Unrestricted full 360-degree yaw and pitch rotation
        cameraRef.current.targetYaw = null;
        cameraRef.current.targetPitch = null;
        cameraRef.current.yaw += dx * 0.0085;
        cameraRef.current.pitch += dy * 0.0085;
        setActivePreset(null);
      }
      return;
    }
    const hit = hitTest(e.clientX, e.clientY);
    setHoveredId(hit ? hit.id : null);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (!wasMoved) {
      const hit = hitTest(e.clientX, e.clientY);
      setSelectedId((prev) => (hit ? (prev === hit.id ? null : hit.id) : null));
    }
  };

  const enrichedProfile = selectedNode ? fetchedProfiles[selectedNode.id] : undefined;
  const activeLooksLike = enrichedProfile?.looksLike || selectedNode?.looksLike || '';
  const activeNeeds = enrichedProfile?.needs?.length ? enrichedProfile.needs : selectedNode?.needs || [];
  const activePros = enrichedProfile?.pros?.length ? enrichedProfile.pros : selectedNode?.pros || [];
  const activeCons = enrichedProfile?.cons?.length ? enrichedProfile.cons : selectedNode?.cons || [];

  const isPeak = zoom >= 1.65;
  const containerClasses = expanded
    ? 'fixed inset-3 z-50 rounded-2xl border border-cyan-500/40 bg-slate-950/95 shadow-2xl backdrop-blur-xl flex flex-col overflow-hidden'
    : `relative rounded-xl border border-cyan-500/25 bg-slate-950/90 overflow-hidden flex flex-col ${compact ? 'h-[320px]' : 'h-[540px]'
    } ${className}`;

  return (
    <div ref={containerRef} className={containerClasses}>
      {/* Top 3D Universe HUD Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-950/85 px-3 py-2 text-xs text-slate-200">
        <div className="flex items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
          <span className="font-semibold tracking-wide text-cyan-200">
            3D Big Bang System Universe
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/40 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            RUNNING ({visibleGraph.nodes.length} nodes · {visibleGraph.links.length} links)
          </span>
          {isPeak && (
            <span className="rounded-full bg-cyan-500/20 px-2 py-0.5 font-mono text-[10px] text-cyan-300 border border-cyan-400/30">
              Peak Detail ({zoom.toFixed(2)}x)
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Search filter across 96+ nodes */}
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2 h-3 w-3 text-slate-500" />
            <input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Find PID/app..."
              className="w-28 rounded-lg border border-slate-800 bg-slate-900/90 pl-6 pr-2 py-0.5 text-[10px] text-slate-200 placeholder:text-slate-500 focus:border-cyan-500/50 focus:outline-none"
            />
          </div>

          {/* Camera View Presets (Universe / Top / Side / Front / Iso) */}
          <div className="flex items-center rounded-lg bg-slate-900/90 p-0.5 border border-slate-800">
            {(Object.keys(CAMERA_PRESETS) as CameraPresetId[]).map((pid) => (
              <button
                key={pid}
                type="button"
                onClick={() => selectPreset(pid)}
                className={`rounded-md px-1.5 py-0.5 text-[10px] transition ${activePreset === pid
                    ? 'bg-sky-500/25 text-sky-200 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                  }`}
              >
                {CAMERA_PRESETS[pid].label}
              </button>
            ))}
          </div>

          {/* Layer filter */}
          <div className="flex items-center rounded-lg bg-slate-900/90 p-0.5 border border-slate-800">
            {(
              [
                ['all', 'All'],
                [1, 'Proc'],
                [2, 'Apps'],
                [3, 'Tasks'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={String(val)}
                type="button"
                onClick={() => setLayerFilter(val)}
                className={`rounded-md px-1.5 py-0.5 text-[10px] transition ${layerFilter === val
                    ? 'bg-cyan-500/25 text-cyan-200 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                  }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Rotate vs Move mode + Auto-Spin + Zoom */}
          <div className="flex items-center gap-1 rounded-lg bg-slate-900/90 px-1.5 py-0.5 border border-slate-800">
            <button
              type="button"
              title="Rotate 360° camera mode"
              onClick={() => setDragTool('rotate')}
              className={`rounded p-0.5 ${dragTool === 'rotate' ? 'bg-cyan-500/25 text-cyan-200' : 'text-slate-400 hover:text-white'}`}
            >
              <Orbit className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Free Move / Pan camera mode (or Shift+Drag / Right-Click drag)"
              onClick={() => setDragTool('move')}
              className={`rounded p-0.5 ${dragTool === 'move' ? 'bg-cyan-500/25 text-cyan-200' : 'text-slate-400 hover:text-white'}`}
            >
              <Move className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={autoSpin ? 'Pause universe drift' : 'Resume universe drift'}
              onClick={() => setAutoSpin((v) => !v)}
              className={`rounded p-0.5 ${autoSpin ? 'text-cyan-300' : 'text-slate-500 hover:text-white'}`}
            >
              <Compass className="h-3.5 w-3.5" />
            </button>
            <span className="h-3 w-px bg-slate-700" />
            <button type="button" title="Zoom out" onClick={() => adjustZoom(0.84)} className="p-0.5 text-slate-300 hover:text-cyan-300">
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="w-9 text-center font-mono text-[10px] text-slate-300">{zoom.toFixed(2)}x</span>
            <button type="button" title="Zoom in" onClick={() => adjustZoom(1.2)} className="p-0.5 text-slate-300 hover:text-cyan-300">
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button type="button" title="Reset view" onClick={resetCamera} className="p-0.5 text-slate-300 hover:text-cyan-300">
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={expanded ? 'Exit fullscreen' : 'Fullscreen 3D Universe'}
              onClick={() => setExpanded((v) => !v)}
              className="p-0.5 text-slate-300 hover:text-cyan-300"
            >
              {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Main 3D Universe Canvas + Inspector */}
      <div className="relative flex-1 min-h-0 flex">
        <div className="relative flex-1 min-w-0">
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onContextMenu={(e) => e.preventDefault()}
            onPointerCancel={() => {
              dragRef.current.active = false;
            }}
            className={`h-full w-full touch-none ${hoveredId
                ? 'cursor-pointer'
                : dragTool === 'move'
                  ? 'cursor-move'
                  : 'cursor-grab active:cursor-grabbing'
              }`}
          />

          <div className="pointer-events-none absolute bottom-2 left-2 flex flex-wrap items-center gap-2.5 rounded-lg border border-slate-800/80 bg-slate-950/80 px-2.5 py-1 text-[10px] text-slate-300 backdrop-blur">
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-full bg-rose-500" />
              Critical
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-full bg-amber-400" />
              Warning
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" />
              Safe
            </span>
            <span className="hidden sm:inline text-slate-400">
              Drag: 360° rotate · Right-drag/Shift: Move · Scroll: Zoom ({isPeak ? 'Peak mode' : '1.65x+ for details'}) · Click node
            </span>
          </div>
        </div>

        {selectedNode && (
          <div className="w-72 sm:w-80 border-l border-slate-800/90 bg-slate-950/95 p-3 overflow-y-auto text-xs text-slate-200 flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-10 w-10 shrink-0 rounded-lg border border-slate-700 bg-slate-900 p-1.5 flex items-center justify-center overflow-hidden">
                  <img
                    src={`/v1/ops/app-icon?name=${encodeURIComponent(selectedNode.iconSlug || selectedNode.name)}`}
                    alt={selectedNode.name}
                    className="h-full w-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <div className="truncate font-semibold text-sm text-white">{selectedNode.name}</div>
                  <div className="text-[11px] text-cyan-300 flex items-center gap-1.5">
                    <Layers className="h-3 w-3" />
                    <span>L{selectedNode.layer}: {LAYER_LABELS[selectedNode.layer]}</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5 text-center font-mono text-[10px]">
              <div className="rounded-md bg-slate-900/90 p-1.5 border border-slate-800">
                <div className="text-slate-400">PID</div>
                <div className="text-slate-100">{selectedNode.pid ?? 'Core'}</div>
              </div>
              <div className="rounded-md bg-slate-900/90 p-1.5 border border-slate-800">
                <div className="text-slate-400">CPU</div>
                <div className="text-cyan-300">{selectedNode.cpu}%</div>
              </div>
              <div className="rounded-md bg-slate-900/90 p-1.5 border border-slate-800">
                <div className="text-slate-400">MEM</div>
                <div className="text-emerald-300">{selectedNode.mem}%</div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSimulateStop((v) => !v)}
              className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 font-medium transition border ${simulateStop
                  ? 'bg-rose-500/25 border-rose-400 text-rose-200'
                  : 'bg-slate-900 border-slate-700 text-slate-200 hover:border-amber-400/60'
                }`}
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              {simulateStop ? 'Stop Simulation Active' : 'Simulate Stop / Corrupt Impact'}
            </button>

            <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-2.5">
              <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-cyan-200">
                <span className="flex items-center gap-1">
                  <Cpu className="h-3.5 w-3.5" /> How it looks &amp; works
                </span>
                {profileLoading && <span className="text-[10px] text-slate-400">Looking up...</span>}
              </div>
              <p className="text-[11px] leading-relaxed text-slate-300">{activeLooksLike}</p>
            </div>

            <div className="space-y-2">
              <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-2">
                <div className="mb-1 text-[11px] font-semibold text-sky-300">Needs</div>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-300">
                  {activeNeeds.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-2">
                <div className="mb-1 text-[11px] font-semibold text-emerald-300">Pros</div>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-300">
                  {activePros.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-2">
                <div className="mb-1 text-[11px] font-semibold text-amber-300">Cons</div>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-300">
                  {activeCons.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-2">
              <div className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold text-slate-200">
                <Activity className="h-3.5 w-3.5 text-cyan-400" />
                Connected Links ({selectedConnections.links.length})
              </div>
              <div className="space-y-1.5">
                {selectedConnections.links.length === 0 && (
                  <div className="text-[11px] text-slate-400">No direct links in current filter.</div>
                )}
                {selectedConnections.links.map((l, idx) => {
                  const otherId = l.source === selectedNode.id ? l.target : l.source;
                  const other = nodeMap.get(otherId);
                  const badgeCol =
                    l.impact === 'critical'
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                      : l.impact === 'warning'
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                        : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200';
                  return (
                    <button
                      key={`${l.source}-${l.target}-${idx}`}
                      type="button"
                      onClick={() => other && setSelectedId(other.id)}
                      className={`w-full text-left rounded-md border p-1.5 text-[11px] transition hover:brightness-110 ${badgeCol}`}
                    >
                      <div className="flex items-center justify-between font-medium">
                        <span className="flex items-center gap-1 truncate">
                          {l.impact === 'critical' ? <AlertTriangle className="h-3 w-3 shrink-0" /> : <Zap className="h-3 w-3 shrink-0" />}
                          {other?.name || otherId}
                        </span>
                        <span className="uppercase text-[9px] font-mono">{l.impact}</span>
                      </div>
                      <div className="mt-0.5 text-[10px] opacity-85">{l.reason}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
