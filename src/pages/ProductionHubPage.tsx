import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  CheckCircle2,
  Database,
  HardDrive,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ToggleLeft,
  ToggleRight,
  AlertTriangle,
  Gauge,
  Layers,
  Clock,
  Cpu,
  Lock,
  LogOut,
  KeyRound,
  Loader2,
  Smartphone,
  Copy,
} from 'lucide-react';
import { toast } from 'sonner';

interface FeatureFlag {
  key: string;
  label: string;
  description: string;
  enabled: boolean;
}

interface StructuredLog {
  ts: string;
  level: 'info' | 'warn' | 'error';
  traceId: string;
  event: string;
  path?: string;
  method?: string;
  status?: number;
  durationMs?: number;
}

interface TrackedError {
  ts: string;
  source: 'server' | 'client';
  traceId: string;
  message: string;
  path?: string;
}

interface ReliabilitySnapshot {
  uptimeSec: number;
  memoryMb: number;
  totpEnabled: boolean;
  recoveryCodesRemaining: number;
  latency: {
    count: number;
    avgMs: number;
    p50Ms: number;
    p95Ms: number;
    p99Ms: number;
  };
  cache: {
    entries: number;
    maxEntries: number;
    hitRate: number;
    mode: string;
  };
  circuit: {
    state: 'closed' | 'open' | 'half_open';
    failures: number;
  };
  queue: {
    running: number;
    queued: number;
    recent: Array<{
      id: string;
      name: string;
      status: string;
      createdAt: number;
    }>;
  };
  flags: FeatureFlag[];
  logs: StructuredLog[];
  errors: TrackedError[];
  lastBackup: { ts: string; bytes: number } | null;
}

interface ProbeResult {
  healthzOk: boolean;
  healthzStatus: number;
  readyzOk: boolean;
  readyzStatus: number;
  checkedAt: string;
}

interface AuthStatus {
  setupRequired: boolean;
  configured: boolean;
  totpEnabled?: boolean;
  authenticated: boolean;
}

interface EnrollState {
  secret: string;
  qrDataUrl: string;
}

const SAFEGUARD_GROUPS: Array<{ title: string; items: string[] }> = [
  {
    title: 'Performance',
    items: [
      'Response compression enabled',
      'TTL response caching active',
      'Debounced search & lazy route loading',
      'Long-lived immutable asset caching',
    ],
  },
  {
    title: 'Security',
    items: [
      'Admin-locked hub with optional TOTP 2FA',
      'Hardened HTTP response headers',
      'Server-side secret handling & rate limiting',
      'Minimal public health probes',
    ],
  },
  {
    title: 'Reliability',
    items: [
      'Request tracing & latency percentiles',
      'Circuit breaker & request timeouts',
      'Background job queue & snapshot backups',
      'Instant feature kill-switches',
    ],
  },
  {
    title: 'Experience',
    items: [
      'Dark mode & responsive mobile layout',
      'Skeleton loading & optimistic toggles',
      'Toast feedback with Undo actions',
      'Inline form validation errors',
    ],
  },
];

function formatUptime(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}m ${sec % 60}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export function ProductionHubPage() {
  // Keep admin bearer token & 2FA challenge strictly in React memory (never localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');

  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [data, setData] = useState<ReliabilitySnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [togglingFlag, setTogglingFlag] = useState<string | null>(null);
  const [backingUp, setBackingUp] = useState(false);
  const [probe, setProbe] = useState<ProbeResult | null>(null);
  const [probing, setProbing] = useState(false);

  // 2FA management state inside unlocked hub
  const [enroll, setEnroll] = useState<EnrollState | null>(null);
  const [enrollCode, setEnrollCode] = useState('');
  const [enrollBusy, setEnrollBusy] = useState(false);
  const [enrollError, setEnrollError] = useState<string | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [disableMode, setDisableMode] = useState(false);
  const [disableCode, setDisableCode] = useState('');
  const [disableError, setDisableError] = useState<string | null>(null);

  const checkAuthStatus = useCallback(async () => {
    setAuthLoading(true);
    try {
      const res = await fetch('/api/ops/auth/status');
      if (!res.ok) throw new Error('Unable to verify admin status');
      const status = (await res.json()) as AuthStatus;
      setAuthStatus(status);
      setAuthError(null);
    } catch {
      setAuthError('Unable to reach server.');
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    void checkAuthStatus();
  }, [checkAuthStatus]);

  const lockSession = useCallback(async (callLogout = true) => {
    const active = token;
    setToken(null);
    setChallengeToken(null);
    setTwoFactorCode('');
    setData(null);
    setProbe(null);
    setEnroll(null);
    setRecoveryCodes(null);
    setDisableMode(false);
    setDisableCode('');
    setPasscode('');
    setConfirmPasscode('');
    setLoadError(null);
    if (callLogout && active) {
      await fetch('/api/ops/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${active}` },
      }).catch(() => {});
    }
    void checkAuthStatus();
  }, [token, checkAuthStatus]);

  const loadSnapshot = useCallback(async (activeToken: string, isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await fetch('/api/ops/reliability', {
        headers: { Authorization: `Bearer ${activeToken}` },
      });
      if (res.status === 401) {
        setToken(null);
        setData(null);
        setAuthError('Session expired. Please sign in again.');
        return;
      }
      if (!res.ok) throw new Error('Failed to load telemetry');
      const json = (await res.json()) as ReliabilitySnapshot;
      setData(json);
      setLoadError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load hub data';
      setLoadError(msg);
      if (isRefresh) toast.error(msg);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (token) {
      void loadSnapshot(token, false);
    }
  }, [token, loadSnapshot]);

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (challengeToken) {
      const clean = twoFactorCode.trim();
      if (!clean) {
        setAuthError('Enter your 6-digit authenticator code or a recovery code.');
        return;
      }
      setAuthSubmitting(true);
      try {
        const res = await fetch('/api/ops/auth/verify-2fa', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ challengeToken, code: clean }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          token?: string;
          error?: string;
          usedRecovery?: boolean;
        };
        if (!res.ok || !body.token) {
          setChallengeToken(null);
          setTwoFactorCode('');
          setAuthError(body.error || 'Verification failed. Enter your passcode again.');
          return;
        }
        setChallengeToken(null);
        setTwoFactorCode('');
        setToken(body.token);
        toast.success(
          body.usedRecovery
            ? 'Signed in with a one-time recovery code'
            : 'Two-factor verification passed',
        );
      } catch {
        setAuthError('Network error while verifying code.');
      } finally {
        setAuthSubmitting(false);
      }
      return;
    }

    const isSetup = Boolean(authStatus?.setupRequired);
    if (isSetup) {
      if (passcode.length < 10) {
        setAuthError('Choose a passcode of at least 10 characters.');
        return;
      }
      if (passcode !== confirmPasscode) {
        setAuthError('Passcodes do not match.');
        return;
      }
    } else if (!passcode) {
      setAuthError('Enter your admin passcode.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const endpoint = isSetup ? '/api/ops/auth/setup' : '/api/ops/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        token?: string;
        requires2fa?: boolean;
        challengeToken?: string;
        error?: string;
      };
      if (!res.ok) {
        setAuthError(body.error || 'Authentication failed.');
        if (res.status === 409) void checkAuthStatus();
        return;
      }
      setPasscode('');
      setConfirmPasscode('');
      if (body.requires2fa && body.challengeToken) {
        setChallengeToken(body.challengeToken);
        setTwoFactorCode('');
        return;
      }
      if (!body.token) {
        setAuthError('Authentication failed.');
        return;
      }
      setAuthStatus({ setupRequired: false, configured: true, totpEnabled: false, authenticated: true });
      setToken(body.token);
      toast.success(isSetup ? 'Admin passcode saved — hub unlocked' : 'Hub unlocked');
    } catch {
      setAuthError('Network error while authenticating.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const start2faEnroll = async () => {
    if (!token) return;
    setEnrollBusy(true);
    setEnrollError(null);
    setRecoveryCodes(null);
    try {
      const res = await fetch('/api/ops/2fa/enroll', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        void lockSession(false);
        return;
      }
      const body = (await res.json().catch(() => ({}))) as Partial<EnrollState> & { error?: string };
      if (!res.ok || !body.secret || !body.qrDataUrl) {
        setEnrollError(body.error || 'Could not start 2FA setup.');
        return;
      }
      setEnroll({ secret: body.secret, qrDataUrl: body.qrDataUrl });
      setEnrollCode('');
    } catch {
      setEnrollError('Network error starting 2FA setup.');
    } finally {
      setEnrollBusy(false);
    }
  };

  const confirm2faEnroll = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    const clean = enrollCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(clean)) {
      setEnrollError('Enter the 6-digit code shown in your authenticator app.');
      return;
    }
    setEnrollBusy(true);
    setEnrollError(null);
    try {
      const res = await fetch('/api/ops/2fa/confirm', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ code: clean }),
      });
      if (res.status === 401) {
        void lockSession(false);
        return;
      }
      const body = (await res.json().catch(() => ({}))) as { recoveryCodes?: string[]; error?: string };
      if (!res.ok) {
        setEnrollError(body.error || 'Invalid 6-digit code.');
        return;
      }
      setEnroll(null);
      setEnrollCode('');
      setRecoveryCodes(body.recoveryCodes || []);
      toast.success('Two-factor authentication (2FA) enabled');
      void loadSnapshot(token, true);
    } catch {
      setEnrollError('Network error confirming 2FA.');
    } finally {
      setEnrollBusy(false);
    }
  };

  const handleDisable2fa = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (!disableCode.trim()) {
      setDisableError('Enter a current authenticator or recovery code.');
      return;
    }
    setEnrollBusy(true);
    setDisableError(null);
    try {
      const res = await fetch('/api/ops/2fa/disable', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ code: disableCode.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setDisableError(body.error || 'Could not disable 2FA.');
        return;
      }
      setDisableMode(false);
      setDisableCode('');
      setRecoveryCodes(null);
      toast.success('Two-factor authentication disabled');
      void loadSnapshot(token, true);
    } catch {
      setDisableError('Network error disabling 2FA.');
    } finally {
      setEnrollBusy(false);
    }
  };

  const toggleFlag = async (flag: FeatureFlag) => {
    if (!data || !token) return;
    const nextEnabled = !flag.enabled;
    const prevFlags = data.flags;
    setTogglingFlag(flag.key);

    setData({
      ...data,
      flags: data.flags.map((f) => (f.key === flag.key ? { ...f, enabled: nextEnabled } : f)),
    });

    try {
      const res = await fetch(`/api/ops/feature-flags/${encodeURIComponent(flag.key)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      if (res.status === 401) {
        void lockSession(false);
        return;
      }
      if (!res.ok) throw new Error('Update failed');
      toast.success(`${flag.label} ${nextEnabled ? 'enabled' : 'disabled'}`);
    } catch {
      setData((cur) => (cur ? { ...cur, flags: prevFlags } : cur));
      toast.error('Could not update feature flag');
    } finally {
      setTogglingFlag(null);
    }
  };

  const runBackup = async () => {
    if (!token) return;
    setBackingUp(true);
    try {
      const res = await fetch('/api/ops/backup', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        void lockSession(false);
        return;
      }
      if (!res.ok) throw new Error('Backup failed');
      toast.success('Backup snapshot queued');
      window.setTimeout(() => void loadSnapshot(token, true), 600);
    } catch {
      toast.error('Could not queue backup');
    } finally {
      setBackingUp(false);
    }
  };

  const runHealthProbes = async () => {
    setProbing(true);
    try {
      const [hRes, rRes] = await Promise.all([fetch('/healthz'), fetch('/readyz')]);
      setProbe({
        healthzOk: hRes.ok,
        healthzStatus: hRes.status,
        readyzOk: rRes.ok,
        readyzStatus: rRes.status,
        checkedAt: new Date().toLocaleTimeString(),
      });
      if (hRes.ok && rRes.ok) {
        toast.success('Health probes passed');
      } else {
        toast.error('One or more health probes reported an issue');
      }
    } catch {
      toast.error('Could not reach health probes');
    } finally {
      setProbing(false);
    }
  };

  const copyText = (text: string, label: string) => {
    navigator.clipboard?.writeText(text).then(
      () => toast.success(`Copied ${label}`),
      () => toast.error('Copy failed'),
    );
  };

  // Locked gate — reveals zero operational metrics, flags, logs, or config before sign-in
  if (!token) {
    const isSetup = Boolean(authStatus?.setupRequired);
    return (
      <div className="flex-1 overflow-y-auto px-4 py-12 flex items-center justify-center">
        <div
          className="w-full max-w-md rounded-2xl p-6 space-y-5"
          style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
        >
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: 'var(--color-accent-subtle)', color: 'var(--color-accent)' }}
            >
              {challengeToken ? <Smartphone size={18} /> : <Lock size={18} />}
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight" style={{ color: 'var(--color-text)' }}>
                {challengeToken ? 'Two-Factor Verification' : 'Production Hub Locked'}
              </h1>
              <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                {challengeToken
                  ? 'Enter the 6-digit code from your authenticator app or a recovery code.'
                  : 'Admin access is required to view operational telemetry and controls.'}
              </p>
            </div>
          </div>

          {authLoading ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
              <Loader2 size={14} className="animate-spin" />
              Checking access status…
            </div>
          ) : (
            <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-4">
              {challengeToken ? (
                <div className="space-y-1.5">
                  <label htmlFor="ops-2fa-code" className="text-xs font-medium" style={{ color: 'var(--color-text)' }}>
                    Authenticator or Recovery Code
                  </label>
                  <input
                    id="ops-2fa-code"
                    type="text"
                    inputMode="text"
                    autoComplete="one-time-code"
                    autoFocus
                    value={twoFactorCode}
                    onChange={(e) => {
                      setTwoFactorCode(e.target.value);
                      if (authError) setAuthError(null);
                    }}
                    placeholder="123456 or XXXX-XXXX"
                    className="w-full rounded-xl px-3 py-2.5 text-sm outline-none font-mono tracking-widest text-center"
                    style={{
                      background: 'var(--color-bg-secondary)',
                      color: 'var(--color-text)',
                      border: authError ? '1px solid #ef4444' : '1px solid var(--color-border)',
                    }}
                  />
                </div>
              ) : (
                <>
                  {isSetup && (
                    <div
                      className="rounded-xl p-3 text-xs leading-relaxed"
                      style={{ background: 'var(--color-bg-secondary)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}
                    >
                      First-run setup: create a strong admin passcode (10+ characters) to lock this hub. After unlocking, you can enable TOTP two-factor authentication (2FA).
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label htmlFor="ops-passcode" className="text-xs font-medium" style={{ color: 'var(--color-text)' }}>
                      {isSetup ? 'New Admin Passcode' : 'Admin Passcode'}
                    </label>
                    <div className="relative">
                      <KeyRound size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--color-text-tertiary)' }} />
                      <input
                        id="ops-passcode"
                        type="password"
                        autoComplete={isSetup ? 'new-password' : 'current-password'}
                        value={passcode}
                        onChange={(e) => {
                          setPasscode(e.target.value);
                          if (authError) setAuthError(null);
                        }}
                        placeholder={isSetup ? 'At least 10 characters' : 'Enter admin passcode'}
                        className="w-full rounded-xl pl-9 pr-3 py-2.5 text-sm outline-none"
                        style={{
                          background: 'var(--color-bg-secondary)',
                          color: 'var(--color-text)',
                          border: authError ? '1px solid #ef4444' : '1px solid var(--color-border)',
                        }}
                      />
                    </div>
                  </div>

                  {isSetup && (
                    <div className="space-y-1.5">
                      <label htmlFor="ops-passcode-confirm" className="text-xs font-medium" style={{ color: 'var(--color-text)' }}>
                        Confirm Passcode
                      </label>
                      <input
                        id="ops-passcode-confirm"
                        type="password"
                        autoComplete="new-password"
                        value={confirmPasscode}
                        onChange={(e) => {
                          setConfirmPasscode(e.target.value);
                          if (authError) setAuthError(null);
                        }}
                        placeholder="Re-enter passcode"
                        className="w-full rounded-xl px-3 py-2.5 text-sm outline-none"
                        style={{
                          background: 'var(--color-bg-secondary)',
                          color: 'var(--color-text)',
                          border: '1px solid var(--color-border)',
                        }}
                      />
                    </div>
                  )}
                </>
              )}

              {authError && (
                <p role="alert" className="text-xs font-medium text-red-400">
                  {authError}
                </p>
              )}

              <div className="flex gap-2">
                {challengeToken && (
                  <button
                    type="button"
                    onClick={() => {
                      setChallengeToken(null);
                      setTwoFactorCode('');
                      setAuthError(null);
                    }}
                    className="px-4 py-2.5 rounded-xl text-sm font-medium cursor-pointer"
                    style={{
                      background: 'var(--color-bg-secondary)',
                      color: 'var(--color-text-secondary)',
                      border: '1px solid var(--color-border)',
                    }}
                  >
                    Back
                  </button>
                )}
                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-60"
                  style={{ background: 'var(--color-accent)', color: 'var(--color-on-accent)' }}
                >
                  {authSubmitting && <Loader2 size={14} className="animate-spin" />}
                  {challengeToken
                    ? 'Verify & Unlock'
                    : isSetup
                      ? 'Set Passcode & Unlock'
                      : 'Continue'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  const circuitColor =
    data?.circuit.state === 'closed'
      ? '#10b981'
      : data?.circuit.state === 'half_open'
        ? '#f59e0b'
        : '#ef4444';

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8">
      <div className="max-w-6xl mx-auto space-y-6 pb-10">
        {/* Header */}
        <header
          className="rounded-2xl p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4"
          style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--color-accent)' }}>
              <Activity size={14} />
              <span>Private Admin Operations</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--color-text)' }}>
              Production Hub
            </h1>
            <p className="text-sm max-w-2xl" style={{ color: 'var(--color-text-secondary)' }}>
              Protected telemetry, feature controls, two-factor authentication, health checks, and sanitized logs.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={() => void runHealthProbes()}
              disabled={probing}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-60"
              style={{
                background: 'var(--color-bg-secondary)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
              }}
            >
              <ShieldCheck size={14} className={probing ? 'animate-pulse' : ''} />
              {probing ? 'Probing…' : 'Probe Health'}
            </button>
            <button
              onClick={() => void runBackup()}
              disabled={backingUp}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-60"
              style={{
                background: 'var(--color-bg-secondary)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
              }}
            >
              <HardDrive size={14} />
              {backingUp ? 'Queueing…' : 'Backup Snapshot'}
            </button>
            <button
              onClick={() => void loadSnapshot(token, true)}
              disabled={refreshing}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-60"
              style={{ background: 'var(--color-accent)', color: 'var(--color-on-accent)' }}
            >
              <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
              Refresh
            </button>
            <button
              onClick={() => void lockSession(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              style={{
                background: 'var(--color-bg-secondary)',
                color: 'var(--color-text-secondary)',
                border: '1px solid var(--color-border)',
              }}
              title="Lock Production Hub"
            >
              <LogOut size={14} />
              Lock
            </button>
          </div>
        </header>

        {probe && (
          <div
            className="rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
            style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
          >
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5" style={{ color: probe.healthzOk ? '#10b981' : '#ef4444' }}>
                <CheckCircle2 size={14} />
                Liveness: HTTP {probe.healthzStatus}
              </span>
              <span className="inline-flex items-center gap-1.5" style={{ color: probe.readyzOk ? '#10b981' : '#ef4444' }}>
                <CheckCircle2 size={14} />
                Readiness: HTTP {probe.readyzStatus}
              </span>
            </div>
            <span style={{ color: 'var(--color-text-tertiary)' }}>Checked at {probe.checkedAt}</span>
          </div>
        )}

        {loadError && !data && (
          <div
            className="rounded-2xl p-6 text-center space-y-2"
            style={{ background: 'var(--color-surface)', border: '1px solid rgba(239,68,68,0.4)' }}
          >
            <AlertTriangle size={24} className="mx-auto text-red-400" />
            <p className="text-sm font-medium" style={{ color: 'var(--color-text)' }}>
              {loadError}
            </p>
            <button
              onClick={() => void loadSnapshot(token, true)}
              className="px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
              style={{ background: 'var(--color-accent)', color: 'var(--color-on-accent)' }}
            >
              Retry
            </button>
          </div>
        )}

        {loading && !data && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4" aria-label="Loading telemetry">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-28 rounded-2xl animate-pulse"
                style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
              />
            ))}
          </div>
        )}

        {data && (
          <>
            {/* KPI Cards */}
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div
                className="rounded-2xl p-4 space-y-1.5"
                style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
              >
                <div className="flex items-center justify-between text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                  <span>Uptime / Memory</span>
                  <Clock size={14} style={{ color: 'var(--color-accent)' }} />
                </div>
                <p className="text-xl font-bold" style={{ color: 'var(--color-text)' }}>
                  {formatUptime(data.uptimeSec)}
                </p>
                <p className="text-[11px] flex items-center gap-1" style={{ color: 'var(--color-text-tertiary)' }}>
                  <Cpu size={12} /> {data.memoryMb} MB RSS
                </p>
              </div>

              <div
                className="rounded-2xl p-4 space-y-1.5"
                style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
              >
                <div className="flex items-center justify-between text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                  <span>Latency (P50 / P95 / P99)</span>
                  <Gauge size={14} style={{ color: '#38bdf8' }} />
                </div>
                <p className="text-xl font-bold font-mono" style={{ color: 'var(--color-text)' }}>
                  {data.latency.p50Ms} / {data.latency.p95Ms} / {data.latency.p99Ms} ms
                </p>
                <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                  {data.latency.count} requests · avg {data.latency.avgMs} ms
                </p>
              </div>

              <div
                className="rounded-2xl p-4 space-y-1.5"
                style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
              >
                <div className="flex items-center justify-between text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                  <span>Cache Hit Rate</span>
                  <Database size={14} style={{ color: '#a78bfa' }} />
                </div>
                <p className="text-xl font-bold" style={{ color: 'var(--color-text)' }}>
                  {data.cache.hitRate}%
                </p>
                <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                  {data.cache.entries}/{data.cache.maxEntries} entries · {data.cache.mode}
                </p>
              </div>

              <div
                className="rounded-2xl p-4 space-y-1.5"
                style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
              >
                <div className="flex items-center justify-between text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                  <span>Circuit &amp; Queue</span>
                  <Layers size={14} style={{ color: circuitColor }} />
                </div>
                <p className="text-xl font-bold capitalize" style={{ color: circuitColor }}>
                  {data.circuit.state.replace('_', ' ')}
                </p>
                <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                  {data.queue.running} running · {data.queue.queued} queued · {data.errors.length} err
                </p>
              </div>
            </section>

            {/* Two-Factor Authentication (TOTP 2FA) Card */}
            <section
              className="rounded-2xl p-5 space-y-4"
              style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                    style={{
                      background: data.totpEnabled ? 'rgba(16,185,129,0.14)' : 'rgba(245,158,11,0.14)',
                      color: data.totpEnabled ? '#10b981' : '#f59e0b',
                    }}
                  >
                    <Smartphone size={18} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                        Two-Factor Authentication (TOTP 2FA)
                      </h2>
                      <span
                        className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded"
                        style={{
                          background: data.totpEnabled ? 'rgba(16,185,129,0.16)' : 'rgba(245,158,11,0.16)',
                          color: data.totpEnabled ? '#10b981' : '#f59e0b',
                        }}
                      >
                        {data.totpEnabled ? 'Active' : 'Off'}
                      </span>
                    </div>
                    <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                      {data.totpEnabled
                        ? `Protected with an authenticator app (${data.recoveryCodesRemaining} recovery code${data.recoveryCodesRemaining === 1 ? '' : 's'} remaining).`
                        : 'Add a second sign-in step using Google Authenticator, Authy, 1Password, or Apple Passwords.'}
                    </p>
                  </div>
                </div>

                {!data.totpEnabled && !enroll && (
                  <button
                    onClick={() => void start2faEnroll()}
                    disabled={enrollBusy}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-60 shrink-0"
                    style={{ background: 'var(--color-accent)', color: 'var(--color-on-accent)' }}
                  >
                    {enrollBusy ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
                    Enable 2FA
                  </button>
                )}
                {data.totpEnabled && !disableMode && (
                  <button
                    onClick={() => {
                      setDisableMode(true);
                      setDisableError(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer shrink-0"
                    style={{
                      background: 'var(--color-bg-secondary)',
                      color: '#f87171',
                      border: '1px solid rgba(239,68,68,0.3)',
                    }}
                  >
                    Disable 2FA
                  </button>
                )}
              </div>

              {enrollError && !enroll && (
                <p role="alert" className="text-xs font-medium text-red-400">
                  {enrollError}
                </p>
              )}

              {/* QR Enrollment step */}
              {enroll && (
                <div
                  className="rounded-xl p-4 grid grid-cols-1 md:grid-cols-[200px_1fr] gap-5 items-center"
                  style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
                >
                  <div className="bg-white p-2 rounded-xl w-fit mx-auto">
                    <img src={enroll.qrDataUrl} alt="2FA QR Code" className="w-44 h-44 block" />
                  </div>
                  <form onSubmit={(e) => void confirm2faEnroll(e)} className="space-y-3">
                    <div className="space-y-1">
                      <div className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                        1. Scan this QR code in your authenticator app
                      </div>
                      <p className="text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>
                        Or enter this setup key manually:
                      </p>
                      <div className="flex items-center gap-2">
                        <code
                          className="text-xs font-mono px-2.5 py-1.5 rounded-lg break-all"
                          style={{ background: 'var(--color-surface)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                        >
                          {enroll.secret}
                        </code>
                        <button
                          type="button"
                          onClick={() => copyText(enroll.secret, 'setup key')}
                          className="p-1.5 rounded-lg cursor-pointer"
                          style={{ background: 'var(--color-surface)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}
                          title="Copy setup key"
                        >
                          <Copy size={13} />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="enroll-2fa-code" className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                        2. Enter the 6-digit code to activate
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <input
                          id="enroll-2fa-code"
                          type="text"
                          inputMode="numeric"
                          maxLength={7}
                          value={enrollCode}
                          onChange={(e) => {
                            setEnrollCode(e.target.value);
                            if (enrollError) setEnrollError(null);
                          }}
                          placeholder="000000"
                          className="w-36 rounded-xl px-3 py-2 text-sm font-mono tracking-widest text-center outline-none"
                          style={{
                            background: 'var(--color-surface)',
                            color: 'var(--color-text)',
                            border: enrollError ? '1px solid #ef4444' : '1px solid var(--color-border)',
                          }}
                        />
                        <button
                          type="submit"
                          disabled={enrollBusy}
                          className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-60"
                          style={{ background: 'var(--color-accent)', color: 'var(--color-on-accent)' }}
                        >
                          {enrollBusy ? 'Verifying…' : 'Confirm & Activate'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEnroll(null);
                            setEnrollCode('');
                            setEnrollError(null);
                          }}
                          className="px-3 py-2 rounded-xl text-xs font-medium cursor-pointer"
                          style={{ color: 'var(--color-text-secondary)' }}
                        >
                          Cancel
                        </button>
                      </div>
                      {enrollError && (
                        <p role="alert" className="text-xs font-medium text-red-400">
                          {enrollError}
                        </p>
                      )}
                    </div>
                  </form>
                </div>
              )}

              {/* One-time Recovery Codes shown once right after enabling */}
              {recoveryCodes && (
                <div
                  className="rounded-xl p-4 space-y-3"
                  style={{ background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.3)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold" style={{ color: '#10b981' }}>
                        Save these one-time recovery codes now
                      </div>
                      <p className="text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>
                        They are shown only once and can unlock the hub if you lose your phone.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText(recoveryCodes.join('\n'), 'recovery codes')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                      style={{ background: 'var(--color-surface)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                    >
                      <Copy size={13} /> Copy All
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {recoveryCodes.map((c) => (
                      <code
                        key={c}
                        className="text-xs font-mono text-center py-1.5 rounded-lg"
                        style={{ background: 'var(--color-surface)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                      >
                        {c}
                      </code>
                    ))}
                  </div>
                </div>
              )}

              {/* Disable 2FA confirmation */}
              {disableMode && (
                <form
                  onSubmit={(e) => void handleDisable2fa(e)}
                  className="rounded-xl p-4 space-y-2.5"
                  style={{ background: 'rgba(239,68,68,0.07)', border: '1px solid rgba(239,68,68,0.28)' }}
                >
                  <label htmlFor="disable-2fa-code" className="text-xs font-medium block" style={{ color: 'var(--color-text)' }}>
                    Enter a current 6-digit authenticator code or recovery code to disable 2FA
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      id="disable-2fa-code"
                      type="text"
                      value={disableCode}
                      onChange={(e) => {
                        setDisableCode(e.target.value);
                        if (disableError) setDisableError(null);
                      }}
                      placeholder="123456 or XXXX-XXXX"
                      className="w-44 rounded-xl px-3 py-2 text-xs font-mono outline-none"
                      style={{ background: 'var(--color-surface)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                    />
                    <button
                      type="submit"
                      disabled={enrollBusy}
                      className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer text-white bg-red-500 disabled:opacity-60"
                    >
                      Confirm Disable
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDisableMode(false);
                        setDisableCode('');
                        setDisableError(null);
                      }}
                      className="px-3 py-2 rounded-xl text-xs cursor-pointer"
                      style={{ color: 'var(--color-text-secondary)' }}
                    >
                      Cancel
                    </button>
                  </div>
                  {disableError && (
                    <p role="alert" className="text-xs font-medium text-red-400">
                      {disableError}
                    </p>
                  )}
                </form>
              )}
            </section>

            {/* Feature Flags & Backup */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <section
                className="lg:col-span-2 rounded-2xl p-5 space-y-4"
                style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
              >
                <div>
                  <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                    Feature Flags &amp; Kill-Switches
                  </h2>
                  <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                    Toggle capabilities instantly with optimistic updates and automatic rollback on failure.
                  </p>
                </div>

                <div className="divide-y" style={{ borderColor: 'var(--color-border)' }}>
                  {data.flags.map((flag) => (
                    <div key={flag.key} className="py-3 flex items-center justify-between gap-4 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <div className="text-sm font-medium" style={{ color: 'var(--color-text)' }}>
                          {flag.label}
                        </div>
                        <div className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                          {flag.description}
                        </div>
                      </div>
                      <button
                        onClick={() => void toggleFlag(flag)}
                        disabled={togglingFlag === flag.key}
                        aria-label={`Toggle ${flag.label}`}
                        className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-60 transition-colors"
                        style={{
                          background: flag.enabled ? 'rgba(16,185,129,0.14)' : 'var(--color-bg-secondary)',
                          color: flag.enabled ? '#10b981' : 'var(--color-text-tertiary)',
                          border: '1px solid var(--color-border)',
                        }}
                      >
                        {flag.enabled ? <ToggleRight size={18} /> : <ToggleLeft size={18} />}
                        {flag.enabled ? 'ON' : 'OFF'}
                      </button>
                    </div>
                  ))}
                </div>
              </section>

              <section
                className="rounded-2xl p-5 space-y-4"
                style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
              >
                <div>
                  <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                    Backups &amp; Queue
                  </h2>
                  <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                    Stores the last 5 server snapshots without exposing paths.
                  </p>
                </div>

                {data.lastBackup ? (
                  <div
                    className="rounded-xl p-3 space-y-1 text-xs"
                    style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
                  >
                    <div className="font-semibold" style={{ color: 'var(--color-text)' }}>
                      Latest Snapshot
                    </div>
                    <div style={{ color: 'var(--color-text-tertiary)' }}>
                      {Math.max(1, Math.round(data.lastBackup.bytes / 1024))} KB · {new Date(data.lastBackup.ts).toLocaleString()}
                    </div>
                  </div>
                ) : (
                  <div
                    className="rounded-xl p-4 text-center text-xs"
                    style={{ background: 'var(--color-bg-secondary)', color: 'var(--color-text-tertiary)' }}
                  >
                    No snapshot created yet.
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--color-text-tertiary)' }}>
                    Recent Jobs ({data.queue.recent.length})
                  </div>
                  {data.queue.recent.length === 0 ? (
                    <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                      Queue is idle.
                    </p>
                  ) : (
                    data.queue.recent.slice(0, 4).map((job) => (
                      <div
                        key={job.id}
                        className="flex items-center justify-between text-xs py-1 border-b last:border-b-0"
                        style={{ borderColor: 'var(--color-border)' }}
                      >
                        <span className="truncate" style={{ color: 'var(--color-text)' }}>
                          {job.name}
                        </span>
                        <span
                          className="font-mono uppercase text-[10px]"
                          style={{
                            color:
                              job.status === 'completed'
                                ? '#10b981'
                                : job.status === 'failed'
                                  ? '#ef4444'
                                  : 'var(--color-accent)',
                          }}
                        >
                          {job.status}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>

            {/* Logs & Error Tracker */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <section
                className="rounded-2xl p-5 space-y-3"
                style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                    Recent Request Logs
                  </h2>
                  <span className="text-[11px] font-mono" style={{ color: 'var(--color-text-tertiary)' }}>
                    {data.logs.length} shown
                  </span>
                </div>
                <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
                  {data.logs.length === 0 ? (
                    <p className="text-xs py-6 text-center" style={{ color: 'var(--color-text-tertiary)' }}>
                      No request logs recorded yet.
                    </p>
                  ) : (
                    data.logs.slice(0, 20).map((log, i) => (
                      <div
                        key={`${log.traceId}-${i}`}
                        className="rounded-lg px-3 py-2 text-[11px] font-mono flex flex-wrap items-center justify-between gap-2"
                        style={{ background: 'var(--color-bg-secondary)' }}
                      >
                        <span className="truncate" style={{ color: 'var(--color-text)' }}>
                          <span style={{ color: log.level === 'error' ? '#ef4444' : log.level === 'warn' ? '#f59e0b' : '#10b981' }}>
                            [{log.level.toUpperCase()}]
                          </span>{' '}
                          {log.method || log.event} {log.path || ''}
                        </span>
                        <span style={{ color: 'var(--color-text-tertiary)' }}>
                          {log.status ? `${log.status} · ` : ''}
                          {typeof log.durationMs === 'number' ? `${log.durationMs}ms · ` : ''}
                          #{log.traceId.slice(0, 6)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>

              <section
                className="rounded-2xl p-5 space-y-3"
                style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold flex items-center gap-1.5" style={{ color: 'var(--color-text)' }}>
                    <ShieldAlert size={15} style={{ color: data.errors.length ? '#ef4444' : '#10b981' }} />
                    Error Tracker
                  </h2>
                  <span className="text-[11px] font-mono" style={{ color: 'var(--color-text-tertiary)' }}>
                    {data.errors.length} recorded
                  </span>
                </div>
                {data.errors.length === 0 ? (
                  <div
                    className="rounded-xl p-8 text-center space-y-1.5"
                    style={{ background: 'var(--color-bg-secondary)' }}
                  >
                    <CheckCircle2 size={22} className="mx-auto text-emerald-400" />
                    <p className="text-xs font-medium" style={{ color: 'var(--color-text)' }}>
                      Zero errors tracked
                    </p>
                  </div>
                ) : (
                  <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                    {data.errors.map((err, idx) => (
                      <div
                        key={`${err.traceId}-${idx}`}
                        className="rounded-lg p-3 text-xs space-y-1"
                        style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)' }}
                      >
                        <div className="flex items-center justify-between font-mono text-[10px]" style={{ color: '#f87171' }}>
                          <span>{err.source.toUpperCase()} · #{err.traceId.slice(0, 8)}</span>
                          <span>{new Date(err.ts).toLocaleTimeString()}</span>
                        </div>
                        <p style={{ color: 'var(--color-text)' }}>{err.message}</p>
                        {err.path && (
                          <p className="text-[11px] font-mono" style={{ color: 'var(--color-text-tertiary)' }}>
                            {err.path}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Active Safeguards Summary */}
            <section className="space-y-3">
              <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                Active Safeguards Summary
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {SAFEGUARD_GROUPS.map((group) => (
                  <div
                    key={group.title}
                    className="rounded-2xl p-4 space-y-2.5"
                    style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
                  >
                    <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-secondary)' }}>
                      {group.title}
                    </h3>
                    <ul className="space-y-1.5">
                      {group.items.map((label) => (
                        <li key={label} className="flex items-start gap-2 text-xs" style={{ color: 'var(--color-text)' }}>
                          <CheckCircle2 size={13} className="text-emerald-400 mt-0.5 shrink-0" />
                          <span>{label}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
