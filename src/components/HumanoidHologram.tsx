import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js';
import { mergeVertices, mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type HumanoidState = 'idle' | 'listening' | 'thinking' | 'speaking';

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function catmull(xs: number[], ys: number[], x: number): number {
  let i = 0;
  while (i < xs.length - 2 && x < xs[i + 1]) i++;
  const t = clamp((x - xs[i]) / (xs[i + 1] - xs[i]), 0, 1);
  const p0 = ys[Math.max(0, i - 1)];
  const p1 = ys[i];
  const p2 = ys[i + 1];
  const p3 = ys[Math.min(ys.length - 1, i + 2)];
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t)
  );
}

class Spring {
  x = 0;
  v = 0;
  target = 0;
  constructor(public w: number) {}
  step(dt: number) {
    const a = this.w * this.w * (this.target - this.x) - 2 * this.w * this.v;
    this.v += a * dt;
    this.x += this.v * dt;
  }
}

const GLSL_NOISE = /* glsl */ `
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise2(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm2(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise2(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
`;

const GLSL_BODY =
  GLSL_NOISE +
  /* glsl */ `
uniform float uTime;
uniform mat3 uHeadRot;
uniform vec3 uPivot;
uniform float uBreath;
uniform float uPx;
uniform vec3 uCoreRest;
uniform float uCore;
uniform vec3 hc0, hc1, hc2, hc3;
float headW(float y) { return smoothstep(-1.4, -0.75, y); }
vec3 deform(vec3 p) {
  float w = headW(p.y);
  vec3 r = uHeadRot * (p - uPivot) + uPivot;
  vec3 q = mix(p, r, w);
  float chest = 1.0 - smoothstep(-2.4, -1.45, p.y);
  q += vec3(0.0, 0.022, 0.018) * uBreath * chest;
  q.x *= 1.0 + 0.006 * uBreath * chest;
  return q;
}
vec3 deformN(vec3 p, vec3 n) { return normalize(mix(n, uHeadRot * n, headW(p.y))); }
float coreHeat(vec3 p) {
  vec2 d = (p.xy - uCoreRest.xy) * vec2(0.78, 1.0);
  float n = fbm2(p.xy * 3.4 + vec2(0.0, -uTime * 0.4)) - 0.47;
  float r = length(d) * (1.0 + 1.1 * n);
  float front = smoothstep(0.15, 0.55, p.z) * smoothstep(-1.0, -0.7, p.y);
  float g = exp(-r * r / 0.05) * front;
  return 1.35 * (1.0 - exp(-uCore * g * 0.95));
}
vec3 heatRamp(float h) {
  vec3 c = mix(hc3, hc2, smoothstep(0.05, 0.4, h));
  c = mix(c, hc1, smoothstep(0.4, 0.8, h));
  return mix(c, hc0, smoothstep(0.8, 1.4, h));
}
`;

const BODY_VS =
  GLSL_BODY +
  /* glsl */ `
varying vec3 vRest; varying vec3 vN; varying vec3 vV;
void main() {
  vRest = position;
  vec4 mv = modelViewMatrix * vec4(deform(position), 1.0);
  vN = normalize(normalMatrix * deformN(position, normal));
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const DOF_GLSL = /* glsl */ `
uniform float uFocus, uDof;
float coc(float depth) { return clamp(abs(depth - uFocus) * uDof, 0.0, 2.2); }
float haze(float depth) { return exp(-max(0.0, depth - 13.0) * 0.075); }
`;

const BODY_OUTLINE = {
  Y: [-0.85, -0.95, -1.05, -1.2, -1.32, -1.42, -1.52, -1.62, -1.76, -1.87, -2.0, -2.16, -2.37, -2.57, -2.84, -3.12, -4.7],
  W: [0.5, 0.45, 0.4, 0.42, 0.44, 0.5, 0.6, 0.75, 1.09, 1.5, 1.84, 2.04, 2.18, 2.27, 2.31, 2.38, 2.45],
};

const CONTOUR = { count: 40000, D: 24, half: 0.0085, bead: 0.036, beadHalf: 0.012 };
const BURSTS = 10;

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function loft(
  Y: number[],
  W: number[],
  DF: number[],
  DB: number[],
  rows: number,
  cols: number,
  n: number,
  zOff = 0,
): THREE.BufferGeometry {
  const pos = new Float32Array(rows * cols * 3);
  const idx: number[] = [];
  for (let r = 0; r < rows; r++) {
    const y = Y[0] + (Y[Y.length - 1] - Y[0]) * (r / (rows - 1));
    const w = Math.max(0, catmull(Y, W, y));
    const df = Math.max(0, catmull(Y, DF, y));
    const db = Math.max(0, catmull(Y, DB, y));
    for (let c = 0; c < cols; c++) {
      const a = (c / cols) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const x = w * Math.sign(ca) * Math.abs(ca) ** (2 / n);
      const z = (sa > 0 ? df : db) * Math.sign(sa) * Math.abs(sa) ** (2 / n);
      pos.set([x, y, z + zOff], (r * cols + c) * 3);
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * cols + c;
      const b = r * cols + ((c + 1) % cols);
      idx.push(a, a + cols, b, b, a + cols, b + cols);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function buildHead(): THREE.BufferGeometry {
  const Y = [0.985, 0.95, 0.86, 0.7, 0.45, 0.2, -0.05, -0.3, -0.5, -0.66, -0.79, -0.88, -0.94, -0.975];
  const W = [0.0, 0.24, 0.42, 0.58, 0.69, 0.725, 0.72, 0.69, 0.63, 0.55, 0.44, 0.32, 0.18, 0.0];
  const DF = [0.0, 0.28, 0.5, 0.7, 0.82, 0.86, 0.87, 0.86, 0.83, 0.78, 0.7, 0.58, 0.4, 0.0];
  const DB = [0.0, 0.3, 0.55, 0.78, 0.92, 0.96, 0.93, 0.84, 0.66, 0.46, 0.34, 0.28, 0.22, 0.0];
  return loft(Y, W, DF, DB, 72, 80, 2.3);
}

function buildNeck(): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.CylinderGeometry(0.4, 0.47, 1.35, 48, 24, true);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g);
  g.scale(1, 1, 0.9);
  g.translate(0, -1.22, -0.1);
  g.computeVertexNormals();
  return g;
}

function buildTorso(): THREE.BufferGeometry {
  const Y = [-1.3, -1.4, -1.52, -1.66, -1.82, -1.98, -2.14, -2.32, -2.6, -3.1, -4.1];
  const W = [0.44, 0.52, 0.72, 1.05, 1.38, 1.64, 1.8, 1.9, 1.95, 1.94, 1.9];
  const D = [0.4, 0.42, 0.46, 0.51, 0.55, 0.58, 0.6, 0.62, 0.63, 0.63, 0.62];
  const rows = 52;
  const cols = 72;
  const n = 2.4;
  const pos = new Float32Array(rows * cols * 3);
  const idx: number[] = [];
  for (let r = 0; r < rows; r++) {
    const y = Y[0] + (Y[Y.length - 1] - Y[0]) * (r / (rows - 1));
    const w = catmull(Y, W, y);
    const d = catmull(Y, D, y);
    for (let c = 0; c < cols; c++) {
      const a = (c / cols) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const x = w * Math.sign(ca) * Math.abs(ca) ** (2 / n);
      let z = d * Math.sign(sa) * Math.abs(sa) ** (2 / n);
      z +=
        0.07 *
        Math.exp(-(((y + 2.85) / 0.45) ** 2)) *
        Math.exp(-(((Math.abs(x) - 0.8) / 0.6) ** 2)) *
        Math.max(0, sa);
      pos.set([x, y, z - 0.12], (r * cols + c) * 3);
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * cols + c;
      const b = r * cols + ((c + 1) % cols);
      idx.push(a, a + cols, b, b, a + cols, b + cols);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function ringLines(radii: number[], segs: number, mat: THREE.ShaderMaterial): THREE.LineSegments {
  const pos: number[] = [];
  const aA: number[] = [];
  const aR: number[] = [];
  radii.forEach((R, i) => {
    for (let k = 0; k < segs; k++) {
      const a0 = (k / segs) * Math.PI * 2;
      const a1 = ((k + 1) / segs) * Math.PI * 2;
      pos.push(Math.cos(a0) * R, Math.sin(a0) * R, 0, Math.cos(a1) * R, Math.sin(a1) * R, 0);
      aA.push(a0, a1);
      aR.push(i, i);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aA', new THREE.Float32BufferAttribute(aA, 1));
  g.setAttribute('aR', new THREE.Float32BufferAttribute(aR, 1));
  const l = new THREE.LineSegments(g, mat);
  l.frustumCulled = false;
  return l;
}

const VALID_STATES: HumanoidState[] = ['idle', 'listening', 'thinking', 'speaking'];

export function HumanoidHologram({ state = 'idle' }: { state?: HumanoidState }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<HumanoidState>(state);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    stateRef.current = VALID_STATES.includes(state) ? state : 'idle';
  }, [state]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setFallback(true);
      return;
    }

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(canvas);

    renderer.setClearColor(0x030102, 1);
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    const bgTexture = (() => {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 512;
      const g = c.getContext('2d');
      if (g) {
        const r = g.createRadialGradient(256, 200, 20, 256, 256, 400);
        r.addColorStop(0, '#5c0e1d');
        r.addColorStop(0.5, '#2f0610');
        r.addColorStop(1, '#090103');
        g.fillStyle = r;
        g.fillRect(0, 0, 512, 512);
      }
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })();
    scene.background = bgTexture;

    const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 100);
    const CAM_BASE = new THREE.Vector3(0, -0.55, 8.2);
    const CAM_TARGET = new THREE.Vector3(0, -0.6, 0);
    camera.position.copy(CAM_BASE);
    camera.lookAt(CAM_TARGET);

    const composer = isSoftwareGl ? null : new EffectComposer(renderer);
    let bloom: UnrealBloomPass | null = null;
    if (composer) {
      composer.addPass(new RenderPass(scene, camera));
      bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.95, 0.5, 0.26);
      composer.addPass(bloom);
      composer.addPass(new OutputPass());
    }

    const C = {
      deep: new THREE.Color('#9E001C'),
      bright: new THREE.Color('#FF1E38'),
      crimson: new THREE.Color('#B0101E'),
      white: new THREE.Color('#FFF6CC'),
      amber: new THREE.Color('#FFA500'),
      orange: new THREE.Color('#FF3B00'),
      gold: new THREE.Color('#FFB52E'),
    };

    const U = {
      uTime: { value: 0 },
      uHeadRot: { value: new THREE.Matrix3() },
      uPivot: { value: new THREE.Vector3(0, -1.15, -0.1) },
      uBreath: { value: 0 },
      uPx: { value: 1 },
      uCoreRest: { value: new THREE.Vector3(0, -0.12, 0.84) },
      uCore: { value: 0.5 },
      hc0: { value: C.white },
      hc1: { value: C.amber },
      hc2: { value: C.orange },
      hc3: { value: C.deep },
    };

    const RIP = {
      uRipple: { value: 0 },
      uRipplePhase: { value: 0 },
      uRippleBright: { value: 0 },
      uLine: { value: isSoftwareGl ? 0.92 : 0.78 },
      uWave: { value: 0 },
      uBands: { value: new THREE.Vector4() },
      cDeep: { value: C.deep },
      cBright: { value: C.bright },
    };

    const DOFU = { uFocus: { value: 8.2 }, uDof: { value: 0.07 } };

    let rnd = mulberry32(7);
    const gauss = () => {
      let u = 0;
      let v = 0;
      while (!u) u = rnd();
      while (!v) v = rnd();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };

    // Materials
    const fillMat = new THREE.ShaderMaterial({
      uniforms: { ...U },
      vertexShader: BODY_VS,
      fragmentShader:
        GLSL_BODY +
        /* glsl */ `
varying vec3 vRest; varying vec3 vN; varying vec3 vV;
void main() {
  float facing = abs(dot(normalize(vN), normalize(vV)));
  float rim = pow(1.0 - facing, 2.2);
  float h = coreHeat(vRest);
  vec3 c = heatRamp(h) * h * 0.48;
  c += hc3 * 0.18 * smoothstep(0.12, 0.9, facing) * smoothstep(-4.0, -0.9, vRest.y);
  c += hc2 * 0.28 * rim * smoothstep(-4.0, -1.0, vRest.y);
  gl_FragColor = vec4(c, 1.0);
}`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthFunc: THREE.LessEqualDepth,
      side: THREE.DoubleSide,
    });

    const contourMat = new THREE.ShaderMaterial({
      uniforms: { ...U, ...RIP },
      vertexShader:
        GLSL_BODY +
        /* glsl */ `
uniform float uRipple, uRipplePhase, uRippleBright, uLine, uWave;
uniform vec4 uBands;
uniform vec3 cDeep, cBright;
attribute vec3 aNormal; attribute vec2 aSeed;
varying vec3 vCol;
void main() {
  vec3 p = position;
  float dc = length((p.xy - uCoreRest.xy) * vec2(1.0, 0.85));
  float faceZone = smoothstep(0.05, 0.45, p.z) * smoothstep(-1.05, -0.8, p.y);
  float wave = sin(dc * 15.0 - uRipplePhase) * exp(-dc * 1.6) * faceZone;
  vec2 e = (p.xy - uCoreRest.xy) * vec2(0.85, 1.25);
  float glow = exp(-dot(e, e) / 0.11) * faceZone;
  float wf = uBands.x * sin(p.x * 8.0 - uTime * 6.0) + uBands.y * sin(p.x * 15.0 + uTime * 9.5)
           + uBands.z * sin(p.x * 27.0 - uTime * 15.0) + uBands.w * sin(p.x * 41.0 + uTime * 22.0);
  vec3 rest = p + aNormal * (0.004 + 0.022 * uRipple * wave) + vec3(0.0, 0.014 * uRipple * wave + 0.028 * uWave * glow * wf, 0.0);
  vec4 mv = modelViewMatrix * vec4(deform(rest), 1.0);
  vec3 n = normalize(normalMatrix * deformN(p, aNormal));
  float facing = abs(dot(n, normalize(-mv.xyz)));
  float rim = pow(1.0 - facing, 2.0);
  float edge = smoothstep(0.0, 0.16, facing);
  vec3 col = mix(cDeep, cBright, 0.4 + 0.6 * rim);
  float h = coreHeat(p);
  col = mix(col, heatRamp(h), clamp(h * 1.5, 0.0, 1.0));
  float rb = 1.0 + uRippleBright * pow(max(0.0, sin(dc * 10.0 - uRipplePhase)), 6.0) * exp(-dc * 1.2) * faceZone;
  float body = mix(0.9, 1.0, smoothstep(-1.6, -1.0, p.y)) * mix(0.35, 1.0, smoothstep(-4.0, -3.0, p.y));
  float chest = mix(1.0, mix(0.55, 1.0, smoothstep(0.08, 0.95, abs(p.x))), 1.0 - smoothstep(-2.1, -1.55, p.y));
  float tw = 0.72 + 0.28 * sin(uTime * (1.3 + aSeed.x * 3.0) + aSeed.x * 60.0);
  float torsoLift = mix(mix(3.0, 2.0, smoothstep(-1.4, -1.1, p.y)), 0.8, smoothstep(-1.0, -0.88, p.y));
  float isTorso = 1.0 - smoothstep(-1.25, -1.05, p.y);
  float top = 1.0 - 0.8 * isTorso * smoothstep(0.55, 0.85, aNormal.y);
  vCol = col * top * mix(edge, smoothstep(0.0, 0.12, facing), isTorso) * mix(0.65 + 1.4 * rim, 1.3 + 1.8 * rim, isTorso) * rb * body * chest * torsoLift * tw * uLine * (1.0 + h * 0.9) * (1.0 + 0.7 * uWave * glow * abs(wf));
  gl_PointSize = uPx * (1.15 + aSeed.y * 0.6) * (9.5 / -mv.z);
  gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: /* glsl */ `
varying vec3 vCol;
void main() {
  float a = 1.0 - smoothstep(0.0, 0.5, length(gl_PointCoord - 0.5));
  gl_FragColor = vec4(vCol * a * sqrt(a) * 1.4, 1.0);
}`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthFunc: THREE.LessEqualDepth,
    });

    const depthMat = new THREE.ShaderMaterial({
      uniforms: { ...U },
      vertexShader: BODY_VS.replace(/varying[\s\S]*$/, '') + 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(deform(position), 1.0); }',
      fragmentShader: 'void main(){ gl_FragColor = vec4(0.0); }',
      colorWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 2,
    });

    const partMat = new THREE.ShaderMaterial({
      uniforms: { ...U, uEnergy: { value: 0 }, cRed: { value: C.bright }, cGold: { value: C.amber } },
      vertexShader:
        GLSL_BODY +
        /* glsl */ `
uniform float uEnergy;
attribute vec3 aNormal; attribute vec4 aSeed;
varying float vA; varying float vGold;
void main() {
  float life = fract(uTime * (0.05 + aSeed.y * 0.12) * (1.0 + uEnergy * 0.7) + aSeed.x);
  vec3 drift = aNormal * (0.01 + life * aSeed.z) + vec3(0.0, life * aSeed.z * 0.45, 0.0);
  drift += 0.05 * life * vec3(sin(uTime * 0.7 + aSeed.x * 40.0), cos(uTime * 0.5 + aSeed.y * 31.0), sin(uTime * 0.6 + aSeed.z * 17.0));
  vec3 rest = position + drift;
  vec3 q = mix(rest, uHeadRot * (rest - uPivot) + uPivot, headW(position.y));
  vec4 mv = modelViewMatrix * vec4(q, 1.0);
  gl_PointSize = uPx * (0.55 + aSeed.w * 1.3) * (6.2 / -mv.z);
  vA = smoothstep(0.0, 0.06, life) * pow(1.0 - life, 1.4);
  vGold = step(0.88, fract(aSeed.x * 7.13));
  gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: /* glsl */ `
uniform vec3 cRed, cGold;
varying float vA; varying float vGold;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = 1.0 - smoothstep(0.0, 0.5, d);
  gl_FragColor = vec4(mix(cRed, cGold, vGold) * a * a * vA * 0.95, 1.0);
}`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const synapseMat = (color: THREE.Color) =>
      new THREE.ShaderMaterial({
        uniforms: {
          ...U,
          uBursts: { value: Array.from({ length: BURSTS }, () => new THREE.Vector4(-100, 0, 1, 0)) },
          uFire: { value: 0 },
          uBase: { value: 0.08 },
          uShimmer: { value: 0 },
          uMaxDist: { value: 1 },
          cGold: { value: color },
          cHot: { value: C.white },
        },
        vertexShader:
          GLSL_BODY +
          /* glsl */ `
uniform vec4 uBursts[${BURSTS}];
uniform float uFire, uBase, uShimmer, uMaxDist;
attribute float aDist; attribute float aSeed; attribute float aLvl;
varying float vI;
void main() {
  float fire = 0.0;
  for (int i = 0; i < ${BURSTS}; i++) {
    vec4 b = uBursts[i];
    float age = uTime - b.x;
    if (age < 0.0 || age > 3.0) continue;
    float front = age * b.z;
    float k = exp(-pow((aDist - front) / 0.08, 2.0));
    fire += k * b.y * (1.0 - smoothstep(uMaxDist * 0.7, uMaxDist * 1.05, front));
  }
  float flick = step(0.8, fract(sin(aSeed * 91.7 + floor(uTime * 22.0) * 13.1) * 43758.5)) * uFire;
  float shimmer = uShimmer * (0.5 + 0.5 * sin(aDist * 9.0 - uTime * 1.3));
  vI = uBase * (1.0 - aLvl * 0.22) + fire + flick * (0.9 - aLvl * 0.2) + shimmer;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(deform(position), 1.0);
}`,
        fragmentShader: /* glsl */ `
uniform vec3 cGold, cHot;
varying float vI;
void main() { gl_FragColor = vec4(mix(cGold, cHot, clamp(vI * 0.6 - 0.35, 0.0, 1.0)) * min(vI, 1.6) * 0.9, 1.0); }`,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });

    const faceSyn = { mat: synapseMat(C.amber), next: 0 };
    const veinSyn = { mat: synapseMat(C.gold), next: 0, reach: 1 };

    const bust = new THREE.Group();
    scene.add(bust);
    const geometries = [buildHead(), buildNeck(), buildTorso()];
    const bustMeshes: THREE.Mesh[] = [];
    for (const g of geometries) {
      const d = new THREE.Mesh(g, depthMat);
      d.renderOrder = 0;
      d.frustumCulled = false;
      const f = new THREE.Mesh(g, fillMat);
      f.renderOrder = 1;
      f.frustumCulled = false;
      bust.add(d, f);
      bustMeshes.push(d);
    }

    // Pure-JS orthographic surface map (zero GPU ReadPixels stall)
    const SM = { w: 160, h: 160, x0: -2.7, x1: 2.7, y0: -4.0, y1: 1.2 };
    const zBuf = new Float32Array(SM.w * SM.h);
    zBuf.fill(-Infinity);
    const hit = new Uint8Array(SM.w * SM.h);
    const sx = (SM.w - 1) / (SM.x1 - SM.x0);
    const sy = (SM.h - 1) / (SM.y1 - SM.y0);
    for (const m of bustMeshes) {
      const pos = m.geometry.attributes.position;
      const idx = m.geometry.index;
      const triCount = idx ? idx.count / 3 : pos.count / 3;
      for (let t = 0; t < triCount; t++) {
        const i0 = idx ? idx.getX(t * 3) : t * 3;
        const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
        const x0 = (pos.getX(i0) - SM.x0) * sx, y0 = (pos.getY(i0) - SM.y0) * sy, z0 = pos.getZ(i0);
        const x1 = (pos.getX(i1) - SM.x0) * sx, y1 = (pos.getY(i1) - SM.y0) * sy, z1 = pos.getZ(i1);
        const x2 = (pos.getX(i2) - SM.x0) * sx, y2 = (pos.getY(i2) - SM.y0) * sy, z2 = pos.getZ(i2);
        const denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
        if (Math.abs(denom) < 1e-6) continue;
        const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
        const maxX = Math.min(SM.w - 1, Math.ceil(Math.max(x0, x1, x2)));
        const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
        const maxY = Math.min(SM.h - 1, Math.ceil(Math.max(y0, y1, y2)));
        for (let py = minY; py <= maxY; py++) {
          for (let px = minX; px <= maxX; px++) {
            const w0 = ((y1 - y2) * (px - x2) + (x2 - x1) * (py - y2)) / denom;
            const w1 = ((y2 - y0) * (px - x2) + (x0 - x2) * (py - y2)) / denom;
            const w2 = 1 - w0 - w1;
            if (w0 < -0.001 || w1 < -0.001 || w2 < -0.001) continue;
            const z = w0 * z0 + w1 * z1 + w2 * z2;
            const k = py * SM.w + px;
            if (z > zBuf[k]) {
              zBuf[k] = z;
              hit[k] = 1;
            }
          }
        }
      }
    }

    const surfZ = (x: number, y: number): number | null => {
      const fx = ((x - SM.x0) / (SM.x1 - SM.x0)) * (SM.w - 1);
      const fy = ((y - SM.y0) / (SM.y1 - SM.y0)) * (SM.h - 1);
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      if (ix < 0 || iy < 0 || ix >= SM.w - 1 || iy >= SM.h - 1) return null;
      const i = iy * SM.w + ix;
      if (!(hit[i] && hit[i + 1] && hit[i + SM.w] && hit[i + SM.w + 1])) return null;
      const tx = fx - ix;
      const ty = fy - iy;
      return (zBuf[i] * (1 - tx) + zBuf[i + 1] * tx) * (1 - ty) + (zBuf[i + SM.w] * (1 - tx) + zBuf[i + SM.w + 1] * tx) * ty;
    };

    const surf = (x: number, y: number, lift = 0.012) => {
      const z = surfZ(x, y);
      const e = 0.02;
      if (z === null) return null;
      const zx0 = surfZ(x - e, y);
      const zx1 = surfZ(x + e, y);
      const zy0 = surfZ(x, y - e);
      const zy1 = surfZ(x, y + e);
      if (zx0 === null || zx1 === null || zy0 === null || zy1 === null) return null;
      const n = new THREE.Vector3(-(zx1 - zx0) / (2 * e), -(zy1 - zy0) / (2 * e), 1).normalize();
      return { p: new THREE.Vector3(x, y, z).addScaledVector(n, lift), n };
    };

    // Measure depth centers for outward normals
    let hz0 = Infinity, hz1 = -Infinity, tz0 = Infinity, tz1 = -Infinity;
    for (const m of bustMeshes) {
      const a = m.geometry.attributes.position;
      for (let i = 0; i < a.count; i++) {
        const y = a.getY(i);
        const z = a.getZ(i);
        if (y > -0.9) {
          hz0 = Math.min(hz0, z);
          hz1 = Math.max(hz1, z);
        } else if (y < -1.8 && y > -3.5) {
          tz0 = Math.min(tz0, z);
          tz1 = Math.max(tz1, z);
        }
      }
    }
    const BC = {
      head: Number.isFinite(hz0) ? (hz0 + hz1) / 2 : -0.05,
      torso: Number.isFinite(tz0) ? (tz0 + tz1) / 2 : -0.45,
    };

    const _ref = new THREE.Vector3();
    const orientOut = (p: THREE.Vector3, n: THREE.Vector3) => {
      if (p.y > -1.0) _ref.set(0, -0.1, BC.head);
      else _ref.set(0, p.y + 0.3, BC.torso);
      if (n.dot(_ref.subVectors(p, _ref)) < 0) n.negate();
    };

    const makeSampler = () => {
      const ss = bustMeshes.map((m) => new MeshSurfaceSampler(m).build());
      const areas = ss.map((s) => {
        const dist = (s as unknown as { distribution: Float32Array }).distribution;
        return dist[dist.length - 1];
      });
      const tot = areas.reduce((a, b) => a + b, 0);
      return () => {
        let r = rnd() * tot;
        let i = 0;
        while (i < ss.length - 1 && r > areas[i]) {
          r -= areas[i++];
        }
        return ss[i];
      };
    };

    // Contours
    const lineDist = (p: THREE.Vector3, r: number): [number, number] => {
      if (r < smooth(-1.0, -0.88, p.y)) {
        const u = p.y * CONTOUR.D + 0.45 * Math.sin(p.x * 2.3 + p.z * 1.7) + 0.25 * Math.sin(p.z * 4.1 - p.x * 1.3 + 1.7);
        const dz = p.z - BC.head;
        return [Math.abs(u - Math.round(u)) / CONTOUR.D, Math.atan2(p.x, dz) * Math.hypot(p.x, dz)];
      }
      const ax = Math.abs(p.x);
      const W = catmull(BODY_OUTLINE.Y, BODY_OUTLINE.W, p.y);
      if (p.y < -1.9) {
        const dx = ax - 1.02;
        const dy = p.y + 2.98;
        const ad = dy > 0 ? Math.hypot(dx, dy * 1.22) : Math.abs(dx);
        if (ad < 1.16 && ax / W < 0.86) {
          const u = ad * 9;
          return [Math.abs(u - Math.round(u)) / 9, dy > 0 ? Math.atan2(dy, dx) * ad : p.y];
        }
      }
      const sN = Math.min(1, ax / W);
      const t = sN ** 1.35 * 16;
      const dt = 1.35 * Math.max(sN, 0.08) ** 0.35 * 16;
      return [(Math.abs(t - Math.round(t)) / dt) * W, p.y];
    };

    rnd = mulberry32(99);
    {
      const pick = makeSampler();
      const p = new THREE.Vector3();
      const n = new THREE.Vector3();
      const pos = new Float32Array(CONTOUR.count * 3);
      const nor = new Float32Array(CONTOUR.count * 3);
      const seed = new Float32Array(CONTOUR.count * 2);
      let k = 0;
      let tries = 0;
      while (k < CONTOUR.count && tries++ < 550000) {
        pick().sample(p, n);
        if (p.y < -4.05) continue;
        orientOut(p, n);
        if (n.z < -0.25 && rnd() > 0.15) continue;
        if (p.y < -1.35 && rnd() > 0.8) continue;
        const [d, t] = lineDist(p, rnd());
        if (d > CONTOUR.half) continue;
        const b = t / CONTOUR.bead;
        if (Math.abs(b - Math.round(b)) * CONTOUR.bead > CONTOUR.beadHalf) continue;
        pos.set([p.x, p.y, p.z], k * 3);
        nor.set([n.x, n.y, n.z], k * 3);
        seed.set([rnd(), rnd()], k * 2);
        k++;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, k * 3), 3));
      g.setAttribute('aNormal', new THREE.BufferAttribute(nor.subarray(0, k * 3), 3));
      g.setAttribute('aSeed', new THREE.BufferAttribute(seed.subarray(0, k * 2), 2));
      const pts = new THREE.Points(g, contourMat);
      pts.frustumCulled = false;
      pts.renderOrder = 1;
      bust.add(pts);
    }

    // Dispersion particles
    {
      const want = 4500;
      const pos: number[] = [];
      const nor: number[] = [];
      const seed: number[] = [];
      const p = new THREE.Vector3();
      const n = new THREE.Vector3();
      const pick = makeSampler();
      let tries = 0;
      while (pos.length / 3 < want && tries++ < 140000) {
        pick().sample(p, n);
        if (p.y < -4.0) continue;
        orientOut(p, n);
        const sil = (1 - Math.abs(n.z)) ** 2;
        const head = smooth(-0.9, -0.6, p.y);
        const crown = smooth(0.35, 0.95, p.y);
        const temples = smooth(0.55, 0.9, Math.abs(n.x)) * smooth(-0.4, 0.1, p.y) * head;
        const torso = 1 - smooth(-1.45, -1.3, p.y);
        const shoulder = 0.45 * torso * (smooth(0.25, 0.7, n.y) * smooth(0.7, 1.4, Math.abs(p.x)) + 0.7 * sil * smooth(1.4, 2.1, Math.abs(p.x)));
        const w = 0.03 + head * (0.9 * crown + 0.7 * temples + 0.45 * sil) + 0.9 * shoulder + 0.15 * sil;
        if (rnd() > w) continue;
        pos.push(p.x, p.y, p.z);
        nor.push(n.x, n.y, n.z);
        const reach = 0.1 + 0.45 * rnd() ** 2 * (0.6 + crown + shoulder);
        seed.push(rnd(), rnd(), reach, rnd());
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('aNormal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 4));
      const pts = new THREE.Points(g, partMat);
      pts.frustumCulled = false;
      pts.renderOrder = 3;
      bust.add(pts);
    }

    // Synapses
    const growNetwork = (
      roots: Array<{ x: number; y: number; a: number; len: number; d?: number }>,
      opt: {
        surf: (x: number, y: number) => THREE.Vector3 | null;
        step: number;
        jitter: number;
        pull: number;
        branch: number;
        maxDepth: number;
        aim?: (x: number, y: number, a: number) => number;
        stop?: (x: number, y: number) => boolean;
      },
    ) => {
      const pos: number[] = [];
      const dist: number[] = [];
      const seed: number[] = [];
      const lvl: number[] = [];
      let maxD = 0;
      const grow = (x: number, y: number, a: number, len: number, depth: number, d: number) => {
        let prev = opt.surf(x, y);
        if (!prev) return;
        const steps = Math.ceil(len / opt.step);
        for (let i = 0; i < steps; i++) {
          const aim = opt.aim ? opt.aim(x, y, a) : a;
          a += gauss() * opt.jitter + (aim - a) * opt.pull;
          const nx = x + Math.cos(a) * opt.step;
          const ny = y + Math.sin(a) * opt.step;
          if (opt.stop && opt.stop(nx, ny)) break;
          const q = opt.surf(nx, ny);
          if (!q) break;
          const s = rnd();
          pos.push(prev.x, prev.y, prev.z, q.x, q.y, q.z);
          dist.push(d, d + opt.step);
          seed.push(s, s);
          lvl.push(depth, depth);
          d += opt.step;
          maxD = Math.max(maxD, d);
          prev = q;
          x = nx;
          y = ny;
          if (depth < opt.maxDepth && rnd() < opt.branch) {
            const side = rnd() < 0.5 ? -1 : 1;
            grow(x, y, a + side * (0.45 + rnd() * 0.6), (len - i * opt.step) * 0.6 + 0.05, depth + 1, d);
          }
        }
      };
      for (const r of roots) grow(r.x, r.y, r.a, r.len, 0, r.d || 0);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('aDist', new THREE.Float32BufferAttribute(dist, 1));
      g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
      g.setAttribute('aLvl', new THREE.Float32BufferAttribute(lvl, 1));
      return { g, maxD };
    };

    const CORE2 = new THREE.Vector2(0, -0.12);
    const NODE2 = new THREE.Vector2(0, -2.35);
    const coreRest = surf(CORE2.x, CORE2.y, 0)?.p ?? new THREE.Vector3(0, -0.12, 0.84);
    const nodeRest = surf(NODE2.x, NODE2.y, 0)?.p ?? new THREE.Vector3(0, -2.62, 0.5);
    U.uCoreRest.value.copy(coreRest);

    rnd = mulberry32(42);
    {
      const faceSurf = (x: number, y: number) => {
        const s = surf(x, y, 0.008 + 0.028 * rnd());
        return s && s.n.z > 0.3 ? s.p : null;
      };
      const roots = [];
      for (let i = 0; i < 26; i++) {
        const a = (i / 26) * Math.PI * 2 + gauss() * 0.12;
        roots.push({
          x: CORE2.x + gauss() * 0.02,
          y: CORE2.y + gauss() * 0.02,
          a,
          len: 0.38 + rnd() * 0.42 * (0.6 + 0.4 * Math.abs(Math.cos(a))),
        });
      }
      const face = growNetwork(roots, {
        surf: faceSurf,
        step: 0.013,
        jitter: 0.42,
        pull: 0.16,
        branch: 0.11,
        maxDepth: 4,
        stop: (_x, y) => y < -0.95 || y > 0.55,
      });
      const obj = new THREE.LineSegments(face.g, faceSyn.mat);
      faceSyn.mat.uniforms.uMaxDist.value = face.maxD;
      obj.frustumCulled = false;
      obj.renderOrder = 2;
      bust.add(obj);

      const front = (x: number, y: number) => surf(x, y)?.p ?? null;
      const toNode = (x: number, y: number) => Math.atan2((y > -1.5 ? -1.55 : NODE2.y) - y, (y > -1.5 ? 0.0 : NODE2.x) - x);
      const trunkOpt = (sgn: number) => ({
        surf: (x: number, y: number) => front(sgn * x, y),
        step: 0.02,
        jitter: 0.34,
        pull: 0.3,
        branch: 0.06,
        maxDepth: 2,
        aim: toNode,
        stop: (x: number, y: number) => Math.hypot(x - NODE2.x, y - NODE2.y) < 0.06 || Math.abs(x) > 0.55,
      });
      const trunkRoot = [{ x: -0.3, y: -0.97, a: -Math.PI / 2 + 0.35, len: 2.4 }];
      rnd = mulberry32(77);
      const left = growNetwork(trunkRoot, trunkOpt(1));
      rnd = mulberry32(77);
      const right = growNetwork(trunkRoot, trunkOpt(-1));
      for (const tr of [left, right]) {
        const a = tr.g.attributes.aDist;
        for (let i = 0; i < a.count; i++) a.setX(i, tr.maxD - a.getX(i));
      }
      const trunkD = Math.max(left.maxD, right.maxD);
      rnd = mulberry32(78);
      const cRoots = [];
      for (let i = 0; i < 9; i++) {
        cRoots.push({ x: NODE2.x, y: NODE2.y, a: (i / 9) * Math.PI * 2 + gauss() * 0.15, len: 0.16 + rnd() * 0.2 });
      }
      const chest = growNetwork(cRoots, { surf: front, step: 0.018, jitter: 0.38, pull: 0.15, branch: 0.09, maxDepth: 2 });
      const mergedVeins = mergeGeometries([left.g, right.g, chest.g]);
      left.g.dispose();
      right.g.dispose();
      chest.g.dispose();
      if (mergedVeins) {
        const veinObj = new THREE.LineSegments(mergedVeins, veinSyn.mat);
        veinSyn.mat.uniforms.uMaxDist.value = trunkD;
        veinSyn.reach = trunkD;
        veinObj.frustumCulled = false;
        veinObj.renderOrder = 2;
        bust.add(veinObj);
      }
    }

    // Glow sprites
    const glowSprite = (size: number, stops: THREE.Color[], noise = 0) => {
      const m = new THREE.ShaderMaterial({
        uniforms: {
          uTime: U.uTime,
          uI: { value: 1 },
          uNoise: { value: noise },
          c0: { value: stops[0] },
          c1: { value: stops[1] },
          c2: { value: stops[2] },
          c3: { value: stops[3] },
        },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader:
          GLSL_NOISE +
          /* glsl */ `
uniform float uTime, uI, uNoise; uniform vec3 c0, c1, c2, c3; varying vec2 vUv;
void main() {
  vec2 q = vUv - 0.5;
  float n = fbm2(q * 5.0 + vec2(uTime * 0.13, -uTime * 0.31)) - 0.47;
  float r = length(q * vec2(1.0, 1.15)) * 2.0 * (1.0 + uNoise * n);
  vec3 col = mix(c0, c1, smoothstep(0.0, 0.18, r));
  col = mix(col, c2, smoothstep(0.18, 0.45, r));
  col = mix(col, c3, smoothstep(0.45, 0.85, r));
  float a = pow(1.0 - smoothstep(0.0, 1.0, r), 2.2) * exp(-r * r * 2.5);
  gl_FragColor = vec4(col * a * uI, 1.0);
}`,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), m);
      mesh.renderOrder = 4;
      mesh.frustumCulled = false;
      scene.add(mesh);
      return mesh;
    };

    const coreHaze = glowSprite(1.25, [C.white, C.amber, C.orange, C.crimson], 1.3);
    const nodeGlow = glowSprite(0.42, [C.white, C.gold, C.orange, C.crimson], 0.8);

    // Radar, waves, plexus ring
    const ringMat = new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uOn: { value: 0 }, cRing: { value: C.bright }, cHot: { value: C.amber } },
      vertexShader: 'attribute float aA; attribute float aR; varying float vA; varying float vR; void main(){ vA = aA; vR = aR; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
uniform float uTime, uOn; uniform vec3 cRing, cHot; varying float vA; varying float vR;
void main() {
  float turn = vA / 6.28318, dir = mod(vR, 2.0) * 2.0 - 1.0;
  float gaps = step(0.1, fract(turn * (2.0 + vR) + dir * uTime * 0.015));
  float sweep = pow(fract(turn - dir * uTime * (0.09 + 0.03 * vR) + vR * 0.23), 8.0);
  gl_FragColor = vec4(mix(cRing, cHot, sweep * 0.7) * uOn * gaps * (0.16 + 0.75 * sweep) * (1.0 - 0.12 * vR), 1.0);
}`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    });
    const RADAR = { on: 0, center: new THREE.Vector3(0, -0.02, 0.35), radii: [1.08, 1.3, 1.55, 1.82] };
    const radar = new THREE.Group();
    radar.add(ringLines(RADAR.radii, 360, ringMat));
    {
      const r = mulberry32(31);
      const aR: number[] = [];
      const aPh: number[] = [];
      const aSp: number[] = [];
      RADAR.radii.forEach((R, i) => {
        for (let k = 0; k < 2; k++) {
          aR.push(R);
          aPh.push(r() * 6.283);
          aSp.push((i % 2 ? -1 : 1) * (0.22 + 0.2 * r()) / (1 + 0.3 * i));
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(new Array(aR.length * 3).fill(0), 3));
      g.setAttribute('aR', new THREE.Float32BufferAttribute(aR, 1));
      g.setAttribute('aPh', new THREE.Float32BufferAttribute(aPh, 1));
      g.setAttribute('aSp', new THREE.Float32BufferAttribute(aSp, 1));
      const dotMat = new THREE.ShaderMaterial({
        uniforms: { uTime: U.uTime, uPx: U.uPx, uOn: ringMat.uniforms.uOn, c: { value: C.amber }, cHot: { value: C.white } },
        vertexShader: /* glsl */ `
uniform float uTime, uPx, uOn; attribute float aR; attribute float aPh; attribute float aSp; varying float vB;
void main() {
  float a = aPh + uTime * aSp;
  vec4 mv = modelViewMatrix * vec4(cos(a) * aR, sin(a) * aR, 0.0, 1.0);
  gl_PointSize = uPx * 2.2 * (10.0 / -mv.z);
  vB = uOn;
  gl_Position = projectionMatrix * mv;
}`,
        fragmentShader: /* glsl */ `
uniform vec3 c, cHot; varying float vB;
void main() { float a = 1.0 - smoothstep(0.0, 0.5, length(gl_PointCoord - 0.5)); gl_FragColor = vec4(mix(c, cHot, a * a) * a * a * vB * 1.5, 1.0); }`,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      });
      const dots = new THREE.Points(g, dotMat);
      dots.frustumCulled = false;
      radar.add(dots);
    }
    radar.renderOrder = 5;
    radar.visible = false;
    scene.add(radar);

    const waveMat = new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, c: { value: C.bright } },
      vertexShader: 'attribute float aA; attribute float aR; varying float vA; varying float vR; void main(){ vA = aA; vR = aR; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
uniform float uTime; uniform vec3 c; varying float vA; varying float vR;
void main() {
  float dots = step(0.45, fract(vA * (60.0 + vR * 14.0)));
  float pulse = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(vR * 1.3 - uTime * 1.4), 3.0);
  float side = smoothstep(0.15, 0.6, abs(cos(vA)));
  gl_FragColor = vec4(c * dots * pulse * side * 0.32 * (1.0 - vR * 0.09), 1.0);
}`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const waves = ringLines([1.25, 1.55, 1.9, 2.3, 2.75, 3.25, 3.8], 720, waveMat);
    waves.position.set(0, 0, -0.6);
    waves.renderOrder = 0;
    scene.add(waves);

    const plexusMat = ringMat.clone();
    plexusMat.uniforms = { ...ringMat.uniforms, uOn: { value: 0.6 }, cRing: { value: C.gold }, cHot: { value: C.white } };
    const plexusRing = ringLines([0.075, 0.12], 96, plexusMat);
    plexusRing.renderOrder = 5;
    scene.add(plexusRing);

    // Mountains & lightning rivers
    const PERM = (() => {
      const r = mulberry32(2024);
      const a = Array.from({ length: 256 }, (_, i) => i);
      for (let i = 255; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return Uint8Array.from([...a, ...a]);
    })();
    const GX = Float32Array.from({ length: 256 }, (_, i) => Math.cos((i * 2 * Math.PI) / 256));
    const GY = Float32Array.from({ length: 256 }, (_, i) => Math.sin((i * 2 * Math.PI) / 256));
    const pnoise = (x: number, y: number) => {
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      const fx = x - ix;
      const fy = y - iy;
      const X = ix & 255;
      const Y = iy & 255;
      const h = (i: number, j: number) => PERM[PERM[X + i] + ((Y + j) & 255)];
      const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
      const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
      const a = h(0, 0), b = h(1, 0), c = h(0, 1), d = h(1, 1);
      const n00 = GX[a] * fx + GY[a] * fy;
      const n10 = GX[b] * (fx - 1) + GY[b] * fy;
      const n01 = GX[c] * fx + GY[c] * (fy - 1);
      const n11 = GX[d] * (fx - 1) + GY[d] * (fy - 1);
      return 1.41 * (n00 + (n10 - n00) * u + (n01 - n00) * v + (n00 - n10 - n01 + n11) * u * v);
    };
    const ridgedMF = (x: number, y: number) => {
      let sum = 0, f = 1, w = 1, norm = 0;
      for (let o = 0; o < 7; o++) {
        let s = 1 - Math.abs(pnoise(x * f, y * f));
        s *= s * w;
        w = clamp(s * 2.2, 0, 1);
        const a = f ** -0.85;
        sum += s * a;
        norm += a;
        f *= 2.03;
      }
      return sum / norm;
    };
    const terrain = (x: number, z: number) => {
      const ax = Math.abs(x);
      const r = ridgedMF(ax * 0.2 + (x > 0 ? 0 : 41.7), z * 0.2);
      const near = smooth(-5, 2.5, z);
      const valley = smooth(0.75 + 2.2 * near, 2.3 + 2.6 * near, ax);
      const env = valley * (0.55 + 0.45 * smooth(-13, -5, z)) * (1 + 0.35 * near) * (1 + 0.2 * smooth(2.5, 9, ax));
      const base = -2.45 - 1.6 * near;
      return { r, h: base + env * 3.9 * r ** 1.35, floor: base + 0.07 };
    };

    const mtnMat = new THREE.ShaderMaterial({
      uniforms: { ...U, ...DOFU, cDeep: { value: C.deep }, cBright: { value: C.bright }, cGold: { value: C.amber } },
      vertexShader:
        DOF_GLSL +
        /* glsl */ `
uniform float uTime, uPx;
attribute float aB; attribute float aSeed;
varying float vB; varying float vG;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float depth = -mv.z, c = coc(depth);
  gl_PointSize = uPx * (0.38 + aSeed * 0.45) * (11.0 / depth) * (1.0 + 0.6 * c) * (1.0 + 1.6 * step(0.99, aSeed));
  vB = aB * (0.8 + 0.2 * sin(uTime * (0.6 + aSeed * 2.0) + aSeed * 50.0)) * haze(depth) / (1.0 + c * c * 0.9);
  vG = step(0.985, aSeed) * aB;
  gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: /* glsl */ `
uniform vec3 cDeep, cBright, cGold;
varying float vB; varying float vG;
void main() {
  float a = 1.0 - smoothstep(0.1, 0.5, length(gl_PointCoord - 0.5));
  vec3 col = mix(cDeep, cBright, clamp(vB * 1.3, 0.0, 1.0));
  col = mix(col, cGold, vG);
  gl_FragColor = vec4(col * a * vB * 0.85, 1.0);
}`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const riverMat = new THREE.ShaderMaterial({
      uniforms: { ...U, ...DOFU, cAmber: { value: C.amber }, cHot: { value: C.white } },
      vertexShader:
        DOF_GLSL +
        /* glsl */ `
uniform float uTime;
attribute float aDist; attribute float aSeed;
varying float vI;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float flow = pow(0.5 + 0.5 * sin(aDist * 7.0 - uTime * 2.6 + aSeed * 6.28), 8.0);
  float strike = step(0.985, fract(sin(aSeed * 77.0 + floor(uTime * 9.0) * 3.7) * 9137.3));
  vI = (0.45 + 0.9 * flow + 0.6 * strike) * haze(-mv.z) / (1.0 + coc(-mv.z));
  gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: /* glsl */ `
uniform vec3 cAmber, cHot; varying float vI;
void main() { gl_FragColor = vec4(mix(cAmber, cHot, clamp(vI - 0.5, 0.0, 1.0)) * vI * 1.4, 1.0); }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const edgeMat = new THREE.ShaderMaterial({
      uniforms: { ...DOFU, cDeep: { value: C.deep }, cBright: { value: C.bright } },
      vertexShader:
        DOF_GLSL +
        /* glsl */ `
attribute float aB; varying float vB;
void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vB = aB * haze(-mv.z) / (1.0 + coc(-mv.z)) * (0.15 + 0.85 * smoothstep(7.0, 13.0, -mv.z)); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `
uniform vec3 cDeep, cBright; varying float vB;
void main() { gl_FragColor = vec4(mix(cDeep, cBright, clamp(vB * 1.4, 0.0, 1.0)) * vB * 0.34, 1.0); }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const fogMat = new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, cFog: { value: C.deep }, uI: { value: 0.2 }, uScale: { value: 0.35 } },
      vertexShader: 'varying vec3 vW; void main(){ vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }',
      fragmentShader:
        GLSL_NOISE +
        /* glsl */ `
uniform float uTime, uI, uScale; uniform vec3 cFog; varying vec3 vW;
void main() {
  float n = fbm2(vW.xy * uScale + vec2(uTime * 0.03, 0.0)) * 0.7 + fbm2(vW.xy * uScale * 2.6 - vec2(uTime * 0.05, uTime * 0.02)) * 0.5;
  float low = 1.0 - smoothstep(-3.2, 1.6, vW.y);
  float a = (0.35 * low + 0.1) * smoothstep(0.35, 0.85, n);
  gl_FragColor = vec4(cFog * a * uI, 1.0);
}`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const fogLayer = (z: number, w: number, h: number, intensity: number, scale: number) => {
      const m = fogMat.clone();
      m.uniforms = { ...fogMat.uniforms, uI: { value: intensity }, uScale: { value: scale } };
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
      mesh.position.set(0, -1.3, z);
      mesh.frustumCulled = false;
      scene.add(mesh);
    };

    const dustMat = new THREE.ShaderMaterial({
      uniforms: { ...U, ...DOFU, uSize: { value: 1 }, uAlpha: { value: 1 }, cRed: { value: C.bright }, cGold: { value: C.gold } },
      vertexShader:
        DOF_GLSL +
        /* glsl */ `
uniform float uTime, uPx, uSize;
attribute vec4 aSeed;
varying float vA; varying float vGold;
void main() {
  vec3 p = position;
  p.y = -6.0 + mod(p.y + 6.0 + uTime * (0.015 + aSeed.x * 0.045), 10.0);
  p.x += sin(uTime * 0.07 + aSeed.y * 6.28) * 0.35;
  p.z += cos(uTime * 0.06 + aSeed.y * 4.0) * 0.2;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float c = coc(-mv.z);
  gl_PointSize = uPx * uSize * (0.6 + aSeed.w * 1.4) * (8.0 / -mv.z) * (1.0 + c);
  vA = (0.4 + 0.6 * pow(0.5 + 0.5 * sin(uTime * (0.6 + aSeed.x * 2.0) + aSeed.y * 40.0), 3.0)) / (1.0 + c * c * 0.6);
  vA *= smoothstep(-6.0, -5.0, p.y) * (1.0 - smoothstep(3.0, 4.0, p.y)) * haze(-mv.z);
  vGold = step(0.7, aSeed.z);
  gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: /* glsl */ `
uniform vec3 cRed, cGold; uniform float uAlpha;
varying float vA; varying float vGold;
void main() {
  float a = 1.0 - smoothstep(0.0, 0.5, length(gl_PointCoord - 0.5));
  gl_FragColor = vec4(mix(cRed, cGold, vGold) * a * a * vA * uAlpha, 1.0);
}`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const dustLayer = (n: number, box: [number, number, number, number], size: number, alpha: number) => {
      const pos: number[] = [];
      const seed: number[] = [];
      for (let i = 0; i < n; i++) {
        pos.push(box[0] + rnd() * (box[1] - box[0]), -6 + rnd() * 10, box[2] + rnd() * (box[3] - box[2]));
        seed.push(rnd(), rnd(), rnd(), rnd());
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 4));
      const m = dustMat.clone();
      m.uniforms = { ...dustMat.uniforms, ...U, ...DOFU, uSize: { value: size }, uAlpha: { value: alpha } };
      const pts = new THREE.Points(g, m);
      pts.frustumCulled = false;
      scene.add(pts);
    };

    rnd = mulberry32(5);
    dustLayer(1500, [-13, 13, -13, -2], 1.0, 0.55);
    fogLayer(-9.5, 26, 15, 0.13, 0.22);
    fogLayer(-4.6, 16, 10, 0.08, 0.38);

    // Build mountains
    {
      rnd = mulberry32(1337);
      const o = { pos: [] as number[], b: [] as number[], s: [] as number[], epos: [] as number[], eb: [] as number[], rp: [] as number[], rd: [] as number[], rs: [] as number[] };
      const aspect = Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight);
      const W = clamp(6.6 * aspect + 0.6, 4.91, 13);
      const dx = 0.2, dz = 0.28, z0 = -13, z1 = 2.5;
      const riversTarget = Math.round((42 * W) / 4.91);
      const gridRange = (x0: number, x1: number) => {
        const nx = Math.round((x1 - x0) / dx) + 1;
        const nz = Math.round((z1 - z0) / dz) + 1;
        const N = nx * nz;
        const P = new Float32Array(N * 3);
        const H = new Float32Array(N);
        const B = new Float32Array(N);
        const F = new Float32Array(N);
        let lo = Infinity;
        let hi = -Infinity;
        for (let j = 0; j < nz; j++) {
          for (let i = 0; i < nx; i++) {
            const k = j * nx + i;
            const x = x0 + (i + (rnd() - 0.5) * 0.8) * dx;
            const z = z0 + (j + (rnd() - 0.5) * 0.8) * dz;
            const { r, h, floor } = terrain(x, z);
            F[k] = floor;
            P.set([x, h, z], k * 3);
            H[k] = h;
            B[k] = clamp(0.4 + 0.6 * smooth(0.35, 0.85, r) * smooth(0.7, 2.4, Math.abs(x)), 0, 1);
            lo = Math.min(lo, h);
            hi = Math.max(hi, h);
          }
        }
        const up = (k: number) => H[k] > F[k];
        for (let k = 0; k < N; k++) {
          if (up(k)) {
            o.pos.push(P[3 * k], P[3 * k + 1], P[3 * k + 2]);
            o.b.push(B[k]);
            o.s.push(rnd());
          }
        }
        for (let j = 0; j < nz - 1; j++) {
          for (let i = 0; i < nx - 1; i++) {
            const k = j * nx + i;
            for (const q of [k + 1, k + nx, k + nx + 1]) {
              if (!up(k) || !up(q)) continue;
              const b0 = Math.min(B[k], B[q]);
              if (rnd() > (0.18 + 0.8 * smooth(0.55, 0.9, b0)) * (1 - 0.6 * smooth(-4, 1, P[3 * k + 2]))) continue;
              o.epos.push(P[3 * k], P[3 * k + 1], P[3 * k + 2], P[3 * q], P[3 * q + 1], P[3 * q + 2]);
              o.eb.push(b0, b0);
            }
          }
        }
        const seen = new Int32Array(N).fill(-1);
        for (let tries = 0, id = 0; tries < riversTarget * 12 && id < riversTarget; tries++) {
          let k = Math.floor(rnd() * N);
          if (seen[k] >= 0 || H[k] < lo + 0.4 * (hi - lo)) continue;
          const path = [k];
          while (path.length < 400) {
            const i = k % nx;
            const j = (k / nx) | 0;
            let best = -1;
            let drop = 1e-5;
            for (let dj = -1; dj <= 1; dj++) {
              for (let di = -1; di <= 1; di++) {
                const ii = i + di;
                const jj = j + dj;
                if ((!di && !dj) || ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
                const q = jj * nx + ii;
                const d = (H[k] - H[q]) / Math.hypot(di * dx, dj * dz);
                if (d > drop) {
                  drop = d;
                  best = q;
                }
              }
            }
            if (best < 0 || !up(best)) break;
            path.push(best);
            if (seen[best] >= 0) break;
            k = best;
          }
          if (path.length < 12) continue;
          for (const q of path.slice(0, -1)) seen[q] = id;
          const sd = rnd();
          let d = 0;
          for (let q = 1; q < path.length; q++) {
            const a = path[q - 1];
            const b = path[q];
            const seg = Math.hypot(P[3 * b] - P[3 * a], P[3 * b + 2] - P[3 * a + 2]);
            o.rp.push(P[3 * a], P[3 * a + 1] + 0.012, P[3 * a + 2], P[3 * b], P[3 * b + 1] + 0.012, P[3 * b + 2]);
            o.rd.push(d, d + seg);
            o.rs.push(sd, sd);
            d += seg;
            if (P[3 * b + 2] < -1.5) {
              o.pos.push(P[3 * b], P[3 * b + 1] + 0.02, P[3 * b + 2]);
              o.b.push(1);
              o.s.push(0.99 + 0.01 * rnd());
            }
          }
          id++;
        }
      };
      gridRange(0.35, W);
      gridRange(-W, -0.35);

      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3));
      g.setAttribute('aB', new THREE.Float32BufferAttribute(o.b, 1));
      g.setAttribute('aSeed', new THREE.Float32BufferAttribute(o.s, 1));
      const pts = new THREE.Points(g, mtnMat);
      pts.frustumCulled = false;
      const eg = new THREE.BufferGeometry();
      eg.setAttribute('position', new THREE.Float32BufferAttribute(o.epos, 3));
      eg.setAttribute('aB', new THREE.Float32BufferAttribute(o.eb, 1));
      const edges = new THREE.LineSegments(eg, edgeMat);
      edges.frustumCulled = false;
      const rg = new THREE.BufferGeometry();
      rg.setAttribute('position', new THREE.Float32BufferAttribute(o.rp, 3));
      rg.setAttribute('aDist', new THREE.Float32BufferAttribute(o.rd, 1));
      rg.setAttribute('aSeed', new THREE.Float32BufferAttribute(o.rs, 1));
      const rivers = new THREE.LineSegments(rg, riverMat);
      rivers.frustumCulled = false;
      scene.add(edges, pts, rivers);
    }

    rnd = mulberry32(6);
    dustLayer(380, [-2.6, 2.6, -1.6, 1.6], 0.9, 0.4);
    dustLayer(200, [-2.6, 2.6, 2.5, 6.5], 2.4, 0.35);

    // Sizing
    const fit = () => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      const scale = Math.min(1, 1080 / Math.max(w, h));
      const rw = Math.max(1, Math.floor(w * scale));
      const rh = Math.max(1, Math.floor(h * scale));
      renderer.setSize(rw, rh, false);
      if (composer) composer.setSize(rw, rh);
      if (bloom) bloom.setSize(Math.max(1, Math.floor(rw / 2)), Math.max(1, Math.floor(rh / 2)));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      U.uPx.value = renderer.getPixelRatio() * (rh / 1080) * 2.41;
    };
    const ro = new ResizeObserver(fit);
    ro.observe(container);
    fit();

    // Animation state (pre-allocated helpers for zero GC churn)
    const head = { yaw: new Spring(2.5), pitch: new Spring(2.5), roll: new Spring(2.5) };
    const beh = { nextTilt: 0, nextNod: 0, tilt: { yaw: 0, pitch: 0, roll: 0 }, look: 1, nextUp: 0, arrivals: [] as number[] };
    const cad = { s: null as null | { t0: number; dur: number; gap: number; peak: number }, left: 0 };
    const fx = { fast: 0, slow: 0, lastOnset: 0, armed: true, kick: 0, nodeKick: 0, ripple: 0, rippleBright: 0, phase: 0, core: 0.5, wave: 0, bands: [0, 0, 0, 0] };
    const _euler = new THREE.Euler();
    const _m4 = new THREE.Matrix4();
    const _v0 = new THREE.Vector3();
    const _v1 = new THREE.Vector3();
    const pivot = U.uPivot.value;
    let simTime = 0;
    let lastState: HumanoidState = 'idle';

    const deformPoint = (p: THREE.Vector3, out: THREE.Vector3) => {
      const w = smooth(-1.4, -0.75, p.y);
      _v1.copy(p).sub(pivot).applyMatrix3(U.uHeadRot.value).add(pivot);
      return out.copy(p).lerp(_v1, w);
    };

    const fireBurst = (syn: { mat: THREE.ShaderMaterial; next: number }, strength: number, speed: number) => {
      const b = syn.mat.uniforms.uBursts.value[syn.next] as THREE.Vector4;
      b.set(simTime, strength, speed, 0);
      syn.next = (syn.next + 1) % BURSTS;
    };

    const update = (dt: number) => {
      const t = simTime;
      const s = stateRef.current;
      if (s !== lastState) {
        lastState = s;
        if (s === 'listening') {
          beh.nextTilt = t + 0.2;
          beh.nextNod = t + 1.4 + Math.random() * 1.2;
        }
        if (s === 'thinking') {
          beh.look = Math.random() < 0.5 ? -1 : 1;
          beh.nextUp = t + 0.05;
        }
      }

      let level = 0;
      let mid = 0;
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0;
      if (s === 'speaking') {
        if (!cad.s || t > cad.s.t0 + cad.s.dur + cad.s.gap) {
          if (cad.left <= 0) cad.left = 5 + Math.floor(Math.random() * 7);
          cad.left--;
          const stress = Math.random() < 0.35;
          cad.s = {
            t0: t,
            dur: 0.1 + Math.random() * 0.17,
            gap: cad.left === 0 ? 0.35 + Math.random() * 0.3 : 0.03 + Math.random() * 0.08,
            peak: stress ? 0.95 : 0.5 + Math.random() * 0.3,
          };
        }
        const x = t - cad.s.t0;
        const cs = cad.s;
        level = x < 0.025 ? (cs.peak * x) / 0.025 : x < cs.dur ? cs.peak * (1 - (0.35 * (x - 0.025)) / cs.dur) : cs.peak * 0.65 * Math.exp(-(x - cs.dur) / 0.03);
        mid = level * 0.8;
        b0 = level * 0.95;
        b1 = level * (0.5 + 0.5 * mid) * (0.8 + 0.2 * Math.sin(t * 13));
        b2 = level * (0.2 + 0.6 * mid) * (0.7 + 0.3 * Math.sin(t * 21 + 1));
        b3 = level * 0.4 * mid * (0.6 + 0.4 * Math.sin(t * 29 + 2));
      }

      const att = 1 - Math.exp(-dt / 0.012);
      const rel = 1 - Math.exp(-dt / 0.09);
      fx.fast += (level - fx.fast) * (level > fx.fast ? att : rel);
      fx.slow += (level - fx.slow) * (1 - Math.exp(-dt / 0.3));
      if (fx.fast - fx.slow < 0.04 || fx.fast < 0.12) fx.armed = true;
      if (s === 'speaking' && fx.armed && fx.fast - fx.slow > 0.1 && fx.fast > 0.2 && t - fx.lastOnset > 0.09) {
        fx.lastOnset = t;
        fx.armed = false;
        fx.kick = Math.min(1.4, fx.kick + 0.5 + 0.6 * fx.fast);
        fireBurst(faceSyn, 0.35 + 0.45 * level, 1.7 + mid);
        if (fx.fast > 0.7 && Math.random() < 0.25) head.pitch.v += 0.3;
      }
      fx.kick *= Math.exp(-dt / 0.12);
      fx.nodeKick *= Math.exp(-dt / 0.25);

      if (s === 'thinking' && t >= beh.nextUp) {
        const speed = 2.4 + Math.random() * 0.8;
        fireBurst(veinSyn, 1.1, speed);
        fx.nodeKick = Math.min(1.5, fx.nodeKick + 0.6);
        beh.arrivals.push(t + veinSyn.reach / speed);
        beh.nextUp = t + 0.18 + Math.random() * 0.26;
      }
      while (beh.arrivals.length && beh.arrivals[0] <= t) {
        beh.arrivals.shift();
        fx.kick = Math.min(1.2, fx.kick + 0.35);
      }

      const w = s === 'listening' ? 5.5 : s === 'thinking' ? 3.0 : s === 'speaking' ? 4.0 : 2.2;
      head.yaw.w = head.pitch.w = head.roll.w = w;
      if (s === 'idle') {
        head.yaw.target = 0.03 * Math.sin(t * 0.21);
        head.pitch.target = -0.01 + 0.012 * Math.sin(t * 0.17 + 1);
        head.roll.target = 0.015 * Math.sin(t * 0.13 + 2);
      } else if (s === 'listening') {
        if (t >= beh.nextTilt) {
          const side = Math.random() < 0.5 ? -1 : 1;
          beh.tilt = { yaw: (Math.random() - 0.5) * 0.16, pitch: 0.025 + Math.random() * 0.03, roll: side * (0.03 + Math.random() * 0.05) };
          beh.nextTilt = t + 1.2 + Math.random() * 1.6;
        }
        if (t >= beh.nextNod) {
          head.pitch.v += 0.8 + Math.random() * 0.4;
          beh.nextNod = t + 2.2 + Math.random() * 2.5;
        }
        head.yaw.target = beh.tilt.yaw;
        head.pitch.target = beh.tilt.pitch;
        head.roll.target = beh.tilt.roll;
      } else if (s === 'thinking') {
        head.yaw.target = 0.12 * beh.look + 0.01 * Math.sin(t * 2.3);
        head.pitch.target = -0.06 + 0.008 * Math.sin(t * 1.7);
        head.roll.target = -0.04 * beh.look;
      } else {
        head.yaw.target = 0.025 * Math.sin(t * 0.6);
        head.pitch.target = 0.015 * fx.slow;
        head.roll.target = 0.012 * Math.sin(t * 0.45);
      }
      const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
      for (let i = 0; i < steps; i++) {
        head.yaw.step(dt / steps);
        head.pitch.step(dt / steps);
        head.roll.step(dt / steps);
      }
      _euler.set(head.pitch.x, head.yaw.x, head.roll.x, 'YXZ');
      U.uHeadRot.value.setFromMatrix4(_m4.makeRotationFromEuler(_euler));
      U.uBreath.value = Math.sin((t * 2 * Math.PI) / 4.6) * (s === 'idle' ? 1 : 0.6);

      camera.position.set(CAM_BASE.x + head.yaw.x * 0.6, CAM_BASE.y - head.pitch.x * 0.35, CAM_BASE.z);
      camera.lookAt(CAM_TARGET);

      const base = s === 'listening' ? 0.5 : s === 'thinking' ? 0.6 : s === 'speaking' ? 0.55 : 0.42 + 0.06 * U.uBreath.value;
      const coreT = base + 1.1 * (s === 'speaking' ? fx.fast : 0) + 0.6 * fx.kick;
      fx.core += (coreT - fx.core) * (1 - Math.exp(-dt / (coreT > fx.core ? 0.01 : 0.07)));
      const rippleT = s === 'speaking' ? 0.08 + 0.3 * fx.fast : s === 'listening' ? 0.05 : 0.02;
      const rbT = s === 'speaking' ? 0.3 + 1.8 * fx.fast : s === 'listening' ? 0.18 : s === 'thinking' ? 0.15 : 0.05;
      fx.ripple += (rippleT - fx.ripple) * (1 - Math.exp(-dt / 0.08));
      fx.rippleBright += (rbT - fx.rippleBright) * (1 - Math.exp(-dt / 0.05));
      fx.phase += dt * (s === 'speaking' ? 5 + 16 * fx.fast : s === 'listening' ? 2.5 : 1.0);
      U.uCore.value = fx.core;
      RIP.uRipple.value = fx.ripple;
      RIP.uRippleBright.value = fx.rippleBright;
      RIP.uRipplePhase.value = fx.phase;
      const bs = [b0, b1, b2, b3];
      for (let i = 0; i < 4; i++) {
        fx.bands[i] += (bs[i] - fx.bands[i]) * (bs[i] > fx.bands[i] ? att : rel);
      }
      fx.wave += ((s === 'speaking' ? Math.min(1, 0.3 + 1.2 * fx.fast) : 0) - fx.wave) * (1 - Math.exp(-dt / 0.12));
      RIP.uWave.value = fx.wave;
      RIP.uBands.value.fromArray(fx.bands);

      RADAR.on += ((s === 'listening' ? 1 : 0) - RADAR.on) * (1 - Math.exp(-dt / 0.35));
      ringMat.uniforms.uOn.value = RADAR.on;
      radar.visible = RADAR.on > 0.004;
      radar.position.copy(deformPoint(RADAR.center, _v0));
      radar.quaternion.copy(camera.quaternion);
      radar.scale.setScalar(1 + 0.015 * Math.sin(t * 1.4) + 0.05 * (1 - RADAR.on));

      const fu = faceSyn.mat.uniforms;
      const vu = veinSyn.mat.uniforms;
      fu.uBase.value = s === 'listening' ? 0.17 : s === 'thinking' ? 0.22 : s === 'speaking' ? 0.17 + 0.4 * fx.fast : 0.13;
      fu.uFire.value = s === 'speaking' ? 0.4 * fx.fast + 0.25 * mid : s === 'thinking' ? 0.1 : 0;
      vu.uBase.value = 0.06 + (s === 'thinking' ? 0.06 : 0);
      vu.uShimmer.value = s === 'idle' ? 0.14 : 0.07;
      vu.uFire.value = s === 'thinking' ? 0.22 : 0;
      partMat.uniforms.uEnergy.value = s === 'speaking' ? fx.fast : s === 'thinking' ? 0.3 : s === 'listening' ? 0.15 : 0;

      deformPoint(coreRest, _v0);
      _v0.z += 0.05;
      coreHaze.position.copy(_v0);
      coreHaze.quaternion.copy(camera.quaternion);
      (coreHaze.material as THREE.ShaderMaterial).uniforms.uI.value = 0.03 + 0.09 * fx.core;

      deformPoint(nodeRest, _v0);
      _v0.z += 0.04;
      nodeGlow.position.copy(_v0);
      nodeGlow.quaternion.copy(camera.quaternion);
      (nodeGlow.material as THREE.ShaderMaterial).uniforms.uI.value = 0.45 + 0.12 * U.uBreath.value + fx.nodeKick + (s === 'thinking' ? 0.3 : 0);

      plexusRing.position.copy(nodeGlow.position);
      plexusRing.quaternion.copy(camera.quaternion);
      plexusMat.uniforms.uOn.value = 0.45 + 0.8 * fx.nodeKick + (s === 'thinking' ? 0.35 : 0);
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setFallback(true);
    };
    const onContextRestored = () => setFallback(false);
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    let disposed = false;
    let rafId = 0;
    let timerId = 0;
    let lastNow = performance.now();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = typeof gl.fenceSync === 'function' ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (sync) {
        gl.flush();
        const poll = () => {
          if (disposed) {
            gl.deleteSync(sync);
            return;
          }
          const st = gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (st === gl.UNSIGNALED) {
            timerId = window.setTimeout(poll, 5);
          } else {
            gl.deleteSync(sync);
            timerId = window.setTimeout(cb, 80);
          }
        };
        timerId = window.setTimeout(poll, 5);
      } else {
        timerId = window.setTimeout(cb, 90);
      }
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      simTime += dt;
      U.uTime.value = simTime;
      update(dt);
      if (composer) composer.render();
      else renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else rafId = requestAnimationFrame(tick);
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(timerId);
      ro.disconnect();
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat?.dispose();
      });
      bgTexture.dispose();
      composer?.dispose();
      renderer.dispose();
      if (canvas.parentElement === container) container.removeChild(canvas);
    };
  }, []);

  return (
    <div className="jv-humanoid" aria-hidden>
      <div
        className="w-full h-full"
        style={
          fallback
            ? {
                background:
                  'radial-gradient(ellipse at 50% 38%, rgba(255,30,56,.45) 0%, rgba(120,10,28,.32) 28%, rgba(3,1,2,1) 70%)',
              }
            : undefined
        }
        ref={mountRef}
      />
    </div>
  );
}
