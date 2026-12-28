import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Heart,
  Sparkles,
  Volume2,
  Square,
  Mic,
  MicOff,
  Plus,
  Trash2,
  Play,
  Brain,
  Zap,
  Check,
  Wand2,
  Loader2,
  AudioWaveform,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  COMPANION_PERSONAS,
  VOICE_STYLES,
  getPersona,
  getVoiceStyle,
  listRankedVoices,
  loadCompanionPrefs,
  saveCompanionPrefs,
  scoreFemaleVoice,
  speakWithCompanionVoice,
  stopCompanionVoice,
  subscribeCompanionPrefs,
  type CompanionPreferences,
  type PersonaId,
  type VoiceEngine,
  type VoiceStyleId,
} from '../lib/companion';
import {
  loadQuickMemories,
  loadRoutines,
  saveQuickMemories,
  saveRoutines,
  tryInstantCommand,
  type VoiceRoutine,
} from '../lib/instantCommands';
import { useAppStore } from '../lib/store';

const EXAMPLE_COMMANDS = [
  'what time is it',
  'calculate 15% of 240',
  'remember that I love lo-fi music',
  'switch to girlfriend mode',
  'dark mode',
  'open dashboard',
];

export function CompanionPage() {
  const navigate = useNavigate();
  const updateSettings = useAppStore((s) => s.updateSettings);

  const [prefs, setPrefs] = useState<CompanionPreferences>(() => loadCompanionPrefs());
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceState, setVoiceState] = useState<'idle' | 'loading' | 'playing'>('idle');
  const [playingEngine, setPlayingEngine] = useState<VoiceEngine | null>(null);
  const [activePreviewId, setActivePreviewId] = useState<VoiceStyleId | null>(null);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);

  const [commandInput, setCommandInput] = useState('');
  const [commandReply, setCommandReply] = useState<string | null>(null);

  const [memories, setMemories] = useState<string[]>(() => loadQuickMemories());
  const [newMemory, setNewMemory] = useState('');

  const [routines, setRoutines] = useState<VoiceRoutine[]>(() => loadRoutines());
  const [newTrigger, setNewTrigger] = useState('');
  const [newSteps, setNewSteps] = useState('');

  const activePersona = getPersona(prefs.personaId);
  const activeStyle = getVoiceStyle(prefs.voiceStyleId);

  useEffect(() => {
    return subscribeCompanionPrefs((next) => setPrefs(next));
  }, []);

  useEffect(() => {
    const refreshVoices = () => setVoices(listRankedVoices());
    refreshVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = refreshVoices;
      return () => {
        window.speechSynthesis.onvoiceschanged = null;
      };
    }
    return undefined;
  }, []);

  const selectPersona = (id: PersonaId) => {
    const p = getPersona(id);
    const preset = getVoiceStyle(p.defaultVoiceStyle);
    const next = saveCompanionPrefs({
      personaId: id,
      voiceStyleId: preset.id,
      pitch: preset.browserPitch,
      rate: preset.browserRate,
    });
    setPrefs(next);
  };

  const previewVoice = (styleId: VoiceStyleId, text?: string) => {
    const preset = getVoiceStyle(styleId);
    const next = saveCompanionPrefs({
      voiceStyleId: styleId,
      pitch: preset.browserPitch,
      rate: preset.browserRate,
    });
    setPrefs(next);
    setActivePreviewId(styleId);
    setVoiceNote(null);
    setVoiceState(next.voiceEngine === 'studio' ? 'loading' : 'playing');
    speakWithCompanionVoice(text || preset.sampleLine, next, {
      onStart: (engineUsed) => {
        setPlayingEngine(engineUsed);
        setVoiceState('playing');
      },
      onEnd: () => {
        setVoiceState('idle');
        setPlayingEngine(null);
        setActivePreviewId(null);
      },
      onError: (msg) => {
        setVoiceNote(`Studio HD fallback to browser voice (${msg})`);
      },
    });
  };

  const handleTestVoice = () => {
    previewVoice(prefs.voiceStyleId, activeStyle.sampleLine);
  };

  const handleStopVoice = () => {
    stopCompanionVoice();
    setVoiceState('idle');
    setPlayingEngine(null);
    setActivePreviewId(null);
  };

  const runCommand = (raw: string) => {
    const text = raw.trim();
    if (!text) return;
    const res = tryInstantCommand(text, {
      navigate: (path) => navigate(path),
      setTheme: (theme) => updateSettings({ theme }),
    });
    if (res) {
      setCommandReply(res.reply);
      setMemories(loadQuickMemories());
      setRoutines(loadRoutines());
      setPrefs(loadCompanionPrefs());
      if (prefs.autoSpeakReplies) {
        speakWithCompanionVoice(res.reply);
      }
    } else {
      setCommandReply('No local instant command matched — send this in Chat to ask Dhiyami.');
    }
  };

  const handleAddMemory = () => {
    const clean = newMemory.trim();
    if (!clean) return;
    const res = tryInstantCommand(`remember that ${clean}`, {
      navigate: (path) => navigate(path),
      setTheme: (theme) => updateSettings({ theme }),
    });
    setMemories(loadQuickMemories());
    setNewMemory('');
    if (res) setCommandReply(res.reply);
  };

  const handleRemoveMemory = (idx: number) => {
    const prev = memories;
    const removed = prev[idx];
    const next = prev.filter((_, i) => i !== idx);
    saveQuickMemories(next);
    setMemories(next);
    if (removed) {
      toast('Memory removed', {
        description: removed,
        action: {
          label: 'Undo',
          onClick: () => {
            saveQuickMemories(prev);
            setMemories(prev);
          },
        },
      });
    }
  };

  const handleAddRoutine = () => {
    const trigger = newTrigger.trim();
    const steps = newSteps
      .split(/\s*(?:,|;|\band\b|\bthen\b)\s*/i)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!trigger || !steps.length) return;
    const next: VoiceRoutine[] = [
      ...routines.filter((r) => r.trigger.toLowerCase() !== trigger.toLowerCase()),
      { id: `rt-${Date.now().toString(36)}`, trigger, steps },
    ];
    saveRoutines(next);
    setRoutines(next);
    setNewTrigger('');
    setNewSteps('');
  };

  const handleDeleteRoutine = (id: string) => {
    const prev = routines;
    const removed = prev.find((r) => r.id === id);
    const next = prev.filter((r) => r.id !== id);
    saveRoutines(next);
    setRoutines(next);
    if (removed) {
      toast('Routine deleted', {
        description: removed.trigger,
        action: {
          label: 'Undo',
          onClick: () => {
            saveRoutines(prev);
            setRoutines(prev);
          },
        },
      });
    }
  };

  const handleRunRoutine = (r: VoiceRoutine) => {
    runCommand(r.trigger);
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8">
      <div className="max-w-5xl mx-auto space-y-6 pb-8">
        {/* Header */}
        <div
          className="rounded-2xl p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4"
          style={{
            background: `linear-gradient(135deg, color-mix(in srgb, ${activePersona.accent} 18%, var(--color-surface)), var(--color-surface))`,
            border: `1px solid color-mix(in srgb, ${activePersona.accent} 35%, var(--color-border))`,
          }}
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium" style={{ color: activePersona.accent }}>
              <Heart size={14} />
              <span>Companion Personas &amp; Studio HD Female Voices</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--color-text)' }}>
              {activePersona.name} · {activePersona.roleLabel}
            </h1>
            <p className="text-sm max-w-xl" style={{ color: 'var(--color-text-secondary)' }}>
              {activePersona.greeting}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={() => saveCompanionPrefs({ handsFreeEnabled: !prefs.handsFreeEnabled })}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-all"
              style={{
                background: prefs.handsFreeEnabled
                  ? activePersona.accent
                  : 'var(--color-bg-secondary)',
                color: prefs.handsFreeEnabled ? '#070b11' : 'var(--color-text)',
                border: '1px solid var(--color-border)',
              }}
            >
              {prefs.handsFreeEnabled ? <Mic size={14} /> : <MicOff size={14} />}
              {prefs.handsFreeEnabled ? 'Hands-Free Active' : 'Enable Hands-Free'}
            </button>
            <button
              onClick={() => navigate('/')}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              style={{
                background: 'var(--color-accent)',
                color: 'var(--color-on-accent)',
              }}
            >
              <Sparkles size={14} />
              Chat with {activePersona.name}
            </button>
          </div>
        </div>

        {/* Studio HD Female Voice Vibe Picker */}
        <section
          className="rounded-2xl p-5 space-y-4"
          style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2">
              <AudioWaveform size={17} style={{ color: activeStyle.accent }} />
              <div>
                <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                  Female Voice Style — Studio HD
                </h2>
                <p className="text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>
                  Choose a warm, alluring, lifelike AI voice tone and tap Preview to hear it.
                </p>
              </div>
            </div>
            <div
              className="inline-flex rounded-xl p-0.5 text-xs shrink-0"
              style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
            >
              {(['studio', 'browser'] as VoiceEngine[]).map((eng) => {
                const active = prefs.voiceEngine === eng;
                return (
                  <button
                    key={eng}
                    onClick={() => saveCompanionPrefs({ voiceEngine: eng })}
                    className="px-3 py-1.5 rounded-lg font-medium cursor-pointer transition-colors"
                    style={{
                      background: active ? 'var(--color-accent)' : 'transparent',
                      color: active ? 'var(--color-on-accent)' : 'var(--color-text-secondary)',
                    }}
                  >
                    {eng === 'studio' ? 'Studio HD (AI)' : 'Browser Voice'}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {VOICE_STYLES.map((vs) => {
              const selected = vs.id === prefs.voiceStyleId;
              const isThisBusy = activePreviewId === vs.id && voiceState !== 'idle';
              return (
                <div
                  key={vs.id}
                  onClick={() => {
                    saveCompanionPrefs({
                      voiceStyleId: vs.id,
                      pitch: vs.browserPitch,
                      rate: vs.browserRate,
                    });
                  }}
                  className="rounded-xl p-3 flex flex-col justify-between gap-2.5 cursor-pointer transition-all"
                  style={{
                    background: selected
                      ? `color-mix(in srgb, ${vs.accent} 14%, var(--color-bg-secondary))`
                      : 'var(--color-bg-secondary)',
                    border: `1px solid ${selected ? vs.accent : 'var(--color-border)'}`,
                  }}
                >
                  <div>
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className="text-xs font-bold" style={{ color: 'var(--color-text)' }}>
                        {vs.label}
                      </span>
                      {selected && <Check size={13} style={{ color: vs.accent }} />}
                    </div>
                    <p className="text-[11px] leading-snug" style={{ color: 'var(--color-text-secondary)' }}>
                      {vs.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isThisBusy) handleStopVoice();
                      else previewVoice(vs.id);
                    }}
                    className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors"
                    style={{
                      background: `color-mix(in srgb, ${vs.accent} 20%, transparent)`,
                      color: vs.accent,
                    }}
                  >
                    {isThisBusy && voiceState === 'loading' ? (
                      <>
                        <Loader2 size={11} className="animate-spin" />
                        Generating…
                      </>
                    ) : isThisBusy ? (
                      <>
                        <Square size={10} />
                        Stop
                      </>
                    ) : (
                      <>
                        <Play size={10} />
                        Preview
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>

          {(voiceState !== 'idle' || voiceNote) && (
            <div
              className="rounded-xl px-3 py-2 text-xs flex items-center justify-between gap-2"
              style={{
                background: 'var(--color-bg-secondary)',
                border: '1px solid var(--color-border)',
                color: 'var(--color-text-secondary)',
              }}
            >
              <span>
                {voiceState === 'loading'
                  ? `Synthesizing ${activeStyle.label} in Studio HD…`
                  : voiceState === 'playing'
                    ? `Playing ${activeStyle.label} (${playingEngine === 'studio' ? 'Studio HD AI voice' : 'browser female voice'})`
                    : voiceNote}
              </span>
              {voiceState !== 'idle' && (
                <button
                  onClick={handleStopVoice}
                  className="text-xs font-medium cursor-pointer"
                  style={{ color: activeStyle.accent }}
                >
                  Stop
                </button>
              )}
            </div>
          )}
        </section>

        {/* Persona Grid */}
        <section>
          <h2 className="text-xs font-semibold uppercase tracking-wider mb-3" style={{ color: 'var(--color-text-secondary)' }}>
            Choose Personality Mode
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {COMPANION_PERSONAS.map((p) => {
              const active = p.id === prefs.personaId;
              return (
                <button
                  key={p.id}
                  onClick={() => selectPersona(p.id)}
                  className="text-left rounded-2xl p-4 transition-all cursor-pointer relative overflow-hidden"
                  style={{
                    background: active
                      ? `color-mix(in srgb, ${p.accent} 13%, var(--color-surface))`
                      : 'var(--color-surface)',
                    border: `1px solid ${active ? p.accent : 'var(--color-border)'}`,
                  }}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span
                      className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                      style={{
                        background: `color-mix(in srgb, ${p.accent} 18%, transparent)`,
                        color: p.accent,
                      }}
                    >
                      {p.badge}
                    </span>
                    {active && <Check size={15} style={{ color: p.accent }} />}
                  </div>
                  <div className="text-base font-bold" style={{ color: 'var(--color-text)' }}>
                    {p.name}
                  </div>
                  <div className="text-xs font-medium mb-1.5" style={{ color: p.accent }}>
                    {p.roleLabel}
                  </div>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
                    {p.tagline}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Voice Fine-Tuning + Instant Commands */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Voice Picker */}
          <section
            className="rounded-2xl p-5 space-y-4"
            style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Volume2 size={16} style={{ color: activePersona.accent }} />
                <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                  Female Voice Settings
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={handleTestVoice}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                  style={{
                    background: `color-mix(in srgb, ${activePersona.accent} 18%, transparent)`,
                    color: activePersona.accent,
                  }}
                >
                  <Play size={12} />
                  Test Voice
                </button>
                {voiceState !== 'idle' && (
                  <button
                    onClick={handleStopVoice}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer"
                    style={{ background: 'var(--color-bg-secondary)', color: 'var(--color-text-secondary)' }}
                  >
                    <Square size={11} />
                    Stop
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="voice-select" className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                Browser Fallback Voice (female voices ranked first)
              </label>
              <select
                id="voice-select"
                value={prefs.preferredVoiceName}
                onChange={(e) => saveCompanionPrefs({ preferredVoiceName: e.target.value })}
                className="w-full rounded-xl px-3 py-2 text-xs outline-none"
                style={{
                  background: 'var(--color-bg-secondary)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                }}
              >
                <option value="">Auto-pick best female voice</option>
                {voices.map((v) => {
                  const score = scoreFemaleVoice(v);
                  return (
                    <option key={`${v.name}-${v.lang}`} value={v.name}>
                      {v.name} ({v.lang}){score >= 10 ? ' ★ Female' : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <label className="space-y-1 block">
                <div className="flex justify-between text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                  <span>Pitch (Browser)</span>
                  <span>{prefs.pitch.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.7}
                  max={1.4}
                  step={0.02}
                  value={prefs.pitch}
                  onChange={(e) => saveCompanionPrefs({ pitch: Number(e.target.value) })}
                  className="w-full accent-pink-400"
                />
              </label>
              <label className="space-y-1 block">
                <div className="flex justify-between text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                  <span>Speed</span>
                  <span>{prefs.rate.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.7}
                  max={1.3}
                  step={0.02}
                  value={prefs.rate}
                  onChange={(e) => saveCompanionPrefs({ rate: Number(e.target.value) })}
                  className="w-full accent-cyan-400"
                />
              </label>
            </div>

            <label className="flex items-center justify-between pt-2 cursor-pointer" style={{ borderTop: '1px solid var(--color-border)' }}>
              <div>
                <div className="text-xs font-medium" style={{ color: 'var(--color-text)' }}>
                  Auto-speak AI replies
                </div>
                <div className="text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>
                  Read finished chat responses aloud using {activePersona.name}&apos;s {activeStyle.label} voice
                </div>
              </div>
              <input
                type="checkbox"
                checked={prefs.autoSpeakReplies}
                onChange={(e) => saveCompanionPrefs({ autoSpeakReplies: e.target.checked })}
                className="w-4 h-4 accent-cyan-400"
              />
            </label>
          </section>

          {/* Instant Commands Test Box */}
          <section
            className="rounded-2xl p-5 space-y-4"
            style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
          >
            <div className="flex items-center gap-2">
              <Zap size={16} style={{ color: 'var(--color-accent)' }} />
              <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                Instant Commands (Zero-Latency Engine)
              </h2>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                runCommand(commandInput);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                placeholder='Try "calculate 15% of 240" or "dark mode"...'
                className="flex-1 rounded-xl px-3 py-2 text-xs outline-none"
                style={{
                  background: 'var(--color-bg-secondary)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                }}
              />
              <button
                type="submit"
                className="px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                style={{ background: 'var(--color-accent)', color: 'var(--color-on-accent)' }}
              >
                Run
              </button>
            </form>

            {commandReply && (
              <div
                className="rounded-xl px-3 py-2 text-xs"
                style={{
                  background: 'var(--color-accent-subtle)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                }}
              >
                {commandReply}
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              {EXAMPLE_COMMANDS.map((cmd) => (
                <button
                  key={cmd}
                  onClick={() => {
                    setCommandInput(cmd);
                    runCommand(cmd);
                  }}
                  className="text-[11px] px-2.5 py-1 rounded-full cursor-pointer transition-colors"
                  style={{
                    background: 'var(--color-bg-secondary)',
                    color: 'var(--color-text-secondary)',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  {cmd}
                </button>
              ))}
            </div>
          </section>
        </div>

        {/* Voice Routines + Quick Memories */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Routines */}
          <section
            className="rounded-2xl p-5 space-y-3"
            style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
          >
            <div className="flex items-center gap-2">
              <Wand2 size={16} style={{ color: 'var(--color-accent-purple)' }} />
              <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                Voice Routines
              </h2>
            </div>

            <div className="space-y-2">
              <input
                type="text"
                value={newTrigger}
                onChange={(e) => setNewTrigger(e.target.value)}
                placeholder='Trigger phrase (e.g. "night mode")'
                className="w-full rounded-xl px-3 py-2 text-xs outline-none"
                style={{
                  background: 'var(--color-bg-secondary)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                }}
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newSteps}
                  onChange={(e) => setNewSteps(e.target.value)}
                  placeholder='Steps (e.g. "dark mode and switch to romantic mode")'
                  className="flex-1 rounded-xl px-3 py-2 text-xs outline-none"
                  style={{
                    background: 'var(--color-bg-secondary)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-border)',
                  }}
                />
                <button
                  onClick={handleAddRoutine}
                  className="flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                  style={{ background: 'var(--color-accent)', color: 'var(--color-on-accent)' }}
                >
                  <Plus size={13} />
                  Add
                </button>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              {routines.length === 0 ? (
                <p className="text-xs py-2" style={{ color: 'var(--color-text-tertiary)' }}>
                  No routines yet. Chain multiple instant commands under one phrase.
                </p>
              ) : (
                routines.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-2 rounded-xl px-3 py-2"
                    style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate" style={{ color: 'var(--color-text)' }}>
                        &ldquo;{r.trigger}&rdquo;
                      </div>
                      <div className="text-[11px] truncate" style={{ color: 'var(--color-text-secondary)' }}>
                        {r.steps.join(' → ')}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => handleRunRoutine(r)}
                        aria-label={`Run ${r.trigger}`}
                        className="p-1.5 rounded-lg cursor-pointer"
                        style={{ color: 'var(--color-accent)' }}
                      >
                        <Play size={13} />
                      </button>
                      <button
                        onClick={() => handleDeleteRoutine(r.id)}
                        aria-label={`Delete ${r.trigger}`}
                        className="p-1.5 rounded-lg cursor-pointer"
                        style={{ color: 'var(--color-text-tertiary)' }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Quick Memories */}
          <section
            className="rounded-2xl p-5 space-y-3"
            style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
          >
            <div className="flex items-center gap-2">
              <Brain size={16} style={{ color: 'var(--color-success)' }} />
              <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                Quick Memories
              </h2>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={newMemory}
                onChange={(e) => setNewMemory(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddMemory();
                }}
                placeholder="Add a fact to remember (no passwords/keys)..."
                className="flex-1 rounded-xl px-3 py-2 text-xs outline-none"
                style={{
                  background: 'var(--color-bg-secondary)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                }}
              />
              <button
                onClick={handleAddMemory}
                className="flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                style={{ background: 'var(--color-accent)', color: 'var(--color-on-accent)' }}
              >
                <Plus size={13} />
                Save
              </button>
            </div>

            <div className="space-y-1.5 pt-1 max-h-56 overflow-y-auto">
              {memories.length === 0 ? (
                <p className="text-xs py-2" style={{ color: 'var(--color-text-tertiary)' }}>
                  Saved facts are woven naturally into {activePersona.name}&apos;s chat replies.
                </p>
              ) : (
                memories.map((m, idx) => (
                  <div
                    key={`${m}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-xl px-3 py-2"
                    style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
                  >
                    <span className="text-xs break-words min-w-0" style={{ color: 'var(--color-text)' }}>
                      {m}
                    </span>
                    <button
                      onClick={() => handleRemoveMemory(idx)}
                      aria-label={`Remove memory ${m}`}
                      className="p-1 rounded-lg cursor-pointer shrink-0"
                      style={{ color: 'var(--color-text-tertiary)' }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
