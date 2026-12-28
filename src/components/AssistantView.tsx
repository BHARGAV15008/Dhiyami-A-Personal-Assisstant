import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Loader2,
  Maximize2,
  Mic,
  Search,
  Send,
  SlidersHorizontal,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { resolveAdaptiveTone } from '../../shared/rules';
import { SPECIALIST_ORDER, SPECIALIST_PROFILES } from '../../shared/specialists';
import type {
  AgentDefinition,
  AppStatePayload,
  ChatMessage,
  SpecialistMode,
  ToneMode,
  ToolDefinition,
  VoiceProfile,
} from '../../shared/types';
import {
  ALL_DEFAULT_VOICE_PROFILES,
  DEFAULT_VOICE_ID,
  DHIYAMI_SIGNATURE_VOICE_ID,
  SUPPORTED_SPEECH_LANGUAGES,
  VOICE_PROVIDER_LABELS,
} from '../../shared/voices';
import { api } from '../api';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { AnimatedMarkdown } from './AnimatedMarkdown';
import { DhiyamiLogo } from './DhiyamiLogo';
import { ExecutionStatusText, formatShortTimestamp, SafetyTierText } from './StatusText';
import { VoiceOrb, type OrbState } from './VoiceOrb';
import { VoiceStudioModal } from './VoiceStudioModal';

interface AssistantViewProps {
  messages: ChatMessage[];
  tools: ToolDefinition[];
  agents?: AgentDefinition[];
  voiceProfiles: VoiceProfile[];
  elevenlabsConfigured?: boolean;
  geminiConfigured: boolean;
  darkMode: boolean;
  onSend: (
    prompt: string,
    thinkingLevel: string,
    specialistMode: SpecialistMode,
    enabledToolNames: string[],
    toneMode: ToneMode
  ) => Promise<ChatMessage | null>;
  onClear: () => Promise<void>;
  onOpenApprovals: () => void;
  onFeedback?: (payload: {
    messageId: string;
    rating: 'up' | 'down' | 'correction';
    userPrompt: string;
    assistantReply: string;
    correctionNote?: string;
    specialistMode?: SpecialistMode;
  }) => Promise<void>;
  onStateUpdate?: (next: AppStatePayload) => void;
  sending: boolean;
  streamingUserMsg?: ChatMessage | null;
  streamingReply?: string;
  errorMessage: string | null;
}

const ORB_LABELS: Record<OrbState, string> = {
  idle: 'Ready',
  listening: 'Listening…',
  thinking: 'Processing…',
  speaking: 'Speaking…',
  error: 'Attention needed',
};

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

function resolveSupportedMime(): { mimeType: string; sendMime: 'audio/webm' | 'audio/mp4' | 'audio/ogg' | 'audio/wav' } {
  if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported) {
    if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
      return { mimeType: 'audio/webm;codecs=opus', sendMime: 'audio/webm' };
    }
    if (MediaRecorder.isTypeSupported('audio/webm')) {
      return { mimeType: 'audio/webm', sendMime: 'audio/webm' };
    }
    if (MediaRecorder.isTypeSupported('audio/mp4')) {
      return { mimeType: 'audio/mp4', sendMime: 'audio/mp4' };
    }
    if (MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')) {
      return { mimeType: 'audio/ogg;codecs=opus', sendMime: 'audio/ogg' };
    }
  }
  return { mimeType: '', sendMime: 'audio/wav' };
}

export function AssistantView({
  messages,
  tools,
  agents = [],
  voiceProfiles,
  elevenlabsConfigured = false,
  geminiConfigured,
  darkMode,
  onSend,
  onClear,
  onOpenApprovals,
  onFeedback,
  onStateUpdate,
  sending,
  streamingUserMsg,
  streamingReply = '',
  errorMessage,
}: AssistantViewProps) {
  const [prompt, setPrompt] = useState('');
  const [thinkingLevel, setThinkingLevel] = useState<'minimal' | 'low' | 'medium' | 'high'>('minimal');
  const [specialistMode, setSpecialistMode] = useState<SpecialistMode>('operations');
  const [toneMode, setToneMode] = useState<ToneMode>(() => {
    try {
      const saved = localStorage.getItem('dhiyami_tone_mode') as ToneMode | null;
      if (
        saved &&
        ['auto', 'professional', 'casual', 'incident', 'friend', 'partner', 'confidante'].includes(saved)
      ) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'auto';
  });
  const availableVoices = useMemo(() => {
    const base = voiceProfiles.length > 0 ? voiceProfiles : ALL_DEFAULT_VOICE_PROFILES;
    const priority = new Map<string, number>([
      [DHIYAMI_SIGNATURE_VOICE_ID, 0],
      ['dhiyami-velvet', 1],
      ['dhiyami-partner', 2],
      ['dhiyami-friend', 3],
      ['dhiyami-confidante', 4],
    ]);
    return [...base].sort((a, b) => (priority.get(a.id) ?? 99) - (priority.get(b.id) ?? 99));
  }, [voiceProfiles]);
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>(() => {
    try {
      const migrated = localStorage.getItem('dhiyami_voice_v2_set') === '1';
      const stored = localStorage.getItem('dhiyami_voice_id');
      if (!migrated && (!stored || stored === 'builtin-charon')) {
        localStorage.setItem('dhiyami_voice_id', DEFAULT_VOICE_ID);
        localStorage.setItem('dhiyami_voice_v2_set', '1');
        return DEFAULT_VOICE_ID;
      }
      return stored || DEFAULT_VOICE_ID;
    } catch {
      return DEFAULT_VOICE_ID;
    }
  });
  const [speechLanguage, setSpeechLanguage] = useState<string>(() => {
    try {
      return localStorage.getItem('dhiyami_speech_language') || 'auto';
    } catch {
      return 'auto';
    }
  });
  const handleSelectSpeechLanguage = useCallback((nextLang: string) => {
    setSpeechLanguage(nextLang);
    try {
      localStorage.setItem('dhiyami_speech_language', nextLang);
    } catch {
      // Ignore storage error
    }
  }, []);
  const activeLanguageLabel =
    SUPPORTED_SPEECH_LANGUAGES.find((l) => l.code === speechLanguage)?.label ?? 'Auto (all languages)';

  const [voiceStudioOpen, setVoiceStudioOpen] = useState(false);
  const [previewingVoiceId, setPreviewingVoiceId] = useState<string | null>(null);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [voiceModeOpen, setVoiceModeOpen] = useState(false);
  const [showToolsPanel, setShowToolsPanel] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<'tools' | 'agents'>('tools');
  const [capabilitySearch, setCapabilitySearch] = useState('');
  const [boundToolNames, setBoundToolNames] = useState<string[]>(() =>
    tools.filter((t) => t.enabled && t.safetyTier !== 'blocked').map((t) => t.name)
  );
  const enabledAgents = useMemo(() => agents.filter((a) => a.enabled), [agents]);
  const [expandedTraceId, setExpandedTraceId] = useState<string | null>(null);
  const [animatedMsgId, setAnimatedMsgId] = useState<string | null>(null);
  const [teachingMsgId, setTeachingMsgId] = useState<string | null>(null);
  const [teachDraft, setTeachDraft] = useState('');
  const [submittingFeedbackId, setSubmittingFeedbackId] = useState<string | null>(null);

  const activeVoiceProfile =
    availableVoices.find((v) => v.id === selectedVoiceId) ?? availableVoices[0];

  const handleSelectVoice = useCallback((nextId: string) => {
    setSelectedVoiceId(nextId);
    try {
      localStorage.setItem('dhiyami_voice_id', nextId);
      localStorage.setItem('dhiyami_voice_v2_set', '1');
    } catch {
      // Ignore storage error
    }
  }, []);

  // Voice & audio runtime state
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [synthesizingMsgId, setSynthesizingMsgId] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const debouncedCapabilitySearch = useDebouncedValue(capabilitySearch, 180);
  const specialist = SPECIALIST_PROFILES[specialistMode];
  const selectableTools = tools.filter((t) => t.enabled && t.safetyTier !== 'blocked');
  const filteredSidebarTools = useMemo(() => {
    const q = debouncedCapabilitySearch.trim().toLowerCase();
    if (!q) return selectableTools.slice(0, 60);
    return selectableTools
      .filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          (t.group || '').toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [debouncedCapabilitySearch, selectableTools]);
  const filteredSidebarAgents = useMemo(() => {
    const q = debouncedCapabilitySearch.trim().toLowerCase();
    if (!q) return enabledAgents.slice(0, 60);
    return enabledAgents
      .filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.role.toLowerCase().includes(q) ||
          (a.group || '').toLowerCase().includes(q) ||
          a.description.toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [debouncedCapabilitySearch, enabledAgents]);

  const liveTone = useMemo(() => {
    const now = new Date();
    return resolveAdaptiveTone({
      requestedMode: toneMode,
      prompt,
      specialistMode,
      hourOfDay: now.getHours(),
      dayOfWeek: now.getDay(),
    });
  }, [toneMode, prompt, specialistMode]);

  const orbState: OrbState = isRecording
    ? 'listening'
    : sending || isTranscribing || Boolean(synthesizingMsgId)
      ? 'thinking'
      : speakingMsgId
        ? 'speaking'
        : errorMessage || voiceError
          ? 'error'
          : 'idle';

  useEffect(() => {
    const activeSet = new Set(selectableTools.map((t) => t.name));
    setBoundToolNames((prev) => {
      const kept = prev.filter((n) => activeSet.has(n));
      if (kept.length === 0 && activeSet.size > 0) return Array.from(activeSet);
      return kept;
    });
  }, [tools]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const stopPlayback = useCallback(() => {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.src = '';
      audioElRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setSpeakingMsgId(null);
    setSynthesizingMsgId(null);
    if (!isRecording) {
      analyserRef.current = null;
    }
  }, [isRecording]);

  const stopMicStream = useCallback(() => {
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((track) => track.stop());
      micStreamRef.current = null;
    }
    analyserRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      stopPlayback();
      stopMicStream();
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => undefined);
      }
    };
  }, []);

  const ensureAudioContext = async (): Promise<AudioContext> => {
    let ctx = audioCtxRef.current;
    if (!ctx || ctx.state === 'closed') {
      const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new AudioCtor();
      audioCtxRef.current = ctx;
    }
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    return ctx;
  };

  const speakMessage = useCallback(
    async (msg: ChatMessage) => {
      if (speakingMsgId === msg.id || synthesizingMsgId === msg.id) {
        stopPlayback();
        return;
      }

      stopPlayback();
      setVoiceError(null);
      setSynthesizingMsgId(msg.id);

      try {
        const res = await api.speakReply({
          text: msg.content,
          voice: activeVoiceProfile.baseVoice,
          voiceProfileId: activeVoiceProfile.id,
          specialistMode: msg.specialistMode ?? specialistMode,
          tone: msg.tone ?? liveTone.tone,
          language: speechLanguage,
        });
        const binary = atob(res.data);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: res.mimeType || 'audio/wav' });
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;

        const audio = new Audio(url);
        audioElRef.current = audio;

        try {
          const ctx = await ensureAudioContext();
          const source = ctx.createMediaElementSource(audio);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 128;
          analyser.smoothingTimeConstant = 0.78;
          source.connect(analyser);
          analyser.connect(ctx.destination);
          analyserRef.current = analyser;
        } catch {
          // Audio playback still works if Web Audio analyser graph cannot attach
        }

        audio.onended = () => {
          stopPlayback();
        };
        audio.onerror = () => {
          stopPlayback();
          setVoiceError('Could not play synthesized audio in this browser.');
        };

        setSynthesizingMsgId(null);
        setSpeakingMsgId(msg.id);
        await audio.play();
      } catch (err) {
        stopPlayback();
        setVoiceError(err instanceof Error ? err.message : 'Voice reply failed.');
      }
    },
    [speakingMsgId, synthesizingMsgId, stopPlayback, activeVoiceProfile, specialistMode, liveTone.tone, speechLanguage]
  );

  const handlePreviewVoice = useCallback(
    async (profile: VoiceProfile) => {
      stopPlayback();
      setPreviewingVoiceId(profile.id);
      setVoiceError(null);
      try {
        const langEntry = SUPPORTED_SPEECH_LANGUAGES.find((l) => l.code === speechLanguage);
        const previewText =
          langEntry?.previewText ??
          (profile.id === DHIYAMI_SIGNATURE_VOICE_ID
            ? 'Good to hear from you. I am Dhiyami, ready to speak naturally in any language you choose.'
            : `Hi, I am ${profile.name} speaking inside Dhiyami. Ready whenever you are.`);
        const res = await api.speakReply({
          text: previewText,
          voice: profile.baseVoice,
          voiceProfileId: profile.id,
          specialistMode,
          tone: profile.id === DHIYAMI_SIGNATURE_VOICE_ID ? 'professional' : 'casual',
          language: speechLanguage,
        });
        const binary = atob(res.data);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const blob = new Blob([bytes], { type: res.mimeType || 'audio/wav' });
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;
        const audio = new Audio(url);
        audioElRef.current = audio;
        audio.onended = () => stopPlayback();
        await audio.play();
      } catch (err) {
        setVoiceError(err instanceof Error ? err.message : 'Voice preview failed.');
      } finally {
        setPreviewingVoiceId(null);
      }
    },
    [stopPlayback, specialistMode, speechLanguage]
  );

  const sendPrompt = useCallback(
    async (text: string, forceSpeak = false) => {
      const clean = text.trim();
      if (!clean || sending) return;
      setVoiceError(null);
      setPrompt('');
      const assistantMsg = await onSend(clean, thinkingLevel, specialistMode, boundToolNames, toneMode);
      if (assistantMsg) {
        setAnimatedMsgId(assistantMsg.id);
        if (autoSpeak || forceSpeak) {
          void speakMessage(assistantMsg);
        }
      }
    },
    [sending, onSend, thinkingLevel, specialistMode, boundToolNames, toneMode, autoSpeak, speakMessage]
  );

  const toggleRecording = useCallback(async () => {
    if (isRecording && recorderRef.current) {
      recorderRef.current.stop();
      setIsRecording(false);
      return;
    }

    stopPlayback();
    setVoiceError(null);

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoiceError('Microphone recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;

      try {
        const ctx = await ensureAudioContext();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.7;
        source.connect(analyser);
        analyserRef.current = analyser;
      } catch {
        // Recording still works without live spectrum
      }

      const { mimeType, sendMime } = resolveSupportedMime();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stopMicStream();
        const blob = new Blob(chunksRef.current, { type: sendMime });
        chunksRef.current = [];
        if (blob.size < 400) {
          setVoiceError('Recording was too short. Hold or speak slightly longer.');
          return;
        }
        setIsTranscribing(true);
        try {
          const base64 = await blobToBase64(blob);
          const { transcript } = await api.transcribeAudio({ data: base64, mimeType: sendMime });
          if (!transcript.trim()) {
            setVoiceError('No speech was detected in the recording.');
          } else {
            await sendPrompt(transcript, voiceModeOpen);
          }
        } catch (err) {
          setVoiceError(err instanceof Error ? err.message : 'Transcription failed.');
        } finally {
          setIsTranscribing(false);
        }
      };

      recorder.start();
      setIsRecording(true);
    } catch {
      stopMicStream();
      setVoiceError('Microphone access was denied or no microphone was found.');
    }
  }, [isRecording, stopPlayback, stopMicStream, sendPrompt, voiceModeOpen]);

  const toggleToolBinding = (name: string) => {
    setBoundToolNames((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendPrompt(prompt);
  };

  const latestAssistant = [...messages].reverse().find((m) => m.role === 'assistant') ?? null;

  return (
    <div className="space-y-4">
      {/* Specialist mode switcher */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-[#10161d]">
        <div className="flex flex-nowrap items-center gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80" role="tablist" aria-label="Specialist mode">
          {SPECIALIST_ORDER.map((modeId) => {
            const profile = SPECIALIST_PROFILES[modeId];
            const active = specialistMode === modeId;
            return (
              <button
                key={modeId}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSpecialistMode(modeId)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-cyan-800 shadow-sm dark:bg-[#10161d] dark:text-cyan-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {profile.shortLabel}
              </button>
            );
          })}
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
          {specialist.tagline}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        {/* Chat thread */}
        <div className="lg:col-span-8 flex h-[640px] flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
          {/* Compact orbital core header */}
          <div className="flex flex-col gap-2.5 border-b border-slate-200 px-5 py-3 dark:border-slate-800">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <VoiceOrb state={orbState} size={40} darkMode={darkMode} analyserRef={analyserRef} />
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {specialist.label}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {ORB_LABELS[orbState]} · Smart routing ({boundToolNames.length} tools · {enabledAgents.length} agents) ·{' '}
                    <span
                      data-testid="live-tone-indicator"
                      className={
                        liveTone.tone === 'incident'
                          ? 'font-medium text-amber-700 dark:text-amber-400'
                          : liveTone.tone === 'partner'
                            ? 'font-medium text-rose-700 dark:text-rose-400'
                            : liveTone.tone === 'confidante'
                              ? 'font-medium text-indigo-700 dark:text-indigo-400'
                              : liveTone.tone === 'casual' || liveTone.tone === 'friend'
                                ? 'font-medium text-emerald-700 dark:text-emerald-400'
                                : 'font-medium text-cyan-700 dark:text-cyan-400'
                      }
                    >
                      {liveTone.label}
                    </span>{' '}
                    <span className="hidden sm:inline">({liveTone.reason})</span>
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowToolsPanel((v) => !v)}
                  aria-label="Toggle active tools panel"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 lg:hidden dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <SlidersHorizontal className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onClear}
                  aria-label="Clear conversation"
                  title="Clear conversation"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <label className="sr-only" htmlFor="tone-mode-select">
                Talking tone
              </label>
              <select
                id="tone-mode-select"
                value={toneMode}
                onChange={(e) => {
                  const nextTone = e.target.value as ToneMode;
                  setToneMode(nextTone);
                  try {
                    localStorage.setItem('dhiyami_tone_mode', nextTone);
                  } catch {
                    // ignore
                  }
                  const companionVoiceMap: Partial<Record<ToneMode, string>> = {
                    friend: 'dhiyami-friend',
                    partner: 'dhiyami-partner',
                    confidante: 'dhiyami-confidante',
                  };
                  const suggestedId = companionVoiceMap[nextTone];
                  if (suggestedId && availableVoices.some((v) => v.id === suggestedId)) {
                    setSelectedVoiceId(suggestedId);
                    try {
                      localStorage.setItem('dhiyami_voice_id', suggestedId);
                    } catch {
                      // ignore
                    }
                  }
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="auto">Auto tone</option>
                <option value="professional">Professional</option>
                <option value="casual">Casual</option>
                <option value="friend">Best Friend (Riya)</option>
                <option value="partner">Partner (Aanya)</option>
                <option value="confidante">Confidante (Meera)</option>
                <option value="incident">Incident</option>
              </select>

              <label className="sr-only" htmlFor="thinking-level-select">
                Reasoning depth
              </label>
              <select
                id="thinking-level-select"
                value={thinkingLevel}
                onChange={(e) => setThinkingLevel(e.target.value as typeof thinkingLevel)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="minimal">Fast</option>
                <option value="low">Balanced</option>
                <option value="medium">Deep</option>
                <option value="high">Maximum</option>
              </select>

              <label className="sr-only" htmlFor="voice-select">
                Assistant voice
              </label>
              <select
                id="voice-select"
                value={activeVoiceProfile.id}
                onChange={(e) => handleSelectVoice(e.target.value)}
                className="hidden max-w-[168px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-cyan-600 focus:outline-none sm:block dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                {availableVoices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}{v.isBuiltin ? '' : ` (${VOICE_PROVIDER_LABELS[v.provider]})`}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setVoiceStudioOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Voices
              </button>

              <button
                type="button"
                onClick={() => setAutoSpeak((v) => !v)}
                aria-pressed={autoSpeak}
                aria-label={autoSpeak ? 'Disable automatic voice reply' : 'Enable automatic voice reply'}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  autoSpeak
                    ? 'border-cyan-600 bg-cyan-50 text-cyan-800 dark:border-cyan-500 dark:bg-cyan-950/60 dark:text-cyan-300'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {autoSpeak ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                Voice
              </button>

              <button
                type="button"
                onClick={() => setVoiceModeOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap dark:bg-cyan-700 dark:hover:bg-cyan-600"
              >
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                Voice mode
              </button>
            </div>
          </div>

          {!geminiConfigured && (
            <div className="border-b border-amber-200 bg-amber-50 px-5 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              Attach <span className="font-mono">GEMINI_API_KEY</span> in Settings → Secrets to enable live assistant replies, voice synthesis, and mic transcription.
            </div>
          )}

          {/* Messages */}
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5">
            {messages.map((msg) => {
              const isSpeakingThis = speakingMsgId === msg.id;
              const isSynthThis = synthesizingMsgId === msg.id;
              const msgSpecialist = msg.specialistMode ? SPECIALIST_PROFILES[msg.specialistMode] : null;
              return (
                <div key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : 'space-y-2.5'}>
                  {msg.role === 'user' ? (
                    <div className="max-w-[82%] rounded-xl bg-cyan-700 px-4 py-2.5 text-sm text-white">
                      <p className="whitespace-pre-wrap">{msg.content}</p>
                      <p className="mt-1 text-[11px] text-cyan-100 tabular-nums">
                        {formatShortTimestamp(msg.timestamp)}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-display font-semibold text-slate-900 dark:text-slate-100">
                            Dhiyami
                          </span>
                          {msgSpecialist && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{msgSpecialist.shortLabel}</span>
                            </>
                          )}
                          {msg.tone && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                title={msg.toneReason}
                                className={
                                  msg.tone === 'incident'
                                    ? 'font-medium text-amber-700 dark:text-amber-400'
                                    : msg.tone === 'casual'
                                      ? 'font-medium text-emerald-700 dark:text-emerald-400'
                                      : 'font-medium text-cyan-700 dark:text-cyan-400'
                                }
                              >
                                {msg.tone === 'incident' ? 'Incident' : msg.tone === 'casual' ? 'Casual' : 'Professional'}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{formatShortTimestamp(msg.timestamp)}</span>
                        </div>

                        <button
                          type="button"
                          onClick={() => void speakMessage(msg)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-cyan-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-cyan-300"
                        >
                          {isSynthThis ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : isSpeakingThis ? (
                            <Square className="h-3 w-3 fill-current" />
                          ) : (
                            <Volume2 className="h-3.5 w-3.5" />
                          )}
                          {isSynthThis ? 'Synthesizing…' : isSpeakingThis ? 'Stop' : 'Speak'}
                        </button>
                      </div>

                      {msg.traces && msg.traces.length > 0 && (
                        <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-slate-50 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/50">
                          {msg.traces.map((trace) => {
                            const expanded = expandedTraceId === trace.id;
                            return (
                              <div key={trace.id} className="text-xs">
                                <button
                                  type="button"
                                  onClick={() => setExpandedTraceId(expanded ? null : trace.id)}
                                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800/60"
                                >
                                  <span className="flex min-w-0 items-center gap-2">
                                    {expanded ? (
                                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                    ) : (
                                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                    )}
                                    <span className="font-mono font-medium text-slate-900 dark:text-slate-100 truncate">
                                      {trace.toolName}
                                    </span>
                                    <span className="font-mono text-slate-500 tabular-nums shrink-0">
                                      {trace.durationMs}ms
                                    </span>
                                  </span>
                                  <ExecutionStatusText status={trace.status} />
                                </button>
                                {expanded && (
                                  <div className="space-y-2 border-t border-slate-200 px-3 py-2.5 dark:border-slate-800">
                                    <pre className="overflow-x-auto rounded border border-slate-200 bg-white p-2 font-mono text-[11px] text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                                      {JSON.stringify(trace.args, null, 2)}
                                    </pre>
                                    <pre className="max-h-48 overflow-auto rounded border border-slate-200 bg-white p-2 font-mono text-[11px] text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                                      {trace.output}
                                    </pre>
                                    {trace.approvalId && (
                                      <button
                                        type="button"
                                        onClick={onOpenApprovals}
                                        className="text-xs font-medium text-amber-700 hover:underline dark:text-amber-400"
                                      >
                                        Open pending approval ({trace.approvalId})
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <AnimatedMarkdown
                        content={msg.content}
                        animate={animatedMsgId === msg.id}
                        onComplete={() => setAnimatedMsgId((curr) => (curr === msg.id ? null : curr))}
                      />

                      {msg.routedSummary && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Smart-routed {msg.routedSummary.directToolNames.length} direct tools from{' '}
                          {msg.routedSummary.totalToolsAvailable} available · {msg.routedSummary.totalAgentsAvailable}{' '}
                          agents ready
                        </p>
                      )}

                      {msg.learnedUsedCount && msg.learnedUsedCount > 0 ? (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Applied {msg.learnedUsedCount} learned insight{msg.learnedUsedCount === 1 ? '' : 's'}
                        </p>
                      ) : null}

                      {msg.citations && msg.citations.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs">
                          <span className="text-slate-500 dark:text-slate-400">Sources:</span>
                          {msg.citations.map((c) => (
                            <a
                              key={c.url}
                              href={c.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-cyan-700 hover:underline dark:text-cyan-400"
                            >
                              <span className="max-w-[200px] truncate">{c.title || c.url}</span>
                              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                            </a>
                          ))}
                        </div>
                      )}

                      {onFeedback && (
                        <div className="space-y-2 pt-0.5">
                          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <button
                              type="button"
                              aria-label="Mark reply helpful"
                              disabled={submittingFeedbackId === msg.id}
                              onClick={() => {
                                const msgIdx = messages.findIndex((m) => m.id === msg.id);
                                const prevUser = msgIdx > 0 ? messages.slice(0, msgIdx).reverse().find((m) => m.role === 'user') : undefined;
                                setSubmittingFeedbackId(msg.id);
                                void onFeedback({
                                  messageId: msg.id,
                                  rating: 'up',
                                  userPrompt: prevUser?.content ?? '',
                                  assistantReply: msg.content,
                                  specialistMode: msg.specialistMode,
                                }).finally(() => setSubmittingFeedbackId(null));
                              }}
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors hover:bg-slate-100 dark:hover:bg-slate-800 ${
                                msg.feedbackRating === 'up'
                                  ? 'font-medium text-emerald-700 dark:text-emerald-400'
                                  : ''
                              }`}
                            >
                              <ThumbsUp className="h-3 w-3" />
                              Helpful
                            </button>
                            <button
                              type="button"
                              aria-label="Mark reply needs improvement"
                              disabled={submittingFeedbackId === msg.id}
                              onClick={() => {
                                setTeachingMsgId(teachingMsgId === msg.id ? null : msg.id);
                                setTeachDraft('');
                              }}
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors hover:bg-slate-100 dark:hover:bg-slate-800 ${
                                msg.feedbackRating === 'down'
                                  ? 'font-medium text-amber-700 dark:text-amber-400'
                                  : ''
                              }`}
                            >
                              <ThumbsDown className="h-3 w-3" />
                              Teach / improve
                            </button>
                          </div>

                          {teachingMsgId === msg.id && (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                if (!teachDraft.trim()) return;
                                const msgIdx = messages.findIndex((m) => m.id === msg.id);
                                const prevUser = msgIdx > 0 ? messages.slice(0, msgIdx).reverse().find((m) => m.role === 'user') : undefined;
                                setSubmittingFeedbackId(msg.id);
                                void onFeedback({
                                  messageId: msg.id,
                                  rating: 'correction',
                                  userPrompt: prevUser?.content ?? '',
                                  assistantReply: msg.content,
                                  correctionNote: teachDraft.trim(),
                                  specialistMode: msg.specialistMode,
                                }).finally(() => {
                                  setSubmittingFeedbackId(null);
                                  setTeachingMsgId(null);
                                  setTeachDraft('');
                                });
                              }}
                              className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-900/60"
                            >
                              <input
                                type="text"
                                required
                                value={teachDraft}
                                onChange={(e) => setTeachDraft(e.target.value)}
                                placeholder="Tell Dhiyami how to improve next time…"
                                className="min-w-[180px] flex-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                              />
                              <button
                                type="submit"
                                disabled={submittingFeedbackId === msg.id || !teachDraft.trim()}
                                className="rounded bg-cyan-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-50"
                              >
                                Learn
                              </button>
                            </form>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {streamingUserMsg && (
              <div className="flex justify-end">
                <div className="max-w-[82%] rounded-xl bg-cyan-700 px-4 py-2.5 text-sm text-white">
                  <p className="whitespace-pre-wrap">{streamingUserMsg.content}</p>
                  <p className="mt-1 text-[11px] text-cyan-100 tabular-nums">Just now</p>
                </div>
              </div>
            )}

            {streamingReply ? (
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-display font-semibold text-slate-900 dark:text-slate-100">
                    Dhiyami
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-cyan-700 dark:text-cyan-400">Streaming…</span>
                </div>
                <AnimatedMarkdown content={streamingReply} animate={false} streaming={true} />
              </div>
            ) : (
              (sending || isTranscribing) && (
                <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin text-cyan-700 dark:text-cyan-400" />
                  <span>{isTranscribing ? 'Transcribing voice command…' : 'Thinking…'}</span>
                </div>
              )
            )}

            {(errorMessage || voiceError) && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                {errorMessage || voiceError}
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          {/* Quick prompts & composer */}
          <div className="shrink-0 border-t border-slate-200 p-4 dark:border-slate-800">
            <div className="mb-3 flex flex-wrap gap-2">
              {specialist.quickPrompts.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => setPrompt(q.prompt)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-600 transition-colors hover:border-cyan-600 hover:text-cyan-800 whitespace-nowrap dark:border-slate-700 dark:text-slate-400 dark:hover:border-cyan-500 dark:hover:text-cyan-300"
                >
                  {q.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="flex items-stretch gap-2">
              <button
                type="button"
                onClick={() => void toggleRecording()}
                disabled={sending || isTranscribing}
                aria-label={isRecording ? 'Stop recording voice command' : 'Record voice command'}
                aria-pressed={isRecording}
                className={`inline-flex shrink-0 items-center justify-center rounded-lg border px-3 transition-colors ${
                  isRecording
                    ? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                {isRecording ? <Square className="h-4 w-4 fill-current" /> : <Mic className="h-4 w-4" />}
              </button>

              <label htmlFor="assistant-prompt" className="sr-only">
                Task prompt for Dhiyami
              </label>
              <textarea
                id="assistant-prompt"
                rows={2}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSubmit(e);
                  }
                }}
                placeholder={`Ask ${specialist.label} by text or tap the mic to speak…`}
                className="flex-1 resize-none rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={sending || !prompt.trim()}
                className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-cyan-700 px-4 text-sm font-medium text-white transition-colors hover:bg-cyan-800 disabled:opacity-50 whitespace-nowrap"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                Run
              </button>
            </form>
          </div>
        </div>

        {/* Searchable Capabilities sidebar (Tools & Specialist Agents) */}
        <aside
          className={`lg:col-span-4 flex h-[640px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d] ${
            showToolsPanel ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="space-y-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-800 dark:bg-slate-950/60" role="tablist" aria-label="Workspace capabilities">
                <button
                  type="button"
                  role="tab"
                  aria-selected={sidebarTab === 'tools'}
                  onClick={() => setSidebarTab('tools')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    sidebarTab === 'tools'
                      ? 'bg-white text-cyan-700 shadow-sm dark:bg-slate-800 dark:text-cyan-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  <Wrench className="h-3 w-3" />
                  Tools ({selectableTools.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sidebarTab === 'agents'}
                  onClick={() => setSidebarTab('agents')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    sidebarTab === 'agents'
                      ? 'bg-white text-cyan-700 shadow-sm dark:bg-slate-800 dark:text-cyan-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  <Users className="h-3 w-3" />
                  Agents ({enabledAgents.length})
                </button>
              </div>
              {sidebarTab === 'tools' && (
                <button
                  type="button"
                  onClick={() =>
                    setBoundToolNames(
                      boundToolNames.length === selectableTools.length
                        ? []
                        : selectableTools.map((t) => t.name)
                    )
                  }
                  className="text-xs font-medium text-cyan-700 hover:underline dark:text-cyan-400 whitespace-nowrap"
                >
                  {boundToolNames.length === selectableTools.length ? 'None' : 'All'}
                </button>
              )}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={capabilitySearch}
                onChange={(e) => setCapabilitySearch(e.target.value)}
                aria-label={sidebarTab === 'tools' ? 'Search tools' : 'Search specialist agents'}
                placeholder={
                  sidebarTab === 'tools'
                    ? 'Search 340+ tools (SQLi, VRAM, K8s…)'
                    : 'Search 246+ agents (AppSec, RAG, SOC…)'
                }
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-cyan-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-100 dark:focus:bg-slate-950"
              />
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {sidebarTab === 'tools'
                ? 'Dhiyami auto-routes the best tools per command and can invoke any enabled tool on demand.'
                : 'Click Ask on any specialist to have Dhiyami summon that expert directly in chat.'}
            </p>
          </div>

          {sidebarTab === 'tools' ? (
            <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/80">
              {filteredSidebarTools.map((tool) => {
                const checked = boundToolNames.includes(tool.name);
                return (
                  <li key={tool.id} className="px-4 py-2.5">
                    <label className="flex cursor-pointer items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleToolBinding(tool.name)}
                        className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-cyan-700 focus:ring-cyan-600"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                            {tool.name}
                          </span>
                          <SafetyTierText tier={tool.safetyTier} />
                        </span>
                        {tool.group && (
                          <span className="mt-0.5 block text-[10px] font-medium text-cyan-700/80 dark:text-cyan-400/80 truncate">
                            {tool.group}
                          </span>
                        )}
                        <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                          {tool.description}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
              {filteredSidebarTools.length === 0 && (
                <li className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No tools match “{capabilitySearch}”.
                </li>
              )}
            </ul>
          ) : (
            <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/80">
              {filteredSidebarAgents.map((agent) => (
                <li key={agent.id} className="flex items-start justify-between gap-2 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {agent.name}
                    </p>
                    <p className="text-[10px] font-medium text-cyan-700/80 dark:text-cyan-400/80 truncate">
                      {agent.role} {agent.group ? `· ${agent.group}` : ''}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                      {agent.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPrompt(`Delegate to ${agent.name}: `);
                      setSpecialistMode(agent.specialistMode);
                    }}
                    className="shrink-0 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-cyan-700 hover:bg-cyan-50 dark:border-slate-700 dark:text-cyan-300 dark:hover:bg-slate-800"
                  >
                    Ask
                  </button>
                </li>
              ))}
              {filteredSidebarAgents.length === 0 && (
                <li className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No agents match “{capabilitySearch}”.
                </li>
              )}
            </ul>
          )}
        </aside>
      </div>

      {/* Full-screen Voice Mode HUD */}
      {voiceModeOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Dhiyami Voice Mode"
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#050910] text-slate-100"
        >
          <div
            aria-hidden="true"
            className="dhy-aurora-drift pointer-events-none absolute -top-28 left-1/2 h-[480px] w-[680px] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(6,182,212,0.18),rgba(8,51,68,0.08)_46%,transparent_72%)]"
          />
          <div className="relative z-10 flex items-center justify-between border-b border-slate-800/80 px-6 py-4">
            <div className="flex items-center gap-3">
              <DhiyamiLogo size={26} surface="dark" />
              <span className="font-display text-base font-semibold tracking-tight text-white">
                Dhiyami Voice
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-xs text-slate-400">{specialist.label}</span>
            </div>

            <div className="flex items-center gap-3">
              <select
                aria-label="Voice Mode specialist"
                value={specialistMode}
                onChange={(e) => setSpecialistMode(e.target.value as SpecialistMode)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
              >
                {SPECIALIST_ORDER.map((m) => (
                  <option key={m} value={m}>
                    {SPECIALIST_PROFILES[m].label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  stopPlayback();
                  if (isRecording) recorderRef.current?.stop();
                  setVoiceModeOpen(false);
                }}
                aria-label="Exit voice mode"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-1 flex-col items-center justify-center px-6 py-8 text-center">
            <VoiceOrb
              state={orbState}
              size={268}
              darkMode={true}
              analyserRef={analyserRef}
            />

            <p className="mt-6 font-display text-lg font-medium text-cyan-300">
              {ORB_LABELS[orbState]}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Voice: {activeVoiceProfile.name} · Language: {activeLanguageLabel} · Tone: {liveTone.label} ·{' '}
              {isRecording ? 'Tap mic again when finished speaking' : 'Tap the mic to speak'}
            </p>

            {latestAssistant && (
              <div className="mt-6 max-h-36 max-w-2xl overflow-y-auto px-4 text-sm leading-relaxed text-slate-200">
                {latestAssistant.content.slice(0, 420)}
                {latestAssistant.content.length > 420 ? '…' : ''}
              </div>
            )}

            {(errorMessage || voiceError) && (
              <p className="mt-4 max-w-lg rounded-lg border border-rose-900/70 bg-rose-950/50 px-4 py-2 text-xs text-rose-200">
                {errorMessage || voiceError}
              </p>
            )}

            <div className="mt-8 flex items-center gap-4">
              <button
                type="button"
                onClick={() => void toggleRecording()}
                disabled={sending || isTranscribing}
                aria-label={isRecording ? 'Stop listening' : 'Start listening'}
                className={`inline-flex h-14 w-14 items-center justify-center rounded-full border transition-transform active:scale-95 ${
                  isRecording
                    ? 'border-emerald-400 bg-emerald-600 text-white hover:bg-emerald-500'
                    : 'border-cyan-500/60 bg-cyan-700 text-white hover:bg-cyan-600'
                }`}
              >
                {isRecording ? <Square className="h-5 w-5 fill-current" /> : <Mic className="h-6 w-6" />}
              </button>

              {latestAssistant && (
                <button
                  type="button"
                  onClick={() => void speakMessage(latestAssistant)}
                  className="inline-flex items-center gap-2 rounded-full border border-slate-700 bg-slate-900 px-5 py-3 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800"
                >
                  {speakingMsgId ? <Square className="h-3.5 w-3.5 fill-current" /> : <Volume2 className="h-4 w-4" />}
                  {speakingMsgId ? 'Stop speech' : 'Replay reply'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <VoiceStudioModal
        open={voiceStudioOpen}
        voices={availableVoices}
        selectedVoiceId={activeVoiceProfile.id}
        speechLanguage={speechLanguage}
        onSelectSpeechLanguage={handleSelectSpeechLanguage}
        elevenlabsConfigured={elevenlabsConfigured}
        geminiConfigured={geminiConfigured}
        onClose={() => setVoiceStudioOpen(false)}
        onSelectVoice={handleSelectVoice}
        onStateUpdate={(next) => onStateUpdate?.(next)}
        onPreviewVoice={handlePreviewVoice}
        previewingVoiceId={previewingVoiceId}
      />
    </div>
  );
}
