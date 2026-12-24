import { describe, expect, it } from 'vitest';
import { ClapPeakMachine } from './audioClap';

describe('audioClap ClapPeakMachine', () => {
  it('triggers on two sharp percussive claps and rejects sustained speech', () => {
    const m = new ClapPeakMachine(0.16, 2.4, 130, 950, 1800);
    // Continuous speech (low crest factor peak/rms ~ 1.6) should not trigger
    expect(m.step(0.25, 0.16, 50)).toBe(false);
    expect(m.step(0.26, 0.17, 250)).toBe(false);

    // Clap 1 (sharp transient: peak 0.45, rms 0.08 -> crest 5.6)
    expect(m.step(0.45, 0.08, 600)).toBe(false);
    // Echo within 130ms ignored
    expect(m.step(0.32, 0.07, 650)).toBe(false);
    // Clap 2 at 920ms (320ms later) -> Double Clap!
    expect(m.step(0.48, 0.09, 920)).toBe(true);
    // Cooldown rejects immediate follow-up
    expect(m.step(0.48, 0.09, 1300)).toBe(false);
  });
});
