import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  classifyFileCategory,
  isProtectedWorkspacePath,
  isSensitiveHiddenName,
  validateSafeSegmentName,
  type FileCategory,
} from '../shared/pcScanner';
import { identifySoftwareApp, type SoftwareAppBadge } from '../shared/softwareIcons';

export const WORKSPACE_ROOT = path.resolve(process.cwd());

const SKIP_DEEP_DIRS = new Set(['node_modules', '.git', 'dist', '.playwright-cli']);

export interface PcDirectoryEntry {
  name: string;
  relativePath: string;
  isDir: boolean;
  sizeBytes: number;
  ext: string;
  category: FileCategory;
  modifiedAt: string;
  protected: boolean;
  sensitive: boolean;
  childrenCount?: number;
  skippedDeep?: boolean;
}

export interface PcDirectoryReport {
  rootName: string;
  currentPath: string;
  breadcrumbs: Array<{ label: string; path: string }>;
  entries: PcDirectoryEntry[];
  categoryBreakdown: Array<{ category: FileCategory; bytes: number; count: number; pct: number }>;
  largestFiles: Array<{ name: string; relativePath: string; sizeBytes: number; category: FileCategory }>;
  totalFiles: number;
  totalDirs: number;
  totalBytes: number;
  emptyFilesCount: number;
  scanDurationMs: number;
}

export interface DesktopWindowInfo {
  id: string;
  title: string;
  appClass: string;
  x: number;
  y: number;
  width: number;
  height: number;
  active: boolean;
}

export interface LiveProcessWindowRow {
  pid: number;
  name: string;
  cpuPct: number;
  memPct: number;
  rssBytes: number;
  elapsed: string;
  badge: SoftwareAppBadge;
}

export interface LiveOsWindowsReport {
  capturedAt: string;
  hostname: string;
  platform: string;
  arch: string;
  release: string;
  uptimeSeconds: number;
  displayServer: 'x11' | 'wayland' | 'headless';
  displayNote: string;
  cpuUsagePct: number;
  memoryUsagePct: number;
  memoryUsedBytes: number;
  memoryTotalBytes: number;
  desktopWindows: DesktopWindowInfo[];
  processes: LiveProcessWindowRow[];
}

export function resolveSafeWorkspacePath(relPath: string): {
  absPath: string;
  normalizedRel: string;
} {
  if (relPath.includes('\0')) {
    throw new Error('Invalid path.');
  }
  const cleaned = (relPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .trim();

  const candidate = path.resolve(WORKSPACE_ROOT, cleaned);
  if (candidate !== WORKSPACE_ROOT && !candidate.startsWith(WORKSPACE_ROOT + path.sep)) {
    throw new Error('Path escapes workspace boundary.');
  }

  // Resolve symlinks if the path already exists
  if (fs.existsSync(candidate)) {
    const realRoot = fs.realpathSync(WORKSPACE_ROOT);
    const realTarget = fs.realpathSync(candidate);
    if (realTarget !== realRoot && !realTarget.startsWith(realRoot + path.sep)) {
      throw new Error('Symlink target escapes workspace boundary.');
    }
  }

  const normalizedRel = path.relative(WORKSPACE_ROOT, candidate).replace(/\\/g, '/');
  return { absPath: candidate, normalizedRel };
}

function estimateDirSizeShallow(dirAbs: string, maxFiles = 200): { bytes: number; children: number; skipped: boolean } {
  const baseName = path.basename(dirAbs);
  if (SKIP_DEEP_DIRS.has(baseName)) {
    try {
      const items = fs.readdirSync(dirAbs);
      return { bytes: 0, children: items.length, skipped: true };
    } catch {
      return { bytes: 0, children: 0, skipped: true };
    }
  }

  let bytes = 0;
  let seen = 0;
  let children = 0;
  const stack: Array<{ p: string; depth: number }> = [{ p: dirAbs, depth: 0 }];

  while (stack.length > 0 && seen < maxFiles) {
    const current = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current.p, { withFileTypes: true });
    } catch {
      continue;
    }
    if (current.depth === 0) children = entries.length;
    for (const ent of entries) {
      if (seen >= maxFiles) break;
      const full = path.join(current.p, ent.name);
      if (ent.isDirectory()) {
        if (!SKIP_DEEP_DIRS.has(ent.name) && current.depth < 3) {
          stack.push({ p: full, depth: current.depth + 1 });
        }
      } else if (ent.isFile()) {
        try {
          bytes += fs.statSync(full).size;
          seen += 1;
        } catch {
          // Skip unreadable files
        }
      }
    }
  }
  return { bytes, children, skipped: false };
}

export function listDirectoryReport(relPath = ''): PcDirectoryReport {
  const started = Date.now();
  const { absPath, normalizedRel } = resolveSafeWorkspacePath(relPath);
  if (!fs.existsSync(absPath) || !fs.statSync(absPath).isDirectory()) {
    throw new Error('Directory not found.');
  }

  const dirents = fs.readdirSync(absPath, { withFileTypes: true });
  const entries: PcDirectoryEntry[] = [];
  const catTotals = new Map<FileCategory, { bytes: number; count: number }>();
  let totalFiles = 0;
  let totalDirs = 0;
  let totalBytes = 0;
  let emptyFilesCount = 0;

  for (const ent of dirents.slice(0, 250)) {
    const full = path.join(absPath, ent.name);
    const entryRel = path.relative(WORKSPACE_ROOT, full).replace(/\\/g, '/');
    const isDir = ent.isDirectory();
    let sizeBytes = 0;
    let modifiedAt = new Date().toISOString();
    let childrenCount: number | undefined;
    let skippedDeep = false;

    try {
      const st = fs.statSync(full);
      modifiedAt = st.mtime.toISOString();
      if (isDir) {
        totalDirs += 1;
        const est = estimateDirSizeShallow(full);
        sizeBytes = est.bytes;
        childrenCount = est.children;
        skippedDeep = est.skipped;
      } else {
        totalFiles += 1;
        sizeBytes = st.size;
        if (sizeBytes === 0) emptyFilesCount += 1;
      }
    } catch {
      continue;
    }

    const category = classifyFileCategory(ent.name, isDir);
    const dot = ent.name.lastIndexOf('.');
    const ext = !isDir && dot >= 0 ? ent.name.slice(dot).toLowerCase() : '';
    totalBytes += sizeBytes;

    const bucket = catTotals.get(category) ?? { bytes: 0, count: 0 };
    bucket.bytes += sizeBytes;
    bucket.count += 1;
    catTotals.set(category, bucket);

    entries.push({
      name: ent.name,
      relativePath: entryRel,
      isDir,
      sizeBytes,
      ext,
      category,
      modifiedAt,
      protected: isProtectedWorkspacePath(entryRel),
      sensitive: isSensitiveHiddenName(ent.name),
      childrenCount,
      skippedDeep,
    });
  }

  entries.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    if (b.sizeBytes !== a.sizeBytes) return b.sizeBytes - a.sizeBytes;
    return a.name.localeCompare(b.name);
  });

  const denom = Math.max(1, totalBytes);
  const categoryBreakdown = Array.from(catTotals.entries())
    .map(([category, v]) => ({
      category,
      bytes: v.bytes,
      count: v.count,
      pct: Number(((v.bytes / denom) * 100).toFixed(1)),
    }))
    .sort((a, b) => b.bytes - a.bytes);

  const largestFiles = entries
    .filter((e) => !e.isDir)
    .sort((a, b) => b.sizeBytes - a.sizeBytes)
    .slice(0, 5)
    .map((e) => ({
      name: e.name,
      relativePath: e.relativePath,
      sizeBytes: e.sizeBytes,
      category: e.category,
    }));

  const parts = normalizedRel ? normalizedRel.split('/') : [];
  const breadcrumbs: Array<{ label: string; path: string }> = [{ label: 'Workspace', path: '' }];
  let accum = '';
  for (const part of parts) {
    accum = accum ? `${accum}/${part}` : part;
    breadcrumbs.push({ label: part, path: accum });
  }

  return {
    rootName: path.basename(WORKSPACE_ROOT) || 'workspace',
    currentPath: normalizedRel,
    breadcrumbs,
    entries,
    categoryBreakdown,
    largestFiles,
    totalFiles,
    totalDirs,
    totalBytes,
    emptyFilesCount,
    scanDurationMs: Date.now() - started,
  };
}

export function readSafeTextPreview(relPath: string): {
  name: string;
  relativePath: string;
  sizeBytes: number;
  content: string;
  truncated: boolean;
} {
  const { absPath, normalizedRel } = resolveSafeWorkspacePath(relPath);
  const name = path.basename(absPath);
  if (isSensitiveHiddenName(name)) {
    throw new Error('This file is protected because it may contain sensitive credentials.');
  }
  if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
    throw new Error('File not found.');
  }
  const st = fs.statSync(absPath);
  if (st.size > 160 * 1024) {
    throw new Error('Preview is limited to files under 160 KB.');
  }
  const buf = fs.readFileSync(absPath);
  const sampleLen = Math.min(buf.length, 512);
  let nonPrintable = 0;
  for (let i = 0; i < sampleLen; i++) {
    const b = buf[i];
    if (b === 0) {
      throw new Error('Binary files cannot be previewed as text.');
    }
    if (b < 9 || (b > 13 && b < 32)) nonPrintable += 1;
  }
  if (sampleLen > 0 && nonPrintable / sampleLen > 0.15) {
    throw new Error('Binary files cannot be previewed as text.');
  }

  const text = buf.toString('utf8');
  const lines = text.split('\n');
  const truncated = lines.length > 260;
  return {
    name,
    relativePath: normalizedRel,
    sizeBytes: st.size,
    content: truncated ? lines.slice(0, 260).join('\n') : text,
    truncated,
  };
}

export function createSafeFolder(parentRelPath: string, folderName: string): { relativePath: string } {
  const check = validateSafeSegmentName(folderName);
  if (!check.ok) throw new Error(check.error || 'Invalid folder name.');
  const { absPath: parentAbs } = resolveSafeWorkspacePath(parentRelPath);
  if (!fs.existsSync(parentAbs) || !fs.statSync(parentAbs).isDirectory()) {
    throw new Error('Parent directory not found.');
  }
  const target = path.join(parentAbs, folderName.trim());
  if (fs.existsSync(target)) {
    throw new Error('An item with that name already exists.');
  }
  const targetRel = path.relative(WORKSPACE_ROOT, target).replace(/\\/g, '/');
  if (isProtectedWorkspacePath(targetRel)) {
    throw new Error('Cannot create folders in a protected location.');
  }
  fs.mkdirSync(target, { recursive: false });
  return { relativePath: targetRel };
}

export function renameSafeItem(relPath: string, newName: string): { relativePath: string } {
  const check = validateSafeSegmentName(newName);
  if (!check.ok) throw new Error(check.error || 'Invalid name.');
  const { absPath, normalizedRel } = resolveSafeWorkspacePath(relPath);
  if (isProtectedWorkspacePath(normalizedRel)) {
    throw new Error('Core workspace files and secret paths are protected from renaming.');
  }
  if (!fs.existsSync(absPath)) {
    throw new Error('Item not found.');
  }
  const nextAbs = path.join(path.dirname(absPath), newName.trim());
  const nextRel = path.relative(WORKSPACE_ROOT, nextAbs).replace(/\\/g, '/');
  if (isProtectedWorkspacePath(nextRel)) {
    throw new Error('Cannot rename into a protected path name.');
  }
  if (fs.existsSync(nextAbs)) {
    throw new Error('An item with that name already exists.');
  }
  fs.renameSync(absPath, nextAbs);
  return { relativePath: nextRel };
}

export function deleteSafeItem(relPath: string): { deleted: boolean; relativePath: string } {
  const { absPath, normalizedRel } = resolveSafeWorkspacePath(relPath);
  if (isProtectedWorkspacePath(normalizedRel)) {
    throw new Error('Core workspace files and secret paths are protected from deletion.');
  }
  if (!fs.existsSync(absPath)) {
    throw new Error('Item not found.');
  }
  const st = fs.statSync(absPath);
  if (st.isDirectory()) {
    fs.rmSync(absPath, { recursive: true, force: false });
  } else {
    fs.unlinkSync(absPath);
  }
  return { deleted: true, relativePath: normalizedRel };
}

function tryListX11Windows(): Promise<DesktopWindowInfo[]> {
  return new Promise((resolve) => {
    if (!process.env.DISPLAY) {
      resolve([]);
      return;
    }
    // Safe read-only binary with fixed arguments (no shell)
    execFile('wmctrl', ['-lxG'], { timeout: 1000, maxBuffer: 64 * 1024 }, (err, stdout) => {
      if (err || !stdout) {
        resolve([]);
        return;
      }
      const windows: DesktopWindowInfo[] = [];
      for (const line of stdout.split('\n')) {
        const match = line.match(
          /^(0x[0-9a-f]+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+\S+\s+(.*)$/i
        );
        if (!match) continue;
        windows.push({
          id: match[1],
          x: Number(match[3]),
          y: Number(match[4]),
          width: Number(match[5]),
          height: Number(match[6]),
          appClass: match[7],
          title: match[8].trim().slice(0, 120) || match[7],
          active: false,
        });
      }
      resolve(windows.slice(0, 24));
    });
  });
}

function readLiveProcessesFull(): Promise<LiveProcessWindowRow[]> {
  return new Promise((resolve) => {
    // Fixed read-only args; excludes full command line so tokens/env secrets are never exposed.
    execFile(
      'ps',
      ['-eo', 'pid,pcpu,pmem,rss,etime,comm', '--sort=-pcpu'],
      { timeout: 1500, maxBuffer: 128 * 1024 },
      (err, stdout) => {
        if (err || !stdout) {
          const rss = process.memoryUsage().rss;
          resolve([
            {
              pid: process.pid,
              name: 'node',
              cpuPct: 0,
              memPct: Number(((rss / Math.max(1, os.totalmem())) * 100).toFixed(1)),
              rssBytes: rss,
              elapsed: `${Math.floor(process.uptime())}s`,
              badge: identifySoftwareApp({
                id: `proc-${process.pid}`,
                title: 'node',
                layer: 'system',
                shape: 'hexagon',
                category: 'os_process',
              }),
            },
          ]);
          return;
        }
        const rows: LiveProcessWindowRow[] = [];
        const lines = stdout.split('\n').map((l) => l.trim()).filter(Boolean);
        for (const line of lines.slice(1)) {
          const match = line.match(/^(\d+)\s+([\d.]+)\s+([\d.]+)\s+(\d+)\s+(\S+)\s+(.+)$/);
          if (!match) continue;
          const pid = Number(match[1]);
          const cpuPct = Number(match[2]);
          const memPct = Number(match[3]);
          const rssKb = Number(match[4]);
          const elapsed = match[5];
          const name = match[6].trim().slice(0, 48);
          if (!Number.isFinite(pid) || pid <= 0) continue;
          rows.push({
            pid,
            name,
            cpuPct: Number.isFinite(cpuPct) ? cpuPct : 0,
            memPct: Number.isFinite(memPct) ? memPct : 0,
            rssBytes: Number.isFinite(rssKb) ? rssKb * 1024 : 0,
            elapsed,
            badge: identifySoftwareApp({
              id: `proc-${pid}`,
              title: name,
              layer: 'system',
              shape: 'hexagon',
              category: 'os_process',
            }),
          });
          if (rows.length >= 36) break;
        }
        resolve(rows);
      }
    );
  });
}

export async function scanLiveOsWindows(): Promise<LiveOsWindowsReport> {
  const [desktopWindows, processes] = await Promise.all([
    tryListX11Windows(),
    readLiveProcessesFull(),
  ]);

  const hasWayland = Boolean(process.env.WAYLAND_DISPLAY);
  const hasX11 = Boolean(process.env.DISPLAY);
  const displayServer: LiveOsWindowsReport['displayServer'] = hasWayland
    ? 'wayland'
    : hasX11
    ? 'x11'
    : 'headless';

  const displayNote =
    desktopWindows.length > 0
      ? `Detected ${desktopWindows.length} live desktop window${desktopWindows.length === 1 ? '' : 's'} via X11.`
      : displayServer === 'headless'
      ? 'Server is running headless (no OS GUI attached). Use "Scan Active Window / Tab" above to stream and scan your real PC windows live from your browser.'
      : 'Display server detected without wmctrl window list. Use "Scan Active Window / Tab" above for live visual scanning.';

  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = Math.max(0, totalMem - freeMem);
  const cores = Math.max(1, os.cpus().length);
  const load1 = os.loadavg()[0] ?? 0;

  return {
    capturedAt: new Date().toISOString(),
    hostname: os.hostname().slice(0, 64),
    platform: os.platform(),
    arch: os.arch(),
    release: os.release(),
    uptimeSeconds: Math.floor(os.uptime()),
    displayServer,
    displayNote,
    cpuUsagePct: Number(Math.min(100, Math.max(0, (load1 / cores) * 100)).toFixed(1)),
    memoryUsagePct: Number(((usedMem / Math.max(1, totalMem)) * 100).toFixed(1)),
    memoryUsedBytes: usedMem,
    memoryTotalBytes: totalMem,
    desktopWindows,
    processes,
  };
}
