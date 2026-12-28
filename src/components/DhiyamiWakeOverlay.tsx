import {
  ArrowRight,
  Briefcase,
  Building2,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_ASSISTANT_VOICE, DHIYAMI_SIGNATURE_VOICE_ID } from '../../shared/voices';
import { getWakeGreeting, resolveWakeNavigation } from '../../shared/wakeWord';
import { api } from '../api';
import { getSpeechRecognitionCtor } from '../hooks/useWakeWord';
import { DhiyamiLogo } from './DhiyamiLogo';
import type { NavSection } from './Layout';

interface DhiyamiWakeOverlayProps {
  open: boolean;
  initialTranscript?: string;
  wakeWordEnabled: boolean;
  wakeWordSupported: boolean;
  wakeWordError?: string | null;
  onToggleWakeWord: () => void;
  onClose: () => void;
  onNavigate: (section: NavSection) => void;
  onSubmitPrompt: (prompt: string) => void;
}

export function DhiyamiWakeOverlay({
  open,
  initialTranscript = '',
  wakeWordEnabled,
  wakeWordSupported,
  wakeWordError,
  onToggleWakeWord,
  onClose,
  onNavigate,
  onSubmitPrompt,
}: DhiyamiWakeOverlayProps) {
  const [command, setCommand] = useState(initialTranscript);
  const [capturing, setCapturing] = useState(false);
  const [speakingGreeting, setSpeakingGreeting] = useState(false);
  const [loadingGreeting, setLoadingGreeting] = useState(false);
  const [micNote, setMicNote] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const recRef = useRef<{ stop: () => void } | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);

  const greeting = useMemo(() => getWakeGreeting(), [open]);

  const stopGreetingAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setSpeakingGreeting(false);
    setLoadingGreeting(false);
  }, []);

  const handleSpeakGreeting = useCallback(async () => {
    if (speakingGreeting || loadingGreeting) {
      stopGreetingAudio();
      return;
    }
    stopGreetingAudio();
    setMicNote(null);
    setLoadingGreeting(true);
    try {
      let lang = 'auto';
      let voiceProfileId = DHIYAMI_SIGNATURE_VOICE_ID;
      let tone: 'professional' | 'casual' | 'friend' | 'partner' | 'confidante' = 'professional';
      try {
        lang = localStorage.getItem('dhiyami_speech_language') || 'auto';
        voiceProfileId = localStorage.getItem('dhiyami_voice_id') || DHIYAMI_SIGNATURE_VOICE_ID;
        const savedTone = localStorage.getItem('dhiyami_tone_mode');
        if (savedTone === 'friend' || savedTone === 'partner' || savedTone === 'confidante' || savedTone === 'casual') {
          tone = savedTone;
        }
      } catch {
        // ignore
      }
      const greetingText =
        lang === 'hi-IN'
          ? tone === 'partner'
            ? 'हाय जान, मैं आ गई हूँ। कैसा रहा तुम्हारा दिन? बताओ मैं क्या करूँ तुम्हारे लिए?'
            : tone === 'friend'
              ? 'अरे यार, मैं आ गई! बोलो आज क्या धमाल मचाना है?'
              : 'नमस्ते, मैं धियामी हूँ। मैं जाग गई हूँ। बताइए, मैं आपकी क्या मदद करूँ?'
          : lang === 'mr-IN'
            ? 'नमस्कार, मी धियामी आहे. मी तयार आहे, सांगा मी तुमची काय मदत करू?'
            : lang === 'es-ES'
              ? 'Hola, soy Dhiyami. Estoy despierta. ¿Cómo puedo ayudarte?'
              : lang === 'fr-FR'
                ? 'Bonjour, je suis Dhiyami. Je suis prête. Comment puis-je vous aider ?'
                : tone === 'partner'
                  ? "Hey, I'm right here with you. How's your day going? Tell me anything you need."
                  : tone === 'friend'
                    ? "Hey! I'm up and ready — what are we getting into today?"
                    : `${greeting} How may I help you?`;
      const res = await api.speakReply({
        text: greetingText,
        voice: DEFAULT_ASSISTANT_VOICE,
        voiceProfileId,
        specialistMode: 'operations',
        tone,
        language: lang,
      });
      const binary = atob(res.data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const blob = new Blob([bytes], { type: res.mimeType || 'audio/wav' });
      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => stopGreetingAudio();
      audio.onerror = () => {
        stopGreetingAudio();
        setMicNote('Could not play audio in this browser.');
      };
      setLoadingGreeting(false);
      setSpeakingGreeting(true);
      await audio.play();
    } catch (err) {
      stopGreetingAudio();
      setMicNote(err instanceof Error ? err.message : 'Voice greeting failed.');
    }
  }, [speakingGreeting, loadingGreeting, stopGreetingAudio, greeting]);

  useEffect(() => {
    if (!open) {
      try {
        recRef.current?.stop();
      } catch {
        // ignore
      }
      recRef.current = null;
      stopGreetingAudio();
      setCapturing(false);
      setMicNote(null);
      return;
    }

    setCommand(initialTranscript);
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 140);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      stopGreetingAudio();
    };
  }, [open, initialTranscript, onClose, stopGreetingAudio]);

  const toggleVoiceCapture = () => {
    if (capturing) {
      try {
        recRef.current?.stop();
      } catch {
        // ignore
      }
      recRef.current = null;
      setCapturing(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setMicNote('Voice capture is unavailable in this browser. Type your command below.');
      return;
    }

    setMicNote(null);
    const rec = new Ctor();
    rec.continuous = false;
    rec.interimResults = true;
    try {
      const savedLang = localStorage.getItem('dhiyami_speech_language') || 'auto';
      rec.lang = savedLang === 'auto' ? (navigator.language || 'en-US') : savedLang;
    } catch {
      rec.lang = 'en-US';
    }
    let lastSpoken = '';
    rec.onresult = (event) => {
      let combined = '';
      for (let i = 0; i < event.results.length; i += 1) {
        combined += event.results[i]?.[0]?.transcript ?? '';
      }
      lastSpoken = combined.trim();
      setCommand(lastSpoken);
    };
    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        setMicNote('Microphone access was blocked. Allow mic permission or type below.');
      }
      setCapturing(false);
    };
    rec.onend = () => {
      setCapturing(false);
      recRef.current = null;
      if (lastSpoken && wakeWordEnabled) {
        const navTarget = resolveWakeNavigation(lastSpoken);
        if (navTarget) {
          onNavigate(navTarget);
          onClose();
        } else {
          onSubmitPrompt(lastSpoken);
          onClose();
        }
      }
    };
    try {
      recRef.current = rec;
      rec.start();
      setCapturing(true);
    } catch {
      setMicNote('Could not access the microphone right now.');
      setCapturing(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = command.trim();
    if (!text) {
      onNavigate('assistant');
      onClose();
      return;
    }
    const navTarget = resolveWakeNavigation(text);
    if (navTarget) {
      onNavigate(navTarget);
      onClose();
      return;
    }
    onSubmitPrompt(text);
    onClose();
  };

  if (!open) return null;

  const quickActions: Array<{ label: string; section: NavSection; icon: typeof MessageSquare }> = [
    { label: 'Assistant', section: 'assistant', icon: MessageSquare },
    { label: 'Startup Hub', section: 'startup', icon: Building2 },
    { label: 'Career & Portfolio', section: 'career', icon: Briefcase },
    { label: 'Security Ops', section: 'security', icon: ShieldCheck },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Dhiyami Wake Up"
      data-testid="dhiyami-wake-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="dhy-wake-backdrop fixed inset-0 z-[100] flex flex-col items-center justify-between overflow-hidden bg-[#050910]/96 px-6 py-8 text-slate-100 backdrop-blur-xl"
    >
      {/* Layered soft atmospheric aurora lighting */}
      <div
        aria-hidden="true"
        className="dhy-aurora-drift pointer-events-none absolute -top-32 left-1/2 h-[540px] w-[720px] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(6,182,212,0.22),rgba(8,51,68,0.12)_45%,transparent_72%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-[-160px] left-1/2 h-[420px] w-[620px] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(253,230,138,0.09),rgba(2,132,199,0.08)_42%,transparent_72%)]"
      />

      {/* Top controls */}
      <div className="relative z-10 flex w-full max-w-5xl items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <DhiyamiLogo size={28} surface="dark" />
          <span className="font-display text-sm font-semibold tracking-tight text-slate-100 whitespace-nowrap">
            Dhiyami
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSpeakGreeting()}
            aria-label={speakingGreeting ? 'Stop greeting voice' : "Hear Dhiyami's voice"}
            className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap ${
              speakingGreeting || loadingGreeting
                ? 'border-amber-300/50 bg-amber-400/15 text-amber-100 hover:bg-amber-400/25'
                : 'border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-slate-600 hover:text-white'
            }`}
          >
            {loadingGreeting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : speakingGreeting ? (
              <Square className="h-3 w-3 fill-current" />
            ) : (
              <Volume2 className="h-3.5 w-3.5 text-cyan-300" />
            )}
            {speakingGreeting ? 'Speaking…' : 'Hear voice'}
          </button>
          {wakeWordSupported && (
            <button
              type="button"
              onClick={onToggleWakeWord}
              className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                wakeWordEnabled
                  ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                  : 'border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-slate-600 hover:text-white'
              }`}
            >
              {wakeWordEnabled ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
              {wakeWordEnabled ? 'Voice wake on' : 'Enable voice wake'}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wake screen"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-900/70 text-slate-300 transition-colors hover:border-slate-500 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Center Awakening Stage */}
      <div className="dhy-wake-rise relative z-10 flex w-full max-w-2xl flex-col items-center text-center">
        {/* Emblem + Concentric Awakening Ripples */}
        <div className="relative flex h-56 w-56 items-center justify-center">
          <span
            aria-hidden="true"
            className="dhy-wake-ripple-1 pointer-events-none absolute inset-4 rounded-full border border-cyan-400/35"
          />
          <span
            aria-hidden="true"
            className="dhy-wake-ripple-2 pointer-events-none absolute inset-4 rounded-full border border-cyan-300/25"
          />
          <span
            aria-hidden="true"
            className="dhy-wake-ripple-3 pointer-events-none absolute inset-4 rounded-full border border-amber-200/20"
          />

          {/* Dual precision rotating arcs */}
          <svg
            viewBox="0 0 220 220"
            className="dhy-wake-orbit pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            <circle
              cx="110"
              cy="110"
              r="98"
              fill="none"
              stroke="rgba(103,232,249,0.28)"
              strokeWidth="1.25"
              strokeDasharray="64 46 24 46"
              strokeLinecap="round"
            />
          </svg>
          <svg
            viewBox="0 0 220 220"
            className="dhy-wake-orbit-reverse pointer-events-none absolute inset-3 h-[calc(100%-24px)] w-[calc(100%-24px)]"
            aria-hidden="true"
          >
            <circle
              cx="110"
              cy="110"
              r="84"
              fill="none"
              stroke="rgba(253,230,138,0.22)"
              strokeWidth="1.2"
              strokeDasharray="42 62"
              strokeLinecap="round"
            />
          </svg>

          <DhiyamiLogo size={124} animated surface="dark" className="relative z-10 drop-shadow-[0_0_28px_rgba(34,211,238,0.32)]" />
        </div>

        {/* Display greeting */}
        <h2
          className="mt-4 font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl"
          style={{ textWrap: 'balance' }}
        >
          {capturing ? 'Listening to you…' : greeting}
        </h2>
        <p className="mt-2.5 text-sm text-slate-300/90">
          Ask anything, speak a command, or jump straight into your workspace.
        </p>

        {/* Interactive command bar */}
        <form onSubmit={handleSubmit} className="mt-8 w-full max-w-xl">
          <div className="flex items-center gap-2 rounded-2xl border border-slate-700/80 bg-[#0b131e]/90 p-2 shadow-[0_20px_60px_rgba(0,0,0,0.45)] focus-within:border-cyan-400/60 focus-within:ring-1 focus-within:ring-cyan-400/20">
            <button
              type="button"
              onClick={toggleVoiceCapture}
              aria-label={capturing ? 'Stop listening' : 'Speak command'}
              className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors ${
                capturing
                  ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                  : 'bg-slate-800/90 text-cyan-300 hover:bg-slate-700 hover:text-white'
              }`}
            >
              <Mic className="h-5 w-5" />
            </button>
            <input
              ref={inputRef}
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder='Try "open startup hub" or ask a question…'
              className="h-11 min-w-0 flex-1 bg-transparent px-2 text-sm text-white placeholder:text-slate-400/80 focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex h-11 shrink-0 items-center gap-2 rounded-xl bg-cyan-500 px-4 text-sm font-semibold text-slate-950 transition-colors hover:bg-cyan-400 whitespace-nowrap"
            >
              {command.trim() ? 'Run' : 'Open'}
              {command.trim() ? <Send className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}
            </button>
          </div>
          {(micNote || wakeWordError) && (
            <p className="mt-2.5 text-xs text-amber-300/90">
              {micNote || wakeWordError}
            </p>
          )}
        </form>

        {/* Quick navigation row */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          {quickActions.map((act) => {
            const Icon = act.icon;
            return (
              <button
                key={act.section}
                type="button"
                onClick={() => {
                  onNavigate(act.section);
                  onClose();
                }}
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/75 px-3.5 text-xs font-medium text-slate-300 transition-colors hover:border-cyan-500/40 hover:bg-slate-800 hover:text-white whitespace-nowrap"
              >
                <Icon className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                {act.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Subtle footer shortcut hint */}
      <p className="relative z-10 text-xs text-slate-400">
        Say &ldquo;Hey Dhiyami&rdquo; with voice wake on · Press <span className="font-mono text-slate-200">Alt+D</span> anytime · <span className="font-mono text-slate-200">Esc</span> to close
      </p>
    </div>
  );
}
