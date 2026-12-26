/**
 * Subtle synthesized Urvashi-style HUD sound cues via Web Audio API.
 * Zero external audio files required; gracefully no-ops when muted or blocked.
 */

export type CueKind = 'wake' | 'tool_start' | 'tool_end' | 'done' | 'error' | 'mode';

let _ctx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!_ctx) {
    try {
      _ctx = new AC();
    } catch {
      return null;
    }
  }
  if (_ctx.state === 'suspended') {
    _ctx.resume().catch(() => { });
  }
  return _ctx;
}

function tone(
  ctx: AudioContext,
  freqStart: number,
  freqEnd: number,
  duration: number,
  gainPeak: number,
  delay = 0,
  type: OscillatorType = 'sine',
) {
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playCue(kind: CueKind, enabled = true): void {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) return;
  try {
    switch (kind) {
      case 'wake':
        tone(ctx, 520, 880, 0.14, 0.06, 0, 'sine');
        tone(ctx, 780, 1180, 0.16, 0.04, 0.06, 'triangle');
        break;
      case 'tool_start':
        tone(ctx, 640, 740, 0.08, 0.035, 0, 'triangle');
        break;
      case 'tool_end':
        tone(ctx, 880, 1040, 0.09, 0.03, 0, 'sine');
        break;
      case 'done':
        tone(ctx, 587, 587, 0.11, 0.035, 0, 'sine');
        tone(ctx, 880, 880, 0.16, 0.03, 0.08, 'sine');
        break;
      case 'mode':
        tone(ctx, 420, 760, 0.1, 0.04, 0, 'triangle');
        tone(ctx, 980, 980, 0.08, 0.025, 0.07, 'sine');
        break;
      case 'error':
        tone(ctx, 240, 170, 0.22, 0.05, 0, 'sawtooth');
        break;
    }
  } catch {
    /* ignore audio errors on locked tabs */
  }
}
