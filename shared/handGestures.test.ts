import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AirDragStateMachine,
  classifyHandLandmarks,
  createDefaultGestureConfig,
  detectHandSwipe,
  detectPinchZoom,
  detectTwoHandGesture,
  FistAirMouseStateMachine,
  GestureStabilityTracker,
  mapAndSmoothCursor,
  sanitizeGestureConfig,
  type HandLandmark,
} from './handGestures';

/**
 * Generates synthetic 21-point normalized hand landmarks with explicit finger states.
 */
function makeHand(opts: {
  thumb?: 'out' | 'up' | 'down' | 'in';
  index?: boolean;
  middle?: boolean;
  ring?: boolean;
  pinky?: boolean;
  pinch?: boolean;
}): HandLandmark[] {
  const lm: HandLandmark[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.8, z: 0 }));
  // Wrist & MCP arch
  lm[0] = { x: 0.5, y: 0.82, z: 0 };
  lm[5] = { x: 0.42, y: 0.62, z: 0 };
  lm[9] = { x: 0.5, y: 0.6, z: 0 };
  lm[13] = { x: 0.57, y: 0.62, z: 0 };
  lm[17] = { x: 0.63, y: 0.65, z: 0 };

  const placeFinger = (mcp: number, pip: number, dip: number, tip: number, extended: boolean) => {
    const base = lm[mcp];
    if (extended) {
      lm[pip] = { x: base.x, y: base.y - 0.12, z: 0 };
      lm[dip] = { x: base.x, y: base.y - 0.21, z: 0 };
      lm[tip] = { x: base.x, y: base.y - 0.3, z: 0 };
    } else {
      lm[pip] = { x: base.x, y: base.y - 0.05, z: 0 };
      lm[dip] = { x: base.x, y: base.y + 0.02, z: 0 };
      lm[tip] = { x: base.x, y: base.y + 0.04, z: 0 };
    }
  };

  placeFinger(5, 6, 7, 8, Boolean(opts.index));
  placeFinger(9, 10, 11, 12, Boolean(opts.middle));
  placeFinger(13, 14, 15, 16, Boolean(opts.ring));
  placeFinger(17, 18, 19, 20, Boolean(opts.pinky));

  lm[1] = { x: 0.41, y: 0.74, z: 0 };
  lm[2] = { x: 0.36, y: 0.66, z: 0 };
  if (opts.thumb === 'out') {
    lm[3] = { x: 0.28, y: 0.58, z: 0 };
    lm[4] = { x: 0.22, y: 0.52, z: 0 };
  } else if (opts.thumb === 'up') {
    lm[3] = { x: 0.31, y: 0.54, z: 0 };
    lm[4] = { x: 0.29, y: 0.42, z: 0 };
  } else if (opts.thumb === 'down') {
    lm[3] = { x: 0.31, y: 0.75, z: 0 };
    lm[4] = { x: 0.29, y: 0.9, z: 0 };
  } else {
    lm[3] = { x: 0.44, y: 0.64, z: 0 };
    lm[4] = { x: 0.48, y: 0.65, z: 0 };
  }

  if (opts.pinch) {
    lm[4] = { x: 0.42, y: 0.52, z: 0 };
    lm[8] = { x: 0.43, y: 0.53, z: 0 };
  }

  return lm;
}

test('classifyHandLandmarks identifies all primary poses accurately', () => {
  assert.equal(classifyHandLandmarks(makeHand({ thumb: 'out', index: true, middle: true, ring: true, pinky: true })).gesture, 'open_palm');
  assert.equal(classifyHandLandmarks(makeHand({ thumb: 'in' })).gesture, 'closed_fist');
  assert.equal(classifyHandLandmarks(makeHand({ thumb: 'in', index: true })).gesture, 'index_up');
  assert.equal(classifyHandLandmarks(makeHand({ thumb: 'in', index: true, middle: true })).gesture, 'peace');
  assert.equal(classifyHandLandmarks(makeHand({ thumb: 'in', index: true, middle: true, ring: true })).gesture, 'three_fingers');
  assert.equal(classifyHandLandmarks(makeHand({ thumb: 'in', index: true, pinky: true })).gesture, 'rock_on');
  assert.equal(classifyHandLandmarks(makeHand({ thumb: 'up' })).gesture, 'thumbs_up');
  assert.equal(classifyHandLandmarks(makeHand({ thumb: 'down' })).gesture, 'thumbs_down');
  assert.equal(classifyHandLandmarks(makeHand({ pinch: true, middle: true, ring: true, pinky: true })).gesture, 'pinch');
});

test('detectHandSwipe detects left and right waves within time window', () => {
  const rightWave = [
    { x: 0.22, y: 0.5, t: 100 },
    { x: 0.36, y: 0.51, t: 220 },
    { x: 0.52, y: 0.49, t: 360 },
  ];
  assert.equal(detectHandSwipe(rightWave), 'swipe_right');

  const leftWave = [
    { x: 0.72, y: 0.48, t: 100 },
    { x: 0.55, y: 0.5, t: 210 },
    { x: 0.38, y: 0.51, t: 320 },
  ];
  assert.equal(detectHandSwipe(leftWave), 'swipe_left');

  const verticalMove = [
    { x: 0.5, y: 0.2, t: 100 },
    { x: 0.52, y: 0.4, t: 200 },
    { x: 0.53, y: 0.7, t: 300 },
  ];
  assert.equal(detectHandSwipe(verticalMove), null);
});

test('GestureStabilityTracker enforces hold duration and cooldown before firing again', () => {
  const tracker = new GestureStabilityTracker();

  assert.equal(tracker.update('peace', 1000, 400, 1000).triggered, null);
  const mid = tracker.update('peace', 1200, 400, 1000);
  assert.equal(mid.triggered, null);
  assert.ok(mid.progress >= 0.49 && mid.progress <= 0.51);

  const fired = tracker.update('peace', 1420, 400, 1000);
  assert.equal(fired.triggered, 'peace');

  const cooling = tracker.update('peace', 1800, 400, 1000);
  assert.equal(cooling.coolingDown, true);
  assert.equal(cooling.triggered, null);

  const afterCooldownStart = tracker.update('peace', 2600, 400, 1000);
  assert.equal(afterCooldownStart.coolingDown, false);
  assert.equal(afterCooldownStart.triggered, null);
  assert.equal(tracker.update('peace', 3050, 400, 1000).triggered, 'peace');
});

test('sanitizeGestureConfig clamps timings and preserves valid mappings only', () => {
  const defaults = createDefaultGestureConfig();
  const safe = sanitizeGestureConfig({
    holdMs: 10,
    cooldownMs: 99999,
    scrollStepPx: 50,
    mappings: { peace: 'toggle_theme', open_palm: 'not_real_action' },
  });
  assert.equal(safe.holdMs, 200);
  assert.equal(safe.cooldownMs, 3000);
  assert.equal(safe.scrollStepPx, 120);
  assert.equal(safe.mappings.peace, 'toggle_theme');
  assert.equal(safe.mappings.open_palm, defaults.mappings.open_palm);
});

test('mapAndSmoothCursor mirrors, clamps corners, and smooths jitter cleanly', () => {
  const first = mapAndSmoothCursor(null, { x: 0.5, y: 0.5 }, { width: 1000, height: 600 }, { mirror: true, alpha: 0.4, margin: 0.1 });
  assert.equal(Math.round(first.x), 500);
  assert.equal(Math.round(first.y), 300);

  // Near mirrored right edge (raw x <= margin) clamps cleanly to width
  const rightEdge = mapAndSmoothCursor(first, { x: 0.05, y: 0.05 }, { width: 1000, height: 600 }, { mirror: true, alpha: 0.5, margin: 0.1 });
  assert.equal(Math.round(rightEdge.x), 750);
  assert.equal(Math.round(rightEdge.y), 150);

  const defaults = createDefaultGestureConfig();
  assert.equal(defaults.mappings.pinch, 'air_click');
  assert.equal(defaults.mappings.peace, 'edit_copy');
  assert.equal(defaults.mappings.three_fingers, 'edit_cut');
  assert.equal(defaults.mappings.rock_on, 'edit_paste');
  assert.equal(defaults.mappings.open_palm, 'nav_os_desktop');
});

test('AirDragStateMachine separates quick pinch clicks from pinch-hold drag & drop', () => {
  const sm = new AirDragStateMachine();

  // Quick tap pinch -> click after grace window
  assert.equal(sm.update(true, 100, 100, 0).event.type, 'press_start');
  assert.equal(sm.update(true, 104, 105, 60).event.type, 'none');
  assert.equal(sm.update(false, 104, 105, 100).event.type, 'none'); // grace starts
  const clickRes = sm.update(false, 104, 105, 300);
  assert.equal(clickRes.phase, 'idle');
  assert.equal(clickRes.event.type, 'click');

  // Pinch + move past threshold -> drag_start -> drag_move -> jitter ignored -> drag_end
  assert.equal(sm.update(true, 200, 200, 500).event.type, 'press_start');
  const start = sm.update(true, 230, 200, 550);
  assert.equal(start.phase, 'dragging');
  assert.equal(start.event.type, 'drag_start');
  const move = sm.update(true, 310, 240, 620);
  assert.equal(move.event.type, 'drag_move');
  // Single dropped frame inside releaseGraceMs must NOT cancel drag
  assert.equal(sm.update(false, 310, 240, 680).phase, 'dragging');
  assert.equal(sm.update(true, 340, 260, 740).event.type, 'drag_move');
  // Genuine release ends the drag cleanly
  assert.equal(sm.update(false, 340, 260, 800).event.type, 'none');
  const end = sm.update(false, 340, 260, 1000);
  assert.equal(end.phase, 'idle');
  assert.deepEqual(end.event, { type: 'drag_end', x: 340, y: 260 });
});

test('detectPinchZoom identifies rapid pinch-out (zoom in) and pinch-in (zoom out)', () => {
  assert.equal(
    detectPinchZoom([
      { ratio: 0.25, t: 100 },
      { ratio: 0.48, t: 220 },
      { ratio: 0.72, t: 350 },
    ]),
    'pinch_out'
  );
  assert.equal(
    detectPinchZoom([
      { ratio: 0.85, t: 100 },
      { ratio: 0.62, t: 220 },
      { ratio: 0.32, t: 360 },
    ]),
    'pinch_in'
  );
  assert.equal(
    detectPinchZoom([
      { ratio: 0.5, t: 100 },
      { ratio: 0.55, t: 200 },
      { ratio: 0.58, t: 300 },
    ]),
    null
  );
});

test('detectTwoHandGesture detects spread, pinch, open palms, fists, and wheel tilt', () => {
  const shiftHand = (lm: HandLandmark[], dx: number, dy = 0): HandLandmark[] =>
    lm.map((p) => ({ x: p.x + dx, y: p.y + dy, z: p.z }));

  const open = makeHand({ thumb: 'out', index: true, middle: true, ring: true, pinky: true });
  const fist = makeHand({ thumb: 'in' });

  // Double fists -> safe pause
  assert.equal(detectTwoHandGesture(null, [shiftHand(fist, -0.2), shiftHand(fist, 0.2)], 100).gesture, 'two_hand_fists');

  // Both palms open -> reset zoom
  assert.equal(detectTwoHandGesture(null, [shiftHand(open, -0.2), shiftHand(open, 0.2)], 100).gesture, 'two_hand_open');

  // Spread apart -> zoom in
  const base = detectTwoHandGesture(null, [shiftHand(open, -0.14), shiftHand(open, 0.14)], 100);
  const spread = detectTwoHandGesture(base.frame, [shiftHand(open, -0.28), shiftHand(open, 0.28)], 260);
  assert.equal(spread.gesture, 'two_hand_spread');

  // Bring closer -> zoom out
  const closer = detectTwoHandGesture(spread.frame, [shiftHand(open, -0.12), shiftHand(open, 0.12)], 420);
  assert.equal(closer.gesture, 'two_hand_pinch');

  // Wheel tilt -> switch window
  const tilted = detectTwoHandGesture(base.frame, [shiftHand(open, -0.14, -0.09), shiftHand(open, 0.14, 0.09)], 260);
  assert.equal(tilted.gesture, 'two_hand_tilt');
});

test('FistAirMouseStateMachine handles 1F move, 2F click, mutthi drag, and open-palm drop', () => {
  const sm = new FistAirMouseStateMachine();

  // 1 finger up -> move
  assert.deepEqual(sm.update('index_up', 120, 240, 100), {
    mode: 'move',
    dragging: false,
    event: { type: 'move', x: 120, y: 240 },
  });

  // 2 fingers up -> left click once per cooldown
  assert.equal(sm.update('peace', 120, 240, 200).event.type, 'click');
  assert.equal(sm.update('peace', 120, 240, 400).event.type, 'none');

  // Closed fist (mutthi) -> grab after brief hold, move smoothly while holding
  assert.equal(sm.update('closed_fist', 200, 200, 1000).event.type, 'none');
  const grab = sm.update('closed_fist', 202, 202, 1140);
  assert.equal(grab.dragging, true);
  assert.equal(grab.event.type, 'drag_start');
  const moving = sm.update('closed_fist', 360, 290, 1220);
  assert.equal(moving.dragging, true);
  assert.deepEqual(moving.event, { type: 'drag_move', x: 360, y: 290 });

  // Open palm -> immediate drop
  const drop = sm.update('open_palm', 410, 310, 1300);
  assert.equal(drop.dragging, false);
  assert.deepEqual(drop.event, { type: 'drag_end', x: 410, y: 310 });
});

test('detectPinchZoom triggers smoothly on gentle 1-hand spread or close', () => {
  assert.equal(
    detectPinchZoom([
      { ratio: 0.35, t: 100 },
      { ratio: 0.48, t: 320 },
      { ratio: 0.62, t: 580 },
    ]),
    'pinch_out'
  );
  assert.equal(
    detectPinchZoom([
      { ratio: 0.72, t: 100 },
      { ratio: 0.56, t: 320 },
      { ratio: 0.46, t: 590 },
    ]),
    'pinch_in'
  );
});


