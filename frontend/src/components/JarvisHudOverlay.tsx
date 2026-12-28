import { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Activity,
  Bot,
  BrainCircuit,
  Code2,
  Heart,
  HeartHandshake,
  LayoutDashboard,
  Mic,
  ShieldCheck,
  Smile,
  Sparkles,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import type { AssistantModeId, ClonedVoiceMeta, VoiceProfileId } from '../lib/opsApi';

export type HudPhase = 'idle' | 'listening' | 'thinking' | 'speaking';

export interface ActiveToolBadge {
  name: string;
  phase: 'start' | 'end';
  at: number;
}

const MODE_OPTIONS: Array<{
  id: AssistantModeId;
  label: string;
  icon: typeof Bot;
  color: string;
}> = [
    { id: 'default', label: 'Dhiyami', icon: Sparkles, color: '#3ee6ff' },
    { id: 'coder', label: 'Coder', icon: Code2, color: '#2f9bff' },
    { id: 'aiml', label: 'AI / ML', icon: BrainCircuit, color: '#b388ff' },
    { id: 'cyber', label: 'Cyber', icon: ShieldCheck, color: '#3dffa8' },
    { id: 'research', label: 'Research', icon: Activity, color: '#ffc247' },
    { id: 'friend', label: 'Friend', icon: Smile, color: '#3dffa8' },
    { id: 'girlfriend', label: 'Girlfriend', icon: Heart, color: '#ff6b9d' },
    { id: 'romantic', label: 'Romantic', icon: HeartHandshake, color: '#c084fc' },
  ];

/**
 * Live animated holographic waveform synchronized to assistant phase.
 */
export function UrvashiWaveform({
  phase,
  accent,
  level = 0,
  className = '',
}: {
  phase: HudPhase;
  accent: string;
  level?: number;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef(phase);
  const levelRef = useRef(level);
  phaseRef.current = phase;
  levelRef.current = level;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    const bars = 40;
    const heights = new Float32Array(bars).fill(0.08);
    let t0 = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - t0) / 1000);
      t0 = now;
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const p = phaseRef.current;
      const t = now / 1000;
      const baseAmp =
        p === 'speaking' ? 0.78 : p === 'listening' ? Math.max(0.28, levelRef.current * 1.4) : p === 'thinking' ? 0.42 : 0.12;
      const speed = p === 'speaking' ? 9 : p === 'thinking' ? 6 : p === 'listening' ? 4.5 : 1.6;

      const step = w / bars;
      const barW = Math.max(2, step * 0.52);

      for (let i = 0; i < bars; i++) {
        const norm = (i / (bars - 1)) * 2 - 1;
        const envelope = Math.cos(norm * Math.PI * 0.5);
        const wave =
          0.5 +
          0.32 * Math.sin(t * speed + i * 0.48) +
          0.18 * Math.cos(t * speed * 1.6 - i * 0.71);
        const target = Math.max(0.06, Math.min(1, baseAmp * envelope * (0.45 + wave)));
        heights[i] += (target - heights[i]) * (1 - Math.exp(-dt * 14));

        const bh = Math.max(2, heights[i] * (h - 6));
        const x = i * step + (step - barW) * 0.5;
        const y = (h - bh) * 0.5;

        const alpha = p === 'idle' ? 0.32 : 0.48 + heights[i] * 0.5;
        ctx.fillStyle = accent;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.roundRect(x, y, barW, bh, 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [accent]);

  return (
    <canvas
      ref={canvasRef}
      width={360}
      height={46}
      className={className}
      aria-label={`Audio waveform (${phase})`}
    />
  );
}

/**
 * Animated holographic reply line with subtle glow caret while streaming.
 */
export function AnimatedReplyText({
  text,
  streaming,
  accent,
}: {
  text: string;
  streaming?: boolean;
  accent: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6, filter: 'blur(3px)' }}
      animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      className="text-[14px] leading-relaxed tracking-[0.01em] whitespace-pre-wrap"
    >
      {text}
      {streaming && (
        <motion.span
          animate={{ opacity: [1, 0.15, 1] }}
          transition={{ duration: 0.75, repeat: Infinity, ease: 'easeInOut' }}
          className="inline-block w-[7px] h-[14px] ml-1 align-middle rounded-[1px]"
          style={{
            background: accent,
            boxShadow: `0 0 10px ${accent}`,
          }}
        />
      )}
    </motion.div>
  );
}

/**
 * Floating ribbon showing active / recently completed tool invocations.
 */
export function ToolExecutionRibbon({
  tools,
  accent,
}: {
  tools: ActiveToolBadge[];
  accent: string;
}) {
  if (!tools.length) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5 pointer-events-none">
      <AnimatePresence initial={false}>
        {tools.slice(-4).map((t) => {
          const running = t.phase === 'start';
          return (
            <motion.div
              key={`${t.name}-${t.at}`}
              initial={{ opacity: 0, scale: 0.85, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: -4 }}
              transition={{ duration: 0.2 }}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-mono uppercase tracking-wider border backdrop-blur-md"
              style={{
                background: running
                  ? `color-mix(in srgb, ${accent} 18%, rgba(8,10,16,0.8))`
                  : 'rgba(16, 40, 28, 0.78)',
                borderColor: running
                  ? `color-mix(in srgb, ${accent} 55%, transparent)`
                  : 'rgba(61, 255, 168, 0.45)',
                color: running ? accent : '#3dffa8',
                boxShadow: running ? `0 0 14px color-mix(in srgb, ${accent} 30%, transparent)` : 'none',
              }}
            >
              <Wrench size={10} className={running ? 'animate-spin' : ''} />
              <span>{t.name.replace(/_/g, ' ')}</span>
              <span className="opacity-70">{running ? 'RUNNING' : 'DONE'}</span>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

/**
 * Compact floating strip for switching specialist mode, voice profile, sound cues,
 * and jumping straight into the Operations Command Center.
 */
export function UrvashiModeStrip({
  mode,
  voiceProfile,
  customVoiceLabel,
  clones = [],
  soundCues,
  onModeChange,
  onVoiceChange,
  onToggleCues,
  onOpenOps,
  onOpenVoiceStudio,
}: {
  mode: AssistantModeId;
  voiceProfile: VoiceProfileId;
  customVoiceLabel?: string;
  clones?: ClonedVoiceMeta[];
  soundCues: boolean;
  onModeChange: (m: AssistantModeId) => void;
  onVoiceChange: (v: VoiceProfileId) => void;
  onToggleCues: () => void;
  onOpenOps: () => void;
  onOpenVoiceStudio?: () => void;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="flex flex-wrap items-center justify-center gap-1.5 px-2 py-1.5 rounded-full border backdrop-blur-xl"
      style={{
        background: 'rgba(8, 12, 20, 0.68)',
        borderColor: 'rgba(255, 255, 255, 0.12)',
        boxShadow: '0 8px 32px rgba(0,0,0,0.45)',
      }}
    >
      {MODE_OPTIONS.map((opt) => {
        const Icon = opt.icon;
        const active = mode === opt.id;
        return (
          <button
            key={opt.id}
            onClick={() => onModeChange(opt.id)}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium transition-all cursor-pointer"
            style={{
              background: active ? `color-mix(in srgb, ${opt.color} 22%, transparent)` : 'transparent',
              color: active ? opt.color : 'rgba(226, 232, 240, 0.72)',
              border: active
                ? `1px solid color-mix(in srgb, ${opt.color} 55%, transparent)`
                : '1px solid transparent',
            }}
            title={`Switch to ${opt.label} mode`}
          >
            <Icon size={12} />
            <span>{opt.label}</span>
          </button>
        );
      })}

      <span className="h-4 w-px bg-white/15 mx-0.5 hidden sm:block" />

      <select
        value={voiceProfile}
        onChange={(e) => onVoiceChange(e.target.value as VoiceProfileId)}
        className="bg-transparent text-[11px] text-slate-200 px-2 py-1 rounded-full border border-white/15 outline-none cursor-pointer"
        title="Natural human voice (Lady, Girl, and Man)"
      >
        <optgroup label="Pure Lady Voices" className="bg-slate-900">
          <option value="aria" className="bg-slate-900">Aria · Lady (Girlfriend)</option>
          <option value="kavya" className="bg-slate-900">Kavya · Indian Lady</option>
          <option value="dhiyami" className="bg-slate-900">Dhiyami · British Lady</option>
          <option value="clean" className="bg-slate-900">Clear · Neutral Lady</option>
        </optgroup>
        <optgroup label="Youthful Girl Voices" className="bg-slate-900">
          <option value="maya" className="bg-slate-900">Maya · Girl (Best Friend)</option>
          <option value="ana" className="bg-slate-900">Ana · Cute Girl</option>
        </optgroup>
        <optgroup label="Natural Man Voices" className="bg-slate-900">
          <option value="andrew" className="bg-slate-900">Andrew · Natural Man</option>
          <option value="arjun" className="bg-slate-900">Arjun · Indian Man</option>
          <option value="Urvashi" className="bg-slate-900">Oliver · British Man</option>
        </optgroup>
        {(clones.length > 0 || voiceProfile === 'custom' || String(voiceProfile).startsWith('clone:')) && (
          <optgroup label="Cloned &amp; Internet IDs" className="bg-slate-900">
            {voiceProfile === 'custom' && (
              <option value="custom" className="bg-slate-900">
                ID: {customVoiceLabel || 'Internet Voice'}
              </option>
            )}
            {clones.map((c) => (
              <option key={c.id} value={`clone:${c.id}`} className="bg-slate-900">
                Clone: {c.name} ({c.gender})
              </option>
            ))}
          </optgroup>
        )}
      </select>

      {onOpenVoiceStudio && (
        <button
          onClick={onOpenVoiceStudio}
          className="flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-medium border border-cyan-400/35 text-cyan-200 hover:bg-cyan-500/15 transition-colors cursor-pointer"
          title="Use Internet Voice ID or Copy/Clone your own Voice Demo"
        >
          <Mic size={11} />
          <span>Voice ID / Clone</span>
        </button>
      )}

      <button
        onClick={onToggleCues}
        className="p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        title={soundCues ? 'Mute HUD sound cues' : 'Enable HUD sound cues'}
      >
        {soundCues ? <Volume2 size={13} /> : <VolumeX size={13} />}
      </button>

      <button
        onClick={onOpenOps}
        className="flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-cyan-500/15 text-cyan-300 border border-cyan-400/35 hover:bg-cyan-500/25 transition-colors cursor-pointer"
        title="Open Operations Command Center"
      >
        <LayoutDashboard size={12} />
        <span>Ops</span>
      </button>
    </motion.div>
  );
}
