export const BACKUP_SCHEMA_VERSION = 1;

export const REQUIRED_BACKUP_ARRAYS = [
  'tools',
  'workflows',
  'agents',
  'tasks',
  'approvals',
  'memories',
  'reminders',
  'logs',
  'messages',
  'knowledge',
] as const;

export const OPTIONAL_BACKUP_ARRAYS = [
  'workflowRuns',
  'agentRuns',
  'feedback',
  'evolutions',
  'autoLearnHistory',
  'voiceProfiles',
  'kbDocs',
  'auditChain',
  'digitalisedDocs',
  'playbooks',
  'playbookReports',
  'startupClients',
  'complianceControls',
  'modelCards',
  'portfolioProjects',
  'jobApplications',
  'freelanceLeads',
  'invoices',
] as const;

export interface BackupCounts {
  tools: number;
  workflows: number;
  agents: number;
  tasks: number;
  approvals: number;
  memories: number;
  reminders: number;
  knowledge: number;
  playbooks: number;
  playbookReports: number;
  kbDocs: number;
  voiceProfiles: number;
  logs: number;
  messages: number;
}

export interface BackupEnvelope<T = Record<string, unknown>> {
  schemaVersion: number;
  app: 'Dhiyami';
  exportedAt: string;
  counts: BackupCounts;
  data: T;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterMs: number;
}

export class InMemoryRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly buckets = new Map<string, number[]>();
  private lastPruneAt = 0;

  constructor(options: { maxRequests: number; windowMs: number }) {
    this.maxRequests = Math.max(1, Math.floor(options.maxRequests));
    this.windowMs = Math.max(100, Math.floor(options.windowMs));
  }

  check(key: string, nowMs: number = Date.now()): RateLimitResult {
    const safeKey = key || 'anonymous';
    const cutoff = nowMs - this.windowMs;

    if (nowMs - this.lastPruneAt > this.windowMs) {
      this.prune(nowMs);
    }

    const existing = this.buckets.get(safeKey);
    const hits = existing ? existing.filter((ts) => ts > cutoff) : [];

    if (hits.length >= this.maxRequests) {
      const oldest = hits[0] ?? nowMs;
      const retryAfterMs = Math.max(1, oldest + this.windowMs - nowMs);
      this.buckets.set(safeKey, hits);
      return {
        allowed: false,
        limit: this.maxRequests,
        remaining: 0,
        retryAfterMs,
      };
    }

    hits.push(nowMs);
    this.buckets.set(safeKey, hits);
    return {
      allowed: true,
      limit: this.maxRequests,
      remaining: Math.max(0, this.maxRequests - hits.length),
      retryAfterMs: 0,
    };
  }

  prune(nowMs: number = Date.now()): void {
    const cutoff = nowMs - this.windowMs;
    for (const [k, hits] of this.buckets.entries()) {
      const active = hits.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        this.buckets.delete(k);
      } else {
        this.buckets.set(k, active);
      }
    }
    this.lastPruneAt = nowMs;
  }

  reset(key?: string): void {
    if (key) this.buckets.delete(key);
    else this.buckets.clear();
  }

  get size(): number {
    return this.buckets.size;
  }
}

function arrayLen(obj: Record<string, unknown>, key: string): number {
  const val = obj[key];
  return Array.isArray(val) ? val.length : 0;
}

export function computeBackupCounts(record: Record<string, unknown>): BackupCounts {
  return {
    tools: arrayLen(record, 'tools'),
    workflows: arrayLen(record, 'workflows'),
    agents: arrayLen(record, 'agents'),
    tasks: arrayLen(record, 'tasks'),
    approvals: arrayLen(record, 'approvals'),
    memories: arrayLen(record, 'memories'),
    reminders: arrayLen(record, 'reminders'),
    knowledge: arrayLen(record, 'knowledge'),
    playbooks: arrayLen(record, 'playbooks'),
    playbookReports: arrayLen(record, 'playbookReports'),
    kbDocs: arrayLen(record, 'kbDocs'),
    voiceProfiles: arrayLen(record, 'voiceProfiles'),
    logs: arrayLen(record, 'logs'),
    messages: arrayLen(record, 'messages'),
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stripDangerousKeys(value: unknown, depth = 0): unknown {
  if (depth > 25) return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripDangerousKeys(item, depth + 1));
  }
  if (!isPlainObject(value)) return value;
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    clean[key] = stripDangerousKeys(val, depth + 1);
  }
  return clean;
}

export type BackupValidationResult =
  | { ok: true; data: Record<string, unknown>; counts: BackupCounts; schemaVersion: number }
  | { ok: false; error: string };

/**
 * Validates either a wrapped Dhiyami backup envelope (`{ schemaVersion, data }`)
 * or a raw workspace store JSON object before restoring.
 */
export function validateBackupPayload(raw: unknown): BackupValidationResult {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Backup file must be a JSON object.' };
  }

  let schemaVersion = BACKUP_SCHEMA_VERSION;
  let candidate: unknown = raw;

  if ('data' in raw && isPlainObject(raw.data)) {
    if (typeof raw.schemaVersion === 'number') {
      if (!Number.isInteger(raw.schemaVersion) || raw.schemaVersion < 1 || raw.schemaVersion > BACKUP_SCHEMA_VERSION) {
        return {
          ok: false,
          error: `Unsupported backup schema version (${raw.schemaVersion}). Expected version 1.`,
        };
      }
      schemaVersion = raw.schemaVersion;
    }
    if (raw.app !== undefined && raw.app !== 'Dhiyami') {
      return { ok: false, error: 'This JSON backup does not belong to Dhiyami.' };
    }
    candidate = raw.data;
  }

  if (!isPlainObject(candidate)) {
    return { ok: false, error: 'Backup payload is missing a valid "data" object.' };
  }

  for (const key of REQUIRED_BACKUP_ARRAYS) {
    if (!Array.isArray(candidate[key])) {
      return { ok: false, error: `Backup is missing required collection "${key}".` };
    }
  }

  for (const key of OPTIONAL_BACKUP_ARRAYS) {
    if (candidate[key] !== undefined && !Array.isArray(candidate[key])) {
      return { ok: false, error: `Backup field "${key}" must be an array.` };
    }
  }

  if (candidate.learningSettings !== undefined && !isPlainObject(candidate.learningSettings)) {
    return { ok: false, error: 'Backup field "learningSettings" must be an object.' };
  }

  const sanitized = stripDangerousKeys(candidate) as Record<string, unknown>;
  return {
    ok: true,
    data: sanitized,
    counts: computeBackupCounts(sanitized),
    schemaVersion,
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatUptime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3_600);
  const m = Math.floor((s % 3_600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s}s`;
}
