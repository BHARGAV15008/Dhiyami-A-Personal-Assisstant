/**
 * Lightweight microphone Double-Clap detector using transient crest-factor gating.
 * Separates sharp percussive hand claps (high peak-to-RMS crest factor + rapid onset)
 * from continuous speech or background audio, and triggers when two claps land
 * within 130ms..900ms.
 */

export class ClapPeakMachine {
  private clapTimestamps: number[] = [];
  private lastPeakMs = -Infinity;
  private lastTriggerMs = -Infinity;
  private noiseRms = 0.015;

  constructor(
    private minPeak = 0.16,
    private minCrest = 2.4,
    private minGapMs = 130,
    private maxGapMs = 950,
    private cooldownMs = 1800,
  ) {}

  /** Evaluate one audio frame (peak in [0..1], rms in [0..1]) and return true on double clap. */
  step(peak: number, rms: number, nowMs: number): boolean {
    if (nowMs - this.lastTriggerMs < this.cooldownMs) {
      this.noiseRms = this.noiseRms * 0.94 + rms * 0.06;
      return false;
    }

    const crest = rms > 1e-4 ? peak / rms : 0;
    const isTransient = peak >= Math.max(this.minPeak, this.noiseRms * 4.5) && crest >= this.minCrest;

    if (!isTransient) {
      this.noiseRms = this.noiseRms * 0.95 + rms * 0.05;
      return false;
    }

    if (nowMs - this.lastPeakMs < this.minGapMs) {
      return false;
    }

    this.lastPeakMs = nowMs;
    this.clapTimestamps = this.clapTimestamps.filter((t) => nowMs - t <= this.maxGapMs);
    this.clapTimestamps.push(nowMs);

    if (this.clapTimestamps.length >= 2) {
      this.clapTimestamps = [];
      this.lastTriggerMs = nowMs;
      return true;
    }
    return false;
  }

  reset(): void {
    this.clapTimestamps = [];
    this.lastPeakMs = -Infinity;
  }
}

export class AudioClapDetector {
  private ctx: AudioContext | null = null;
  private timer: number | null = null;
  private ownStream: MediaStream | null = null;
  private machine = new ClapPeakMachine();

  async start(onDoubleClap: () => void, existingStream?: MediaStream | null): Promise<void> {
    this.stop();
    const stream =
      existingStream ??
      (await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        video: false,
      }));
    if (!existingStream) this.ownStream = stream;

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    this.ctx = ctx;
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(analyser);

    const buf = new Float32Array(analyser.fftSize);
    this.timer = window.setInterval(() => {
      if (!this.ctx) return;
      analyser.getFloatTimeDomainData(buf);
      let peak = 0;
      let sumSq = 0;
      for (let i = 0; i < buf.length; i++) {
        const a = Math.abs(buf[i]);
        if (a > peak) peak = a;
        sumSq += buf[i] * buf[i];
      }
      const rms = Math.sqrt(sumSq / buf.length);
      if (this.machine.step(peak, rms, performance.now())) {
        onDoubleClap();
      }
    }, 24);
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    if (this.ownStream) {
      this.ownStream.getTracks().forEach((t) => t.stop());
      this.ownStream = null;
    }
    this.machine.reset();
  }
}
