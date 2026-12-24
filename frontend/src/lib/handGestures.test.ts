import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAPPINGS,
  DoubleClapTracker,
  FistDragMachine,
  HAND_BONE_PAIRS,
  OneEuroFilter2D,
  PinchSelectionMachine,
  SingleHandPinchZoomTracker,
  TwoHandZoomTracker,
  classifyStrongGesture,
  classifyTwoHandCombo,
  computeFingerStates,
  computeStableAimPoint,
  detectDirectionalSwipe,
  detectHorizontalSwipe,
  detectPinchState,
  estimateHandScale,
  isThumbIndexZoomPosture,
  mapIndexTipToCursor,
  resolveTwoHandRoles,
  type HandPt,
} from './handGestures';

function makeHand(overrides: Record<number, HandPt> = {}): HandPt[] {
  const pts: HandPt[] = Array.from({ length: 21 }, () => [0.5, 0.5] as HandPt);
  pts[0] = [0.5, 0.78]; // wrist
  pts[1] = [0.46, 0.70];
  pts[2] = [0.43, 0.62];
  pts[3] = [0.41, 0.56];
  pts[4] = [0.54, 0.59]; // tucked thumb tip by default
  // Curled fingers by default
  pts[5] = [0.44, 0.58]; pts[6] = [0.44, 0.52]; pts[7] = [0.44, 0.58]; pts[8] = [0.44, 0.64];
  pts[9] = [0.50, 0.58]; pts[10] = [0.50, 0.52]; pts[11] = [0.50, 0.58]; pts[12] = [0.50, 0.64];
  pts[13] = [0.56, 0.59]; pts[14] = [0.56, 0.53]; pts[15] = [0.56, 0.59]; pts[16] = [0.56, 0.65];
  pts[17] = [0.62, 0.61]; pts[18] = [0.62, 0.55]; pts[19] = [0.62, 0.61]; pts[20] = [0.62, 0.67];
  for (const [idx, val] of Object.entries(overrides)) {
    pts[Number(idx)] = val;
  }
  return pts;
}

describe('handGestures MediaPipe algorithms', () => {
  it('defines all 21 bone connections cleanly within landmark indices 0..20', () => {
    expect(HAND_BONE_PAIRS.length).toBeGreaterThanOrEqual(20);
    for (const [a, b] of HAND_BONE_PAIRS) {
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThan(21);
      expect(b).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThan(21);
    }
  });

  it('OneEuroFilter2D dampens stationary jitter while tracking large sweeps accurately', () => {
    const f = new OneEuroFilter2D(1.4, 0.16, 1.0);
    const p1 = f.filter([0.500, 0.500], 100);
    const p2 = f.filter([0.510, 0.490], 116);
    // Micro-jitter change (0.01) is strongly smoothed (< 0.005 step)
    expect(Math.abs(p2[0] - p1[0])).toBeLessThan(0.006);
    const p3 = f.filter([0.900, 0.100], 132);
    // Large fast movement adapts cutoff and responds >10x faster than stationary jitter
    expect(p3[0] - p2[0]).toBeGreaterThan(0.05);
    expect(p3[0] - p2[0]).toBeGreaterThan((p2[0] - p1[0]) * 10);
  });

  it('classifies Victory (Copy), Three_Fingers (Cut), and Four_Fingers (Select All) via 21-pt kinematics', () => {
    const peace = makeHand({
      6: [0.44, 0.46], 7: [0.44, 0.36], 8: [0.44, 0.28],
      10: [0.50, 0.46], 11: [0.50, 0.36], 12: [0.50, 0.28],
    });
    expect(computeFingerStates(peace).index).toBe(true);
    expect(computeFingerStates(peace).middle).toBe(true);
    expect(classifyStrongGesture(peace, 'None', 0.2).gesture).toBe('Victory');

    const three = makeHand({
      6: [0.44, 0.46], 7: [0.44, 0.36], 8: [0.44, 0.28],
      10: [0.50, 0.46], 11: [0.50, 0.36], 12: [0.50, 0.28],
      14: [0.56, 0.47], 15: [0.56, 0.37], 16: [0.56, 0.29],
    });
    expect(classifyStrongGesture(three, 'None', 0.1).gesture).toBe('Three_Fingers');

    const four = makeHand({
      6: [0.44, 0.46], 7: [0.44, 0.36], 8: [0.44, 0.28],
      10: [0.50, 0.46], 11: [0.50, 0.36], 12: [0.50, 0.28],
      14: [0.56, 0.47], 15: [0.56, 0.37], 16: [0.56, 0.29],
      18: [0.62, 0.49], 19: [0.62, 0.40], 20: [0.62, 0.32],
    });
    expect(classifyStrongGesture(four, 'None', 0.1).gesture).toBe('Four_Fingers');
  });

  it('distinguishes Pinch Click, Double Click, and Drag-to-Select via PinchSelectionMachine', () => {
    const m = new PinchSelectionMachine(0.33, 0.44, 340, 460);
    // Quick pinch -> click
    expect(m.step(0.25, 100).event.type).toBe('none');
    expect(m.step(0.50, 220).event.type).toBe('click');
    // Second quick pinch within 460ms -> double_click
    expect(m.step(0.25, 340).event.type).toBe('none');
    expect(m.step(0.50, 420).event.type).toBe('double_click');
    // Long pinch >= 340ms -> drag_start then drag_end
    expect(m.step(0.25, 1000).event.type).toBe('none');
    expect(m.step(0.25, 1400).event.type).toBe('drag_start');
    expect(m.step(0.60, 1800).event.type).toBe('drag_end');
  });

  it('detects pinch ratios, swipes, and mirrored Air Cursor bounds', () => {
    const open = makeHand({ 4: [0.35, 0.45], 8: [0.55, 0.30] });
    expect(estimateHandScale(open)).toBeCloseTo(0.2, 4);
    expect(detectPinchState(open).pinched).toBe(false);
    expect(detectPinchState(makeHand({ 4: [0.5, 0.59], 8: [0.52, 0.60] })).pinched).toBe(true);

    expect(
      detectHorizontalSwipe([
        { x: 0.25, y: 0.5, t: 100 },
        { x: 0.40, y: 0.51, t: 220 },
        { x: 0.56, y: 0.52, t: 360 },
      ]),
    ).toBe('Swipe_Right');

    const edge = mapIndexTipToCursor([0.05, 0.05], 1.5);
    expect(edge.x).toBe(1);
    expect(edge.y).toBe(0);
    expect(DEFAULT_MAPPINGS.Victory).toBe('cursor_click');
    expect(DEFAULT_MAPPINGS.Three_Fingers).toBe('cursor_right_click');
    expect(DEFAULT_MAPPINGS.ILoveYou).toBe('edit_paste');
    expect(DEFAULT_MAPPINGS.Four_Fingers).toBe('edit_select_all');
    expect(DEFAULT_MAPPINGS.Middle_Pinch).toBe('edit_copy');
    expect(DEFAULT_MAPPINGS.TwoHand_Zoom_In).toBe('zoom_in');
    expect(DEFAULT_MAPPINGS.TwoHand_Zoom_Out).toBe('zoom_out');

    // Thumb + Index caliper posture check (for Zoom In / Zoom Out)
    const thumbIdx = makeHand({
      6: [0.44, 0.46], 7: [0.44, 0.36], 8: [0.44, 0.28],
    });
    expect(isThumbIndexZoomPosture(thumbIdx)).toBe(true);
    const threeUp = makeHand({
      6: [0.44, 0.46], 7: [0.44, 0.36], 8: [0.44, 0.28],
      10: [0.50, 0.46], 11: [0.50, 0.36], 12: [0.50, 0.28],
      14: [0.56, 0.47], 15: [0.56, 0.37], 16: [0.56, 0.29],
    });
    expect(isThumbIndexZoomPosture(threeUp)).toBe(false);
  });

  it('tracks two-hand pinch-in/pinch-out zoom, single-hand pinch zoom, and stabilized aim anchor', () => {
    const z2 = new TwoHandZoomTracker(0.06, 200);
    const leftHand = makeHand({ 9: [0.35, 0.5] });
    const rightClose = makeHand({ 9: [0.55, 0.5] });
    expect(z2.update(leftHand, rightClose, 100).event).toBeNull(); // span = 0.20 anchor

    const rightWide = makeHand({ 9: [0.75, 0.5] }); // span = 0.40 -> zoom in!
    expect(z2.update(leftHand, rightWide, 350).event).toBe('TwoHand_Zoom_In');

    const rightTight = makeHand({ 9: [0.48, 0.5] }); // span = 0.13 -> zoom out!
    expect(z2.update(leftHand, rightTight, 650).event).toBe('TwoHand_Zoom_Out');

    const z1 = new SingleHandPinchZoomTracker(0.20, 200);
    expect(z1.update(0.35, 100)).toBeNull();
    expect(z1.update(0.75, 400)).toBe('zoom_in');
    expect(z1.update(0.28, 800)).toBe('zoom_out');

    expect(classifyTwoHandCombo('Closed_Fist', 'Closed_Fist')).toBe('TwoHand_Fists');
    expect(classifyTwoHandCombo('Victory', 'Victory')).toBe('TwoHand_Victory');
    expect(classifyTwoHandCombo('Rock_On', 'Rock_On')).toBe('TwoHand_Rock');
    expect(classifyTwoHandCombo('OK_Sign', 'OK_Sign')).toBe('TwoHand_OK');
    expect(classifyTwoHandCombo('Open_Palm', 'Closed_Fist')).toBe('TwoHand_Stop_Speak');
    expect(classifyTwoHandCombo('Closed_Fist', 'Open_Palm')).toBe('TwoHand_Stop_Speak');

    expect(
      detectDirectionalSwipe([
        { x: 0.5, y: 0.65, t: 100 },
        { x: 0.5, y: 0.45, t: 220 },
        { x: 0.51, y: 0.30, t: 340 },
      ]),
    ).toBe('Swipe_Up');
    expect(
      detectDirectionalSwipe([
        { x: 0.5, y: 0.25, t: 100 },
        { x: 0.5, y: 0.48, t: 220 },
        { x: 0.49, y: 0.62, t: 340 },
      ]),
    ).toBe('Swipe_Down');

    const pinkyUp = makeHand({ 18: [0.62, 0.49], 19: [0.62, 0.40], 20: [0.62, 0.32] });
    expect(classifyStrongGesture(pinkyUp, 'None', 0.1).gesture).toBe('Pinky_Up');

    const rockOn = makeHand({
      6: [0.44, 0.46], 7: [0.44, 0.36], 8: [0.44, 0.28],
      18: [0.62, 0.49], 19: [0.62, 0.40], 20: [0.62, 0.32],
    });
    expect(classifyStrongGesture(rockOn, 'None', 0.1).gesture).toBe('Rock_On');

    const okSign = makeHand({
      4: [0.45, 0.45], 8: [0.46, 0.46],
      10: [0.50, 0.46], 11: [0.50, 0.36], 12: [0.50, 0.28],
      14: [0.56, 0.47], 15: [0.56, 0.37], 16: [0.56, 0.29],
      18: [0.62, 0.49], 19: [0.62, 0.40], 20: [0.62, 0.32],
    });
    expect(classifyStrongGesture(okSign, 'None', 0.1).gesture).toBe('OK_Sign');

    const callMe = makeHand({
      2: [0.35, 0.62], 3: [0.27, 0.54], 4: [0.21, 0.46],
      18: [0.62, 0.49], 19: [0.62, 0.40], 20: [0.62, 0.32],
    });
    expect(classifyStrongGesture(callMe, 'None', 0.1).gesture).toBe('Call_Me');

    // Dual-Hand Split Role resolution: Hand 1 controls mouse, Hand 2 controls activity
    const pointerHand = makeHand({ 6: [0.44, 0.46], 7: [0.44, 0.36], 8: [0.44, 0.28] });
    const roleSplit = resolveTwoHandRoles(
      { pts: pointerHand, gesture: 'Pointing_Up', score: 0.9 },
      { pts: rockOn, gesture: 'Rock_On', score: 0.9 },
    );
    expect(roleSplit.mode).toBe('split');
    if (roleSplit.mode === 'split') {
      expect(roleSplit.mouseSide).toBe('A');
      expect(roleSplit.activityHand.gesture).toBe('Rock_On');
    }

    const openPalm = makeHand({ 4: [0.22, 0.45] });
    const roleOpenZoom = resolveTwoHandRoles(
      { pts: openPalm, gesture: 'Open_Palm', score: 0.9 },
      { pts: openPalm, gesture: 'Open_Palm', score: 0.9 },
    );
    expect(roleOpenZoom.mode).toBe('combo');

    const aimHand = makeHand({ 4: [0.40, 0.40], 7: [0.44, 0.36], 8: [0.42, 0.41], 9: [0.50, 0.55] });
    const pinchMid = computeStableAimPoint(aimHand, 'tip', 0.25);
    expect(pinchMid[0]).toBeCloseTo(0.41, 4);
    expect(computeStableAimPoint(aimHand, 'palm', 0.25)).toEqual([0.5, 0.55]);
  });

  it('detects 2-hand DoubleClapTracker transitions without false-firing on a single hold', () => {
    const dc = new DoubleClapTracker(0.17, 0.22, 1500, 1800);
    // Clap 1
    expect(dc.step(0.12, 100)).toBe(false);
    // Steady close hold should not re-trigger clap 1
    expect(dc.step(0.13, 180)).toBe(false);
    // Hands separate
    expect(dc.step(0.28, 300)).toBe(false);
    // Clap 2 -> triggers double clap!
    expect(dc.step(0.11, 520)).toBe(true);
    // Immediate 3rd clap blocked by cooldown
    expect(dc.step(0.29, 700)).toBe(false);
    expect(dc.step(0.12, 900)).toBe(false);
  });

  it('grabs on closed fist, tolerates jitter while dragging, and drops cleanly on open hand', () => {
    const fd = new FistDragMachine(140, 45);
    const closed = { thumb: false, index: false, middle: false, ring: false, pinky: false, extendedCount: 0 };
    const open = { thumb: true, index: true, middle: true, ring: true, pinky: true, extendedCount: 5 };

    expect(fd.step('Open_Palm', open, 100)).toEqual({ grabbing: false, dragging: false, event: { type: 'none' } });
    expect(fd.step('Closed_Fist', closed, 200)).toEqual({ grabbing: true, dragging: false, event: { type: 'none' } });
    expect(fd.step('Closed_Fist', closed, 350)).toEqual({ grabbing: true, dragging: true, event: { type: 'drag_start' } });

    // Brief thumb wobble during fist movement should stay dragging
    expect(fd.step('None', { ...closed, thumb: true, extendedCount: 1 }, 420)).toEqual({
      grabbing: true,
      dragging: true,
      event: { type: 'none' },
    });

    // Opening fist confirms after 45ms and drops
    expect(fd.step('Open_Palm', open, 500).event.type).toBe('none');
    expect(fd.step('Open_Palm', open, 560)).toEqual({ grabbing: false, dragging: false, event: { type: 'drag_end' } });
    expect(fd.isDragging()).toBe(false);

    // Natural fist where thumb rests on the side (four fingers curled) also grabs cleanly
    const relaxedFist = { thumb: true, index: false, middle: false, ring: false, pinky: false, extendedCount: 1 };
    expect(fd.step('None', relaxedFist, 700)).toEqual({ grabbing: true, dragging: false, event: { type: 'none' } });
    expect(fd.step('None', relaxedFist, 860)).toEqual({ grabbing: true, dragging: true, event: { type: 'drag_start' } });
  });
});
