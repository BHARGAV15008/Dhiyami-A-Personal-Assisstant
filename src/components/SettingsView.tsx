import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Key,
  Loader2,
  Lock,
  MessageSquare,
  Mic,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  Volume2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type {
  ManagedSecretName,
  SecretStatus,
  SecretsStatusResponse,
} from '../../shared/types';
import { api } from '../api';

interface SettingsViewProps {
  geminiConfigured: boolean;
  onStateRefresh: () => Promise<void>;
  onToast: (text: string, tone?: 'ok' | 'error') => void;
}

const FEATURE_CARDS: Array<{
  key: keyof SecretsStatusResponse['features'];
  label: string;
  detail: string;
  icon: typeof MessageSquare;
}> = [
  {
    key: 'assistantReplies',
    label: 'Live assistant replies',
    detail: 'Streaming chat, tool calling, agents & self-learning',
    icon: MessageSquare,
  },
  {
    key: 'voiceSynthesis',
    label: 'Voice synthesis',
    detail: 'Dhiyami signature woman voice, multilingual TTS & Voice Studio',
    icon: Volume2,
  },
  {
    key: 'micTranscription',
    label: 'Mic transcription',
    detail: 'Speech-to-text for voice input and voice cloning samples',
    icon: Mic,
  },
];

function sourceLabel(secret: SecretStatus): string {
  if (secret.source === 'settings') return 'Attached in Settings → Secrets';
  if (secret.source === 'environment') return 'Supplied by server environment / .env';
  return 'Not attached';
}

export function SettingsView({ geminiConfigured, onStateRefresh, onToast }: SettingsViewProps) {
  const [status, setStatus] = useState<SecretsStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<ManagedSecretName, string>>({
    GEMINI_API_KEY: '',
    ELEVENLABS_API_KEY: '',
  });
  const [visible, setVisible] = useState<Record<ManagedSecretName, boolean>>({
    GEMINI_API_KEY: false,
    ELEVENLABS_API_KEY: false,
  });
  const [busyKey, setBusyKey] = useState<ManagedSecretName | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const next = await api.getSecrets();
      setStatus(next);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load secrets status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleSave = async (name: ManagedSecretName) => {
    const value = drafts[name].trim();
    if (!value) {
      onToast('Paste an API key before saving.', 'error');
      return;
    }
    setBusyKey(name);
    try {
      const res = await api.saveSecret(name, value);
      setStatus({ secrets: res.secrets, features: res.features });
      setDrafts((prev) => ({ ...prev, [name]: '' }));
      setVisible((prev) => ({ ...prev, [name]: false }));
      await onStateRefresh();
      onToast(
        name === 'GEMINI_API_KEY'
          ? 'Gemini API key attached. Live replies, voice synthesis, and mic transcription are enabled.'
          : 'ElevenLabs API key attached.'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not save API key.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemove = async (secret: SecretStatus) => {
    if (typeof window !== 'undefined') {
      const ok = window.confirm(`Remove the saved ${secret.label} from Settings → Secrets?`);
      if (!ok) return;
    }
    setBusyKey(secret.name);
    try {
      const res = await api.removeSecret(secret.name);
      setStatus({ secrets: res.secrets, features: res.features });
      await onStateRefresh();
      const updated = res.secrets.find((s) => s.name === secret.name);
      if (updated?.configured && updated.source === 'environment') {
        onToast('Key is still supplied by the server environment, so it remains active.', 'error');
      } else {
        onToast(`${secret.label} removed.`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not remove API key.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const secrets = status?.secrets ?? [];
  const features = status?.features;
  const effectiveConfigured = status
    ? Boolean(status.features.assistantReplies)
    : geminiConfigured;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-cyan-700 dark:text-cyan-400">
            Settings → Secrets
          </p>
          <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            API keys &amp; secrets
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Attach provider keys on the server to enable live assistant replies, voice synthesis, and mic transcription.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadStatus()}
          disabled={loading}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Refresh status
        </button>
      </div>

      {/* Tabs: Settings -> Secrets */}
      <div className="flex gap-1 border-b border-slate-200 dark:border-slate-800">
        <span className="inline-flex items-center gap-1.5 border-b-2 border-cyan-700 px-3 pb-2.5 pt-1.5 text-xs font-semibold text-cyan-800 dark:border-cyan-400 dark:text-cyan-300">
          <Key className="h-3.5 w-3.5" aria-hidden="true" />
          Secrets
        </span>
      </div>

      {loadError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          {loadError}
        </div>
      )}

      {/* Feature readiness */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck
              className={`h-4 w-4 ${
                effectiveConfigured ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
              }`}
              aria-hidden="true"
            />
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              AI &amp; voice readiness
            </h3>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
              effectiveConfigured
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                : 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
            }`}
          >
            {effectiveConfigured ? 'Live features enabled' : 'API key required'}
          </span>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {FEATURE_CARDS.map((card) => {
            const Icon = card.icon;
            const enabled = features ? features[card.key] : false;
            return (
              <div
                key={card.key}
                className={`rounded-lg border p-3.5 ${
                  enabled
                    ? 'border-emerald-200 bg-emerald-50/50 dark:border-emerald-900/60 dark:bg-emerald-950/20'
                    : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <Icon
                    className={`h-4 w-4 ${
                      enabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span
                    className={`text-[11px] font-medium ${
                      enabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {enabled ? 'Enabled' : 'Waiting for key'}
                  </span>
                </div>
                <p className="mt-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {card.label}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  {card.detail}
                </p>
              </div>
            );
          })}
        </div>
        {!effectiveConfigured && !loading && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <p>
              Attach <span className="font-mono">GEMINI_API_KEY</span> below. It takes effect immediately — no server restart required.
            </p>
          </div>
        )}
      </section>

      {/* Secret cards */}
      {loading && !status ? (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-5 text-xs text-slate-500 dark:border-slate-800 dark:bg-[#10161d] dark:text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Loading secrets status…
        </div>
      ) : (
        <div className="space-y-4">
          {secrets.map((secret) => {
            const isGemini = secret.name === 'GEMINI_API_KEY';
            const isBusy = busyKey === secret.name;
            const draft = drafts[secret.name];
            const shown = visible[secret.name];
            return (
              <section
                key={secret.name}
                className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {secret.label}
                      </h3>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          secret.configured
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {secret.configured ? (
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        )}
                        {secret.configured ? 'Configured' : 'Not attached'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {secret.description}
                    </p>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {secret.name}
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>{sourceLabel(secret)}</span>
                  {secret.configured && secret.maskedValue && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{secret.maskedValue}</span>
                    </>
                  )}
                  {secret.updatedAt && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Updated {new Date(secret.updatedAt).toLocaleString()}</span>
                    </>
                  )}
                </div>

                <div className="mt-4">
                  <label
                    htmlFor={`secret-${secret.name}`}
                    className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    {secret.configured ? 'Replace API key' : `Attach ${secret.name}`}
                  </label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <div className="relative min-w-0 flex-1">
                      <input
                        id={`secret-${secret.name}`}
                        type={shown ? 'text' : 'password'}
                        value={draft}
                        onChange={(e) => setDrafts((prev) => ({ ...prev, [secret.name]: e.target.value }))}
                        placeholder={
                          isGemini
                            ? 'Paste your Gemini API key (starts with AIza…)'
                            : 'Paste your ElevenLabs API key'
                        }
                        autoComplete="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 pr-9 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-cyan-600 focus:outline-none focus:ring-2 focus:ring-cyan-600/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => setVisible((prev) => ({ ...prev, [secret.name]: !prev[secret.name] }))}
                        aria-label={shown ? `Hide ${secret.name}` : `Show ${secret.name}`}
                        className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        {shown ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSave(secret.name)}
                        disabled={isBusy || !draft.trim()}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-cyan-700 px-3.5 text-xs font-medium text-white transition-colors hover:bg-cyan-800 disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Save className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        Save key
                      </button>
                      {secret.source === 'settings' && (
                        <button
                          type="button"
                          onClick={() => void handleRemove(secret)}
                          disabled={isBusy}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}

      <section className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-[11px] leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-400">
        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
        <p>
          Keys are stored server-side only in <span className="font-mono">data/dhiyami-secrets.json</span> (file mode 0600, gitignored) and are never returned to the browser. Explicit <span className="font-mono">.env</span> or process environment values take precedence until replaced here.
        </p>
      </section>
    </div>
  );
}
