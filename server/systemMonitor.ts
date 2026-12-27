import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import type { SystemProcessItem, SystemSnapshot } from '../shared/types';

interface CpuTimesSnapshot {
  idle: number;
  total: number;
}

let lastCpuTimes: CpuTimesSnapshot | null = null;
let cachedSnapshot: SystemSnapshot | null = null;
let cachedAtMs = 0;
let refreshInFlight: Promise<SystemSnapshot> | null = null;
let monitorPaused = false;

export function isSystemMonitorPaused(): boolean {
  return monitorPaused;
}

export function setSystemMonitorPaused(paused: boolean): SystemSnapshot {
  monitorPaused = Boolean(paused);
  if (cachedSnapshot) {
    cachedSnapshot = {
      ...cachedSnapshot,
      monitorPaused,
    };
    return cachedSnapshot;
  }
  const snap = buildBaseSnapshot([
    {
      pid: process.pid,
      name: 'node (dhiyami)',
      cpuPct: 0,
      memPct: Number(((process.memoryUsage().rss / Math.max(1, os.totalmem())) * 100).toFixed(1)),
    },
  ]);
  cachedSnapshot = snap;
  return snap;
}

function readCpuTimes(): CpuTimesSnapshot {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total +=
      cpu.times.user +
      cpu.times.nice +
      cpu.times.sys +
      cpu.times.irq +
      cpu.times.idle;
  }
  return { idle, total };
}

function sampleCpuUsagePct(): number {
  const current = readCpuTimes();
  if (!lastCpuTimes) {
    lastCpuTimes = current;
    const load1 = os.loadavg()[0] ?? 0;
    const cores = Math.max(1, os.cpus().length);
    return Number(Math.min(100, Math.max(0, (load1 / cores) * 100)).toFixed(1));
  }
  const idleDelta = current.idle - lastCpuTimes.idle;
  const totalDelta = current.total - lastCpuTimes.total;
  lastCpuTimes = current;
  if (totalDelta <= 0) return 0;
  const busyPct = ((totalDelta - idleDelta) / totalDelta) * 100;
  return Number(Math.min(100, Math.max(0, busyPct)).toFixed(1));
}

function readDiskStats(): SystemSnapshot['disk'] {
  try {
    const stat = fs.statfsSync('/');
    const blockSize = Number(stat.bsize || 0);
    const totalBytes = Number(stat.blocks || 0) * blockSize;
    const freeBytes = Number(stat.bavail || stat.bfree || 0) * blockSize;
    if (totalBytes <= 0) return null;
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    const usagePct = Number(((usedBytes / totalBytes) * 100).toFixed(1));
    return { path: '/', totalBytes, usedBytes, freeBytes, usagePct };
  } catch {
    return null;
  }
}

function readNetworkSummary(): SystemSnapshot['network'] {
  const ifaces = os.networkInterfaces();
  const names = Object.keys(ifaces);
  let externalIpv4Count = 0;
  let externalIpv6Count = 0;
  let loopbackCount = 0;
  for (const name of names) {
    const list = ifaces[name] ?? [];
    for (const addr of list) {
      if (addr.internal) loopbackCount += 1;
      else if (addr.family === 'IPv4') externalIpv4Count += 1;
      else if (addr.family === 'IPv6') externalIpv6Count += 1;
    }
  }
  return {
    interfaceCount: names.length,
    externalIpv4Count,
    externalIpv6Count,
    loopbackCount,
    interfaceNames: names.slice(0, 6),
  };
}

/**
 * Safely parses `ps -eo pid,pcpu,pmem,comm --sort=-pcpu` output.
 * Intentionally excludes full command-line args so secrets/tokens are never exposed.
 */
function parsePsOutput(stdout: string): SystemProcessItem[] {
  const lines = stdout
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const items: SystemProcessItem[] = [];
  for (const line of lines.slice(1)) {
    const match = line.match(/^(\d+)\s+([\d.]+)\s+([\d.]+)\s+(.+)$/);
    if (!match) continue;
    const pid = Number(match[1]);
    const cpuPct = Number(match[2]);
    const memPct = Number(match[3]);
    const name = match[4].trim().slice(0, 48);
    if (!Number.isFinite(pid) || pid <= 0 || !name) continue;
    items.push({
      pid,
      name,
      cpuPct: Number.isFinite(cpuPct) ? cpuPct : 0,
      memPct: Number.isFinite(memPct) ? memPct : 0,
    });
    if (items.length >= 6) break;
  }
  return items;
}

function readTopProcesses(): Promise<SystemProcessItem[]> {
  return new Promise((resolve) => {
    // Fixed binary & read-only argument list (no shell, no user input)
    execFile(
      'ps',
      ['-eo', 'pid,pcpu,pmem,comm', '--sort=-pcpu'],
      { timeout: 1200, maxBuffer: 64 * 1024 },
      (err, stdout) => {
        if (err || !stdout) {
          resolve([
            {
              pid: process.pid,
              name: 'node (dhiyami)',
              cpuPct: 0,
              memPct: Number(((process.memoryUsage().rss / Math.max(1, os.totalmem())) * 100).toFixed(1)),
            },
          ]);
          return;
        }
        const parsed = parsePsOutput(stdout);
        resolve(
          parsed.length > 0
            ? parsed
            : [
                {
                  pid: process.pid,
                  name: 'node (dhiyami)',
                  cpuPct: 0,
                  memPct: Number(((process.memoryUsage().rss / Math.max(1, os.totalmem())) * 100).toFixed(1)),
                },
              ]
        );
      }
    );
  });
}

function buildBaseSnapshot(processes: SystemProcessItem[]): SystemSnapshot {
  const cpus = os.cpus();
  const [load1m = 0, load5m = 0, load15m = 0] = os.loadavg();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = Math.max(0, totalMem - freeMem);
  const memUsage = process.memoryUsage();

  return {
    capturedAt: new Date().toISOString(),
    monitorPaused,
    hostname: os.hostname().slice(0, 64),
    platform: os.platform(),
    arch: os.arch(),
    release: os.release(),
    uptimeSeconds: Math.floor(os.uptime()),
    nodeVersion: process.version,
    serverPid: process.pid,
    serverUptimeSeconds: Math.floor(process.uptime()),
    cpu: {
      cores: cpus.length,
      model: (cpus[0]?.model ?? 'Unknown CPU').trim().slice(0, 72),
      usagePct: sampleCpuUsagePct(),
      load1m: Number(load1m.toFixed(2)),
      load5m: Number(load5m.toFixed(2)),
      load15m: Number(load15m.toFixed(2)),
    },
    memory: {
      totalBytes: totalMem,
      usedBytes: usedMem,
      freeBytes: freeMem,
      usagePct: Number(((usedMem / Math.max(1, totalMem)) * 100).toFixed(1)),
      processRssBytes: memUsage.rss,
      processHeapUsedBytes: memUsage.heapUsed,
      processHeapTotalBytes: memUsage.heapTotal,
    },
    disk: readDiskStats(),
    network: readNetworkSummary(),
    processes,
  };
}

/**
 * Computes a fresh live snapshot of host OS subsystems & top running processes.
 */
export async function buildSystemSnapshot(): Promise<SystemSnapshot> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = readTopProcesses()
    .then((processes) => {
      const snap = buildBaseSnapshot(processes);
      cachedSnapshot = snap;
      cachedAtMs = Date.now();
      return snap;
    })
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
}

/**
 * Returns the latest cached snapshot immediately for synchronous /api/state calls
 * and kicks off a lightweight background refresh if older than 4 seconds.
 */
export function getSystemSnapshotCached(): SystemSnapshot {
  if (monitorPaused && cachedSnapshot) return { ...cachedSnapshot, monitorPaused: true };
  const stale = !cachedSnapshot || Date.now() - cachedAtMs > 4000;
  if (stale && !refreshInFlight) {
    void buildSystemSnapshot();
  }
  if (cachedSnapshot) return cachedSnapshot;
  return buildBaseSnapshot([
    {
      pid: process.pid,
      name: 'node (dhiyami)',
      cpuPct: 0,
      memPct: Number(((process.memoryUsage().rss / Math.max(1, os.totalmem())) * 100).toFixed(1)),
    },
  ]);
}
