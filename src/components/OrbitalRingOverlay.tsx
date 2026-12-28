import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Compass,
  Cpu,
  Maximize2,
  Minimize2,
  Minus,
  Move,
  Orbit,
  Plus,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import type { GraphLink, GraphNode, ImpactLevel, ScannerMode, SystemGraphResponse } from './TaskScanner3D';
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

export interface OrbitalRingOverlayProps {
  accent?: string;
  phase?: 'idle' | 'listening' | 'thinking' | 'speaking';
  mode?: ScannerMode;
  activeTask?: string;
  activeTools?: string[];
  coreRef?: React.RefObject<HTMLElement | null>;
  onCoreClick?: () => void;
  onOpenOps?: () => void;
  hidden?: boolean;
}

interface SoftwareProfile {
  name: string;
  looksLike: string;
  needs: string[];
  pros: string[];
  cons: string[];
  source?: string;
}

interface ProjectedOrbNode {
  node: GraphNode;
  x: number;
  y: number;
  z: number;
  scale: number;
  radius: number;
  spawnProgress: number;
}

const IMPACT_COLOR: Record<ImpactLevel, string> = {
  critical: '#ff4d5e',
  warning: '#fbbf24',
  safe: '#3dffa8',
};

const LAYER_NAMES: Record<0 | 1 | 2 | 3, string> = {
  0: 'Big Bang Core',
  1: 'System Process',
  2: 'Running Software',
  3: 'Live Task',
};

const EMPTY_GRAPH: SystemGraphResponse = {
  ts: 0,
  layers: [
    { layer: 0, name: 'Big Bang Core' },
    { layer: 1, name: 'System Processes' },
    { layer: 2, name: 'Running Software' },
    { layer: 3, name: 'Tasks & Activities' },
  ],
  nodes: [],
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

export function OrbitalRingOverlay({
  accent = '#ff3b47',
  phase = 'idle',
  mode = 'idle',
  activeTask,
  activeTools = [],
  coreRef,
  onCoreClick,
  onOpenOps,
  hidden = false,
}: OrbitalRingOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [graph, setGraph] = useState<SystemGraphResponse>(EMPTY_GRAPH);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [layerFilter, setLayerFilter] = useState<'all' | 1 | 2 | 3>('all');
  const [zoom, setZoom] = useState<number>(1.0);
  const [expanded, setExpanded] = useState<boolean>(false);
  const [simulateStop, setSimulateStop] = useState<boolean>(false);
  const [autoSpin, setAutoSpin] = useState<boolean>(true);
  const [dragTool, setDragTool] = useState<'rotate' | 'move'>('rotate');
  const [activePreset, setActivePreset] = useState<CameraPresetId | null>('universe');
  const [profiles, setProfiles] = useState<Record<string, SoftwareProfile>>({});
  const [profileLoading, setProfileLoading] = useState<boolean>(false);
  const [hudTop, setHudTop] = useState<number | null>(null);

  const cameraRef = useRef<Camera3D>(createCamera3D(1.0));
  const starsRef = useRef(generateStarfield(360, accent));
  const coreRefRef = useRef(coreRef);
  coreRefRef.current = coreRef;
  const originRef = useRef<{ x: number; y: number; r: number }>({ x: 0, y: 0, r: 170 });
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
  const projectedRef = useRef<ProjectedOrbNode[]>([]);
  const knownIdsRef = useRef<Map<string, number>>(new Map());
  const iconImagesRef = useRef<Map<string, { img: HTMLImageElement; loaded: boolean }>>(new Map());
  const stateRef = useRef({
    accent,
    phase,
    selectedId: null as string | null,
    hoveredId: null as string | null,
    simulateStop: false,
    autoSpin: true,
    expanded: false,
  });

  useEffect(() => {
    cameraRef.current.zoom = zoom;
  }, [zoom]);

  useEffect(() => {
    starsRef.current = generateStarfield(360, accent);
  }, [accent]);

  useEffect(() => {
    if (hidden || expanded) return;
    const syncHudPos = () => {
      const el = coreRefRef.current?.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.height > 0) setHudTop(Math.round(r.bottom + 8));
    };
    syncHudPos();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncHudPos) : null;
    if (ro && coreRefRef.current?.current) ro.observe(coreRefRef.current.current);
    window.addEventListener('resize', syncHudPos);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncHudPos);
    };
  }, [hidden, expanded]);

  useEffect(() => {
    stateRef.current = { accent, phase, selectedId, hoveredId, simulateStop, autoSpin, expanded };
  }, [accent, phase, selectedId, hoveredId, simulateStop, autoSpin, expanded]);

  // Poll backend every 3s for live OS processes, icons, and tasks
  useEffect(() => {
    if (hidden) return;
    let alive = true;
    const poll = async () => {
      try {
        const res = await fetch('/v1/ops/system-graph', { headers: apiHeaders() });
        if (!res.ok) return;
        const data: SystemGraphResponse = await res.json();
        if (!alive || !Array.isArray(data.nodes)) return;
        const now = performance.now();
        for (const n of data.nodes) {
          if (!knownIdsRef.current.has(n.id)) knownIdsRef.current.set(n.id, now);
        }
        setGraph(data);
      } catch {
        // Keep last valid state
      }
    };
    void poll();
    const id = window.setInterval(poll, 3000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [hidden]);

  // Auto-create live task/tool nodes inside the 3D universe around the orb
  const effectiveGraph = useMemo<SystemGraphResponse>(() => {
    const nodes = [...graph.nodes];
    const links = [...graph.links];
    const coreId = nodes.find((n) => n.layer === 0)?.id || 'core:dhiyami';

    const dynamicNames = new Set<string>();
    if (activeTask && activeTask.trim()) dynamicNames.add(activeTask.trim());
    for (const tool of activeTools) {
      if (tool && tool.trim()) dynamicNames.add(tool.trim());
    }

    dynamicNames.forEach((raw) => {
      const exists = nodes.some((n) => n.name.toLowerCase() === raw.toLowerCase());
      if (exists) return;
      const tid = `task:orb:${raw.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28)}`;
      if (!knownIdsRef.current.has(tid)) knownIdsRef.current.set(tid, performance.now());
      nodes.push({
        id: tid,
        name: raw.slice(0, 28),
        layer: 3,
        shape: 'diamond',
        group: 'live-tool',
        iconSlug: 'zap',
        pid: null,
        cpu: 0.7,
        mem: 0.4,
        status: 'running',
        impactIfStopped: mode === 'alert' || phase === 'thinking' || phase === 'speaking' ? 'critical' : 'warning',
        looksLike: 'Live task / tool crystal orbiting in the 3D Big Bang Neural Universe',
        needs: ['Dhiyami Neural Core', 'Tool Sandbox'],
        pros: ['Real-time execution feedback', 'Linked failure trace'],
        cons: ['Tied to active core stream'],
      });
      links.push({
        source: coreId,
        target: tid,
        impact: 'warning',
        reason: 'Live HUD orbital execution link',
      });
    });

    return { ...graph, nodes, links };
  }, [graph, activeTask, activeTools, phase, mode]);

  // Preload original software icons from /v1/ops/app-icon
  useEffect(() => {
    for (const n of effectiveGraph.nodes) {
      const slug = (n.iconSlug || n.name).toLowerCase().trim();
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

  const visibleGraph = useMemo(() => {
    const allowed = new Set<string>();
    const filteredNodes = effectiveGraph.nodes.filter((n) => {
      const st = (n.status || 'running').toLowerCase();
      if (st === 'stopped' || st === 'dead' || st === 'offline' || st === 'exited') return false;
      if (layerFilter === 'all' || n.layer === 0 || n.layer === layerFilter) {
        allowed.add(n.id);
        return true;
      }
      return false;
    });
    const filteredLinks = effectiveGraph.links.filter(
      (l) => allowed.has(l.source) && allowed.has(l.target),
    );
    return { ...effectiveGraph, nodes: filteredNodes, links: filteredLinks };
  }, [effectiveGraph, layerFilter]);

  const nodeMap = useMemo(() => {
    const m = new Map<string, GraphNode>();
    for (const n of effectiveGraph.nodes) m.set(n.id, n);
    return m;
  }, [effectiveGraph.nodes]);

  const selectedNode = selectedId ? nodeMap.get(selectedId) ?? null : null;

  useEffect(() => {
    setSimulateStop(false);
  }, [selectedId]);

  useEffect(() => {
    if (!selectedNode) return;
    if (profiles[selectedNode.id]) return;
    let alive = true;
    setProfileLoading(true);
    fetch(`/v1/ops/software-profile?name=${encodeURIComponent(selectedNode.name)}`, {
      headers: apiHeaders(),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((prof: SoftwareProfile | null) => {
        if (alive && prof) setProfiles((prev) => ({ ...prev, [selectedNode.id]: prof }));
      })
      .catch(() => { })
      .finally(() => {
        if (alive) setProfileLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [selectedNode, profiles]);

  const selectedConnections = useMemo(() => {
    if (!selectedNode) return { links: [] as GraphLink[], neighborIds: new Set<string>() };
    const connected = effectiveGraph.links.filter(
      (l) => l.source === selectedNode.id || l.target === selectedNode.id,
    );
    const neighborIds = new Set<string>([selectedNode.id]);
    for (const l of connected) {
      neighborIds.add(l.source);
      neighborIds.add(l.target);
    }
    return { links: connected, neighborIds };
  }, [selectedNode, effectiveGraph.links]);

  // Escape & Arrow-key camera pan support
  useEffect(() => {
    if (hidden) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedId) setSelectedId(null);
        else if (expanded) setExpanded(false);
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const step = 24;
      if (e.key === 'ArrowLeft') cameraRef.current.panX += step;
      if (e.key === 'ArrowRight') cameraRef.current.panX -= step;
      if (e.key === 'ArrowUp') cameraRef.current.panY += step;
      if (e.key === 'ArrowDown') cameraRef.current.panY -= step;
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hidden, selectedId, expanded]);

  // Mouse wheel zoom across the 3D universe
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || hidden) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.11 : 0.9;
      setZoom((prev) => {
        const next = Math.min(3.6, Math.max(0.45, Number((prev * factor).toFixed(2))));
        cameraRef.current.zoom = next;
        cameraRef.current.targetZoom = null;
        return next;
      });
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [hidden, expanded]);

  // Point-targeted hand-gesture zoom for the 3D Neural Sphere (without zooming the whole browser tab)
  useEffect(() => {
    if (hidden) return;
    const applyGestureZoom = (act?: string) => {
      if (!act) return;
      setZoom((prev) => {
        const next =
          act === 'zoom_in' || act === 'pinch_out'
            ? Math.min(3.6, Number((prev + 0.26).toFixed(2)))
            : act === 'zoom_out' || act === 'pinch_in'
              ? Math.max(0.45, Number((prev - 0.26).toFixed(2)))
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
  }, [hidden]);

  // 60fps True 3D Big Bang & Universe Orbital Render Loop
  useEffect(() => {
    if (hidden) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;

    const render = (nowMs: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(260, rect.width);
      const h = Math.max(260, rect.height);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      const cam = cameraRef.current;
      stepCamera3D(cam);

      const {
        accent: curAccent,
        phase: curPhase,
        selectedId: curSelected,
        hoveredId: curHovered,
        simulateStop: curSimulate,
        autoSpin: curAutoSpin,
        expanded: curExpanded,
      } = stateRef.current;

      if (curAutoSpin && !dragRef.current.active && !curSelected && cam.targetYaw === null) {
        const speed = curPhase === 'thinking' ? 0.0028 : curPhase === 'listening' ? 0.0018 : 0.001;
        cam.yaw += speed;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      const timeSec = nowMs * 0.001;
      let originX = w * 0.5;
      let originY = h * 0.5;
      let coreRimR = Math.min(w, h) * 0.21;
      if (!curExpanded && coreRefRef.current?.current) {
        const cr = coreRefRef.current.current.getBoundingClientRect();
        if (cr.width > 0 && cr.height > 0) {
          originX = cr.left + cr.width * 0.5 - rect.left;
          originY = cr.top + cr.height * 0.5 - rect.top;
          coreRimR = cr.width * 0.48;
        }
      }
      originRef.current = { x: originX, y: originY, r: coreRimR };
      const cx = originX + cam.panX;
      const cy = originY + cam.panY;
      const baseScale = (Math.min(w, h) / 720) * cam.zoom;
      const dimBg = curSelected ? 0.35 : 1;

      // Render 3D starfield + spherical wireframe meridian/equator shells across entire canvas
      drawUniverseBackdrop(ctx, starsRef.current, cam, w, h, timeSec, curAccent, dimBg, curExpanded, originX, originY);

      if (curExpanded) {
        const coreR = Math.min(w, h) * 0.085;
        const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, coreR * 1.6);
        cg.addColorStop(0, '#ffffff');
        cg.addColorStop(0.35, curAccent);
        cg.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, coreR * 1.5, 0, Math.PI * 2);
        ctx.fillStyle = cg;
        ctx.fill();
        ctx.restore();
      }

      // Hierarchical 3D galaxy layout strictly outside the red Neural Orb center
      const byLayer: Record<number, GraphNode[]> = { 0: [], 1: [], 2: [], 3: [] };
      for (const n of visibleGraph.nodes) (byLayer[n.layer] ??= []).push(n);

      const worldCoords = new Map<string, { lx: number; ly: number; lz: number }>();
      const projectedMap = new Map<string, ProjectedOrbNode>();
      const projectedList: ProjectedOrbNode[] = [];

      for (const coreNode of byLayer[0] || []) {
        worldCoords.set(coreNode.id, { lx: 0, ly: 0, lz: 0 });
        const p = projectPoint3D(0, 0, 0, cx, cy, baseScale);
        projectedMap.set(coreNode.id, {
          node: coreNode,
          x: p.x,
          y: p.y,
          z: 0,
          scale: p.scale,
          radius: 14,
          spawnProgress: 1,
        });
      }

      // Software Planets (Layer 2) orbit at r = 268 outside the Neural Core
      const swList = [...(byLayer[2] || [])].sort(
        (a, b) => (b.instances || 1) - (a.instances || 1) || a.name.localeCompare(b.name),
      );
      swList.forEach((node, idx) => {
        const pt = fibonacciSpherePoint(idx, swList.length, 268, -timeSec * 0.045 + 1.6);
        worldCoords.set(node.id, { lx: pt.x, ly: pt.y * 0.72, lz: pt.z });
      });

      // Process Satellites (Layer 1) orbit tightly around their parent Software World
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
            const satRing = 34 + Math.min(34, Math.sqrt(satellites.length) * 5.5);
            const ang = (idx / Math.max(1, satellites.length)) * Math.PI * 2 + timeSec * 0.28 + idx * 0.3;
            const tilt = ((idx % 3) - 1) * 12;
            worldCoords.set(node.id, {
              lx: parentPos.lx + Math.cos(ang) * satRing,
              ly: parentPos.ly + tilt + Math.sin(ang * 2) * 7,
              lz: parentPos.lz + Math.sin(ang) * satRing,
            });
          } else {
            const pt = fibonacciSpherePoint(idx, satellites.length, 210, timeSec * 0.08);
            worldCoords.set(node.id, { lx: pt.x, ly: pt.y * 0.72, lz: pt.z });
          }
        });
      });

      // Live Tasks & Unified Activities (Layer 3) orbit at r = 368
      (byLayer[3] || []).forEach((node, idx) => {
        const pt = fibonacciSpherePoint(idx, Math.max(1, (byLayer[3] || []).length), 368, timeSec * 0.065 + 2.4);
        worldCoords.set(node.id, { lx: pt.x, ly: pt.y * 0.72, lz: pt.z });
      });

      for (const node of visibleGraph.nodes) {
        if (node.layer === 0) continue;
        const wc = worldCoords.get(node.id) ?? { lx: 0, ly: 0, lz: 0 };
        const rot = rotatePoint3D(wc.lx, wc.ly, wc.lz, cam.yaw, cam.pitch);
        const p = projectPoint3D(rot.x, rot.y, rot.z, cx, cy, baseScale);
        if (!p.visible) continue;

        const instBoost = node.layer === 2 ? Math.min(8, Math.sqrt(node.instances || 1) * 1.9) : 0;
        const cpuBoost = node.layer === 1 ? Math.min(4, (node.cpu || 0) * 0.05) : 0;
        const baseSize = node.layer === 2 ? 12 + instBoost : node.layer === 1 ? 5.2 + cpuBoost : 9.5;
        const radius = Math.max(4.5, Math.min(46, baseSize * p.scale));
        const seenAt = knownIdsRef.current.get(node.id) ?? 0;
        const spawnProgress = seenAt > 0 ? Math.min(1, (nowMs - seenAt) / 1600) : 1;

        const proj: ProjectedOrbNode = {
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

      // Draw curved 3D cosmic links between core & spherical shells
      for (let i = 0; i < visibleGraph.links.length; i += 1) {
        const l = visibleGraph.links[i];
        const s = projectedMap.get(l.source);
        const t = projectedMap.get(l.target);
        if (!s || !t) continue;

        const isConnected = !curSelected || activeEdgeKeys.has(`${l.source}->${l.target}`);
        const col = IMPACT_COLOR[l.impact] || curAccent;
        const depthAlpha = Math.max(0.35, Math.min(1, 1 - (s.z + t.z) / 1500));

        let sx = s.x;
        let sy = s.y;
        if (!curExpanded && s.node.layer === 0) {
          const ang = Math.atan2(t.y - cy, t.x - cx);
          const rimR = originRef.current.r * Math.min(1.25, cam.zoom);
          sx = cx + Math.cos(ang) * rimR;
          sy = cy + Math.sin(ang) * rimR;
        }

        ctx.save();
        if (curSelected) {
          ctx.globalAlpha = isConnected ? 0.96 : 0.08;
        } else {
          ctx.globalAlpha =
            (l.impact === 'critical' ? 0.72 : l.impact === 'warning' ? 0.54 : 0.4) * depthAlpha;
        }

        const midX = (sx + t.x) * 0.5;
        const midY = (sy + t.y) * 0.5;
        const dx = t.x - sx;
        const dy = t.y - sy;
        const dist = Math.max(1, Math.hypot(dx, dy));
        const bend = (i % 2 === 0 ? 1 : -1) * Math.min(36, dist * 0.2);
        const ctrlX = midX - (dy / dist) * bend;
        const ctrlY = midY + (dx / dist) * bend;

        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(ctrlX, ctrlY, t.x, t.y);
        ctx.strokeStyle = col;

        const simPulse =
          curSimulate && isConnected && (l.impact === 'critical' || l.impact === 'warning');
        if (simPulse) {
          ctx.lineWidth = 2.8 + Math.sin(timeSec * 8) * 0.9;
          ctx.shadowColor = col;
          ctx.shadowBlur = 14;
        } else {
          ctx.lineWidth = isConnected && curSelected ? 2.1 : 1.25;
        }
        ctx.stroke();

        if (isConnected) {
          const pt = (timeSec * (l.impact === 'critical' ? 0.58 : 0.34) + i * 0.17) % 1;
          const omt = 1 - pt;
          const px = omt * omt * sx + 2 * omt * pt * ctrlX + pt * pt * t.x;
          const py = omt * omt * sy + 2 * omt * pt * ctrlY + pt * pt * t.y;
          ctx.beginPath();
          ctx.arc(px, py, isConnected && curSelected ? 3.1 : 2, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
        }
        ctx.restore();
      }

      // Draw 3D nodes sorted far -> near so foreground planets orbit OVER the red Neural Core!
      projectedList.sort((a, b) => b.z - a.z);
      projectedRef.current = projectedList;
      const isPeakZoom = cam.zoom >= 1.65;

      for (const item of projectedList) {
        const { node, x, y, z, radius, spawnProgress } = item;
        const isSelected = curSelected === node.id;
        const isHovered = curHovered === node.id;
        const isRelated = !curSelected || activeSet.has(node.id);
        const impactCol = IMPACT_COLOR[node.impactIfStopped] || curAccent;

        // Atmospheric occlusion: nodes deep behind center orb fade slightly; foreground nodes pop crisp!
        const behindCore = !curExpanded && z > 25 && Math.hypot(x - cx, y - cy) < Math.min(w, h) * 0.24;
        const depthFade = behindCore ? 0.42 : Math.max(0.52, Math.min(1, 1 - z / 900));

        ctx.save();
        ctx.globalAlpha = curSelected ? (isRelated ? 1 : 0.13) : depthFade;

        if (spawnProgress < 1) {
          ctx.beginPath();
          ctx.arc(x, y, radius * (1 + spawnProgress * 2.8), 0, Math.PI * 2);
          ctx.strokeStyle = curAccent;
          ctx.globalAlpha = Math.max(0.05, 1 - spawnProgress);
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.globalAlpha = curSelected ? (isRelated ? 1 : 0.13) : depthFade;
        }

        if (isSelected || isHovered || (curSimulate && curSelected && isRelated && node.id !== curSelected && node.impactIfStopped !== 'safe')) {
          ctx.beginPath();
          ctx.arc(x, y, radius + 5, 0, Math.PI * 2);
          ctx.strokeStyle = isSelected ? '#ffffff' : impactCol;
          ctx.lineWidth = isSelected ? 2.2 : 1.5;
          ctx.shadowColor = impactCol;
          ctx.shadowBlur = 14;
          ctx.stroke();
          ctx.shadowBlur = 0;
        }

        if (node.layer === 1) {
          const nodeAccent = node.color || curAccent;
          const outer = radius + Math.max(1.8, radius * 0.4);
          const cpuFrac = Math.max(0.04, Math.min(1, (node.cpu || 0) / 100));
          ctx.beginPath();
          ctx.arc(x, y, outer, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
          ctx.lineWidth = 1.2;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(x, y, outer, -Math.PI / 2, -Math.PI / 2 + cpuFrac * Math.PI * 2);
          ctx.strokeStyle = impactCol;
          ctx.lineWidth = Math.max(1.4, radius * 0.24);
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fillStyle = nodeAccent;
          ctx.globalAlpha *= 0.45;
          ctx.fill();
          ctx.globalAlpha = curSelected ? (isRelated ? 1 : 0.13) : depthFade;
          ctx.strokeStyle = nodeAccent;
          ctx.lineWidth = 1.1;
          ctx.stroke();
        } else if (node.layer === 2) {
          const nodeAccent = node.color || curAccent;
          const halo = ctx.createRadialGradient(x, y, radius * 0.2, x, y, radius * 1.85);
          halo.addColorStop(0, `${nodeAccent}55`);
          halo.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(x, y, radius * 1.85, 0, Math.PI * 2);
          ctx.fill();

          const s = radius * 1.9;
          drawRoundedRect(ctx, x - s / 2, y - s / 2, s, s, Math.max(5, radius * 0.35));
          ctx.fillStyle = 'rgba(8, 10, 20, 0.96)';
          ctx.shadowBlur = isSelected ? 20 : 12;
          ctx.shadowColor = nodeAccent;
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.strokeStyle = isSelected || isHovered ? '#ffffff' : nodeAccent;
          ctx.lineWidth = isSelected || isHovered ? 2 : 1.5;
          ctx.stroke();

          const iconEntry = iconImagesRef.current.get((node.iconSlug || node.name).toLowerCase());
          if (iconEntry && iconEntry.loaded && iconEntry.img.complete && iconEntry.img.naturalWidth > 0) {
            const pad = s * 0.16;
            ctx.save();
            drawRoundedRect(ctx, x - s / 2 + pad, y - s / 2 + pad, s - pad * 2, s - pad * 2, 4);
            ctx.clip();
            ctx.drawImage(iconEntry.img, x - s / 2 + pad, y - s / 2 + pad, s - pad * 2, s - pad * 2);
            ctx.restore();
          } else {
            ctx.beginPath();
            ctx.arc(x, y, radius * 0.42, 0, Math.PI * 2);
            ctx.strokeStyle = nodeAccent;
            ctx.lineWidth = 1.6;
            ctx.stroke();
          }

          ctx.beginPath();
          ctx.arc(x + s * 0.39, y + s * 0.39, Math.max(2.4, radius * 0.16), 0, Math.PI * 2);
          ctx.fillStyle = impactCol;
          ctx.fill();

          if ((node.instances || 1) > 1) {
            const badge = `×${node.instances}`;
            ctx.font = '700 8.5px system-ui, sans-serif';
            const bw = ctx.measureText(badge).width + 7;
            const bx = x - s / 2 - 4;
            const by = y - s / 2 - 7;
            drawRoundedRect(ctx, bx, by, bw, 12, 5);
            ctx.fillStyle = 'rgba(5, 10, 22, 0.94)';
            ctx.fill();
            ctx.strokeStyle = nodeAccent;
            ctx.lineWidth = 0.85;
            ctx.stroke();
            ctx.fillStyle = '#f8fafc';
            ctx.textAlign = 'center';
            ctx.fillText(badge, bx + bw / 2, by + 9);
            ctx.textAlign = 'start';
          }
        } else {
          drawPolygon(ctx, x, y, radius, 4, timeSec * 0.35);
          ctx.fillStyle = 'rgba(8, 18, 22, 0.92)';
          ctx.fill();
          ctx.strokeStyle = impactCol;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }

        if (isPeakZoom && isRelated) {
          const cw = 158;
          const ch = 68;
          const rightSide = x >= cx;
          const cardX = rightSide ? x + radius + 7 : x - radius - 7 - cw;
          const cardY = Math.max(8, Math.min(h - ch - 8, y - ch * 0.5));
          drawRoundedRect(ctx, cardX, cardY, cw, ch, 6);
          ctx.fillStyle = 'rgba(8, 8, 16, 0.93)';
          ctx.fill();
          ctx.strokeStyle = impactCol;
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.fillStyle = '#ffffff';
          ctx.font = '600 10px ui-monospace, SFMono-Regular, monospace';
          ctx.fillText(node.name.slice(0, 20), cardX + 7, cardY + 13);

          ctx.fillStyle = '#94a3b8';
          ctx.font = '9.5px ui-monospace, SFMono-Regular, monospace';
          const pidTxt = node.pid ? `PID ${node.pid} · ` : '';
          ctx.fillText(`${pidTxt}CPU ${node.cpu}% · MEM ${node.mem}%`, cardX + 7, cardY + 25);

          ctx.fillStyle = '#38bdf8';
          ctx.fillText(`Need: ${(node.needs[0] || 'Core IPC').slice(0, 21)}`, cardX + 7, cardY + 38);
          ctx.fillStyle = '#34d399';
          ctx.fillText(`Pro: ${(node.pros[0] || 'Live').slice(0, 22)}`, cardX + 7, cardY + 50);
          ctx.fillStyle = '#fbbf24';
          ctx.fillText(`Con: ${(node.cons[0] || 'None').slice(0, 22)}`, cardX + 7, cardY + 62);
        } else if (
          isSelected ||
          isHovered ||
          (node.layer === 2 && ((node.instances || 1) >= 2 || node.cpu >= 3 || cam.zoom >= 1.25)) ||
          (node.layer === 1 && cam.zoom >= 1.55) ||
          (node.layer === 3 && cam.zoom >= 1.2)
        ) {
          ctx.font = isSelected ? '600 10.5px system-ui, sans-serif' : '500 9.5px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = isSelected ? '#ffffff' : 'rgba(241, 245, 249, 0.9)';
          ctx.fillText(node.name.slice(0, 15), x, y + radius + 11);
          ctx.textAlign = 'start';
        }

        ctx.restore();
      }

      ctx.restore();
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [visibleGraph, hidden]);

  const hitTestNode = useCallback((clientX: number, clientY: number): GraphNode | null => {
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

  const isInsideCenterCore = useCallback(
    (clientX: number, clientY: number): boolean => {
      const canvas = canvasRef.current;
      if (!canvas) return false;
      const rect = canvas.getBoundingClientRect();
      const baseX = !expanded && originRef.current.x > 0 ? originRef.current.x : rect.width * 0.5;
      const baseY = !expanded && originRef.current.y > 0 ? originRef.current.y : rect.height * 0.5;
      const cx = baseX + cameraRef.current.panX;
      const cy = baseY + cameraRef.current.panY;
      const r = !expanded && originRef.current.r > 0 ? originRef.current.r * 0.94 : Math.min(rect.width, rect.height) * 0.22;
      return Math.hypot(clientX - rect.left - cx, clientY - rect.top - cy) <= r;
    },
    [expanded],
  );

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
        cameraRef.current.targetYaw = null;
        cameraRef.current.targetPitch = null;
        cameraRef.current.yaw += dx * 0.0085;
        cameraRef.current.pitch += dy * 0.0085;
        setActivePreset(null);
      }
      return;
    }
    const hit = hitTestNode(e.clientX, e.clientY);
    setHoveredId(hit ? hit.id : null);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (wasMoved) return;

    const hit = hitTestNode(e.clientX, e.clientY);
    if (hit) {
      setSelectedId((prev) => (prev === hit.id ? null : hit.id));
      return;
    }
    if (!expanded && isInsideCenterCore(e.clientX, e.clientY)) {
      onCoreClick?.();
      return;
    }
    setSelectedId(null);
  };

  const adjustZoom = useCallback((factor: number) => {
    setZoom((prev) => {
      const next = Math.min(3.6, Math.max(0.45, Number((prev * factor).toFixed(2))));
      cameraRef.current.zoom = next;
      cameraRef.current.targetZoom = null;
      return next;
    });
  }, []);

  const selectPreset = useCallback((preset: CameraPresetId) => {
    applyPreset(cameraRef.current, preset, 1.0);
    if (preset === 'universe') setZoom(1.0);
    setActivePreset(preset);
  }, []);

  const resetView = useCallback(() => {
    selectPreset('universe');
    setSelectedId(null);
    setSimulateStop(false);
    setAutoSpin(true);
  }, [selectPreset]);

  if (hidden) return null;

  const activeProfile = selectedNode ? profiles[selectedNode.id] : undefined;
  const activeLooksLike = activeProfile?.looksLike || selectedNode?.looksLike || '';
  const activeNeeds = activeProfile?.needs?.length ? activeProfile.needs : selectedNode?.needs || [];
  const activePros = activeProfile?.pros?.length ? activeProfile.pros : selectedNode?.pros || [];
  const activeCons = activeProfile?.cons?.length ? activeProfile.cons : selectedNode?.cons || [];

  return (
    <>
      <div
        className={
          expanded
            ? 'fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center'
            : 'fixed inset-0 pointer-events-none z-[3] overflow-hidden'
        }
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onContextMenu={(e) => e.preventDefault()}
          onPointerCancel={() => {
            dragRef.current.active = false;
          }}
          className={`pointer-events-auto h-full w-full touch-none ${hoveredId
              ? 'cursor-pointer'
              : dragTool === 'move'
                ? 'cursor-move'
                : 'cursor-grab active:cursor-grabbing'
            }`}
        />

        {/* Compact Big Bang 3D HUD Strip */}
        <div
          className={`pointer-events-auto fixed left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-1 rounded-full border border-white/15 bg-black/80 px-2.5 py-1 text-[10px] text-slate-200 backdrop-blur-md shadow-xl max-w-[96vw] ${expanded || hudTop === null ? 'bottom-4' : ''
            }`}
          style={{
            borderColor: `color-mix(in srgb, ${accent} 45%, transparent)`,
            ...(!expanded && hudTop !== null ? { top: `${hudTop}px` } : {}),
          }}
        >
          <Sparkles className="h-3 w-3 shrink-0" style={{ color: accent }} />

          {/* Camera Views: Universe / Top / Side / Front / Iso */}
          <div className="flex items-center gap-0.5">
            {(Object.keys(CAMERA_PRESETS) as CameraPresetId[]).map((pid) => (
              <button
                key={pid}
                type="button"
                onClick={() => selectPreset(pid)}
                className={`rounded-full px-1.5 py-0.5 transition ${activePreset === pid ? 'text-white font-semibold' : 'text-slate-400 hover:text-white'
                  }`}
                style={
                  activePreset === pid
                    ? { backgroundColor: `color-mix(in srgb, ${accent} 38%, transparent)` }
                    : undefined
                }
              >
                {CAMERA_PRESETS[pid].label}
              </button>
            ))}
          </div>

          <span className="h-3 w-px bg-white/15" />

          {/* Layer Filter */}
          <div className="flex items-center gap-0.5">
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
                className={`rounded-full px-1.5 py-0.5 transition ${layerFilter === val ? 'text-cyan-200 bg-cyan-500/25 font-semibold' : 'text-slate-400 hover:text-white'
                  }`}
              >
                {label}
              </button>
            ))}
          </div>

          <span className="h-3 w-px bg-white/15" />

          {/* Rotate / Move / Drift / Zoom / Fullscreen */}
          <button
            type="button"
            title="Rotate 360° camera"
            onClick={() => setDragTool('rotate')}
            className={`rounded-full p-0.5 ${dragTool === 'rotate' ? 'text-white bg-white/15' : 'text-slate-400 hover:text-white'}`}
          >
            <Orbit className="h-3 w-3" />
          </button>
          <button
            type="button"
            title="Move / Pan camera (or Shift+Drag / Right-Click drag)"
            onClick={() => setDragTool('move')}
            className={`rounded-full p-0.5 ${dragTool === 'move' ? 'text-white bg-white/15' : 'text-slate-400 hover:text-white'}`}
          >
            <Move className="h-3 w-3" />
          </button>
          <button
            type="button"
            title={autoSpin ? 'Pause drift' : 'Resume drift'}
            onClick={() => setAutoSpin((v) => !v)}
            className={`rounded-full p-0.5 ${autoSpin ? 'text-cyan-300' : 'text-slate-500 hover:text-white'}`}
          >
            <Compass className="h-3 w-3" />
          </button>
          <button type="button" onClick={() => adjustZoom(0.85)} title="Zoom out" className="p-0.5 text-slate-300 hover:text-white">
            <Minus className="h-3 w-3" />
          </button>
          <span className="font-mono w-8 text-center text-[10px] text-slate-300">{zoom.toFixed(1)}x</span>
          <button type="button" onClick={() => adjustZoom(1.18)} title="Zoom in (1.65x+ for details)" className="p-0.5 text-slate-300 hover:text-white">
            <Plus className="h-3 w-3" />
          </button>
          <button type="button" onClick={resetView} title="Reset universe camera" className="p-0.5 text-slate-300 hover:text-white">
            <RotateCcw className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? 'Exit fullscreen' : 'Fullscreen 3D Big Bang Universe'}
            className="p-0.5 text-slate-300 hover:text-white"
          >
            {expanded ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
          </button>
          {onOpenOps && (
            <button
              type="button"
              onClick={onOpenOps}
              className="ml-0.5 rounded-full border border-white/15 px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-slate-300 hover:text-white"
            >
              3D Matrix
            </button>
          )}
        </div>
      </div>

      {/* Floating Glassmorphic Inspector when clicking any celestial node */}
      {selectedNode && (
        <div
          className="fixed right-5 bottom-24 z-50 w-80 max-h-[65vh] overflow-y-auto rounded-2xl border bg-slate-950/92 p-3.5 text-xs text-slate-200 shadow-2xl backdrop-blur-xl flex flex-col gap-2.5"
          style={{ borderColor: `color-mix(in srgb, ${accent} 55%, transparent)` }}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-10 w-10 shrink-0 rounded-xl border border-white/15 bg-black/70 p-1.5 flex items-center justify-center">
                <img
                  src={`/v1/ops/app-icon?name=${encodeURIComponent(selectedNode.iconSlug || selectedNode.name)}`}
                  alt={selectedNode.name}
                  className="h-full w-full object-contain"
                />
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-white">{selectedNode.name}</div>
                <div className="text-[11px]" style={{ color: accent }}>
                  L{selectedNode.layer} · {LAYER_NAMES[selectedNode.layer]}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-center font-mono text-[10px]">
            <div className="rounded-lg bg-white/5 p-1.5 border border-white/10">
              <div className="text-slate-400">PID</div>
              <div className="text-white">{selectedNode.pid ?? 'Core'}</div>
            </div>
            <div className="rounded-lg bg-white/5 p-1.5 border border-white/10">
              <div className="text-slate-400">CPU</div>
              <div className="text-cyan-300">{selectedNode.cpu}%</div>
            </div>
            <div className="rounded-lg bg-white/5 p-1.5 border border-white/10">
              <div className="text-slate-400">MEM</div>
              <div className="text-emerald-300">{selectedNode.mem}%</div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSimulateStop((v) => !v)}
            className={`flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 font-medium border transition ${simulateStop
                ? 'bg-rose-500/25 border-rose-400 text-rose-100'
                : 'bg-white/5 border-white/15 text-slate-200 hover:border-amber-400/60'
              }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            {simulateStop ? 'Stop Cascade Active' : 'Simulate Stop / Corrupt Impact'}
          </button>

          <div className="rounded-xl border border-white/10 bg-black/50 p-2.5">
            <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-cyan-200">
              <span className="flex items-center gap-1">
                <Cpu className="h-3.5 w-3.5" /> How it looks &amp; works
              </span>
              {profileLoading && <span className="text-[10px] text-slate-400">Searching...</span>}
            </div>
            <p className="text-[11px] leading-relaxed text-slate-300">{activeLooksLike}</p>
          </div>

          <div className="grid grid-cols-1 gap-1.5 text-[11px]">
            <div className="rounded-lg border border-white/10 bg-black/40 p-2">
              <span className="font-semibold text-sky-300">Needs: </span>
              <span className="text-slate-300">{activeNeeds.join(' · ')}</span>
            </div>
            <div className="rounded-lg border border-white/10 bg-black/40 p-2">
              <span className="font-semibold text-emerald-300">Pros: </span>
              <span className="text-slate-300">{activePros.join(' · ')}</span>
            </div>
            <div className="rounded-lg border border-white/10 bg-black/40 p-2">
              <span className="font-semibold text-amber-300">Cons: </span>
              <span className="text-slate-300">{activeCons.join(' · ')}</span>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-black/45 p-2">
            <div className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold text-slate-200">
              <Activity className="h-3.5 w-3.5" style={{ color: accent }} />
              Connected Links ({selectedConnections.links.length})
            </div>
            <div className="space-y-1">
              {selectedConnections.links.map((l, idx) => {
                const otherId = l.source === selectedNode.id ? l.target : l.source;
                const other = nodeMap.get(otherId);
                const cls =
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
                    className={`w-full text-left rounded-lg border px-2 py-1 text-[10.5px] ${cls}`}
                  >
                    <div className="flex items-center justify-between font-medium">
                      <span className="flex items-center gap-1 truncate">
                        {l.impact === 'critical' ? <AlertTriangle className="h-3 w-3" /> : <Zap className="h-3 w-3" />}
                        {other?.name || otherId}
                      </span>
                      <span className="uppercase font-mono text-[9px]">{l.impact}</span>
                    </div>
                    <div className="opacity-80">{l.reason}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
