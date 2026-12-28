import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface PcBridgeRuntimeStatus {
  connected: boolean;
  managed: boolean;
  backend?: string;
  os?: string;
  screenWidth?: number;
  screenHeight?: number;
  error?: string | null;
  pid?: number;
}

interface PcBridgeManagerOptions {
  port?: number;
  tokenPath?: string;
  scriptPath?: string;
  logPath?: string;
  python?: string;
  fetchImpl?: typeof fetch;
  spawnImpl?: typeof spawn;
  env?: NodeJS.ProcessEnv;
}

interface BridgeHealthPayload {
  ok?: boolean;
  bridge?: string;
  backend?: string;
  os?: string;
  screenWidth?: number;
  screenHeight?: number;
}

const DEFAULT_PORT = 47821;

/**
 * Owns the lifecycle of the loopback-only PC bridge helper
 * (`scripts/dhiyami_pc_bridge.py`) so the browser never needs to handle a
 * pairing token: gestures are proxied through the Dhiyami server, which holds
 * the token in memory and persists it with 0600 permissions.
 */
export class PcBridgeManager {
  private readonly port: number;
  private readonly tokenPath: string;
  private readonly scriptPath: string;
  private readonly logPath: string;
  private readonly python: string;
  private readonly fetchImpl: typeof fetch;
  private readonly spawnImpl: typeof spawn;
  private readonly env: NodeJS.ProcessEnv;

  private child: ChildProcess | null = null;
  private token = '';
  private lastError: string | null = null;
  private stopping = false;

  constructor(options: PcBridgeManagerOptions = {}) {
    this.port = options.port ?? DEFAULT_PORT;
    this.tokenPath =
      options.tokenPath ?? path.resolve(process.cwd(), 'data', 'pc-bridge-token');
    this.scriptPath =
      options.scriptPath ?? path.resolve(process.cwd(), 'scripts', 'dhiyami_pc_bridge.py');
    this.logPath = options.logPath ?? path.resolve(process.cwd(), 'data', 'pc-bridge.log');
    this.python = options.python ?? (process.env.PYTHON?.trim() || 'python3');
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.spawnImpl = options.spawnImpl ?? spawn;
    this.env = options.env ?? process.env;
  }

  private get healthUrl(): string {
    return `http://127.0.0.1:${this.port}/health`;
  }

  private get actionUrl(): string {
    return `http://127.0.0.1:${this.port}/action`;
  }

  private autostartDisabled(): boolean {
    return this.env.DHIYAMI_PC_BRIDGE_AUTOSTART?.trim() === '0';
  }

  /** Load the persisted pairing token, or create one with 0600 permissions. */
  private loadOrCreateToken(): string {
    if (this.token) return this.token;
    try {
      const existing = fs.readFileSync(this.tokenPath, 'utf8').trim();
      if (existing.length >= 16 && existing.length <= 128 && !/[\s\r\n]/.test(existing)) {
        this.token = existing;
        return this.token;
      }
    } catch {
      // Missing or unreadable token file — create a fresh one below.
    }
    this.token = crypto.randomBytes(24).toString('base64url');
    try {
      fs.mkdirSync(path.dirname(this.tokenPath), { recursive: true, mode: 0o700 });
      const tmp = `${this.tokenPath}.tmp`;
      fs.writeFileSync(tmp, `${this.token}\n`, { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, this.tokenPath);
      try {
        fs.chmodSync(this.tokenPath, 0o600);
      } catch {
        // Best-effort on platforms without POSIX chmod.
      }
    } catch {
      // If persistence fails, keep the in-memory token for this session.
    }
    return this.token;
  }

  private async health(timeoutMs = 700): Promise<BridgeHealthPayload | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await this.fetchImpl(this.healthUrl, { signal: controller.signal });
      if (!res.ok) return null;
      const data = (await res.json()) as BridgeHealthPayload;
      return data?.ok ? data : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private spawnBridge(): void {
    if (!fs.existsSync(this.scriptPath)) {
      this.lastError = 'Bridge script not found.';
      return;
    }
    const token = this.loadOrCreateToken();
    try {
      fs.mkdirSync(path.dirname(this.logPath), { recursive: true, mode: 0o700 });
      const logFd = fs.openSync(this.logPath, 'a');
      const child = this.spawnImpl(this.python, [this.scriptPath], {
        env: { ...this.env, DHIYAMI_BRIDGE_TOKEN: token, PYTHONUNBUFFERED: '1' },
        stdio: ['ignore', logFd, logFd],
      });
      child.on('error', (err) => {
        this.lastError = err.message;
      });
      child.on('exit', (code, signal) => {
        if (!this.stopping && this.child === child) {
          this.lastError = `Bridge exited (code=${code ?? 'null'} signal=${signal ?? 'null'})`;
        }
        if (this.child === child) this.child = null;
      });
      this.child = child;
      this.lastError = null;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
    }
  }

  /** Make sure a bridge is listening; start one if needed. Idempotent. */
  async ensureRunning(): Promise<PcBridgeRuntimeStatus> {
    const existing = await this.health();
    if (existing) {
      return {
        connected: true,
        managed: Boolean(this.child),
        backend: existing.backend,
        os: existing.os,
        screenWidth: existing.screenWidth,
        screenHeight: existing.screenHeight,
        error: null,
        pid: this.child?.pid,
      };
    }
    if (this.autostartDisabled()) {
      return { connected: false, managed: false, error: 'Autostart disabled (DHIYAMI_PC_BRIDGE_AUTOSTART=0).' };
    }
    // A previous spawn may still be dying — clean it up before rebinding the port.
    this.killChild();
    this.spawnBridge();
    const deadline = Date.now() + 3500;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      const check = await this.health(400);
      if (check) {
        return {
          connected: true,
          managed: true,
          backend: check.backend,
          os: check.os,
          screenWidth: check.screenWidth,
          screenHeight: check.screenHeight,
          error: null,
          pid: this.child?.pid,
        };
      }
    }
    return {
      connected: false,
      managed: true,
      error: this.lastError ?? 'Bridge did not become ready in time.',
      pid: this.child?.pid,
    };
  }

  async status(ensure = true): Promise<PcBridgeRuntimeStatus> {
    if (ensure) return this.ensureRunning();
    const health = await this.health();
    if (!health) {
      return { connected: false, managed: Boolean(this.child), error: this.lastError };
    }
    return {
      connected: true,
      managed: Boolean(this.child),
      backend: health.backend,
      os: health.os,
      screenWidth: health.screenWidth,
      screenHeight: health.screenHeight,
      error: null,
      pid: this.child?.pid,
    };
  }

  /** Forward a validated gesture action to the loopback bridge. */
  async forwardAction(
    payload: Record<string, unknown>
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const ready = await this.ensureRunning();
    if (!ready.connected) {
      return { status: 502, body: { error: ready.error ?? 'PC bridge is not running.', bridge: ready } };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await this.fetchImpl(this.actionUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Dhiyami-Token': this.loadOrCreateToken(),
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      let body: Record<string, unknown> = {};
      try {
        body = (await res.json()) as Record<string, unknown>;
      } catch {
        body = {};
      }
      if (res.status === 403) {
        body.error =
          'A manually-started bridge with a different pairing token is running. Stop it or paste its token in PC Bridge Setup.';
        body.needsToken = true;
      }
      return { status: res.status, body };
    } catch (err) {
      return {
        status: 502,
        body: { error: err instanceof Error ? err.message : 'Bridge request failed.' },
      };
    } finally {
      clearTimeout(timer);
    }
  }

  private killChild(): void {
    const child = this.child;
    if (!child || child.pid === undefined) return;
    this.stopping = true;
    try {
      child.kill('SIGTERM');
    } catch {
      // Ignore kill errors; process may already be gone.
    }
    this.child = null;
    this.stopping = false;
  }

  /** Terminate a manager-spawned bridge on server shutdown. */
  stop(): void {
    this.killChild();
  }
}

export const pcBridgeManager = new PcBridgeManager();
