import { useEffect, useRef } from 'react';

export type OrbState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'error';

interface VoiceOrbProps {
  state: OrbState;
  size?: number;
  level?: number;
  darkMode?: boolean;
  analyserRef?: React.MutableRefObject<AnalyserNode | null>;
  className?: string;
}

/**
 * Precision concentric orbital neural core rendered on high-DPI canvas.
 * Synchronizes radial harmonic bars to real Web Audio AnalyserNode data
 * when listening to the microphone or playing Gemini TTS speech.
 */
export function VoiceOrb({
  state,
  size = 240,
  level = 0,
  darkMode = true,
  analyserRef,
  className = '',
}: VoiceOrbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<OrbState>(state);
  const levelRef = useRef<number>(level);
  const darkRef = useRef<boolean>(darkMode);

  stateRef.current = state;
  levelRef.current = level;
  darkRef.current = darkMode;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let rafId = 0;
    let phase = 0;
    let smoothEnergy = 0;
    let freqData = new Uint8Array(64);
    let lastTime = performance.now();

    const drawFrame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const mode = stateRef.current;
      const isDark = darkRef.current;

      // Sample live audio amplitude & frequency spectrum if analyser is attached
      let targetEnergy = levelRef.current;
      let hasSpectrum = false;
      const analyser = analyserRef?.current;
      if (analyser && (mode === 'listening' || mode === 'speaking')) {
        if (freqData.length !== analyser.frequencyBinCount) {
          freqData = new Uint8Array(analyser.frequencyBinCount);
        }
        analyser.getByteFrequencyData(freqData);
        let sum = 0;
        const sampleCount = Math.min(48, freqData.length);
        for (let i = 0; i < sampleCount; i++) {
          sum += freqData[i];
        }
        const avg = sampleCount > 0 ? sum / (sampleCount * 255) : 0;
        targetEnergy = Math.max(targetEnergy, Math.min(1, avg * 1.8));
        hasSpectrum = true;
      }

      if (mode === 'thinking') {
        targetEnergy = 0.25 + 0.1 * Math.sin(phase * 3.5);
      } else if (mode === 'idle' && !hasSpectrum) {
        targetEnergy = 0.08 + 0.04 * Math.sin(phase * 1.4);
      } else if (mode === 'error') {
        targetEnergy = 0.12;
      }

      smoothEnergy += (targetEnergy - smoothEnergy) * Math.min(1, dt * 10);

      const speed =
        mode === 'thinking'
          ? 2.2
          : mode === 'speaking'
            ? 1.5
            : mode === 'listening'
              ? 1.25
              : 0.45;
      if (!reducedMotion) {
        phase += dt * speed;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const rOuter = size * 0.44;
      const compact = size < 80;

      // Semantic instrument palette
      const palette =
        mode === 'error'
          ? { primary: isDark ? '#fb7185' : '#e11d48', soft: isDark ? 'rgba(251,113,133,0.18)' : 'rgba(225,29,72,0.12)', core: isDark ? '#fda4af' : '#be123c' }
          : mode === 'listening'
            ? { primary: isDark ? '#34d399' : '#059669', soft: isDark ? 'rgba(52,211,153,0.20)' : 'rgba(5,150,105,0.14)', core: isDark ? '#6ee7b7' : '#047857' }
            : mode === 'thinking'
              ? { primary: isDark ? '#38bdf8' : '#0284c7', soft: isDark ? 'rgba(56,189,248,0.20)' : 'rgba(2,132,199,0.14)', core: isDark ? '#7dd3fc' : '#0369a1' }
              : mode === 'speaking'
                ? { primary: isDark ? '#22d3ee' : '#0891b2', soft: isDark ? 'rgba(34,211,238,0.24)' : 'rgba(8,145,178,0.16)', core: isDark ? '#67e8f9' : '#0e7490' }
                : { primary: isDark ? '#22d3ee' : '#0e7490', soft: isDark ? 'rgba(34,211,238,0.14)' : 'rgba(14,116,144,0.10)', core: isDark ? '#67e8f9' : '#0e7490' };

      // Ambient halo
      const haloGrad = ctx.createRadialGradient(cx, cy, rOuter * 0.25, cx, cy, rOuter * 1.15);
      haloGrad.addColorStop(0, palette.soft);
      haloGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, rOuter * 1.15, 0, Math.PI * 2);
      ctx.fill();

      // Calibrated outer tick ring (omitted on very small icons)
      if (!compact) {
        const tickCount = 72;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(phase * 0.12);
        for (let i = 0; i < tickCount; i++) {
          const angle = (i / tickCount) * Math.PI * 2;
          const isMajor = i % 6 === 0;
          const inner = rOuter - (isMajor ? 8 : 4);
          ctx.beginPath();
          ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
          ctx.lineTo(Math.cos(angle) * rOuter, Math.sin(angle) * rOuter);
          ctx.strokeStyle = isDark
            ? isMajor
              ? 'rgba(148,163,184,0.52)'
              : 'rgba(148,163,184,0.2)'
            : isMajor
              ? 'rgba(71,85,105,0.45)'
              : 'rgba(100,116,139,0.18)';
          ctx.lineWidth = isMajor ? 1.5 : 1;
          ctx.stroke();
        }
        ctx.restore();
      }

      // Outer segmented aperture arcs
      const arcRadius = rOuter * (compact ? 0.92 : 0.82);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(phase * 0.7);
      ctx.strokeStyle = palette.primary;
      ctx.lineWidth = compact ? 2 : 2.5;
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const start = i * ((Math.PI * 2) / 3) + 0.18;
        const span = mode === 'thinking' ? 1.2 : 1.48;
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.arc(0, 0, arcRadius, start, start + span);
        ctx.stroke();
      }
      ctx.restore();

      // Counter-rotating inner precision ring
      const midRadius = rOuter * (compact ? 0.68 : 0.66);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-phase * (mode === 'thinking' ? 1.3 : 0.55));
      ctx.strokeStyle = palette.core;
      ctx.lineWidth = compact ? 1.25 : 1.5;
      ctx.globalAlpha = 0.6;
      for (let i = 0; i < 4; i++) {
        const start = i * (Math.PI / 2) + 0.25;
        ctx.beginPath();
        ctx.arc(0, 0, midRadius, start, start + 0.9);
        ctx.stroke();
      }
      ctx.restore();

      // Radial audio-reactive waveform bars
      const barCount = compact ? 24 : 56;
      const barBase = rOuter * (compact ? 0.5 : 0.48);
      ctx.save();
      ctx.translate(cx, cy);
      for (let i = 0; i < barCount; i++) {
        const angle = (i / barCount) * Math.PI * 2 - Math.PI / 2;
        let amp = 0;
        if (hasSpectrum) {
          const bin = Math.floor((i / barCount) * Math.min(48, freqData.length));
          amp = (freqData[bin] / 255) * (compact ? 5 : 22);
        } else if (mode === 'speaking' || mode === 'listening') {
          amp = (0.35 + 0.65 * Math.abs(Math.sin(phase * 3.4 + i * 0.45))) * smoothEnergy * (compact ? 6 : 24);
        } else if (mode === 'thinking') {
          amp = (0.25 + 0.75 * Math.abs(Math.sin(phase * 2.5 + i * 0.35))) * (compact ? 3 : 10);
        } else {
          amp = (0.2 + 0.4 * Math.abs(Math.sin(phase + i * 0.3))) * (compact ? 2 : 5);
        }

        const x1 = Math.cos(angle) * barBase;
        const y1 = Math.sin(angle) * barBase;
        const x2 = Math.cos(angle) * (barBase + amp + (compact ? 1 : 2));
        const y2 = Math.sin(angle) * (barBase + amp + (compact ? 1 : 2));
        ctx.strokeStyle = palette.primary;
        ctx.globalAlpha = 0.35 + Math.min(0.65, amp / (compact ? 5 : 18));
        ctx.lineWidth = compact ? 1.2 : 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
      ctx.restore();

      // Inner solid core
      const coreR = rOuter * (0.24 + smoothEnergy * 0.08);
      const coreGrad = ctx.createRadialGradient(cx, cy, coreR * 0.1, cx, cy, coreR * 1.15);
      coreGrad.addColorStop(0, palette.core);
      coreGrad.addColorStop(0.55, palette.primary);
      coreGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = mode === 'idle' ? 0.78 : 0.95;
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR * 1.15, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 1;
      ctx.strokeStyle = palette.core;
      ctx.lineWidth = compact ? 1 : 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR * 0.72, 0, Math.PI * 2);
      ctx.stroke();

      if (!reducedMotion) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(rafId);
  }, [size, analyserRef]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: size, height: size }}
      data-testid="voice-orb"
      data-orb-state={state}
      aria-label={`Dhiyami core ${state}`}
      className={`block shrink-0 ${className}`}
    />
  );
}
