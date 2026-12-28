export type FileCategory = 'folder' | 'code' | 'config' | 'data' | 'docs' | 'media' | 'other';

export interface HotRegionBox {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  w: number; // normalized 0..1
  h: number; // normalized 0..1
  intensity: number; // 0..1
  label: string;
}

export interface FrameActivityStats {
  avgLuminance: number;
  contrastEnergy: number;
  motionDeltaPct: number;
  dominantTone: 'dark' | 'balanced' | 'bright';
  hotBoxes: HotRegionBox[];
  lumaSnapshot: Uint8Array;
}

export interface ScanIntentResult {
  matched: boolean;
  target: 'window' | 'files' | 'system' | null;
  label: string;
}

const CODE_EXTS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go', '.rs', '.java',
  '.c', '.cpp', '.h', '.cs', '.rb', '.php', '.sh', '.css', '.scss', '.html', '.sql', '.vue', '.svelte',
]);
const CONFIG_EXTS = new Set(['.json', '.yaml', '.yml', '.toml', '.ini', '.conf', '.lock', '.xml']);
const DATA_EXTS = new Set(['.csv', '.tsv', '.sqlite', '.db', '.parquet', '.log']);
const DOC_EXTS = new Set(['.md', '.mdx', '.txt', '.pdf', '.doc', '.docx', '.rtf']);
const MEDIA_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.ico', '.mp3', '.wav', '.ogg', '.mp4', '.webm', '.woff', '.woff2',
]);

export function classifyFileCategory(name: string, isDir: boolean): FileCategory {
  if (isDir) return 'folder';
  const dot = name.lastIndexOf('.');
  const ext = dot >= 0 ? name.slice(dot).toLowerCase() : '';
  if (CODE_EXTS.has(ext)) return 'code';
  if (CONFIG_EXTS.has(ext)) return 'config';
  if (DATA_EXTS.has(ext)) return 'data';
  if (DOC_EXTS.has(ext)) return 'docs';
  if (MEDIA_EXTS.has(ext)) return 'media';
  return 'other';
}

const PROTECTED_ROOT_NAMES = new Set([
  '.env',
  '.env.local',
  '.env.example',
  '.git',
  'node_modules',
  'package.json',
  'package-lock.json',
  'server.ts',
  'tsconfig.json',
  'vite.config.ts',
  'metadata.json',
  'index.html',
]);

export function isProtectedWorkspacePath(relPath: string): boolean {
  const clean = (relPath || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!clean) return true; // Root itself is protected
  const parts = clean.split('/');
  const first = parts[0];
  if (PROTECTED_ROOT_NAMES.has(first) && parts.length === 1) return true;
  if (first === '.git' || first === 'node_modules') return true;
  if (clean === 'data' || clean === 'data/dhiyami-store.json') return true;
  if (parts.some((p) => p === '.env' || p.startsWith('.env.'))) return true;
  return false;
}

export function isSensitiveHiddenName(name: string): boolean {
  const lower = (name || '').toLowerCase();
  return (
    lower === '.env' ||
    lower.startsWith('.env.') ||
    lower.endsWith('.pem') ||
    lower.endsWith('.key') ||
    lower === 'id_rsa' ||
    lower === 'id_ed25519' ||
    lower.includes('credentials') ||
    lower === '.git'
  );
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function validateSafeSegmentName(name: string): { ok: boolean; error?: string } {
  const trimmed = (name || '').trim();
  if (!trimmed) return { ok: false, error: 'Name cannot be empty.' };
  if (trimmed.length > 100) return { ok: false, error: 'Name is too long (max 100 chars).' };
  if (trimmed === '.' || trimmed === '..') return { ok: false, error: 'Invalid name.' };
  if (/[\\/\0:*?"<>|]/.test(trimmed)) {
    return { ok: false, error: 'Name contains unsupported path characters.' };
  }
  return { ok: true };
}

/**
 * Detects natural-language English or Hinglish scan intents so Assistant and Command Palette
 * can route straight into the Live PC & Screen Scanner.
 */
export function detectScanIntent(rawInput: string): ScanIntentResult {
  const text = (rawInput || '').trim().toLowerCase().replace(/^\/+/, '');
  if (!text) return { matched: false, target: null, label: '' };

  if (
    /\b(scan\s+(?:current|active|live|my|open)\s+(?:window|windows|tab|tabs|screen|desktop|app))\b/.test(text) ||
    /\b(scan\s+screen|scan\s+window|scan\s+windows|screen\s+scan|window\s+scan|current\s+window\s+scan)\b/.test(text)
  ) {
    return { matched: true, target: 'window', label: 'Live Window & Screen Scanner' };
  }

  if (
    /\b(scan\s+(?:pc\s+)?(?:files|folder|folders|directory|directories|disk|workspace))\b/.test(text) ||
    /\b(files?\s+scan|folder\s+scan|directory\s+scan)\b/.test(text)
  ) {
    return { matched: true, target: 'files', label: 'PC Files & Directory Scanner' };
  }

  if (
    /\b(scan\s+(?:os|system|processes|running\s+apps|background|running\s+windows))\b/.test(text) ||
    /\b(list\s+running\s+windows|show\s+running\s+windows|system\s+scan)\b/.test(text)
  ) {
    return { matched: true, target: 'system', label: 'OS Windows & Process Scanner' };
  }

  return { matched: false, target: null, label: '' };
}

/**
 * Computes real on-device pixel telemetry from a downsampled RGBA frame buffer
 * so the live screen scanner displays grounded luminance, contrast, motion delta,
 * and active content bounding boxes.
 */
export function computeFrameActivityStats(
  prevLuma: Uint8Array | null,
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): FrameActivityStats {
  const totalPixels = Math.max(1, width * height);
  const luma = new Uint8Array(totalPixels);
  let sumLuma = 0;
  let sumDiff = 0;
  let diffCount = 0;

  for (let i = 0; i < totalPixels; i++) {
    const o = i * 4;
    const y = Math.round(0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2]);
    luma[i] = y;
    sumLuma += y;
    if (prevLuma && prevLuma.length === totalPixels) {
      sumDiff += Math.abs(y - prevLuma[i]);
      diffCount += 1;
    }
  }

  const avgLuma255 = sumLuma / totalPixels;
  const avgLuminance = Number(((avgLuma255 / 255) * 100).toFixed(1));
  const motionDeltaPct =
    diffCount > 0 ? Number(Math.min(100, (sumDiff / diffCount / 42) * 100).toFixed(1)) : 0;

  // Divide frame into a 4x3 grid and compute local edge/contrast energy
  const cols = 4;
  const rows = 3;
  const cellW = Math.max(1, Math.floor(width / cols));
  const cellH = Math.max(1, Math.floor(height / rows));
  let totalEdge = 0;
  let edgeSamples = 0;
  const cells: Array<{ gx: number; gy: number; energy: number; motion: number }> = [];

  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      let cellEdge = 0;
      let cellMotion = 0;
      let count = 0;
      const startY = gy * cellH;
      const startX = gx * cellW;
      const endY = gy === rows - 1 ? height : startY + cellH;
      const endX = gx === cols - 1 ? width : startX + cellW;

      for (let y = startY; y < endY - 1; y++) {
        for (let x = startX; x < endX - 1; x++) {
          const idx = y * width + x;
          const dx = Math.abs(luma[idx] - luma[idx + 1]);
          const dy = Math.abs(luma[idx] - luma[idx + width]);
          const e = dx + dy;
          cellEdge += e;
          totalEdge += e;
          edgeSamples += 1;
          if (prevLuma && prevLuma.length === totalPixels) {
            cellMotion += Math.abs(luma[idx] - prevLuma[idx]);
          }
          count += 1;
        }
      }

      cells.push({
        gx,
        gy,
        energy: count > 0 ? cellEdge / count : 0,
        motion: count > 0 ? cellMotion / count : 0,
      });
    }
  }

  const contrastEnergy =
    edgeSamples > 0 ? Number(Math.min(100, (totalEdge / edgeSamples / 45) * 100).toFixed(1)) : 0;

  const maxEnergy = Math.max(...cells.map((c) => c.energy + c.motion * 1.4), 1);
  const hotBoxes: HotRegionBox[] = cells
    .map((c) => ({ ...c, combined: c.energy + c.motion * 1.4 }))
    .filter((c) => c.combined > maxEnergy * 0.52 && c.combined > 8)
    .sort((a, b) => b.combined - a.combined)
    .slice(0, 4)
    .map((c, idx) => ({
      x: Number((c.gx / cols).toFixed(3)),
      y: Number((c.gy / rows).toFixed(3)),
      w: Number((1 / cols).toFixed(3)),
      h: Number((1 / rows).toFixed(3)),
      intensity: Number(Math.min(1, c.combined / maxEnergy).toFixed(2)),
      label: c.motion > 12 ? `Motion zone ${idx + 1}` : `UI cluster ${idx + 1}`,
    }));

  const dominantTone: FrameActivityStats['dominantTone'] =
    avgLuminance < 30 ? 'dark' : avgLuminance > 72 ? 'bright' : 'balanced';

  return {
    avgLuminance,
    contrastEnergy,
    motionDeltaPct,
    dominantTone,
    hotBoxes,
    lumaSnapshot: luma,
  };
}
