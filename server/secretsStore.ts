import fs from 'node:fs';
import path from 'node:path';
import type {
  ManagedSecretName,
  SecretStatus,
  SecretsStatusResponse,
} from '../shared/types';

export const MANAGED_SECRET_NAMES: ManagedSecretName[] = ['GEMINI_API_KEY', 'ELEVENLABS_API_KEY'];

interface ManagedSecretDefinition {
  name: ManagedSecretName;
  label: string;
  description: string;
  required: boolean;
}

export const MANAGED_SECRET_DEFINITIONS: ManagedSecretDefinition[] = [
  {
    name: 'GEMINI_API_KEY',
    label: 'Gemini API key',
    description:
      'Powers live assistant replies, voice synthesis, mic transcription, vision, voice cloning, agents, and self-learning.',
    required: true,
  },
  {
    name: 'ELEVENLABS_API_KEY',
    label: 'ElevenLabs API key (optional)',
    description: 'Enables direct ElevenLabs voice lookup and low-latency playback in Voice Studio.',
    required: false,
  },
];

interface StoredSecretRecord {
  value: string;
  updatedAt: string;
}

type StoredSecretsFile = Partial<Record<ManagedSecretName, StoredSecretRecord>>;

export class SecretValidationError extends Error {
  statusCode = 400;
}

export function isManagedSecretName(value: string): value is ManagedSecretName {
  return (MANAGED_SECRET_NAMES as string[]).includes(value);
}

/**
 * Validates an API key pasted in Settings -> Secrets.
 * Keys must be a single line of visible ASCII without whitespace.
 */
export function normalizeSecretValue(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new SecretValidationError('API key must be a string.');
  }
  const value = raw.trim();
  if (!value) {
    throw new SecretValidationError('API key cannot be empty.');
  }
  if (value.length < 8) {
    throw new SecretValidationError('API key is too short.');
  }
  if (value.length > 512) {
    throw new SecretValidationError('API key is too long.');
  }
  if (/[\r\n\t\0]/.test(value) || /\s/.test(value)) {
    throw new SecretValidationError('API key cannot contain spaces or line breaks.');
  }
  if (!/^[\x21-\x7e]+$/.test(value)) {
    throw new SecretValidationError('API key contains unsupported characters.');
  }
  return value;
}

export function maskSecretValue(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '••••••••';
  return `••••••••${trimmed.slice(-4)}`;
}

export interface SecretsStoreOptions {
  filePath?: string;
  env?: NodeJS.ProcessEnv;
}

export class SecretsStore {
  private readonly filePath: string;
  private readonly env: NodeJS.ProcessEnv;
  /** Keys whose current env value came from this store rather than the parent environment. */
  private readonly managedByStore = new Set<ManagedSecretName>();
  private records: StoredSecretsFile = {};

  constructor(options: SecretsStoreOptions = {}) {
    this.filePath =
      options.filePath ?? path.resolve(process.cwd(), 'data', 'dhiyami-secrets.json');
    this.env = options.env ?? process.env;
  }

  /** Read persisted secrets and hydrate missing env vars without overriding explicit env config. */
  load(): void {
    this.records = this.readRecords();
    for (const name of MANAGED_SECRET_NAMES) {
      const record = this.records[name];
      if (!record) continue;
      if (!this.env[name] || !this.env[name]?.trim()) {
        this.env[name] = record.value;
        this.managedByStore.add(name);
      }
    }
  }

  getStatus(name: ManagedSecretName): SecretStatus {
    const def = MANAGED_SECRET_DEFINITIONS.find((d) => d.name === name);
    if (!def) {
      throw new SecretValidationError(`Unsupported secret: ${name}`);
    }
    const envValue = this.env[name]?.trim() ?? '';
    const fromStore = this.managedByStore.has(name) && Boolean(this.records[name]);
    const source: SecretStatus['source'] = !envValue
      ? 'none'
      : fromStore
        ? 'settings'
        : 'environment';
    return {
      name: def.name,
      label: def.label,
      description: def.description,
      required: def.required,
      configured: Boolean(envValue),
      source,
      maskedValue: envValue ? maskSecretValue(envValue) : undefined,
      updatedAt: fromStore ? this.records[name]?.updatedAt : undefined,
    };
  }

  listStatuses(): SecretStatus[] {
    return MANAGED_SECRET_NAMES.map((name) => this.getStatus(name));
  }

  getResponse(): SecretsStatusResponse {
    const secrets = this.listStatuses();
    const gemini = secrets.find((s) => s.name === 'GEMINI_API_KEY')?.configured ?? false;
    const elevenlabs = secrets.find((s) => s.name === 'ELEVENLABS_API_KEY')?.configured ?? false;
    return {
      secrets,
      features: {
        assistantReplies: gemini,
        voiceSynthesis: gemini || elevenlabs,
        micTranscription: gemini,
        elevenLabsVoice: elevenlabs,
      },
    };
  }

  save(name: ManagedSecretName, rawValue: unknown): SecretStatus {
    if (!isManagedSecretName(name)) {
      throw new SecretValidationError('Unsupported secret name.');
    }
    const value = normalizeSecretValue(rawValue);
    const next: StoredSecretsFile = {
      ...this.records,
      [name]: { value, updatedAt: new Date().toISOString() },
    };
    this.writeRecords(next);
    this.records = next;
    this.env[name] = value;
    this.managedByStore.add(name);
    return this.getStatus(name);
  }

  remove(name: ManagedSecretName): SecretStatus {
    if (!isManagedSecretName(name)) {
      throw new SecretValidationError('Unsupported secret name.');
    }
    const next: StoredSecretsFile = { ...this.records };
    delete next[name];
    this.writeRecords(next);
    this.records = next;
    if (this.managedByStore.has(name)) {
      delete this.env[name];
      this.managedByStore.delete(name);
    }
    return this.getStatus(name);
  }

  private readRecords(): StoredSecretsFile {
    if (!fs.existsSync(this.filePath)) return {};
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as unknown;
      if (!raw || typeof raw !== 'object') return {};
      const source = raw as Record<string, unknown>;
      const cleaned: StoredSecretsFile = {};
      for (const name of MANAGED_SECRET_NAMES) {
        const entry = source[name] as { value?: unknown; updatedAt?: unknown } | undefined;
        if (!entry || typeof entry.value !== 'string') continue;
        try {
          const value = normalizeSecretValue(entry.value);
          cleaned[name] = {
            value,
            updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : new Date().toISOString(),
          };
        } catch {
          // Ignore malformed entries rather than breaking server startup.
        }
      }
      return cleaned;
    } catch {
      return {};
    }
  }

  private writeRecords(records: StoredSecretsFile): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(records, null, 2), { encoding: 'utf8', mode: 0o600 });
    try {
      fs.chmodSync(tmpPath, 0o600);
    } catch {
      // Best-effort permissions on platforms without POSIX chmod.
    }
    fs.renameSync(tmpPath, this.filePath);
    try {
      fs.chmodSync(this.filePath, 0o600);
    } catch {
      // Best-effort permissions on platforms without POSIX chmod.
    }
  }
}

export const secretsStore = new SecretsStore();
