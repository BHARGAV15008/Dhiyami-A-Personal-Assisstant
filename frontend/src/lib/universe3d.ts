export type CameraPresetId = 'universe' | 'top' | 'side' | 'front' | 'iso';

export interface Camera3D {
  yaw: number;
  pitch: number;
  panX: number;
  panY: number;
  zoom: number;
  targetYaw: number | null;
  targetPitch: number | null;
  targetPanX: number | null;
  targetPanY: number | null;
  targetZoom: number | null;
}

export interface Star3D {
  x: number;
  y: number;
  z: number;
  size: number;
  twinkle: number;
  color: string;
}

export interface BigBangWave {
  bornMs: number;
  maxRadius: number;
  color: string;
}

export const CAMERA_PRESETS: Record<
  CameraPresetId,
  { label: string; yaw: number; pitch: number; zoom?: number }
> = {
  universe: { label: 'Universe', yaw: 0.42, pitch: 0.34 },
  top: { label: 'Top', yaw: 0.0, pitch: Math.PI / 2 - 0.02 },
  side: { label: 'Side', yaw: Math.PI / 2, pitch: 0.04 },
  front: { label: 'Front', yaw: 0.0, pitch: 0.0 },
  iso: { label: 'Iso', yaw: Math.PI / 4, pitch: Math.atan(1 / Math.SQRT2) },
};

export function createCamera3D(initialZoom = 1.0): Camera3D {
  return {
    yaw: 0.42,
    pitch: 0.34,
    panX: 0,
    panY: 0,
    zoom: initialZoom,
    targetYaw: null,
    targetPitch: null,
    targetPanX: null,
    targetPanY: null,
    targetZoom: null,
  };
}

export function applyPreset(cam: Camera3D, preset: CameraPresetId, baseZoom = 1.0) {
  const cfg = CAMERA_PRESETS[preset];
  cam.targetYaw = cfg.yaw;
  cam.targetPitch = cfg.pitch;
  cam.targetPanX = 0;
  cam.targetPanY = 0;
  if (preset === 'universe') {
    cam.targetZoom = baseZoom;
  }
}

export function stepCamera3D(cam: Camera3D): boolean {
  let changed = false;
  const lerp = 0.14;
  if (cam.targetYaw !== null) {
    const d = cam.targetYaw - cam.yaw;
    if (Math.abs(d) < 0.002) {
      cam.yaw = cam.targetYaw;
      cam.targetYaw = null;
    } else {
      cam.yaw += d * lerp;
      changed = true;
    }
  }
  if (cam.targetPitch !== null) {
    const d = cam.targetPitch - cam.pitch;
    if (Math.abs(d) < 0.002) {
      cam.pitch = cam.targetPitch;
      cam.targetPitch = null;
    } else {
      cam.pitch += d * lerp;
      changed = true;
    }
  }
  if (cam.targetPanX !== null) {
    const d = cam.targetPanX - cam.panX;
    if (Math.abs(d) < 0.4) {
      cam.panX = cam.targetPanX;
      cam.targetPanX = null;
    } else {
      cam.panX += d * lerp;
      changed = true;
    }
  }
  if (cam.targetPanY !== null) {
    const d = cam.targetPanY - cam.panY;
    if (Math.abs(d) < 0.4) {
      cam.panY = cam.targetPanY;
      cam.targetPanY = null;
    } else {
      cam.panY += d * lerp;
      changed = true;
    }
  }
  if (cam.targetZoom !== null) {
    const d = cam.targetZoom - cam.zoom;
    if (Math.abs(d) < 0.005) {
      cam.zoom = cam.targetZoom;
      cam.targetZoom = null;
    } else {
      cam.zoom += d * lerp;
      changed = true;
    }
  }
  return changed;
}

export function generateStarfield(count = 360, accentColor = '#38bdf8'): Star3D[] {
  const stars: Star3D[] = [];
  const palette = ['#ffffff', '#cbd5e1', '#bae6fd', '#fde68a', '#fda4af', accentColor];
  for (let i = 0; i < count; i += 1) {
    // Deterministic quasi-random distribution spanning deep widescreen 3D space
    const u = ((i * 0.61803398875) % 1) * 2 - 1;
    const theta = i * 2.399963229728653;
    const rad = 210 + ((i * 113) % 760);
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    stars.push({
      x: Math.cos(theta) * s * rad,
      y: u * rad,
      z: Math.sin(theta) * s * rad,
      size: 0.7 + ((i * 13) % 19) / 10,
      twinkle: i * 0.7,
      color: palette[i % palette.length],
    });
  }
  return stars;
}

export function fibonacciSpherePoint(
  index: number,
  total: number,
  radius: number,
  swirlAngle = 0,
): { x: number; y: number; z: number } {
  const n = Math.max(1, total);
  // Golden-angle Fibonacci distribution across full 3D sphere
  const yNorm = n === 1 ? 0 : 1 - (index / (n - 1)) * 2;
  const clampedY = Math.max(-0.92, Math.min(0.92, yNorm));
  const ringR = Math.sqrt(Math.max(0, 1 - clampedY * clampedY));
  const theta = index * 2.399963229728653 + swirlAngle;
  return {
    x: Math.cos(theta) * ringR * radius,
    y: clampedY * radius,
    z: Math.sin(theta) * ringR * radius,
  };
}

export function rotatePoint3D(
  px: number,
  py: number,
  pz: number,
  yaw: number,
  pitch: number,
): { x: number; y: number; z: number } {
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);

  // Rotate around Y axis (yaw)
  const x1 = px * cosY - pz * sinY;
  const z1 = px * sinY + pz * cosY;

  // Rotate around X axis (pitch)
  const y2 = py * cosP - z1 * sinP;
  const z2 = py * sinP + z1 * cosP;

  return { x: x1, y: y2, z: z2 };
}

export function projectPoint3D(
  rx: number,
  ry: number,
  rz: number,
  cx: number,
  cy: number,
  baseScale: number,
  fov = 760,
): { x: number; y: number; z: number; scale: number; visible: boolean } {
  const depth = fov + rz;
  if (depth < 70) {
    return { x: cx, y: cy, z: rz, scale: 0, visible: false };
  }
  const scale = (fov / depth) * baseScale;
  return {
    x: cx + rx * scale,
    y: cy + ry * scale,
    z: rz,
    scale,
    visible: true,
  };
}

/**
 * Draws 3D celestial meridian/equatorial rings + Big Bang nebula corona
 */
export function drawUniverseBackdrop(
  ctx: CanvasRenderingContext2D,
  stars: Star3D[],
  cam: Camera3D,
  w: number,
  h: number,
  timeSec: number,
  accent: string,
  dimFactor = 1,
  drawCenterCore = true,
  originX?: number,
  originY?: number,
) {
  const cx = (originX ?? w * 0.5) + cam.panX;
  const cy = (originY ?? h * 0.5) + cam.panY;
  const baseScale = (Math.min(w, h) / 720) * cam.zoom;

  // Deep cosmic nebula aura spanning full viewport around the Big Bang singularity
  if (drawCenterCore) {
    ctx.save();
    ctx.globalAlpha = 0.24 * dimFactor;
    const neb = ctx.createRadialGradient(cx, cy, 4, cx, cy, Math.max(w, h) * 0.58 * Math.min(1.6, cam.zoom));
    neb.addColorStop(0, accent);
    neb.addColorStop(0.42, 'rgba(56, 189, 248, 0.18)');
    neb.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = neb;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  // 3D Starfield with parallax depth & twinkle
  ctx.save();
  for (let i = 0; i < stars.length; i += 1) {
    const st = stars[i];
    const r = rotatePoint3D(st.x, st.y, st.z, cam.yaw * 0.85, cam.pitch * 0.85);
    const p = projectPoint3D(r.x, r.y, r.z, cx, cy, baseScale, 820);
    if (!p.visible || p.x < -10 || p.x > w + 10 || p.y < -10 || p.y > h + 10) continue;
    const twinkle = 0.45 + 0.55 * Math.sin(timeSec * 1.8 + st.twinkle);
    ctx.globalAlpha = Math.max(0.08, Math.min(0.9, twinkle * 0.72 * dimFactor));
    ctx.fillStyle = st.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(0.6, st.size * p.scale * 0.9), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 3D Spherical Orbital Latitude / Longitude Wireframe Cage (makes any 3D angle obvious)
  const cageRadii = [
    { r: 155, color: 'rgba(129, 140, 248, 0.22)', rot: timeSec * 0.08 },
    { r: 268, color: accent, rot: -timeSec * 0.05 },
    { r: 368, color: 'rgba(52, 211, 153, 0.18)', rot: timeSec * 0.04 },
    { r: 470, color: 'rgba(56, 189, 248, 0.11)', rot: -timeSec * 0.025 },
  ];

  const tilts: Array<[number, number]> = [
    [0, 0],
    [Math.PI / 2, 0],
    [0.35, Math.PI / 3],
    [0.18, -Math.PI / 4],
  ];

  for (let cIdx = 0; cIdx < cageRadii.length; cIdx += 1) {
    const cfg = cageRadii[cIdx];
    const tilt = tilts[cIdx];
    ctx.save();
    ctx.globalAlpha = (cIdx === 1 ? 0.26 : 0.2) * dimFactor;
    ctx.strokeStyle = cfg.color;
    ctx.lineWidth = cIdx === 1 ? 1.15 : 0.9;
    ctx.setLineDash(cIdx === 1 ? [10, 6, 3, 6] : [4, 7]);
    ctx.beginPath();
    const segs = 56;
    let started = false;
    for (let s = 0; s <= segs; s += 1) {
      const a = (s / segs) * Math.PI * 2 + cfg.rot;
      // Local circle tilted in 3D space
      const lx = Math.cos(a) * cfg.r;
      const lz = Math.sin(a) * cfg.r;
      const ly = Math.sin(a + tilt[1]) * cfg.r * Math.sin(tilt[0]) * 0.48;
      const r = rotatePoint3D(lx, ly, lz, cam.yaw, cam.pitch);
      const p = projectPoint3D(r.x, r.y, r.z, cx, cy, baseScale);
      if (!p.visible) {
        started = false;
        continue;
      }
      if (!started) {
        ctx.moveTo(p.x, p.y);
        started = true;
      } else {
        ctx.lineTo(p.x, p.y);
      }
    }
    ctx.stroke();
    ctx.restore();
  }
}
