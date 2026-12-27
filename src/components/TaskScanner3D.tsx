import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  GitBranch,
  Layers,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ScanLine,
  Server,
  ShieldAlert,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type {
  EdgeImpact,
  ProcessEdge,
  ProcessNode,
  ProcessNodeShape,
  ProcessNodeStatus,
} from '../../shared/processGraph';
import {
  drawSoftwareIconToCanvas,
  identifySoftwareApp,
  type SoftwareAppBadge,
} from '../../shared/softwareIcons';
import type { NodeControlAction, SystemSnapshot } from '../../shared/types';
import { NodeConnectionsPanel } from './NodeConnectionsPanel';
import { NodeControllerPanel } from './NodeControllerPanel';
import { SoftwareAppIcon, fetchSoftwareIcon, getCachedResolvedIcon } from './SoftwareAppIcon';

export type ScanNodeStatus = 'idle' | 'queued' | 'scanning' | 'completed' | 'warning' | 'error';

export interface ScanNodeItem {
  id: string;
  label: string;
  category?: string;
  status: ScanNodeStatus;
}

interface TaskScanner3DProps {
  nodes: ScanNodeItem[];
  processNodes?: ProcessNode[];
  processEdges?: ProcessEdge[];
  newlySpawnedIds?: Set<string>;
  activeNodeId?: string | null;
  scanning?: boolean;
  scanLabel?: string;
  scanProgress?: number; // 0..100
  heightClass?: string;
  compact?: boolean;
  spawnNotice?: string | null;
  onSelectNode?: (id: string) => void;
  onTriggerScan?: () => void;
  onTriggerLiveNode?: () => void;
  liveCheckBusy?: boolean;
  onNavigateSection?: (section: 'tasks' | 'workflows' | 'agents' | 'learning' | 'logs' | 'tools') => void;
  systemSnapshot?: SystemSnapshot;
  onControlNode?: (
    nodeId: string,
    action: NodeControlAction,
    confirm?: boolean
  ) => Promise<{ ok: boolean; message: string }>;
}

const STATUS_HEX: Record<ScanNodeStatus | ProcessNodeStatus, number> = {
  idle: 0x64748b,
  queued: 0x38bdf8,
  scanning: 0x22d3ee,
  running: 0x22d3ee,
  completed: 0x10b981,
  healthy: 0x10b981,
  warning: 0xf59e0b,
  waiting: 0xf59e0b,
  error: 0xf43f5e,
};

const IMPACT_HEX: Record<EdgeImpact, number> = {
  critical: 0xf43f5e,
  warning: 0xf59e0b,
  active: 0x06b6d4,
  healthy: 0x10b981,
};

const EDGE_ARC_SEGMENTS = 8; // 9 vertices per curved 3D link arc

function createSoftwareSpriteTexture(badge: SoftwareAppBadge): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const pad = 10;
    const r = 26;
    const w = size - pad * 2;
    const h = size - pad * 2;

    // Soft outer glow halo matched to software brand color
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pad + r, pad);
    ctx.lineTo(pad + w - r, pad);
    ctx.quadraticCurveTo(pad + w, pad, pad + w, pad + r);
    ctx.lineTo(pad + w, pad + h - r);
    ctx.quadraticCurveTo(pad + w, pad + h, pad + w - r, pad + h);
    ctx.lineTo(pad + r, pad + h);
    ctx.quadraticCurveTo(pad, pad + h, pad, pad + h - r);
    ctx.lineTo(pad, pad + r);
    ctx.quadraticCurveTo(pad, pad, pad + r, pad);
    ctx.closePath();

    // Crisp white emblem backdrop for full-color Chrome/Chromium; sleek obsidian plate for others
    ctx.fillStyle = badge.multiColor === 'chrome' ? 'rgba(255, 255, 255, 0.98)' : 'rgba(9, 14, 22, 0.95)';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = badge.colorHex;
    ctx.stroke();
    ctx.restore();

    // Draw the authentic official SVG logo path (or custom hardware/Dhiyami vector icon) — NO letters!
    drawSoftwareIconToCanvas(ctx, badge, 26, 26, 76);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const CORE_ICON_BADGE: SoftwareAppBadge = identifySoftwareApp({
  id: 'core:dhiyami',
  title: 'Dhiyami Core',
  layer: 'core',
  shape: 'hexagon',
});

const SHAPE_META: Record<ProcessNodeShape, { label: string; icon: typeof Cpu; accentHex: number }> = {
  hexagon: { label: 'Core Hub', icon: Cpu, accentHex: 0x06b6d4 },
  diamond: { label: 'Agent', icon: Sparkles, accentHex: 0x6366f1 },
  orbital: { label: 'Learning', icon: Layers, accentHex: 0x10b981 },
  chevron: { label: 'Pipeline', icon: GitBranch, accentHex: 0x0ea5e9 },
  shield: { label: 'Gate', icon: ShieldAlert, accentHex: 0xf59e0b },
  ticket: { label: 'Task', icon: CheckCircle2, accentHex: 0x38bdf8 },
  chip: { label: 'Process', icon: Wrench, accentHex: 0x94a3b8 },
  server: { label: 'System', icon: Server, accentHex: 0x14b8a6 },
};

const LAYER_ELEVATION_Y: Record<number, number> = {
  0: 0.0,
  1: 1.6,
  2: 0.62,
  3: -0.35,
  4: -1.18,
  5: -1.92,
};

const LAYER_RADIUS: Record<number, number> = {
  0: 0.0,
  1: 2.35,
  2: 2.95,
  3: 3.35,
  4: 2.85,
  5: 3.95,
};

// Reusable module-scope math helpers (zero per-frame allocations)
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _targetVec = new THREE.Vector3();
const _desiredCamPos = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _color = new THREE.Color();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const gpu = String(gl.getParameter(gl.RENDERER) ?? '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createGroundGridTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const cx = size / 2;
    const cy = size / 2;

    const grad = ctx.createRadialGradient(cx, cy, 18, cx, cy, size * 0.48);
    grad.addColorStop(0, 'rgba(34, 211, 238, 0.22)');
    grad.addColorStop(0.55, 'rgba(14, 116, 144, 0.08)');
    grad.addColorStop(1, 'rgba(7, 12, 18, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.lineWidth = 1.5;
    for (const r of [72, 130, 190, 238]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 32, cy + Math.sin(a) * 32);
      ctx.lineTo(cx + Math.cos(a) * 240, cy + Math.sin(a) * 240);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function sectionForProcessNode(
  node: ProcessNode
): 'tasks' | 'workflows' | 'agents' | 'learning' | 'logs' | 'tools' {
  if (node.layer === 'intelligence') return node.shape === 'orbital' ? 'learning' : 'agents';
  if (node.layer === 'orchestration') return 'workflows';
  if (node.layer === 'tasks') return 'tasks';
  if (node.layer === 'executions') return 'logs';
  return 'tools';
}

interface Unified3DNode {
  id: string;
  label: string;
  shape: ProcessNodeShape;
  layerIndex: number;
  status: ScanNodeStatus | ProcessNodeStatus;
  process?: ProcessNode;
}

export function TaskScanner3D({
  nodes,
  processNodes,
  processEdges,
  newlySpawnedIds,
  activeNodeId = null,
  scanning = false,
  scanLabel,
  scanProgress = 0,
  heightClass = 'h-[520px]',
  compact = false,
  spawnNotice = null,
  onSelectNode,
  onTriggerScan,
  onTriggerLiveNode,
  liveCheckBusy = false,
  onNavigateSection,
  systemSnapshot,
  onControlNode,
}: TaskScanner3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [paused, setPaused] = useState(false);
  const [hudOpen, setHudOpen] = useState(!compact);
  const [webglReady, setWebglReady] = useState(true);
  const [resetTick, setResetTick] = useState(0);
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);
  const [layerFilter, setLayerFilter] = useState<'all' | 'dhiyami' | 'system' | number>('all');

  // Unify rich layered process nodes (when supplied) with fallback ScanNodeItem list
  const unifiedNodes: Unified3DNode[] = useMemo(() => {
    if (processNodes && processNodes.length > 0) {
      // Keep core at center + up to 35 layered orbiting nodes across Dhiyami & host System layers
      const filtered =
        layerFilter === 'all'
          ? processNodes
          : layerFilter === 'dhiyami'
          ? processNodes.filter((n) => n.layerIndex < 5)
          : layerFilter === 'system'
          ? processNodes.filter((n) => n.layerIndex === 0 || n.layerIndex === 5)
          : processNodes.filter((n) => n.layerIndex === 0 || n.layerIndex === layerFilter);
      return filtered.slice(0, 36).map((pn) => ({
        id: pn.id,
        label: pn.title,
        shape: pn.shape,
        layerIndex: pn.layerIndex,
        status: pn.status,
        process: pn,
      }));
    }
    return nodes.slice(0, 12).map((n, idx) => ({
      id: n.id,
      label: n.label,
      shape: n.category === 'workflow' ? 'chevron' : 'ticket',
      layerIndex: (idx % 3) + 1,
      status: n.status,
    }));
  }, [processNodes, nodes, layerFilter]);

  const [bloomEnabled, setBloomEnabled] = useState(true);
  const effectiveActiveId = focusedNodeId ?? activeNodeId ?? null;
  const focusedProcessNode = useMemo(() => {
    if (!focusedNodeId) return null;
    return unifiedNodes.find((u) => u.id === focusedNodeId)?.process ?? null;
  }, [unifiedNodes, focusedNodeId]);

  // Keep live props in refs so React updates never tear down the WebGL context
  const stateRef = useRef({
    unifiedNodes,
    processEdges: processEdges ?? [],
    activeNodeId: effectiveActiveId,
    bloomEnabled,
    focusedNodeId,
    scanning,
    paused,
    resetTick,
    newlySpawnedIds: newlySpawnedIds ?? new Set<string>(),
  });
  stateRef.current = {
    unifiedNodes,
    processEdges: processEdges ?? [],
    activeNodeId: effectiveActiveId,
    bloomEnabled,
    focusedNodeId,
    scanning,
    paused,
    resetTick,
    newlySpawnedIds: newlySpawnedIds ?? new Set<string>(),
  };

  const onSelectRef = useRef(onSelectNode);
  onSelectRef.current = onSelectNode;

  const activeNode =
    unifiedNodes.find((n) => n.id === effectiveActiveId) ??
    unifiedNodes.find((n) => n.status === 'scanning' || n.status === 'running') ??
    unifiedNodes[0] ??
    null;

  const handleResetView = () => {
    setFocusedNodeId(null);
    setResetTick((t) => t + 1);
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglReady(false);
      return;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0x070c12, 1);

    const width = Math.max(240, container.clientWidth);
    const height = Math.max(240, container.clientHeight);
    renderer.setSize(width, height);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    renderer.domElement.setAttribute('data-testid', 'task-scanner-3d');
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070c12);
    scene.fog = new THREE.FogExp2(0x070c12, 0.036);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    const defaultCamPos = new THREE.Vector3(0, 4.35, 11.8);
    camera.position.copy(defaultCamPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = true;
    controls.minDistance = 1.85;
    controls.maxDistance = 17.0;
    controls.maxPolarAngle = Math.PI * 0.72;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.target.set(0, -0.15, 0);
    controls.update();

    // Lighting rig: warm key + cool hemisphere fill + cyan rim
    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 1.2);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.25);
    keyLight.position.set(5, 7, 5);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x22d3ee, 1.6);
    rimLight.position.set(-6, 3, -5);
    scene.add(rimLight);

    const disposables: Array<{ dispose: () => void }> = [envTarget];
    const track = <T extends { dispose: () => void }>(res: T): T => {
      disposables.push(res);
      return res;
    };

    // Grounded radar deck
    const gridTex = track(createGroundGridTexture());
    gridTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const deckGeo = track(new THREE.PlaneGeometry(9.6, 9.6));
    const deckMat = track(
      new THREE.MeshBasicMaterial({
        map: gridTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.9,
      })
    );
    const deckMesh = new THREE.Mesh(deckGeo, deckMat);
    deckMesh.rotation.x = -Math.PI / 2;
    deckMesh.position.y = -2.38;
    scene.add(deckMesh);

    // 3D Atmospheric Starfield / Data-Dust Particles
    const starCount = 260;
    const starPositions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    const cCyan = new THREE.Color(0x22d3ee);
    const cEmerald = new THREE.Color(0x10b981);
    const cSlate = new THREE.Color(0x64748b);
    for (let i = 0; i < starCount; i++) {
      const r = 4.5 + Math.random() * 14;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi) * 0.55;
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      const col = i % 5 === 0 ? cEmerald : i % 2 === 0 ? cCyan : cSlate;
      starColors[i * 3] = col.r;
      starColors[i * 3 + 1] = col.g;
      starColors[i * 3 + 2] = col.b;
    }
    const starGeo = track(new THREE.BufferGeometry());
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
    const starMat = track(
      new THREE.PointsMaterial({
        size: 0.065,
        vertexColors: true,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
    );
    const starField = new THREE.Points(starGeo, starMat);
    scene.add(starField);

    // HDR Post-Processing Bloom Composer
    let composer: EffectComposer | null = null;
    if (!isSoftwareGl) {
      try {
        composer = new EffectComposer(renderer);
        composer.addPass(new RenderPass(scene, camera));
        composer.addPass(new UnrealBloomPass(new THREE.Vector2(width, height), 0.38, 0.52, 0.74));
        composer.addPass(new OutputPass());
        disposables.push(composer);
      } catch {
        composer = null;
      }
    }
    deckMesh.scale.setScalar(1.18);
    scene.add(deckMesh);

    // Subtle concentric elevation guide rings for layers 1..5 (including outer System & OS ring)
    const guideMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
      })
    );
    const sysGuideMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x14b8a6,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      })
    );
    for (const layerIdx of [1, 2, 3, 4, 5]) {
      const r = LAYER_RADIUS[layerIdx];
      const ringGeo = track(new THREE.TorusGeometry(r, layerIdx === 5 ? 0.012 : 0.008, 6, 96));
      const ringMesh = new THREE.Mesh(ringGeo, layerIdx === 5 ? sysGuideMat : guideMat);
      ringMesh.rotation.x = Math.PI / 2;
      ringMesh.position.y = LAYER_ELEVATION_Y[layerIdx];
      scene.add(ringMesh);
    }

    const pedestalGeo = track(new THREE.CylinderGeometry(1.5, 1.9, 0.14, 48));
    const titaniumMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        metalness: 0.88,
        roughness: 0.28,
      })
    );
    const pedestal = new THREE.Mesh(pedestalGeo, titaniumMat);
    pedestal.position.y = -2.45;
    scene.add(pedestal);

    // Composite central core assembly (Layer 0: clickable as core:dhiyami)
    const coreAssembly = new THREE.Group();
    scene.add(coreAssembly);

    const accentMetalMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x0891b2,
        metalness: 0.85,
        roughness: 0.22,
        emissive: 0x083344,
        emissiveIntensity: 0.4,
      })
    );

    const outerGimbal = new THREE.Group();
    const outerRingGeo = track(new THREE.TorusGeometry(1.9, 0.04, 16, 80));
    const outerRing = new THREE.Mesh(outerRingGeo, titaniumMat);
    outerRing.rotation.x = Math.PI / 2;
    outerGimbal.add(outerRing);

    const outerAccentGeo = track(new THREE.TorusGeometry(1.97, 0.015, 8, 80, Math.PI * 0.72));
    const outerAccent1 = new THREE.Mesh(outerAccentGeo, accentMetalMat);
    outerAccent1.rotation.x = Math.PI / 2;
    outerGimbal.add(outerAccent1);
    const outerAccent2 = new THREE.Mesh(outerAccentGeo, accentMetalMat);
    outerAccent2.rotation.x = Math.PI / 2;
    outerAccent2.rotation.z = Math.PI;
    outerGimbal.add(outerAccent2);

    const tickGeo = track(new THREE.BoxGeometry(0.025, 0.025, 0.12));
    const tickMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        metalness: 0.6,
        roughness: 0.35,
        emissive: 0x0e7490,
        emissiveIntensity: 0.6,
      })
    );
    const tickCount = 48;
    const ticks = new THREE.InstancedMesh(tickGeo, tickMat, tickCount);
    for (let i = 0; i < tickCount; i++) {
      const a = (i / tickCount) * Math.PI * 2;
      const r = 1.78;
      _pos.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      _quat.setFromAxisAngle(_up, -a + Math.PI / 2);
      const lenScale = i % 4 === 0 ? 1.55 : 0.85;
      _scale.set(1, 1, lenScale);
      _mat4.compose(_pos, _quat, _scale);
      ticks.setMatrixAt(i, _mat4);
    }
    ticks.instanceMatrix.needsUpdate = true;
    ticks.computeBoundingSphere();
    outerGimbal.add(ticks);
    coreAssembly.add(outerGimbal);

    const midGimbal = new THREE.Group();
    const midRingGeo = track(new THREE.TorusGeometry(1.36, 0.03, 16, 64));
    const midRing = new THREE.Mesh(midRingGeo, titaniumMat);
    midGimbal.rotation.x = 0.52;
    midGimbal.add(midRing);
    coreAssembly.add(midGimbal);

    const coreGroup = new THREE.Group();
    const innerCoreGeo = track(new THREE.IcosahedronGeometry(0.56, 1));
    const innerCoreMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x06b6d4,
        emissive: 0x0e7490,
        emissiveIntensity: 0.9,
        metalness: 0.4,
        roughness: 0.25,
      })
    );
    const innerCore = new THREE.Mesh(innerCoreGeo, innerCoreMat);
    innerCore.layers.enable(1);
    innerCore.userData.nodeId = 'core:dhiyami';
    coreGroup.add(innerCore);

    const wireGeo = track(new THREE.IcosahedronGeometry(0.82, 1));
    const wireEdges = track(new THREE.EdgesGeometry(wireGeo));
    const wireMat = track(
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55 })
    );
    coreGroup.add(new THREE.LineSegments(wireEdges, wireMat));

    const glassGeo = track(new THREE.SphereGeometry(0.95, 32, 24));
    const glassMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0xbae6fd,
        roughness: 0.12,
        metalness: 0.05,
        clearcoat: 1.0,
        transparent: true,
        opacity: isSoftwareGl ? 0.2 : 0.26,
        depthWrite: false,
      })
    );
    const glassShell = new THREE.Mesh(glassGeo, glassMat);
    glassShell.renderOrder = 3;
    coreGroup.add(glassShell);
    coreAssembly.add(coreGroup);

    // Volumetric horizontal scan plane ring
    const scanRingGeo = track(new THREE.TorusGeometry(3.4, 0.02, 12, 96));
    const scanRingMat = track(
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.25 })
    );
    const scanRing = new THREE.Mesh(scanRingGeo, scanRingMat);
    scanRing.rotation.x = Math.PI / 2;
    scene.add(scanRing);

    const scanDiscGeo = track(new THREE.RingGeometry(1.1, 3.4, 64));
    const scanDiscMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x06b6d4,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.04,
        depthWrite: false,
      })
    );
    scanRing.add(new THREE.Mesh(scanDiscGeo, scanDiscMat));

    // Laser beam & halo target around focused/zoomed node
    const beamGeo = track(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]));
    const beamMat = track(
      new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.9 })
    );
    const activeBeam = new THREE.Line(beamGeo, beamMat);
    scene.add(activeBeam);

    const haloGeo = track(new THREE.TorusGeometry(0.44, 0.022, 10, 36));
    const haloMat = track(
      new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.95 })
    );
    const activeHalo = new THREE.Mesh(haloGeo, haloMat);
    activeHalo.visible = false;
    scene.add(activeHalo);

    // Ambient instanced orbital particles
    const particleCount = 60;
    const particleGeo = track(new THREE.OctahedronGeometry(0.03, 0));
    const particleMat = track(
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.5 })
    );
    const particles = new THREE.InstancedMesh(particleGeo, particleMat, particleCount);
    const pRadii = new Float32Array(particleCount);
    const pAngles = new Float32Array(particleCount);
    const pHeights = new Float32Array(particleCount);
    const pSpeeds = new Float32Array(particleCount);
    for (let i = 0; i < particleCount; i++) {
      pRadii[i] = 2.1 + ((i * 73) % 100) * 0.028;
      pAngles[i] = (i / particleCount) * Math.PI * 2;
      pHeights[i] = (((i * 37) % 100) / 100 - 0.5) * 3.4;
      pSpeeds[i] = 0.07 + ((i * 19) % 10) * 0.012;
    }
    particles.frustumCulled = false;
    scene.add(particles);

    // Distinct shared 3D geometries per process node design
    const shapeGeos: Record<ProcessNodeShape, THREE.BufferGeometry> = {
      hexagon: track(new THREE.CylinderGeometry(0.28, 0.28, 0.16, 6)),
      diamond: track(new THREE.OctahedronGeometry(0.25, 0)), // AI Agent — crisp faceted diamond
      orbital: track(new THREE.TorusKnotGeometry(0.16, 0.048, 48, 8, 2, 3)), // Auto-Learn — braided neural knot
      chevron: track(new THREE.ConeGeometry(0.24, 0.38, 4)), // Workflow pipeline — directional prism
      shield: track(new THREE.DodecahedronGeometry(0.25, 0)), // Approval gate — heavy polyhedral shield
      ticket: track(new THREE.BoxGeometry(0.36, 0.22, 0.14)), // Task — chamfered card block
      chip: track(new THREE.BoxGeometry(0.28, 0.09, 0.28)), // Execution log / OS process — flat IC chip
      server: track(new THREE.CylinderGeometry(0.2, 0.23, 0.4, 8)), // Host System subsystem — rack tower
    };

    const maxSlots = 36;
    const nodeSlots: Array<{
      mesh: THREE.Mesh;
      ring: THREE.Mesh;
      badge: THREE.Sprite;
      badgeKey: string;
      currentShape: ProcessNodeShape;
    }> = [];
    const nodeGroup = new THREE.Group();
    scene.add(nodeGroup);

    // Cached software-app sprite textures (one small canvas per unique software icon key)
    const spriteTexCache = new Map<string, THREE.CanvasTexture>();
    const getSpriteTex = (app: SoftwareAppBadge): THREE.CanvasTexture => {
      const existing = spriteTexCache.get(app.id);
      if (existing) return existing;
      const created = track(createSoftwareSpriteTexture(app));
      spriteTexCache.set(app.id, created);
      return created;
    };

    const miniRingGeo = track(new THREE.TorusGeometry(0.33, 0.012, 8, 28));
    for (let i = 0; i < maxSlots; i++) {
      const mat = track(
        new THREE.MeshStandardMaterial({
          color: 0x64748b,
          emissive: 0x1e293b,
          emissiveIntensity: 0.65,
          metalness: 0.58,
          roughness: 0.28,
        })
      );
      const mesh = new THREE.Mesh(shapeGeos.ticket, mat);
      mesh.visible = false;
      mesh.layers.enable(1);
      nodeGroup.add(mesh);

      const ringMat = track(
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45 })
      );
      const ring = new THREE.Mesh(miniRingGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.visible = false;
      nodeGroup.add(ring);

      const spriteMat = track(
        new THREE.SpriteMaterial({ transparent: true, opacity: 0.98, depthWrite: false })
      );
      const badge = new THREE.Sprite(spriteMat);
      badge.scale.set(0.4, 0.4, 1);
      badge.visible = false;
      nodeGroup.add(badge);

      nodeSlots.push({ mesh, ring, badge, badgeKey: '', currentShape: 'ticket' });
    }

    // Core floating Dhiyami vector emblem sprite
    const coreBadgeMat = track(
      new THREE.SpriteMaterial({
        map: getSpriteTex(CORE_ICON_BADGE),
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      })
    );
    const coreBadge = new THREE.Sprite(coreBadgeMat);
    coreBadge.position.set(0, 0.96, 0);
    coreBadge.scale.set(0.42, 0.42, 1);
    scene.add(coreBadge);

    // Pooled curved 3D multi-link arcs colored by impact (critical=red, warning=amber, active=cyan, healthy=green)
    const maxEdgeSlots = 72;
    const edgeSlots: Array<{ line: THREE.Line; haloLine: THREE.Line; positions: Float32Array }> = [];
    const edgeGroup = new THREE.Group();
    scene.add(edgeGroup);
    for (let i = 0; i < maxEdgeSlots; i++) {
      const positions = new Float32Array((EDGE_ARC_SEGMENTS + 1) * 3);
      const geo = track(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = track(
        new THREE.LineBasicMaterial({ color: 0x06b6d4, transparent: true, opacity: 0.35 })
      );
      const line = new THREE.Line(geo, mat);
      line.visible = false;
      line.frustumCulled = false;
      edgeGroup.add(line);

      // Parallel dark-contrast halo beam shown on focused node's links for unmistakable emphasis
      const haloMat = track(
        new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.0 })
      );
      const haloLine = new THREE.Line(geo, haloMat);
      haloLine.visible = false;
      haloLine.frustumCulled = false;
      edgeGroup.add(haloLine);

      edgeSlots.push({ line, haloLine, positions });
    }

    // Pooled animated glowing flow beads traveling along active/focused 3D link curves
    const maxBeads = 28;
    const beadGeo = track(new THREE.SphereGeometry(0.055, 8, 8));
    const beadMeshes: THREE.Mesh[] = [];
    for (let i = 0; i < maxBeads; i++) {
      const bMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 }));
      const bead = new THREE.Mesh(beadGeo, bMat);
      bead.visible = false;
      edgeGroup.add(bead);
      beadMeshes.push(bead);
    }

    const posMap = new Map<string, THREE.Vector3>();
    const _coreOrigin = new THREE.Vector3(0, 0, 0);
    const nodePosPool = Array.from({ length: maxSlots }, () => new THREE.Vector3());
    const _edgeA = new THREE.Vector3();
    const _edgeB = new THREE.Vector3();
    const _edgeMid = new THREE.Vector3();

    // Raycasting on pointer click to pick either the Core or any orbiting layered node
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointer = new THREE.Vector2();
    const pickTargets: THREE.Object3D[] = [innerCore, ...nodeSlots.map((s) => s.mesh)];
    let pointerDownPos = { x: 0, y: 0 };

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const handlePointerUp = (e: PointerEvent) => {
      // Ignore drags so orbiting doesn't accidentally zoom a node
      const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (moved > 6) return;

      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickTargets, false).filter((h) => h.object.visible);
      if (hits.length > 0) {
        const hitId = hits[0].object.userData.nodeId as string | undefined;
        if (hitId) {
          setFocusedNodeId(hitId);
          onSelectRef.current?.(hitId);
        }
      } else {
        // Clicking empty 3D space clears focus & zooms back to overview
        setFocusedNodeId(null);
        setResetTick((t) => t + 1);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && stateRef.current.focusedNodeId) {
        setFocusedNodeId(null);
        setResetTick((t) => t + 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(240, container.clientWidth);
      const h = Math.max(240, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer?.setSize(w, h);
    });
    ro.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let lastResetTick = stateRef.current.resetTick;
    let camResetActive = false;
    let userDragging = false;
    const handleControlsStart = () => {
      camResetActive = false;
      userDragging = true;
    };
    const handleControlsEnd = () => {
      userDragging = false;
    };
    controls.addEventListener('start', handleControlsStart);
    controls.addEventListener('end', handleControlsEnd);

    let lastFrameTime = performance.now();
    let elapsedTotal = 0;
    let frameId = 0;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const st = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 6);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 6);
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const delta = Math.min((now - lastFrameTime) / 1000, 0.1);
      lastFrameTime = now;
      const {
        unifiedNodes: liveNodes,
        processEdges: liveEdges,
        activeNodeId: liveActiveId,
        focusedNodeId: liveFocusedId,
        scanning: liveScanning,
        paused: livePaused,
        resetTick: liveReset,
        newlySpawnedIds: liveNewIds,
      } = stateRef.current;

      if (liveReset !== lastResetTick) {
        lastResetTick = liveReset;
        camResetActive = true;
      }

      // Freeze orbit slightly when zoomed into a clicked node so inspection feels rock-steady
      const motionScale =
        prefersReducedMotion || livePaused ? 0 : liveFocusedId ? 0.12 : liveScanning ? 1.6 : 0.58;
      elapsedTotal += delta * motionScale;

      outerGimbal.rotation.y = elapsedTotal * 0.25;
      midGimbal.rotation.y = -elapsedTotal * 0.42;
      midGimbal.rotation.z = Math.sin(elapsedTotal * 0.3) * 0.18;
      coreGroup.rotation.y = elapsedTotal * 0.55;
      coreGroup.rotation.x = Math.sin(elapsedTotal * 0.4) * 0.14;

      const coreFocused = liveFocusedId === 'core:dhiyami';
      innerCoreMat.emissiveIntensity = THREE.MathUtils.damp(
        innerCoreMat.emissiveIntensity,
        coreFocused || liveScanning ? 1.65 : 0.85,
        6,
        delta
      );
      innerCoreMat.emissive.setHex(liveScanning || coreFocused ? 0x06b6d4 : 0x0e7490);

      // Sweeping scan ring
      scanRing.position.y = liveScanning
        ? Math.sin(elapsedTotal * 2.1) * 1.6
        : Math.sin(elapsedTotal * 0.65) * 0.45 - 0.15;
      scanRingMat.opacity = liveScanning ? 0.58 : 0.18;
      scanDiscMat.opacity = liveScanning ? 0.12 : 0.03;

      // Group orbiting nodes by layer index (1..5) for balanced 3D ring placement
      const orbiting = liveNodes.filter((n) => n.layerIndex > 0);
      const layerGroups = new Map<number, Unified3DNode[]>();
      for (const n of orbiting) {
        const arr = layerGroups.get(n.layerIndex) ?? [];
        arr.push(n);
        layerGroups.set(n.layerIndex, arr);
      }

      posMap.clear();
      posMap.set('core:dhiyami', _coreOrigin);

      // Compute connected set for blast-radius dimming when ANY node is explicitly focused
      const shouldDimUnrelated = Boolean(liveFocusedId);
      const connectedIds = new Set<string>();
      if (liveFocusedId) {
        connectedIds.add(liveFocusedId);
        for (const e of liveEdges) {
          if (e.from === liveFocusedId) connectedIds.add(e.to);
          if (e.to === liveFocusedId) connectedIds.add(e.from);
        }
      }
      coreBadgeMat.opacity = shouldDimUnrelated && !connectedIds.has('core:dhiyami') ? 0.25 : 0.96;

      let activePosFound = coreFocused;
      if (coreFocused) _targetVec.set(0, 0, 0);
      activeHalo.visible = false;
      activeBeam.visible = false;

      let slotIdx = 0;
      for (const [layerIndex, items] of layerGroups.entries()) {
        const radius = LAYER_RADIUS[layerIndex] ?? 2.85;
        const baseY = LAYER_ELEVATION_Y[layerIndex] ?? 0;
        const dir = layerIndex % 2 === 0 ? 1 : -1;
        for (let j = 0; j < items.length && slotIdx < maxSlots; j++, slotIdx++) {
          const item = items[j];
          const slot = nodeSlots[slotIdx];
          const angle =
            (j / Math.max(1, items.length)) * Math.PI * 2 +
            elapsedTotal * 0.14 * dir +
            layerIndex * 0.6;
          const yBob = Math.sin(elapsedTotal * 0.8 + j + layerIndex) * 0.08;
          _pos.set(Math.cos(angle) * radius, baseY + yBob, Math.sin(angle) * radius);
          nodePosPool[slotIdx].copy(_pos);
          posMap.set(item.id, nodePosPool[slotIdx]);

          if (slot.currentShape !== item.shape) {
            slot.mesh.geometry = shapeGeos[item.shape] ?? shapeGeos.ticket;
            slot.currentShape = item.shape;
          }

          slot.mesh.visible = true;
          slot.mesh.position.copy(_pos);
          slot.mesh.rotation.y = elapsedTotal * 0.75 + j;
          if (item.shape === 'chevron') slot.mesh.rotation.z = Math.PI / 2;
          else slot.mesh.rotation.z = 0;
          slot.mesh.userData.nodeId = item.id;

          const isFocus = item.id === liveActiveId;
          const isConnected = connectedIds.has(item.id);
          const isDimmed = shouldDimUnrelated && !isConnected;
          const isNew = liveNewIds.has(item.id);
          const hex = isNew ? 0x67e8f9 : STATUS_HEX[item.status] ?? 0x64748b;
          const mat = slot.mesh.material as THREE.MeshStandardMaterial;
          mat.color.setHex(hex);
          mat.emissive.setHex(hex);
          mat.emissiveIntensity = isDimmed
            ? 0.14
            : isFocus || isNew
            ? 1.55
            : item.status === 'running' || item.status === 'scanning'
            ? 1.15
            : 0.5;

          const targetScale = isFocus ? 1.52 : isNew ? 1.45 : isDimmed ? 0.78 : item.status === 'running' ? 1.2 : 1.0;
          slot.mesh.scale.setScalar(THREE.MathUtils.damp(slot.mesh.scale.x, targetScale, 8, delta));

          slot.ring.visible = (isNew || isFocus || item.shape === 'orbital') && !isDimmed;
          slot.ring.position.copy(_pos);
          const rMat = slot.ring.material as THREE.MeshBasicMaterial;
          rMat.color.setHex(isNew ? 0x67e8f9 : hex);
          rMat.opacity = isFocus || isNew ? 0.92 : 0.35;
          slot.ring.scale.setScalar(isFocus ? 1.45 : isNew ? 1.55 : 1.0);

          // Floating authentic software/application logo sprite above node (zero letter codes!)
          let appBadge = item.process?.softwareApp;
          if (appBadge) {
            // Dynamically upgrade unknown OS processes if the server catalog resolved their real SVG logo
            if (appBadge.needsLookup && appBadge.lookupQuery) {
              const cached = getCachedResolvedIcon(appBadge.lookupQuery);
              if (cached === undefined) {
                void fetchSoftwareIcon(appBadge.lookupQuery);
              } else if (cached.found && cached.svgPath) {
                appBadge = {
                  ...appBadge,
                  id: `resolved:${cached.slug ?? appBadge.lookupQuery}`,
                  label: cached.title ?? appBadge.label,
                  colorHex: cached.hex ?? appBadge.colorHex,
                  svgPath: cached.svgPath,
                  needsLookup: false,
                };
              }
            }
            if (slot.badgeKey !== appBadge.id) {
              (slot.badge.material as THREE.SpriteMaterial).map = getSpriteTex(appBadge);
              (slot.badge.material as THREE.SpriteMaterial).needsUpdate = true;
              slot.badgeKey = appBadge.id;
            }
            slot.badge.visible = true;
            slot.badge.position.set(_pos.x, _pos.y + (isFocus ? 0.56 : 0.46), _pos.z);
            (slot.badge.material as THREE.SpriteMaterial).opacity = isDimmed ? 0.16 : 0.98;
            const sSize = isFocus ? 0.52 : 0.4;
            slot.badge.scale.set(sSize, sSize, 1);
          } else {
            slot.badge.visible = false;
          }

          if (isFocus) {
            activePosFound = true;
            _targetVec.copy(_pos);
          }
        }
      }

      for (let i = slotIdx; i < maxSlots; i++) {
        nodeSlots[i].mesh.visible = false;
        nodeSlots[i].ring.visible = false;
        nodeSlots[i].badge.visible = false;
      }

      // Update pooled curved 3D multi-link impact arcs + animated glowing flow beads
      let eIdx = 0;
      let beadIdx = 0;
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.005);
      for (let i = 0; i < liveEdges.length && eIdx < maxEdgeSlots; i++) {
        const edge = liveEdges[i];
        const a = posMap.get(edge.from);
        const b = posMap.get(edge.to);
        if (!a || !b) continue;
        const eSlot = edgeSlots[eIdx++];
        eSlot.line.visible = true;

        _edgeA.copy(a);
        _edgeB.copy(b);
        _edgeMid.addVectors(_edgeA, _edgeB).multiplyScalar(0.5);
        const dist = _edgeA.distanceTo(_edgeB);
        _edgeMid.y += Math.min(0.95, 0.22 + dist * 0.14);

        const posArr = eSlot.positions;
        for (let s = 0; s <= EDGE_ARC_SEGMENTS; s++) {
          const t = s / EDGE_ARC_SEGMENTS;
          const inv = 1 - t;
          const o = s * 3;
          posArr[o] = inv * inv * _edgeA.x + 2 * inv * t * _edgeMid.x + t * t * _edgeB.x;
          posArr[o + 1] = inv * inv * _edgeA.y + 2 * inv * t * _edgeMid.y + t * t * _edgeB.y;
          posArr[o + 2] = inv * inv * _edgeA.z + 2 * inv * t * _edgeMid.z + t * t * _edgeB.z;
        }
        (eSlot.line.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

        const isEdgeFocused =
          liveFocusedId !== null && (edge.from === liveFocusedId || edge.to === liveFocusedId);
        const impactColorHex = IMPACT_HEX[edge.impact] ?? 0x06b6d4;
        const lMat = eSlot.line.material as THREE.LineBasicMaterial;
        const hMat = eSlot.haloLine.material as THREE.LineBasicMaterial;
        lMat.color.setHex(impactColorHex);
        eSlot.haloLine.visible = isEdgeFocused;

        if (isEdgeFocused) {
          lMat.opacity = 1.0;
          hMat.color.setHex(impactColorHex);
          hMat.opacity = 0.55 + pulse * 0.35;
          eSlot.haloLine.scale.setScalar(1.006);
        } else if (shouldDimUnrelated) {
          lMat.opacity = 0.04;
        } else {
          lMat.opacity =
            edge.impact === 'critical'
              ? 0.68 + pulse * 0.28
              : edge.impact === 'warning'
              ? 0.62
              : edge.impact === 'active'
              ? 0.48
              : 0.32;
        }

        // Send luminous directional pulse bead along focused links (or critical links in overview)
        const showBead =
          !livePaused &&
          beadIdx < maxBeads &&
          (isEdgeFocused || (!shouldDimUnrelated && edge.impact === 'critical'));
        if (showBead) {
          const bead = beadMeshes[beadIdx++];
          const speed = edge.impact === 'critical' ? 0.00075 : 0.00048;
          const t = (now * speed + i * 0.27) % 1;
          const inv = 1 - t;
          bead.visible = true;
          bead.position.set(
            inv * inv * _edgeA.x + 2 * inv * t * _edgeMid.x + t * t * _edgeB.x,
            inv * inv * _edgeA.y + 2 * inv * t * _edgeMid.y + t * t * _edgeB.y,
            inv * inv * _edgeA.z + 2 * inv * t * _edgeMid.z + t * t * _edgeB.z
          );
          const bScale = isEdgeFocused ? (edge.impact === 'critical' ? 1.35 : 1.05) : 0.85;
          bead.scale.setScalar(bScale);
          (bead.material as THREE.MeshBasicMaterial).color.setHex(impactColorHex);
        }
      }
      for (let i = eIdx; i < maxEdgeSlots; i++) {
        edgeSlots[i].line.visible = false;
        edgeSlots[i].haloLine.visible = false;
      }
      for (let i = beadIdx; i < maxBeads; i++) {
        beadMeshes[i].visible = false;
      }

      if (activePosFound) {
        activeBeam.visible = !coreFocused;
        const bPos = activeBeam.geometry.attributes.position as THREE.BufferAttribute;
        bPos.setXYZ(0, 0, 0, 0);
        bPos.setXYZ(1, _targetVec.x, _targetVec.y, _targetVec.z);
        bPos.needsUpdate = true;

        activeHalo.visible = true;
        activeHalo.position.copy(_targetVec);
        activeHalo.lookAt(camera.position);
        activeHalo.rotation.z = elapsedTotal * 1.6;
        activeHalo.scale.setScalar(coreFocused ? 2.4 : 1.15);
      }

      // Smooth camera zoom straight to clicked node (or reset back to wide overview)
      if (liveFocusedId && activePosFound && !userDragging) {
        _camDir.copy(_targetVec);
        if (_camDir.lengthSq() < 0.01) {
          _camDir.set(0.35, 0.3, 1).normalize();
        } else {
          _camDir.y = Math.max(0.25, _camDir.y * 0.45);
          _camDir.normalize();
        }
        const zoomDist = coreFocused ? 3.85 : 3.45;
        _desiredCamPos.copy(_targetVec).addScaledVector(_camDir, zoomDist);

        camera.position.x = THREE.MathUtils.damp(camera.position.x, _desiredCamPos.x, 8.5, delta);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _desiredCamPos.y, 8.5, delta);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _desiredCamPos.z, 8.5, delta);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetVec.x, 9.5, delta);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetVec.y, 9.5, delta);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetVec.z, 9.5, delta);
      } else if (camResetActive && !userDragging) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, defaultCamPos.x, 5, delta);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, defaultCamPos.y, 5, delta);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, defaultCamPos.z, 5, delta);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, 0, 5, delta);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, -0.15, 5, delta);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, 0, 5, delta);
        if (camera.position.distanceTo(defaultCamPos) < 0.05) camResetActive = false;
      }

      // Ambient instanced orbital particles
      for (let i = 0; i < particleCount; i++) {
        const a = pAngles[i] + elapsedTotal * pSpeeds[i];
        _pos.set(
          Math.cos(a) * pRadii[i],
          pHeights[i] + Math.sin(elapsedTotal * 0.5 + i) * 0.08,
          Math.sin(a) * pRadii[i]
        );
        _quat.setFromAxisAngle(_up, a);
        const s = 0.65 + (i % 4) * 0.2;
        _scale.set(s, s, s);
        _mat4.compose(_pos, _quat, _scale);
        particles.setMatrixAt(i, _mat4);
        _color.setHex(liveScanning && i % 3 === 0 ? 0x67e8f9 : 0x38bdf8);
        particles.setColorAt(i, _color);
      }
      particles.instanceMatrix.needsUpdate = true;
      if (particles.instanceColor) particles.instanceColor.needsUpdate = true;

      starField.rotation.y = performance.now() * 0.000025;
      controls.update();
      if (composer && stateRef.current.bloomEnabled) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      controls.removeEventListener('start', handleControlsStart);
      controls.removeEventListener('end', handleControlsEnd);
      window.removeEventListener('keydown', handleKeyDown);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      controls.dispose();
      for (const d of disposables) d.dispose();
      renderer.dispose();
    };
  }, []);

  if (!webglReady) {
    return (
      <div
        className={`flex ${heightClass} items-center justify-center rounded-xl border border-slate-800 bg-[#070c12] px-6 text-center text-sm text-slate-300`}
      >
        3D hardware visualization is unavailable in this browser context. Switch to Node Map to inspect layered processes.
      </div>
    );
  }

  return (
    <div
      className={`relative ${heightClass} w-full overflow-hidden rounded-xl border border-slate-800 bg-[#070c12]`}
      data-scanning={scanning ? 'true' : 'false'}
      data-focused-node={focusedNodeId ?? ''}
    >
      {/* Isolated WebGL mount container */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full cursor-pointer" />

      {/* Minimal top-left title & layer filter */}
      <div className="pointer-events-none absolute left-4 top-4 right-4 z-10 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display text-xs font-semibold uppercase tracking-wider text-cyan-400">
            {focusedProcessNode
              ? `Peak 3D Focus · ${SHAPE_META[focusedProcessNode.shape].label}`
              : scanning
              ? 'Active 3D Task Scan'
              : '3D Layered Process Core'}
          </p>
          <p className="mt-0.5 truncate text-sm font-medium text-white">
            {focusedProcessNode?.title || scanLabel || activeNode?.label || 'All monitored nodes nominal'}
          </p>
          {spawnNotice && (
            <p
              role="status"
              className="mt-1.5 inline-flex items-center gap-1.5 rounded-md border border-cyan-400/50 bg-[#0b1722]/95 px-2.5 py-1 text-[11px] font-medium text-cyan-200"
            >
              <Sparkles className="h-3 w-3 shrink-0" />
              {spawnNotice}
            </p>
          )}
        </div>

        {/* Scope & layer filter tabs (interactive controls) */}
        {processNodes && processNodes.length > 0 && !focusedProcessNode && (
          <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-lg border border-slate-700/80 bg-[#0b121b]/95 p-1 text-[11px]">
            <button
              type="button"
              onClick={() => setBloomEnabled((v) => !v)}
              aria-pressed={bloomEnabled}
              title="Toggle Three.js HDR UnrealBloom post-processing"
              className={`rounded-md px-2 py-1 font-medium transition-colors ${
                bloomEnabled
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              HDR Glow
            </button>
            {(
              [
                ['all', 'All'],
                ['dhiyami', 'Dhiyami'],
                ['system', 'System'],
                [1, 'L2 Agents'],
                [2, 'L3 Flows'],
                [3, 'L4 Tasks'],
                [4, 'L5 Logs'],
                [5, 'L6 OS'],
              ] as Array<['all' | 'dhiyami' | 'system' | number, string]>
            ).map(([val, lbl]) => (
              <button
                key={String(val)}
                type="button"
                onClick={() => setLayerFilter(val)}
                className={`rounded px-2 py-0.5 font-medium transition-colors whitespace-nowrap ${
                  layerFilter === val
                    ? val === 'system' || val === 5
                      ? 'bg-teal-700 text-white'
                      : 'bg-cyan-700 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Peak-Zoom 3D Node Blueprint Inspector (slides open when any 3D node is clicked!) */}
      {focusedProcessNode && (
        <aside
          data-testid="3d-node-inspector"
          className="absolute bottom-[74px] right-3 top-3 z-30 flex w-[min(340px,calc(100%-24px))] flex-col overflow-hidden rounded-xl border border-slate-700 bg-[#0c141d]/95 text-slate-100 shadow-2xl"
        >
          <div className="flex items-start justify-between gap-2 border-b border-slate-800 px-4 py-3">
            <div className="flex min-w-0 items-start gap-2.5">
              {focusedProcessNode.softwareApp && (
                <SoftwareAppIcon app={focusedProcessNode.softwareApp} size="md" dark />
              )}
              <div className="min-w-0">
                <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-cyan-400">
                  Peak Zoom · {SHAPE_META[focusedProcessNode.shape].label}
                </p>
                <h4 className="mt-0.5 truncate font-display text-sm font-semibold text-white">
                  {focusedProcessNode.title}
                </h4>
                <p className="text-[11px] text-slate-400">
                  {focusedProcessNode.statusLabel} · {focusedProcessNode.subtitle}
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close 3D node inspector"
              onClick={handleResetView}
              className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {onControlNode && (
            <NodeControllerPanel
              node={focusedProcessNode}
              systemSnapshot={systemSnapshot}
              theme="dark"
              onControlNode={onControlNode}
            />
          )}

          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3.5 text-xs">
            <NodeConnectionsPanel
              nodeId={focusedProcessNode.id}
              nodes={processNodes ?? []}
              edges={processEdges ?? []}
              theme="dark"
              onJumpToNode={(id) => {
                setFocusedNodeId(id);
                onSelectNode?.(id);
              }}
            />

            <div>
              <p className="font-semibold text-white">Running process & activity</p>
              <p className="mt-1 leading-relaxed text-slate-300">{focusedProcessNode.activity}</p>
              <div className="mt-2.5 grid grid-cols-3 gap-2">
                {focusedProcessNode.metrics.map((m) => (
                  <div
                    key={m.label}
                    className="rounded-lg border border-slate-800 bg-[#070c12] px-2 py-2"
                  >
                    <p className="text-[10px] text-slate-400">{m.label}</p>
                    <p className="mt-0.5 truncate font-mono text-[11px] font-semibold text-white tabular-nums">
                      {m.value}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <p className="font-semibold text-white">Needs & requirements</p>
              <ul className="mt-1.5 space-y-1 text-slate-300">
                {focusedProcessNode.needs.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-cyan-400" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <p className="flex items-center gap-1.5 font-semibold text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Pros & strengths
              </p>
              <ul className="mt-1.5 space-y-1 text-slate-300">
                {focusedProcessNode.pros.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <span className="text-emerald-400" aria-hidden="true">+</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <p className="flex items-center gap-1.5 font-semibold text-amber-400">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                Cons & tradeoffs
              </p>
              <ul className="mt-1.5 space-y-1 text-slate-300">
                {focusedProcessNode.cons.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <span className="text-amber-400" aria-hidden="true">−</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-slate-800 px-4 py-2.5">
            <button
              type="button"
              onClick={handleResetView}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <RotateCcw className="h-3 w-3" />
              Zoom out
            </button>
            {onNavigateSection && (
              <button
                type="button"
                onClick={() => onNavigateSection(sectionForProcessNode(focusedProcessNode))}
                className="rounded-md bg-cyan-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-600 whitespace-nowrap"
              >
                Open module
              </button>
            )}
          </div>
        </aside>
      )}

      {/* Collapsible bottom control dock */}
      <div className="pointer-events-none absolute bottom-3 left-1/2 z-10 flex w-[min(96%,860px)] -translate-x-1/2 flex-col items-center">
        <button
          type="button"
          onClick={() => setHudOpen((v) => !v)}
          className="pointer-events-auto mb-1 inline-flex items-center gap-1 rounded-t-md border border-b-0 border-slate-700/80 bg-[#0b121b]/95 px-2.5 py-0.5 text-[11px] font-medium text-slate-300 hover:text-white"
        >
          {hudOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />}
          {hudOpen ? 'Hide controls' : 'Controls'}
        </button>

        {hudOpen && (
          <div className="pointer-events-auto flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-700/80 bg-[#0b121b]/95 px-3.5 py-2 text-xs text-slate-200">
            <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-300">
              <span className="font-mono text-slate-400 tabular-nums">
                {unifiedNodes.length} nodes · {(processEdges ?? []).length} links
              </span>
              <span className="text-slate-700" aria-hidden="true">|</span>
              <span className="inline-flex items-center gap-1 text-rose-300">
                <span className="h-2 w-2 rounded-full bg-rose-500" aria-hidden="true" />
                Critical
              </span>
              <span className="inline-flex items-center gap-1 text-amber-300">
                <span className="h-2 w-2 rounded-full bg-amber-400" aria-hidden="true" />
                Warning
              </span>
              <span className="inline-flex items-center gap-1 text-cyan-300">
                <span className="h-2 w-2 rounded-full bg-cyan-400" aria-hidden="true" />
                Active
              </span>
              <span className="inline-flex items-center gap-1 text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                Safe
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* Quick-pick selector so users can also jump directly to any node without hunting in 3D */}
              {unifiedNodes.length > 0 && (
                <select
                  aria-label="Jump to 3D node"
                  value={focusedNodeId ?? ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) handleResetView();
                    else {
                      setFocusedNodeId(val);
                      onSelectNode?.(val);
                    }
                  }}
                  className="max-w-[175px] rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 focus:border-cyan-500 focus:outline-none"
                >
                  <option value="">Inspect node…</option>
                  {unifiedNodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      L{n.layerIndex + 1} · {n.label}
                    </option>
                  ))}
                </select>
              )}

              {onTriggerLiveNode && (
                <button
                  type="button"
                  disabled={liveCheckBusy || scanning}
                  onClick={onTriggerLiveNode}
                  className="inline-flex items-center gap-1 rounded-md bg-cyan-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-cyan-600 disabled:opacity-50 whitespace-nowrap"
                >
                  <Plus className="h-3 w-3" />
                  {liveCheckBusy ? 'Running…' : 'Spawn node'}
                </button>
              )}

              {onTriggerScan && (
                <button
                  type="button"
                  disabled={scanning}
                  onClick={onTriggerScan}
                  className="inline-flex items-center gap-1 rounded-md border border-cyan-600/60 bg-cyan-950/60 px-2.5 py-1 text-xs font-medium text-cyan-200 hover:bg-cyan-900/70 disabled:opacity-50 whitespace-nowrap"
                >
                  <ScanLine className="h-3 w-3" aria-hidden="true" />
                  {scanning ? 'Scanning…' : 'Scan'}
                </button>
              )}

              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200 hover:bg-slate-800 whitespace-nowrap"
              >
                {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                {paused ? 'Resume' : 'Pause'}
              </button>

              <button
                type="button"
                onClick={handleResetView}
                aria-label="Reset 3D camera view"
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200 hover:bg-slate-800 whitespace-nowrap"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bottom scan progress bar */}
      {scanning && (
        <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-1 bg-slate-900">
          <div
            className="h-full bg-cyan-400 transition-all duration-200"
            style={{ width: `${Math.max(4, Math.min(100, scanProgress))}%` }}
          />
        </div>
      )}
    </div>
  );
}
