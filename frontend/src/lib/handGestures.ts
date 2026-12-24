/**
 * Strong signal-processing, One-Euro adaptive filtering, 21-point kinematic
 * hand geometry classification, Two-Hand Zoom/Pose Engine, Pinch-Drag-Drop
 * state machine, and stabilized aim anchor for Dhiyami's MediaPipe Controller.
 */

export type HandPt = [number, number];

export interface TrackedHand {
  pts: HandPt[];
  gesture: string;
  score: number;
  handedness?: string;
}

export interface GestureActionMeta {
  id: string;
  label: string;
  category: string;
}

export interface GestureConfig {
  enabled: boolean;
  osControlEnabled: boolean;
  airMouseEnabled: boolean;
  twoHandEnabled: boolean;
  singleHandPinchZoom: boolean;
  fistDragEnabled?: boolean;
  zoomTarget?: 'wheel' | 'ctrl_wheel' | 'page';
  cursorAnchor: 'tip' | 'palm';
  sensitivity: number;
  holdMs: number;
  cooldownMs: number;
  pinchMode: 'click' | 'volume' | 'brightness' | 'zoom';
  mappings: Record<string, string>;
}

export interface SystemGestureStatus {
  ok: boolean;
  platform: string;
  compositor: string;
  volumePct: number | null;
  muted: boolean | null;
  brightnessPct: number | null;
  clipboardPreview?: string;
  focusedWindow: {
    id: number;
    title: string;
    app: string;
    workspace: string;
    pid?: number | null;
    rect?: { x: number; y: number; width: number; height: number } | null;
  } | null;
  windowCount: number;
  activeWorkspace: string | null;
  capabilities: Record<string, boolean>;
  supportedActions: GestureActionMeta[];
  config: GestureConfig;
  sampledAt: string;
}

/** Standard 21-landmark hand skeleton connections (MediaPipe Hand Landmarks). */
export const HAND_BONE_PAIRS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // Thumb
  [0, 5], [5, 6], [6, 7], [7, 8],       // Index
  [0, 9], [9, 10], [10, 11], [11, 12],  // Middle
  [0, 13], [13, 14], [14, 15], [15, 16],// Ring
  [0, 17], [17, 18], [18, 19], [19, 20],// Pinky
  [5, 9], [9, 13], [13, 17],            // Palm arch
];

export const FINGER_TIPS = [4, 8, 12, 16, 20] as const;

export const GESTURE_LABELS: Record<string, { icon: string; name: string; hint: string }> = {
  Thumb_Up: { icon: '👍', name: 'Thumb Up', hint: 'Raise & hold thumb' },
  Thumb_Down: { icon: '👎', name: 'Thumb Down', hint: 'Point thumb down' },
  Closed_Fist: { icon: '✊', name: 'Closed Fist', hint: 'Make a steady fist' },
  Victory: { icon: '✌️', name: '2 Fingers (Cursor Click)', hint: 'Index + middle raised: control cursor & Left Click' },
  Three_Fingers: { icon: '🤟', name: '3 Fingers (Drag / Right Click)', hint: 'Tap = Right Click · Hold & move = Drag & Drop' },
  Four_Fingers: { icon: '🖖', name: '4 Fingers (Select All)', hint: '4 fingers, thumb folded (Ctrl+A)' },
  ILoveYou: { icon: '🤟', name: 'Paste Sign (Thumb+Idx+Pinky)', hint: 'Thumb + index + pinky out (Ctrl+V)' },
  Pointing_Up: { icon: '☝️', name: '1 Finger (Cursor / Aim)', hint: 'Steers cursor smoothly' },
  Open_Palm: { icon: '✋', name: 'Open Hand (Shift Cursor)', hint: 'Shifts cursor where your hand lies' },
  Pinky_Up: { icon: '🤏', name: 'Pinky Only (Cut)', hint: 'Raise only pinky (Ctrl+X Cut)' },
  Call_Me: { icon: '🤙', name: 'Call Me / Shaka (Next Tab)', hint: 'Thumb + pinky out' },
  Rock_On: { icon: '🤘', name: 'Rock Horns (Media Play/Pause)', hint: 'Index + pinky out (thumb tucked)' },
  OK_Sign: { icon: '👌', name: 'OK Ring (Press Enter)', hint: 'Thumb+index ring · 3 fingers up' },
  Ring_Pinch: { icon: '💍', name: 'Thumb + Ring Pinch (Undo)', hint: 'Pinch thumb & ring tip (Ctrl+Z)' },
  Pinky_Pinch: { icon: '🪄', name: 'Thumb + Pinky Pinch (Mute)', hint: 'Pinch thumb & pinky tip' },
  Swipe_Left: { icon: '👈', name: 'Swipe Left', hint: 'Previous Workspace' },
  Swipe_Right: { icon: '👉', name: 'Swipe Right', hint: 'Next Workspace' },
  Swipe_Up: { icon: '👆', name: 'Swipe Up', hint: 'Sweep hand upward to Scroll Up' },
  Swipe_Down: { icon: '👇', name: 'Swipe Down', hint: 'Sweep hand downward to Scroll Down' },
  Pinch_Tap: { icon: '🤏', name: 'Thumb + Index (Zoom In/Out)', hint: 'Spread apart = Zoom In · Pinch shut = Zoom Out' },
  Middle_Pinch: { icon: '🫰', name: 'Thumb + Middle (Copy)', hint: 'Pinch thumb & middle tip (Ctrl+C)' },
  TwoHand_Zoom_In: { icon: '👐', name: '2-Hand Pinch Out / Spread', hint: 'Move both hands apart to Zoom In' },
  TwoHand_Zoom_Out: { icon: '🙏', name: '2-Hand Pinch In / Squeeze', hint: 'Bring both hands closer to Zoom Out' },
  TwoHand_Overview: { icon: '🙌', name: 'Both Palms Open', hint: 'Hold both open palms steady' },
  TwoHand_Fists: { icon: '🤜', name: 'Both Fists Closed', hint: 'Safety lock / pause both hands' },
  TwoHand_Victory: { icon: '✌️', name: 'Both Peace Signs', hint: 'Capture screen snapshot' },
  TwoHand_ThumbsUp: { icon: '👍', name: 'Both Thumbs Up', hint: 'Reset zoom 100%' },
  TwoHand_ThumbsDown: { icon: '👎', name: 'Both Thumbs Down', hint: 'Brightness Down' },
  TwoHand_Pointing: { icon: '☝️', name: 'Both Index Pointing', hint: 'Switch Next Window / App' },
  TwoHand_ILoveYou: { icon: '🤟', name: 'Both I-Love-You Signs', hint: 'Ask Dhiyami (Camera)' },
  TwoHand_Rock: { icon: '🤘', name: 'Both Rock Horns', hint: 'Next Media Track' },
  TwoHand_OK: { icon: '👌', name: 'Both OK Rings', hint: 'Toggle Window Fullscreen' },
  TwoHand_CallMe: { icon: '🤙', name: 'Both Call Me / Shaka', hint: 'Previous Browser/App Tab' },
  TwoHand_Stop_Speak: { icon: '🛑', name: 'Palm + Fist Guard', hint: 'One open palm + one closed fist (Stop Speech)' },
  TwoHand_DoubleClap: { icon: '👏', name: 'Double Clap (2 Hands)', hint: 'Clap twice to show/hide Process & Activity Nodes' },
};

export const DEFAULT_MAPPINGS: Record<string, string> = {
  Thumb_Up: 'volume_up',
  Thumb_Down: 'volume_down',
  Closed_Fist: 'pause_gestures',
  Victory: 'cursor_click',
  Three_Fingers: 'cursor_right_click',
  Four_Fingers: 'edit_select_all',
  ILoveYou: 'edit_paste',
  Pointing_Up: 'brightness_up',
  Open_Palm: 'window_scan',
  Pinky_Up: 'edit_cut',
  Call_Me: 'tab_next',
  Rock_On: 'media_play_pause',
  OK_Sign: 'key_enter',
  Ring_Pinch: 'edit_undo',
  Pinky_Pinch: 'volume_mute',
  Swipe_Left: 'workspace_prev',
  Swipe_Right: 'workspace_next',
  Swipe_Up: 'scroll_up',
  Swipe_Down: 'scroll_down',
  Pinch_Tap: 'zoom_out',
  Middle_Pinch: 'edit_copy',
  TwoHand_Zoom_In: 'zoom_in',
  TwoHand_Zoom_Out: 'zoom_out',
  TwoHand_Overview: 'window_scan',
  TwoHand_Fists: 'pause_gestures',
  TwoHand_Victory: 'screenshot',
  TwoHand_ThumbsUp: 'zoom_reset',
  TwoHand_ThumbsDown: 'brightness_down',
  TwoHand_Pointing: 'window_next',
  TwoHand_ILoveYou: 'dhiyami_ask',
  TwoHand_Rock: 'media_next',
  TwoHand_OK: 'window_fullscreen',
  TwoHand_CallMe: 'tab_prev',
  TwoHand_Stop_Speak: 'dhiyami_stop',
  TwoHand_DoubleClap: 'toggle_nodes',
};

/**
 * Return true when hand is in a dedicated Thumb + Index caliper posture
 * (middle, ring, and pinky folded) so thumb–index aperture cleanly controls Zoom In / Zoom Out
 * without colliding with 2/3-finger cursor control or 4/5-finger gestures.
 */
export function isThumbIndexZoomPosture(pts: HandPt[]): boolean {
  const f = computeFingerStates(pts);
  return !f.middle && !f.ring && !f.pinky && (f.index || f.thumb || detectPinchState(pts, 0.48, 8).pinched);
}

/**
 * One-Euro adaptive low-pass filter (Casiez et al.) for smooth zero-jitter cursor
 * positioning while keeping rapid movements crisp and responsive.
 */
export class OneEuroFilter {
  private prevX: number | null = null;
  private prevDx = 0;
  private prevT: number | null = null;

  constructor(
    private minCutoff = 1.4,
    private beta = 0.08,
    private dCutoff = 1.0,
  ) {}

  private alpha(cutoff: number, dtSec: number): number {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / Math.max(dtSec, 1e-4));
  }

  filter(x: number, timestampMs: number): number {
    if (this.prevX === null || this.prevT === null) {
      this.prevX = x;
      this.prevT = timestampMs;
      return x;
    }
    const dt = Math.max(1e-3, (timestampMs - this.prevT) / 1000);
    const dx = (x - this.prevX) / dt;
    const edAlpha = this.alpha(this.dCutoff, dt);
    const smoothDx = this.prevDx + edAlpha * (dx - this.prevDx);
    const cutoff = this.minCutoff + this.beta * Math.abs(smoothDx);
    const a = this.alpha(cutoff, dt);
    const filtered = this.prevX + a * (x - this.prevX);
    this.prevX = filtered;
    this.prevDx = smoothDx;
    this.prevT = timestampMs;
    return filtered;
  }

  reset(): void {
    this.prevX = null;
    this.prevDx = 0;
    this.prevT = null;
  }
}

export class OneEuroFilter2D {
  private fx: OneEuroFilter;
  private fy: OneEuroFilter;

  constructor(minCutoff = 1.4, beta = 0.16, dCutoff = 1.0) {
    this.fx = new OneEuroFilter(minCutoff, beta, dCutoff);
    this.fy = new OneEuroFilter(minCutoff, beta, dCutoff);
  }

  filter(pt: HandPt, tMs: number): HandPt {
    return [this.fx.filter(pt[0], tMs), this.fy.filter(pt[1], tMs)];
  }

  reset(): void {
    this.fx.reset();
    this.fy.reset();
  }
}

/** Compute normalized Euclidean distance between two hand landmarks. */
export function landmarkDistance(a: HandPt, b: HandPt): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/** Compute angle in degrees at joint vertex `b` formed by segments `a->b` and `b->c`. */
export function jointAngleDeg(a: HandPt, b: HandPt, c: HandPt): number {
  const v1x = a[0] - b[0];
  const v1y = a[1] - b[1];
  const v2x = c[0] - b[0];
  const v2y = c[1] - b[1];
  const mag = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  if (mag < 1e-6) return 180;
  const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / mag));
  return (Math.acos(cos) * 180) / Math.PI;
}

/** Measure hand scale from wrist (0) to middle-finger MCP (9) for scale-invariant thresholds. */
export function estimateHandScale(pts: HandPt[]): number {
  if (pts.length < 10) return 0.2;
  return Math.max(0.06, landmarkDistance(pts[0], pts[9]));
}

export interface FingerExtensionState {
  thumb: boolean;
  index: boolean;
  middle: boolean;
  ring: boolean;
  pinky: boolean;
  extendedCount: number;
}

/**
 * Strong geometric 5-finger extension classifier using wrist-relative radial ratios
 * AND PIP/MCP joint flexion angles so classification holds across camera tilt and distance.
 */
export function computeFingerStates(pts: HandPt[]): FingerExtensionState {
  if (pts.length < 21) {
    return { thumb: false, index: false, middle: false, ring: false, pinky: false, extendedCount: 0 };
  }
  const wrist = pts[0];
  const scale = estimateHandScale(pts);
  const fingerExtended = (mcp: number, pip: number, dip: number, tip: number) => {
    const tipDist = landmarkDistance(wrist, pts[tip]);
    const pipDist = landmarkDistance(wrist, pts[pip]);
    const angle = jointAngleDeg(pts[mcp], pts[pip], pts[dip]);
    return tipDist > pipDist * 1.07 && angle > 138;
  };

  const thumbSpanPinky = landmarkDistance(pts[4], pts[17]) / scale;
  const thumbSpanRing = landmarkDistance(pts[4], pts[13]) / scale;
  const thumbAngle = jointAngleDeg(pts[1], pts[2], pts[4]);
  const thumb = thumbSpanPinky > 1.05 && thumbSpanRing > 0.78 && thumbAngle > 135;

  const index = fingerExtended(5, 6, 7, 8);
  const middle = fingerExtended(9, 10, 11, 12);
  const ring = fingerExtended(13, 14, 15, 16);
  const pinky = fingerExtended(17, 18, 19, 20);
  const extendedCount = [thumb, index, middle, ring, pinky].filter(Boolean).length;
  return { thumb, index, middle, ring, pinky, extendedCount };
}

/**
 * Determine whether thumb tip (4) and target fingertip (8 = index, 12 = middle) are pinched
 * with hysteresis support.
 */
export function detectPinchState(
  pts: HandPt[],
  ratioThreshold = 0.34,
  targetTip: 8 | 12 | 16 | 20 = 8,
): { pinched: boolean; ratio: number } {
  if (pts.length <= targetTip) return { pinched: false, ratio: 1 };
  const scale = estimateHandScale(pts);
  const ratio = landmarkDistance(pts[4], pts[targetTip]) / scale;
  return { pinched: ratio < ratioThreshold, ratio };
}

/**
 * Compute a stabilized pointer anchor point so cursor does not jump downward
 * when curling index + thumb together for clicking or drag-and-drop.
 */
export function computeStableAimPoint(
  pts: HandPt[],
  anchorMode: 'tip' | 'palm' = 'tip',
  pinchRatio = 1,
): HandPt {
  if (pts.length < 10) return [0.5, 0.5];
  if (anchorMode === 'palm') {
    return pts[9];
  }
  // When pinching (< 0.45), smoothly anchor to the thumb-index midpoint so target stays locked!
  if (pinchRatio < 0.45) {
    return [(pts[4][0] + pts[8][0]) * 0.5, (pts[4][1] + pts[8][1]) * 0.5];
  }
  // Blend index tip with index PIP (7) slightly to dampen fingertip angle jitter.
  return [pts[8][0] * 0.78 + pts[7][0] * 0.22, pts[8][1] * 0.78 + pts[7][1] * 0.22];
}

/**
 * Fuse MediaPipe's ML gesture prediction with deterministic 21-point kinematic geometry.
 */
export function classifyStrongGesture(
  pts: HandPt[],
  mlGesture: string,
  mlScore: number,
): { gesture: string; score: number; fingers: FingerExtensionState } {
  const fingers = computeFingerStates(pts);
  const { index, middle, ring, pinky, thumb } = fingers;

  const idxPinch = detectPinchState(pts, 0.34, 8);
  if (idxPinch.pinched && middle && ring && pinky) {
    return { gesture: 'OK_Sign', score: 0.91, fingers };
  }
  const midPinch = detectPinchState(pts, 0.25, 12);
  if (midPinch.pinched && !index) {
    return { gesture: 'Middle_Pinch', score: 0.92, fingers };
  }
  const ringPinch = detectPinchState(pts, 0.25, 16);
  if (ringPinch.pinched && !index && !middle) {
    return { gesture: 'Ring_Pinch', score: 0.9, fingers };
  }
  const pinkyPinch = detectPinchState(pts, 0.25, 20);
  if (pinkyPinch.pinched && !index && !middle && !ring) {
    return { gesture: 'Pinky_Pinch', score: 0.9, fingers };
  }
  if (!thumb && index && middle && ring && pinky) {
    return { gesture: 'Four_Fingers', score: 0.9, fingers };
  }
  if (!thumb && index && middle && ring && !pinky) {
    return { gesture: 'Three_Fingers', score: 0.89, fingers };
  }
  if (thumb && index && !middle && !ring && pinky) {
    return { gesture: 'ILoveYou', score: 0.91, fingers };
  }
  if (!thumb && index && !middle && !ring && pinky) {
    return { gesture: 'Rock_On', score: 0.9, fingers };
  }
  if (thumb && !index && !middle && !ring && pinky) {
    return { gesture: 'Call_Me', score: 0.9, fingers };
  }
  if (!thumb && !index && !middle && !ring && pinky) {
    return { gesture: 'Pinky_Up', score: 0.89, fingers };
  }
  if (index && middle && !ring && !pinky) {
    return { gesture: 'Victory', score: Math.max(mlScore, 0.88), fingers };
  }
  if (!thumb && index && !middle && !ring && !pinky) {
    return { gesture: 'Pointing_Up', score: Math.max(mlScore, 0.87), fingers };
  }
  if (thumb && index && middle && ring && pinky) {
    return { gesture: 'Open_Palm', score: Math.max(mlScore, 0.88), fingers };
  }
  if (!index && !middle && !ring && !pinky && !thumb) {
    return { gesture: 'Closed_Fist', score: Math.max(mlScore, 0.86), fingers };
  }
  if (mlGesture && mlGesture !== 'None' && mlScore >= 0.55) {
    return { gesture: mlGesture, score: mlScore, fingers };
  }
  return { gesture: 'None', score: mlScore, fingers };
}

export type PinchLifecycleEvent =
  | { type: 'none' }
  | { type: 'click' }
  | { type: 'double_click' }
  | { type: 'drag_start' }
  | { type: 'drag_end' };

/**
 * Hysteresis + timing state machine differentiating Click, Double-Click, and Drag-and-Drop.
 */
export class PinchSelectionMachine {
  private state: 'open' | 'pending' | 'dragging' = 'open';
  private pinchStartMs = 0;
  private lastClickMs = -Infinity;

  constructor(
    private enterRatio = 0.33,
    private exitRatio = 0.44,
    private dragThresholdMs = 310,
    private dblClickWindowMs = 460,
  ) {}

  step(ratio: number, nowMs: number): { active: boolean; dragging: boolean; event: PinchLifecycleEvent } {
    const isPressed = this.state === 'open' ? ratio < this.enterRatio : ratio < this.exitRatio;

    if (this.state === 'open') {
      if (isPressed) {
        this.state = 'pending';
        this.pinchStartMs = nowMs;
      }
      return { active: isPressed, dragging: false, event: { type: 'none' } };
    }

    if (this.state === 'pending') {
      if (!isPressed) {
        this.state = 'open';
        const isDouble = Number.isFinite(this.lastClickMs) && nowMs - this.lastClickMs <= this.dblClickWindowMs;
        this.lastClickMs = isDouble ? -Infinity : nowMs;
        return {
          active: false,
          dragging: false,
          event: { type: isDouble ? 'double_click' : 'click' },
        };
      }
      if (nowMs - this.pinchStartMs >= this.dragThresholdMs) {
        this.state = 'dragging';
        return { active: true, dragging: true, event: { type: 'drag_start' } };
      }
      return { active: true, dragging: false, event: { type: 'none' } };
    }

    if (!isPressed) {
      this.state = 'open';
      return { active: false, dragging: false, event: { type: 'drag_end' } };
    }
    return { active: true, dragging: true, event: { type: 'none' } };
  }

  reset(): void {
    this.state = 'open';
    this.pinchStartMs = 0;
  }
}

export type FistDragEvent = { type: 'none' } | { type: 'drag_start' } | { type: 'drag_end' };

/**
 * Fist-to-Drag / Open-Hand-to-Drop state machine:
 * - Close fist (`Closed_Fist`, or all 4 fingers curled) for `grabHoldMs` -> `drag_start` (button1 press).
 * - Move closed fist anywhere while `dragging` stays true (tolerant of minor thumb jitter).
 * - Open hand (`Open_Palm` or `extendedCount >= 3`) for `releaseHoldMs` -> `drag_end` (drop there).
 */
export class FistDragMachine {
  private state: 'idle' | 'pending_grab' | 'dragging' = 'idle';
  private grabStartMs = 0;
  private openStartMs: number | null = null;

  constructor(
    private grabHoldMs = 180,
    private releaseHoldMs = 80,
  ) {}

  step(
    gesture: string,
    fingers: Pick<FingerExtensionState, 'thumb' | 'index' | 'middle' | 'ring' | 'pinky' | 'extendedCount'>,
    nowMs: number,
  ): { grabbing: boolean; dragging: boolean; event: FistDragEvent } {
    const fourCurled = !fingers.index && !fingers.middle && !fingers.ring && !fingers.pinky;
    const isExplicitThumb =
      gesture === 'Thumb_Up' ||
      gesture === 'Thumb_Down' ||
      gesture === 'Pinky_Up' ||
      gesture === 'Call_Me';
    const isClosedFist = gesture === 'Closed_Fist' || (fourCurled && !isExplicitThumb);
    const isOpenHand = gesture === 'Open_Palm' || fingers.extendedCount >= 3;

    if (this.state === 'idle') {
      this.openStartMs = null;
      if (isClosedFist) {
        this.state = 'pending_grab';
        this.grabStartMs = nowMs;
        return { grabbing: true, dragging: false, event: { type: 'none' } };
      }
      return { grabbing: false, dragging: false, event: { type: 'none' } };
    }

    if (this.state === 'pending_grab') {
      if (!isClosedFist) {
        this.state = 'idle';
        return { grabbing: false, dragging: false, event: { type: 'none' } };
      }
      if (nowMs - this.grabStartMs >= this.grabHoldMs) {
        this.state = 'dragging';
        this.openStartMs = null;
        return { grabbing: true, dragging: true, event: { type: 'drag_start' } };
      }
      return { grabbing: true, dragging: false, event: { type: 'none' } };
    }

    // state === 'dragging'
    if (isOpenHand) {
      if (this.openStartMs === null) {
        this.openStartMs = nowMs;
      }
      if (nowMs - this.openStartMs >= this.releaseHoldMs) {
        this.state = 'idle';
        this.openStartMs = null;
        return { grabbing: false, dragging: false, event: { type: 'drag_end' } };
      }
    } else {
      this.openStartMs = null;
    }
    return { grabbing: true, dragging: true, event: { type: 'none' } };
  }

  isDragging(): boolean {
    return this.state === 'dragging';
  }

  reset(): void {
    this.state = 'idle';
    this.grabStartMs = 0;
    this.openStartMs = null;
  }
}

/**
 * Two-Hand Zoom & Pinch-In / Pinch-Out Engine.
 * Measures smoothed Euclidean distance between both palms (landmark 9) and emits
 * `zoom_in` when hands spread apart (pinch out) or `zoom_out` when hands squeeze closer (pinch in).
 */
export class TwoHandZoomTracker {
  private spanFilter = new OneEuroFilter(1.6, 0.14, 1.0);
  private anchorSpan: number | null = null;
  private lastStepMs = 0;

  constructor(private stepDelta = 0.068, private minIntervalMs = 260) {}

  update(handA: HandPt[], handB: HandPt[], nowMs: number): {
    span: number;
    event: 'TwoHand_Zoom_In' | 'TwoHand_Zoom_Out' | null;
  } {
    if (handA.length < 10 || handB.length < 10) return { span: 0, event: null };
    const rawSpan = landmarkDistance(handA[9], handB[9]);
    const span = this.spanFilter.filter(rawSpan, nowMs);

    if (this.anchorSpan === null) {
      this.anchorSpan = span;
      this.lastStepMs = nowMs;
      return { span, event: null };
    }

    const diff = span - this.anchorSpan;
    if (nowMs - this.lastStepMs >= this.minIntervalMs) {
      if (diff >= this.stepDelta) {
        this.anchorSpan = span;
        this.lastStepMs = nowMs;
        return { span, event: 'TwoHand_Zoom_In' };
      }
      if (diff <= -this.stepDelta) {
        this.anchorSpan = span;
        this.lastStepMs = nowMs;
        return { span, event: 'TwoHand_Zoom_Out' };
      }
    }
    return { span, event: null };
  }

  reset(): void {
    this.spanFilter.reset();
    this.anchorSpan = null;
    this.lastStepMs = 0;
  }
}

/**
 * Single-Hand Pinch-In / Pinch-Out Zoom Detector for users operating with one hand
 * when Pinch Mode is set to `zoom`.
 */
export class SingleHandPinchZoomTracker {
  private ratioFilter = new OneEuroFilter(1.8, 0.15, 1.0);
  private anchorRatio: number | null = null;
  private lastStepMs = 0;

  constructor(private stepDelta = 0.24, private minIntervalMs = 320) {}

  update(rawRatio: number, nowMs: number): 'zoom_in' | 'zoom_out' | null {
    const ratio = this.ratioFilter.filter(rawRatio, nowMs);
    if (this.anchorRatio === null) {
      this.anchorRatio = ratio;
      this.lastStepMs = nowMs;
      return null;
    }
    const diff = ratio - this.anchorRatio;
    if (nowMs - this.lastStepMs >= this.minIntervalMs) {
      if (diff >= this.stepDelta) {
        this.anchorRatio = ratio;
        this.lastStepMs = nowMs;
        return 'zoom_in';
      }
      if (diff <= -this.stepDelta) {
        this.anchorRatio = ratio;
        this.lastStepMs = nowMs;
        return 'zoom_out';
      }
    }
    return null;
  }

  reset(): void {
    this.ratioFilter.reset();
    this.anchorRatio = null;
    this.lastStepMs = 0;
  }
}

/** Classify cooperative Two-Hand static pose combos (symmetric + safety guards). */
export function classifyTwoHandCombo(gA: string, gB: string): string | null {
  if (gA === 'Closed_Fist' && gB === 'Closed_Fist') return 'TwoHand_Fists';
  if (gA === 'Victory' && gB === 'Victory') return 'TwoHand_Victory';
  if (gA === 'Thumb_Up' && gB === 'Thumb_Up') return 'TwoHand_ThumbsUp';
  if (gA === 'Thumb_Down' && gB === 'Thumb_Down') return 'TwoHand_ThumbsDown';
  if (gA === 'Open_Palm' && gB === 'Open_Palm') return 'TwoHand_Overview';
  if (gA === 'Pointing_Up' && gB === 'Pointing_Up') return 'TwoHand_Pointing';
  if (gA === 'ILoveYou' && gB === 'ILoveYou') return 'TwoHand_ILoveYou';
  if (gA === 'Rock_On' && gB === 'Rock_On') return 'TwoHand_Rock';
  if (gA === 'OK_Sign' && gB === 'OK_Sign') return 'TwoHand_OK';
  if (gA === 'Call_Me' && gB === 'Call_Me') return 'TwoHand_CallMe';
  if ((gA === 'Open_Palm' && gB === 'Closed_Fist') || (gA === 'Closed_Fist' && gB === 'Open_Palm')) {
    return 'TwoHand_Stop_Speak';
  }
  return null;
}

export type TwoHandModeResolution =
  | { mode: 'combo'; combo: string }
  | {
      mode: 'split';
      mouseHand: TrackedHand;
      activityHand: TrackedHand;
      mouseSide: 'A' | 'B';
    }
  | { mode: 'spread_zoom' };

const AIM_POSTURES = new Set(['Pointing_Up', 'Open_Palm']);

/**
 * Determine whether two visible hands should operate as:
 * - `combo`: symmetric / emergency dual-hand pose
 * - `split`: One hand steers OS cursor while the second hand performs activities/point-zoom
 * - `spread_zoom`: Two-hand distance spread/squeeze zoom or double-clap
 */
export function resolveTwoHandRoles(handA: TrackedHand, handB: TrackedHand): TwoHandModeResolution {
  const combo = classifyTwoHandCombo(handA.gesture, handB.gesture);
  if (combo) {
    return { mode: 'combo', combo };
  }

  const isActionCandidate = (h: TrackedHand): boolean =>
    (h.gesture !== 'None' && h.gesture !== 'Open_Palm') ||
    isThumbIndexZoomPosture(h.pts) ||
    detectPinchState(h.pts, 0.36, 8).pinched;

  // Prefer Pointing_Up as the precision Mouse Hand if both qualify
  if (handA.gesture === 'Pointing_Up' && isActionCandidate(handB)) {
    return { mode: 'split', mouseHand: handA, activityHand: handB, mouseSide: 'A' };
  }
  if (handB.gesture === 'Pointing_Up' && isActionCandidate(handA)) {
    return { mode: 'split', mouseHand: handB, activityHand: handA, mouseSide: 'B' };
  }
  if (AIM_POSTURES.has(handA.gesture) && isActionCandidate(handB)) {
    return { mode: 'split', mouseHand: handA, activityHand: handB, mouseSide: 'A' };
  }
  if (AIM_POSTURES.has(handB.gesture) && isActionCandidate(handA)) {
    return { mode: 'split', mouseHand: handB, activityHand: handA, mouseSide: 'B' };
  }

  return { mode: 'spread_zoom' };
}

/**
 * Detects two quick hand claps (`apart -> together -> apart -> together`) in 2-hand
 * MediaPipe landmark tracking within `windowMs`, distinguishing claps from steady holds or zoom.
 */
export class DoubleClapTracker {
  private wasTogether = false;
  private clapTimes: number[] = [];
  private lastTriggerMs = -Infinity;

  constructor(
    private closeSpanThreshold = 0.17,
    private openSpanThreshold = 0.22,
    private maxIntervalMs = 1500,
    private cooldownMs = 1800,
  ) {}

  step(span: number, nowMs: number): boolean {
    if (nowMs - this.lastTriggerMs < this.cooldownMs) {
      return false;
    }
    if (!this.wasTogether && span <= this.closeSpanThreshold) {
      this.wasTogether = true;
      this.clapTimes = this.clapTimes.filter((t) => nowMs - t <= this.maxIntervalMs);
      // Require at least 120ms separation between two distinct claps
      const last = this.clapTimes[this.clapTimes.length - 1];
      if (last === undefined || nowMs - last >= 120) {
        this.clapTimes.push(nowMs);
      }
      if (this.clapTimes.length >= 2) {
        this.clapTimes = [];
        this.lastTriggerMs = nowMs;
        return true;
      }
    } else if (this.wasTogether && span >= this.openSpanThreshold) {
      this.wasTogether = false;
    }
    return false;
  }

  reset(): void {
    this.wasTogether = false;
    this.clapTimes = [];
  }
}

export interface PalmSample {
  x: number;
  y: number;
  t: number;
}

/**
 * Detect a brisk horizontal or vertical palm swipe across a sliding window.
 */
export function detectDirectionalSwipe(
  samples: PalmSample[],
  minDisplacement = 0.22,
  maxWindowMs = 650,
): 'Swipe_Left' | 'Swipe_Right' | 'Swipe_Up' | 'Swipe_Down' | null {
  if (samples.length < 3) return null;
  const newest = samples[samples.length - 1];
  const oldestValid = samples.find((s) => newest.t - s.t <= maxWindowMs);
  if (!oldestValid || newest === oldestValid) return null;
  const dx = newest.x - oldestValid.x;
  const dy = newest.y - oldestValid.y;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX >= minDisplacement && absY <= absX * 0.75) {
    return dx > 0 ? 'Swipe_Right' : 'Swipe_Left';
  }
  if (absY >= minDisplacement && absX <= absY * 0.75) {
    return dy < 0 ? 'Swipe_Up' : 'Swipe_Down';
  }
  return null;
}

/**
 * Detect a brisk horizontal swipe across a short sliding window of mirrored palm X positions.
 */
export function detectHorizontalSwipe(
  samples: PalmSample[],
  minDisplacement = 0.22,
  maxWindowMs = 650,
): 'Swipe_Left' | 'Swipe_Right' | null {
  const dir = detectDirectionalSwipe(samples, minDisplacement, maxWindowMs);
  return dir === 'Swipe_Left' || dir === 'Swipe_Right' ? dir : null;
}

/**
 * Map mirrored aim landmark into clamped [0..1] screen cursor coordinates
 * with an active central tracking box so screen corners are easy to reach.
 */
export function mapIndexTipToCursor(tip: HandPt, sensitivity = 1.25): { x: number; y: number } {
  const mirroredX = 1 - tip[0];
  const rawY = tip[1];
  const gain = Math.max(0.6, Math.min(2.4, sensitivity));
  const nx = 0.5 + (mirroredX - 0.5) * gain;
  const ny = 0.5 + (rawY - 0.5) * gain;
  return {
    x: Math.max(0, Math.min(1, Number(nx.toFixed(4)))),
    y: Math.max(0, Math.min(1, Number(ny.toFixed(4)))),
  };
}
