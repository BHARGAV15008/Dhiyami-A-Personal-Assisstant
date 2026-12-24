/**
 * Local MediaPipe 478-point 3D FaceLandmarker biometric identity & API client.
 * Extracts a rotation-, scale-, and translation-invariant 40-D craniofacial
 * geometry descriptor + cropped face patch for owner verification.
 */
import { authHeaders } from './api';
import { hub } from './phone';

export type FacePt = { x: number; y: number; z?: number };

export type BiometricAuthMode =
  | 'off'
  | 'voice_or_face'
  | 'voice_only'
  | 'face_only'
  | 'voice_and_face';

export interface BiometricAuditItem {
  ts: number;
  time: string;
  channel: string;
  allowed: boolean;
  score: number | null;
  detail: string;
}

export interface BiometricAuthStatus {
  ok: boolean;
  ownerName: string;
  authMode: BiometricAuthMode;
  gateGestures: boolean;
  gateVoice: boolean;
  gateChat: boolean;
  voiceThreshold: number;
  faceThreshold: number;
  leaseSeconds: number;
  manualLocked: boolean;
  voiceEnrolled: boolean;
  voiceEnrolledAt: string | null;
  faceEnrolled: boolean;
  faceEnrolledAt: string | null;
  voiceVerified: boolean;
  faceVerified: boolean;
  lastVoiceScore: number | null;
  lastFaceScore: number | null;
  authorized: boolean;
  reason: string;
  lines: string[];
  auditLog: BiometricAuditItem[];
}

export interface LocalFaceTracker {
  detect: (video: HTMLVideoElement, timestampMs: number) => FacePt[] | null;
  close: () => void;
}

function dist3(a: FacePt, b: FacePt): number {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
}

// Curated pairwise craniofacial ratios across 478 MediaPipe FaceMesh landmarks:
// eye corners, pupils/iris-adjacent, brows, nose ridge/wings, lips, cheeks, jawline, chin.
const FACE_PAIR_LANDMARKS: ReadonlyArray<readonly [number, number]> = [
  [33, 133],   // left eye width
  [362, 263],  // right eye width
  [133, 362],  // inner-eye intercanthal span
  [33, 263],   // outer-eye biocular span
  [159, 145],  // left eye vertical opening
  [386, 374],  // right eye vertical opening
  [70, 159],   // left brow-to-lid height
  [300, 386],  // right brow-to-lid height
  [105, 168],  // left mid-brow to nasion
  [334, 168],  // right mid-brow to nasion
  [70, 105],   // left brow inner segment
  [300, 334],  // right brow inner segment
  [168, 6],    // upper nasal bridge
  [6, 1],      // nasal bridge to tip
  [168, 1],    // full nose bridge length
  [1, 2],      // nose tip to subnasale
  [98, 327],   // alar base nostril width
  [129, 358],  // wide nostril wing span
  [2, 0],      // philtrum length
  [61, 291],   // mouth corner width
  [0, 17],     // total lip height
  [13, 14],    // inner lip aperture
  [61, 1],     // left mouth corner to nose tip
  [291, 1],    // right mouth corner to nose tip
  [33, 61],    // left outer eye to mouth corner
  [263, 291],  // right outer eye to mouth corner
  [123, 352],  // bizygomatic cheekbone width
  [50, 280],   // mid-cheek width
  [172, 397],  // bigonial jaw width
  [234, 454],  // temple / ear-anchor facial width
  [168, 152],  // upper face nasion to chin height
  [1, 152],    // lower face nose tip to chin height
  [17, 152],   // lower lip to menton chin
  [50, 1],     // left cheek to nose tip
  [280, 1],    // right cheek to nose tip
  [172, 152],  // left jaw to chin edge
  [397, 152],  // right jaw to chin edge
  [10, 168],   // forehead trichion to nasion
  [10, 152],   // total craniofacial vertical height
  [234, 1],    // left lateral depth-weighted span to nose
];

/**
 * Convert 478 MediaPipe 3D facial landmarks into a roll-, translation-, and scale-invariant
 * 40-dimensional unit identity embedding.
 */
export function extractFaceDescriptor(landmarks: FacePt[]): number[] | null {
  if (!landmarks || landmarks.length < 468) return null;
  const le = landmarks[33];
  const re = landmarks[263];
  const anchor = landmarks[168];
  const eyeSpan = dist3(le, re);
  if (eyeSpan < 0.03) return null;

  // Align horizontal eye roll angle so slight head tilt leaves normalized coordinates stable
  const roll = -Math.atan2(re.y - le.y, re.x - le.x);
  const cosR = Math.cos(roll);
  const sinR = Math.sin(roll);

  const aligned = (pt: FacePt): FacePt => {
    const dx = (pt.x - anchor.x) / eyeSpan;
    const dy = (pt.y - anchor.y) / eyeSpan;
    const dz = ((pt.z ?? 0) - (anchor.z ?? 0)) / eyeSpan;
    return {
      x: dx * cosR - dy * sinR,
      y: dx * sinR + dy * cosR,
      z: dz,
    };
  };

  const vec: number[] = [];
  for (const [iA, iB] of FACE_PAIR_LANDMARKS) {
    const a = aligned(landmarks[iA]);
    const b = aligned(landmarks[iB]);
    vec.push(dist3(a, b));
  }

  // Mean-center + L2 normalize (Pearson geometric signature) so positive distances
  // spread across [-1, 1] and strongly separate different facial proportions
  const mean = vec.reduce((s, v) => s + v, 0) / vec.length;
  const centered = vec.map((v) => v - mean);
  const norm = Math.hypot(...centered);
  if (norm < 1e-8) return null;
  return centered.map((v) => Number((v / norm).toFixed(6)));
}

/**
 * Crop normalized square face ROI (96x96 JPEG) for secondary backend appearance matching.
 */
export function cropFacePatchDataUrl(video: HTMLVideoElement, landmarks: FacePt[]): string | undefined {
  if (!video.videoWidth || !video.videoHeight || landmarks.length < 468) return undefined;
  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  for (let i = 0; i < 468; i += 4) {
    const p = landmarks[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const padX = (maxX - minX) * 0.12;
  const padY = (maxY - minY) * 0.12;
  const sx = Math.max(0, (minX - padX) * video.videoWidth);
  const sy = Math.max(0, (minY - padY) * video.videoHeight);
  const sw = Math.max(16, Math.min(video.videoWidth - sx, (maxX - minX + padX * 2) * video.videoWidth));
  const sh = Math.max(16, Math.min(video.videoHeight - sy, (maxY - minY + padY * 2) * video.videoHeight));

  const c = document.createElement('canvas');
  c.width = 96;
  c.height = 96;
  const ctx = c.getContext('2d');
  if (!ctx) return undefined;
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, 96, 96);
  return c.toDataURL('image/jpeg', 0.85);
}

/**
 * Initialize local MediaPipe FaceLandmarker using /mediapipe/ assets (no cloud calls).
 */
export async function createLocalFaceTracker(): Promise<LocalFaceTracker> {
  const bundleUrl = '/mediapipe/vision_bundle.mjs';
  const vision = (await import(/* @vite-ignore */ bundleUrl)) as {
    FilesetResolver: { forVisionTasks: (wasmPath: string) => Promise<unknown> };
    FaceLandmarker: {
      createFromOptions: (
        fileset: unknown,
        options: Record<string, unknown>,
      ) => Promise<{
        detectForVideo: (
          video: HTMLVideoElement,
          timestampMs: number,
        ) => { faceLandmarks?: Array<Array<FacePt>> };
        close: () => void;
      }>;
    };
  };
  const fileset = await vision.FilesetResolver.forVisionTasks('/mediapipe/wasm');
  const landmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
    baseOptions: {
      modelAssetPath: '/mediapipe/face_landmarker.task',
      delegate: 'CPU',
    },
    runningMode: 'VIDEO',
    numFaces: 1,
    minFaceDetectionConfidence: 0.55,
    minFacePresenceConfidence: 0.55,
    minTrackingConfidence: 0.55,
  });

  let lastVideoTime = -1;
  let lastTs = 0;

  return {
    detect(video: HTMLVideoElement, timestampMs: number): FacePt[] | null {
      if (video.currentTime === lastVideoTime) return null;
      lastVideoTime = video.currentTime;
      const safeTs = Math.max(lastTs + 1, Math.round(timestampMs));
      lastTs = safeTs;
      const res = landmarker.detectForVideo(video, safeTs);
      const face = res.faceLandmarks?.[0];
      return face && face.length >= 468 ? face : [];
    },
    close() {
      try {
        landmarker.close();
      } catch {
        // ignore close races
      }
    },
  };
}

export async function fetchBiometricStatus(): Promise<BiometricAuthStatus | null> {
  try {
    const r = await fetch(`${hub()}/v1/dhiyami/auth/status`, { headers: authHeaders() });
    if (!r.ok) return null;
    return (await r.json()) as BiometricAuthStatus;
  } catch {
    return null;
  }
}

export async function updateBiometricPolicy(
  patch: Partial<{
    ownerName: string;
    authMode: BiometricAuthMode;
    gateGestures: boolean;
    gateVoice: boolean;
    gateChat: boolean;
    voiceThreshold: number;
    faceThreshold: number;
    leaseSeconds: number;
    lockNow: boolean;
  }>,
): Promise<BiometricAuthStatus | null> {
  const r = await fetch(`${hub()}/v1/dhiyami/auth/policy`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  if (!r.ok) return null;
  return (await r.json()) as BiometricAuthStatus;
}

export async function enrollFaceSamples(
  samples: Array<{ descriptor: number[]; imageDataUrl?: string }>,
  ownerName?: string,
): Promise<BiometricAuthStatus> {
  const r = await fetch(`${hub()}/v1/dhiyami/auth/face`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ samples, ownerName }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.detail || `Face enrollment failed (${r.status})`);
  return data as BiometricAuthStatus;
}

export async function verifyFaceSample(
  descriptor: number[] | null,
  imageDataUrl?: string,
  present = true,
): Promise<{
  owner: boolean;
  enrolled?: boolean;
  present?: boolean;
  authorized?: boolean;
  score?: number | null;
  reason?: string;
}> {
  const r = await fetch(`${hub()}/v1/dhiyami/auth/face/check`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ descriptor, imageDataUrl, present }),
  });
  if (!r.ok) return { owner: false, authorized: false, reason: `HTTP ${r.status}` };
  return r.json();
}

export async function forgetFaceProfile(): Promise<BiometricAuthStatus | null> {
  const r = await fetch(`${hub()}/v1/dhiyami/auth/face`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  if (!r.ok) return null;
  return (await r.json()) as BiometricAuthStatus;
}
