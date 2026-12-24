import { describe, expect, it } from 'vitest';
import { extractFaceDescriptor, type FacePt } from './faceAuth';

function makeMockFace(widthScale = 1.0, heightScale = 1.0, rollRad = 0): FacePt[] {
  const pts: FacePt[] = Array.from({ length: 478 }, (_, i) => ({
    x: 0.5 + ((i % 13) - 6) * 0.004,
    y: 0.5 + (Math.floor(i / 40) - 6) * 0.004,
    z: 0,
  }));
  const set = (idx: number, x: number, y: number, z = 0) => {
    const cx = 0.5 + x * Math.cos(rollRad) - y * Math.sin(rollRad);
    const cy = 0.5 + x * Math.sin(rollRad) + y * Math.cos(rollRad);
    pts[idx] = { x: cx, y: cy, z };
  };
  set(33, -0.09, -0.04, 0.01);
  set(133, -0.03, -0.04, 0.0);
  set(362, 0.03, -0.04, 0.0);
  set(263, 0.09, -0.04, 0.01);
  set(168, 0.0, -0.03, -0.01);
  set(6, 0.0, 0.0 * heightScale, -0.02);
  set(1, 0.0, 0.03 * heightScale, -0.04);
  set(2, 0.0, 0.05 * heightScale, -0.01);
  set(98, -0.025 * widthScale, 0.045 * heightScale, -0.01);
  set(327, 0.025 * widthScale, 0.045 * heightScale, -0.01);
  set(0, 0.0, 0.07 * heightScale, -0.01);
  set(17, 0.0, 0.105 * heightScale, -0.01);
  set(61, -0.045 * widthScale, 0.085 * heightScale, 0.0);
  set(291, 0.045 * widthScale, 0.085 * heightScale, 0.0);
  set(50, -0.08 * widthScale, 0.02 * heightScale, 0.01);
  set(280, 0.08 * widthScale, 0.02 * heightScale, 0.01);
  set(123, -0.11 * widthScale, 0.01 * heightScale, 0.02);
  set(352, 0.11 * widthScale, 0.01 * heightScale, 0.02);
  set(152, 0.0, 0.16 * heightScale, 0.02);
  set(172, -0.10 * widthScale, 0.11 * heightScale, 0.03);
  set(397, 0.10 * widthScale, 0.11 * heightScale, 0.03);
  set(234, -0.14 * widthScale, 0.0, 0.05);
  set(454, 0.14 * widthScale, 0.0, 0.05);
  set(10, 0.0, -0.13 * heightScale, 0.01);
  return pts;
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += a[i] * b[i];
  return dot;
}

describe('faceAuth 3D facial geometry descriptor', () => {
  it('produces a unit-length 40-D vector invariant to head roll', () => {
    const straight = extractFaceDescriptor(makeMockFace(1.0, 1.0, 0));
    const tilted = extractFaceDescriptor(makeMockFace(1.0, 1.0, 0.28));
    expect(straight).not.toBeNull();
    expect(tilted).not.toBeNull();
    expect(straight!.length).toBe(40);
    expect(cosine(straight!, tilted!)).toBeGreaterThan(0.99);
  });

  it('distinguishes different craniofacial proportions', () => {
    const owner = extractFaceDescriptor(makeMockFace(0.82, 1.35, 0));
    const other = extractFaceDescriptor(makeMockFace(1.38, 0.78, 0));
    expect(owner).not.toBeNull();
    expect(other).not.toBeNull();
    expect(cosine(owner!, other!)).toBeLessThan(0.92);
  });
});
