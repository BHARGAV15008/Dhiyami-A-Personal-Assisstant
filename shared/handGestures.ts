export interface HandLandmark {
  x: number;
  y: number;
  z: number;
}

export type HandGestureId =
  | 'open_palm'
  | 'closed_fist'
  | 'index_up'
  | 'peace'
  | 'three_fingers'
  | 'thumbs_up'
  | 'thumbs_down'
  | 'pinch'
  | 'pinch_out'
  | 'pinch_in'
  | 'rock_on'
  | 'swipe_left'
  | 'swipe_right'
  | 'two_hand_spread'
  | 'two_hand_pinch'
  | 'two_hand_open'
  | 'two_hand_fists'
  | 'two_hand_tilt';

export type GestureSystemActionId =
  | 'none'
  | 'air_click'
  | 'air_double_click'
  | 'air_right_click'
  | 'zoom_in'
  | 'zoom_out'
  | 'zoom_reset'
  | 'edit_copy'
  | 'edit_cut'
  | 'edit_paste'
  | 'edit_select_all'
  | 'edit_undo'
  | 'window_switch'
  | 'toggle_fullscreen'
  | 'scan_windows'
  | 'nav_os_desktop'
  | 'nav_overview'
  | 'nav_assistant'
  | 'nav_agents'
  | 'nav_pc'
  | 'nav_suite'
  | 'nav_security'
  | 'nav_next_page'
  | 'nav_prev_page'
  | 'open_palette'
  | 'toggle_theme'
  | 'scroll_up'
  | 'scroll_down'
  | 'scroll_left'
  | 'scroll_right'
  | 'approve_next'
  | 'deny_next'
  | 'pause_gestures';

export interface FingerStates {
  thumb: boolean;
  index: boolean;
  middle: boolean;
  ring: boolean;
  pinky: boolean;
}

export interface GestureClassification {
  gesture: HandGestureId | null;
  confidence: number;
  fingers: FingerStates;
  pinchDistance: number;
  centroid: { x: number; y: number };
}

export interface GestureMeta {
  id: HandGestureId;
  label: string;
  cue: string;
  description: string;
  defaultAction: GestureSystemActionId;
  kind: 'pose' | 'motion' | 'two_hand';
}

export interface GestureActionMeta {
  id: GestureSystemActionId;
  label: string;
  group: 'Pointer & Edit' | 'Zoom & View' | 'Navigation' | 'System' | 'Approvals' | 'None';
}

export type AirMouseMode = 'fist_finger' | 'classic_pose';

export interface HandGestureConfig {
  enabled: boolean;
  airMouseMode: AirMouseMode;
  backgroundMode: boolean;
  holdMs: number;
  cooldownMs: number;
  mirrorCamera: boolean;
  showSkeleton: boolean;
  airCursorEnabled: boolean;
  twoHandEnabled: boolean;
  cursorSmoothing: number; // 0.1 (very smooth) .. 0.85 (snappy)
  cursorMargin: number; // 0.04 .. 0.22 edge reach padding
  pcBridgeEnabled: boolean;
  scrollStepPx: number;
  mappings: Record<HandGestureId, GestureSystemActionId>;
}

export interface HandCentroidSample {
  x: number;
  y: number;
  t: number;
}

export interface PinchSpreadSample {
  ratio: number;
  t: number;
}

export interface TwoHandFrame {
  distance: number;
  angleDeg: number;
  t: number;
}

export const HAND_SKELETON_CONNECTIONS: ReadonlyArray<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [0, 9], [9, 10], [10, 11], [11, 12],
  [0, 13], [13, 14], [14, 15], [15, 16],
  [0, 17], [17, 18], [18, 19], [19, 20],
  [5, 9], [9, 13], [13, 17],
];

export const GESTURE_CATALOG: GestureMeta[] = [
  {
    id: 'open_palm',
    label: 'Open Palm',
    cue: 'All 5 fingers open',
    description: 'Open or return to the Fullscreen OS Desktop.',
    defaultAction: 'nav_os_desktop',
    kind: 'pose',
  },
  {
    id: 'closed_fist',
    label: 'Closed Fist',
    cue: 'All fingers curled',
    description: 'Pause gesture control or stop active motion.',
    defaultAction: 'pause_gestures',
    kind: 'pose',
  },
  {
    id: 'index_up',
    label: 'Point Up',
    cue: 'Index finger extended',
    description: 'Smoothly scroll up inside the active window.',
    defaultAction: 'scroll_up',
    kind: 'pose',
  },
  {
    id: 'pinch',
    label: 'Pinch',
    cue: 'Thumb + index touch',
    description: 'Tap pinch to left-click/select; hold & move to drag and drop.',
    defaultAction: 'air_click',
    kind: 'pose',
  },
  {
    id: 'peace',
    label: 'Peace Sign',
    cue: 'Index + middle raised',
    description: 'Copy selected text or active item (Ctrl+C).',
    defaultAction: 'edit_copy',
    kind: 'pose',
  },
  {
    id: 'three_fingers',
    label: 'Three Fingers',
    cue: 'Index + middle + ring',
    description: 'Cut selected text or active item (Ctrl+X).',
    defaultAction: 'edit_cut',
    kind: 'pose',
  },
  {
    id: 'rock_on',
    label: 'Rock / Call',
    cue: 'Index + pinky raised',
    description: 'Paste from clipboard into active input (Ctrl+V).',
    defaultAction: 'edit_paste',
    kind: 'pose',
  },
  {
    id: 'thumbs_up',
    label: 'Thumbs Up',
    cue: 'Thumb pointing up',
    description: 'Approve the next pending approval request.',
    defaultAction: 'approve_next',
    kind: 'pose',
  },
  {
    id: 'thumbs_down',
    label: 'Thumbs Down',
    cue: 'Thumb pointing down',
    description: 'Deny the next pending approval request.',
    defaultAction: 'deny_next',
    kind: 'pose',
  },
  {
    id: 'swipe_right',
    label: 'Swipe Right',
    cue: 'Quick wave right',
    description: 'Switch to the next window or workspace tab.',
    defaultAction: 'nav_next_page',
    kind: 'motion',
  },
  {
    id: 'swipe_left',
    label: 'Swipe Left',
    cue: 'Quick wave left',
    description: 'Switch to the previous window or workspace tab.',
    defaultAction: 'nav_prev_page',
    kind: 'motion',
  },
  {
    id: 'pinch_out',
    label: 'Pinch Out',
    cue: 'Spread thumb & index',
    description: 'Zoom in on the active workspace or OS Desktop (Ctrl++).',
    defaultAction: 'zoom_in',
    kind: 'motion',
  },
  {
    id: 'pinch_in',
    label: 'Pinch In',
    cue: 'Close thumb & index',
    description: 'Zoom out on the active workspace or OS Desktop (Ctrl+-).',
    defaultAction: 'zoom_out',
    kind: 'motion',
  },
  {
    id: 'two_hand_spread',
    label: 'Two-Hand Spread',
    cue: 'Move both hands apart',
    description: 'Smoothly zoom in using both hands (stretch apart).',
    defaultAction: 'zoom_in',
    kind: 'two_hand',
  },
  {
    id: 'two_hand_pinch',
    label: 'Two-Hand Pinch',
    cue: 'Bring both hands closer',
    description: 'Smoothly zoom out using both hands (bring together).',
    defaultAction: 'zoom_out',
    kind: 'two_hand',
  },
  {
    id: 'two_hand_open',
    label: 'Both Palms Open',
    cue: '2 open palms raised',
    description: 'Reset zoom to 100% or toggle fullscreen workspace.',
    defaultAction: 'zoom_reset',
    kind: 'two_hand',
  },
  {
    id: 'two_hand_tilt',
    label: 'Two-Hand Tilt',
    cue: 'Rotate hands like wheel',
    description: 'Switch active OS window or workspace tab (Alt+Tab).',
    defaultAction: 'window_switch',
    kind: 'two_hand',
  },
  {
    id: 'two_hand_fists',
    label: 'Double Fist Stop',
    cue: '2 closed fists held',
    description: 'Safely pause gesture tracking immediately.',
    defaultAction: 'pause_gestures',
    kind: 'two_hand',
  },
];

export const GESTURE_ACTION_CATALOG: GestureActionMeta[] = [
  { id: 'none', label: 'Disabled (no action)', group: 'None' },
  { id: 'air_click', label: 'Left Click / Drag (Air Cursor)', group: 'Pointer & Edit' },
  { id: 'air_double_click', label: 'Double Click (Air Cursor)', group: 'Pointer & Edit' },
  { id: 'air_right_click', label: 'Right Click / Context Menu', group: 'Pointer & Edit' },
  { id: 'edit_copy', label: 'Copy Selection (Ctrl+C)', group: 'Pointer & Edit' },
  { id: 'edit_cut', label: 'Cut Selection (Ctrl+X)', group: 'Pointer & Edit' },
  { id: 'edit_paste', label: 'Paste Clipboard (Ctrl+V)', group: 'Pointer & Edit' },
  { id: 'edit_select_all', label: 'Select All (Ctrl+A)', group: 'Pointer & Edit' },
  { id: 'edit_undo', label: 'Undo (Ctrl+Z)', group: 'Pointer & Edit' },
  { id: 'window_switch', label: 'Switch Active Window (Alt+Tab)', group: 'Pointer & Edit' },
  { id: 'zoom_in', label: 'Zoom In (+10% / Ctrl++)', group: 'Zoom & View' },
  { id: 'zoom_out', label: 'Zoom Out (-10% / Ctrl+-)', group: 'Zoom & View' },
  { id: 'zoom_reset', label: 'Reset Zoom (100% / Ctrl+0)', group: 'Zoom & View' },
  { id: 'toggle_fullscreen', label: 'Toggle Fullscreen Mode', group: 'Zoom & View' },
  { id: 'scroll_up', label: 'Scroll Page Up', group: 'Zoom & View' },
  { id: 'scroll_down', label: 'Scroll Page Down', group: 'Zoom & View' },
  { id: 'scroll_left', label: 'Scroll Left', group: 'Zoom & View' },
  { id: 'scroll_right', label: 'Scroll Right', group: 'Zoom & View' },
  { id: 'scan_windows', label: 'Scan Running Windows & PC', group: 'System' },
  { id: 'nav_os_desktop', label: 'Open OS Desktop Shell', group: 'Navigation' },
  { id: 'nav_overview', label: 'Open Overview', group: 'Navigation' },
  { id: 'nav_assistant', label: 'Open Assistant & Voice', group: 'Navigation' },
  { id: 'nav_agents', label: 'Open AI Agents', group: 'Navigation' },
  { id: 'nav_pc', label: 'Open PC & Screen Scan', group: 'Navigation' },
  { id: 'nav_suite', label: 'Open Tool Suite', group: 'Navigation' },
  { id: 'nav_security', label: 'Open Security & 3D Ops', group: 'Navigation' },
  { id: 'nav_next_page', label: 'Next Sidebar Tab', group: 'Navigation' },
  { id: 'nav_prev_page', label: 'Previous Sidebar Tab', group: 'Navigation' },
  { id: 'open_palette', label: 'Open Command Palette', group: 'System' },
  { id: 'toggle_theme', label: 'Toggle Light / Dark Mode', group: 'System' },
  { id: 'pause_gestures', label: 'Pause Gesture Tracking', group: 'System' },
  { id: 'approve_next', label: 'Approve Pending Request', group: 'Approvals' },
  { id: 'deny_next', label: 'Deny Pending Request', group: 'Approvals' },
];

export function createDefaultGestureConfig(): HandGestureConfig {
  const mappings = {} as Record<HandGestureId, GestureSystemActionId>;
  for (const g of GESTURE_CATALOG) {
    mappings[g.id] = g.defaultAction;
  }
  return {
    enabled: true,
    airMouseMode: 'fist_finger',
    backgroundMode: true,
    holdMs: 420,
    cooldownMs: 950,
    mirrorCamera: true,
    showSkeleton: true,
    airCursorEnabled: true,
    twoHandEnabled: true,
    cursorSmoothing: 0.34,
    cursorMargin: 0.12,
    pcBridgeEnabled: false,
    scrollStepPx: 360,
    mappings,
  };
}

export function sanitizeGestureConfig(raw: unknown): HandGestureConfig {
  const base = createDefaultGestureConfig();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Partial<HandGestureConfig>;
  const validActions = new Set<string>(GESTURE_ACTION_CATALOG.map((a) => a.id));

  const nextMappings = { ...base.mappings };
  if (obj.mappings && typeof obj.mappings === 'object') {
    for (const g of GESTURE_CATALOG) {
      const candidate = (obj.mappings as Record<string, unknown>)[g.id];
      if (typeof candidate === 'string' && validActions.has(candidate)) {
        nextMappings[g.id] = candidate as GestureSystemActionId;
      }
    }
  }

  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : base.enabled,
    airMouseMode: obj.airMouseMode === 'classic_pose' || obj.airMouseMode === 'fist_finger' ? obj.airMouseMode : base.airMouseMode,
    backgroundMode: typeof obj.backgroundMode === 'boolean' ? obj.backgroundMode : base.backgroundMode,
    holdMs:
      typeof obj.holdMs === 'number' && Number.isFinite(obj.holdMs)
        ? Math.max(200, Math.min(1200, Math.round(obj.holdMs)))
        : base.holdMs,
    cooldownMs:
      typeof obj.cooldownMs === 'number' && Number.isFinite(obj.cooldownMs)
        ? Math.max(400, Math.min(3000, Math.round(obj.cooldownMs)))
        : base.cooldownMs,
    mirrorCamera: typeof obj.mirrorCamera === 'boolean' ? obj.mirrorCamera : base.mirrorCamera,
    showSkeleton: typeof obj.showSkeleton === 'boolean' ? obj.showSkeleton : base.showSkeleton,
    airCursorEnabled: typeof obj.airCursorEnabled === 'boolean' ? obj.airCursorEnabled : base.airCursorEnabled,
    twoHandEnabled: typeof obj.twoHandEnabled === 'boolean' ? obj.twoHandEnabled : base.twoHandEnabled,
    cursorSmoothing:
      typeof obj.cursorSmoothing === 'number' && Number.isFinite(obj.cursorSmoothing)
        ? Math.max(0.1, Math.min(0.85, Number(obj.cursorSmoothing.toFixed(2))))
        : base.cursorSmoothing,
    cursorMargin:
      typeof obj.cursorMargin === 'number' && Number.isFinite(obj.cursorMargin)
        ? Math.max(0.04, Math.min(0.22, Number(obj.cursorMargin.toFixed(2))))
        : base.cursorMargin,
    pcBridgeEnabled: typeof obj.pcBridgeEnabled === 'boolean' ? obj.pcBridgeEnabled : base.pcBridgeEnabled,
    scrollStepPx:
      typeof obj.scrollStepPx === 'number' && Number.isFinite(obj.scrollStepPx)
        ? Math.max(120, Math.min(900, Math.round(obj.scrollStepPx)))
        : base.scrollStepPx,
    mappings: nextMappings,
  };
}

/**
 * Exponential smoothing + edge padding so fingertips comfortably reach all 4 screen corners.
 */
export function mapAndSmoothCursor(
  prev: { x: number; y: number } | null,
  rawTip: { x: number; y: number },
  viewport: { width: number; height: number },
  options: { mirror?: boolean; alpha?: number; margin?: number } = {}
): { x: number; y: number } {
  const mirror = options.mirror ?? true;
  const alpha = Math.max(0.08, Math.min(0.95, options.alpha ?? 0.34));
  const margin = Math.max(0.02, Math.min(0.25, options.margin ?? 0.12));

  const nx = mirror ? 1 - rawTip.x : rawTip.x;
  const ny = rawTip.y;

  const span = 1 - margin * 2;
  const clampedX = Math.max(0, Math.min(1, (nx - margin) / span));
  const clampedY = Math.max(0, Math.min(1, (ny - margin) / span));

  const targetX = clampedX * Math.max(1, viewport.width);
  const targetY = clampedY * Math.max(1, viewport.height);

  if (!prev) {
    return { x: targetX, y: targetY };
  }
  return {
    x: prev.x + (targetX - prev.x) * alpha,
    y: prev.y + (targetY - prev.y) * alpha,
  };
}

function dist2D(a: HandLandmark, b: HandLandmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Classifies a 21-point MediaPipe normalized hand landmark array into an unmistakable gesture.
 */
export function classifyHandLandmarks(landmarks: HandLandmark[]): GestureClassification {
  if (!Array.isArray(landmarks) || landmarks.length < 21) {
    return {
      gesture: null,
      confidence: 0,
      fingers: { thumb: false, index: false, middle: false, ring: false, pinky: false },
      pinchDistance: 1,
      centroid: { x: 0.5, y: 0.5 },
    };
  }

  const wrist = landmarks[0];
  const palmScale = Math.max(0.05, dist2D(wrist, landmarks[9]));

  const centroid = {
    x: (wrist.x + landmarks[5].x + landmarks[9].x + landmarks[13].x + landmarks[17].x) / 5,
    y: (wrist.y + landmarks[5].y + landmarks[9].y + landmarks[13].y + landmarks[17].y) / 5,
  };

  const isFingerExtended = (tipIdx: number, pipIdx: number, mcpIdx: number): boolean => {
    const dTip = dist2D(wrist, landmarks[tipIdx]);
    const dPip = dist2D(wrist, landmarks[pipIdx]);
    const dMcp = dist2D(wrist, landmarks[mcpIdx]);
    return dTip > dPip * 1.12 && dTip > dMcp * 1.25;
  };

  const index = isFingerExtended(8, 6, 5);
  const middle = isFingerExtended(12, 10, 9);
  const ring = isFingerExtended(16, 14, 13);
  const pinky = isFingerExtended(20, 18, 17);

  const thumbTip = landmarks[4];
  const thumbMcp = landmarks[2];
  const indexMcp = landmarks[5];
  const pinkyMcp = landmarks[17];
  const thumbExtended =
    dist2D(thumbTip, indexMcp) > palmScale * 0.55 &&
    dist2D(thumbTip, pinkyMcp) > dist2D(thumbMcp, pinkyMcp) * 1.08;

  const fingers: FingerStates = { thumb: thumbExtended, index, middle, ring, pinky };

  const pinchDistance = Number((dist2D(thumbTip, landmarks[8]) / palmScale).toFixed(3));
  const otherExtendedCount = [index, middle, ring, pinky].filter(Boolean).length;

  if (pinchDistance < 0.34 && (middle || ring || pinky)) {
    return { gesture: 'pinch', confidence: Math.max(0.7, 1 - pinchDistance), fingers, pinchDistance, centroid };
  }

  if (thumbExtended && otherExtendedCount === 0) {
    const verticalDelta = landmarks[2].y - thumbTip.y;
    if (verticalDelta > palmScale * 0.25) {
      return { gesture: 'thumbs_up', confidence: 0.94, fingers, pinchDistance, centroid };
    }
    if (verticalDelta < -palmScale * 0.25) {
      return { gesture: 'thumbs_down', confidence: 0.94, fingers, pinchDistance, centroid };
    }
  }

  if (otherExtendedCount === 0 && !thumbExtended) {
    return { gesture: 'closed_fist', confidence: 0.95, fingers, pinchDistance, centroid };
  }

  if (index && middle && ring && pinky) {
    return {
      gesture: 'open_palm',
      confidence: thumbExtended ? 0.96 : 0.86,
      fingers,
      pinchDistance,
      centroid,
    };
  }

  if (index && !middle && !ring && pinky) {
    return { gesture: 'rock_on', confidence: 0.92, fingers, pinchDistance, centroid };
  }

  if (index && middle && ring && !pinky) {
    return { gesture: 'three_fingers', confidence: 0.91, fingers, pinchDistance, centroid };
  }

  if (index && middle && !ring && !pinky) {
    return { gesture: 'peace', confidence: 0.93, fingers, pinchDistance, centroid };
  }

  if (index && !middle && !ring && !pinky) {
    return { gesture: 'index_up', confidence: 0.9, fingers, pinchDistance, centroid };
  }

  return { gesture: null, confidence: 0.35, fingers, pinchDistance, centroid };
}

export function detectHandSwipe(
  samples: HandCentroidSample[],
  options: { minDeltaX?: number; maxDeltaY?: number; windowMs?: number } = {}
): 'swipe_left' | 'swipe_right' | null {
  const minDeltaX = options.minDeltaX ?? 0.24;
  const maxDeltaY = options.maxDeltaY ?? 0.16;
  const windowMs = options.windowMs ?? 480;

  if (!Array.isArray(samples) || samples.length < 3) return null;
  const newest = samples[samples.length - 1];
  const windowSamples = samples.filter((s) => newest.t - s.t <= windowMs);
  if (windowSamples.length < 3) return null;

  const oldest = windowSamples[0];
  const dx = newest.x - oldest.x;
  const dy = Math.abs(newest.y - oldest.y);
  if (Math.abs(dx) < minDeltaX || dy > maxDeltaY) return null;

  return dx > 0 ? 'swipe_right' : 'swipe_left';
}

/**
 * Detects rapid 1-hand thumb–index pinch-in (closing together -> zoom out)
 * or pinch-out (spreading apart -> zoom in).
 */
export function detectPinchZoom(
  samples: PinchSpreadSample[],
  options: { minDelta?: number; windowMs?: number } = {}
): 'pinch_in' | 'pinch_out' | null {
  const minDelta = options.minDelta ?? 0.22;
  const windowMs = options.windowMs ?? 650;
  if (!Array.isArray(samples) || samples.length < 3) return null;

  const newest = samples[samples.length - 1];
  const windowSamples = samples.filter((s) => newest.t - s.t <= windowMs);
  if (windowSamples.length < 3) return null;

  const oldest = windowSamples[0];
  const delta = newest.ratio - oldest.ratio;
  if (Math.abs(delta) < minDelta) return null;
  return delta > 0 ? 'pinch_out' : 'pinch_in';
}

export interface TwoHandDetectionResult {
  gesture: HandGestureId | null;
  distance: number;
  angleDeg: number;
  frame: TwoHandFrame | null;
}

/**
 * Detects simultaneous two-hand controls: spread apart (zoom in), pinch together (zoom out),
 * both palms open (reset/fullscreen), double fists (safe pause), and wheel tilt (window switch).
 */
export function detectTwoHandGesture(
  prevFrame: TwoHandFrame | null,
  hands: HandLandmark[][],
  nowMs: number,
  options: { spreadDelta?: number; tiltDeltaDeg?: number; maxGapMs?: number } = {}
): TwoHandDetectionResult {
  if (!Array.isArray(hands) || hands.length < 2 || hands[0].length < 21 || hands[1].length < 21) {
    return { gesture: null, distance: 0, angleDeg: 0, frame: null };
  }

  const spreadDelta = options.spreadDelta ?? 0.11;
  const tiltDeltaDeg = options.tiltDeltaDeg ?? 18;
  const maxGapMs = options.maxGapMs ?? 700;

  const c0 = classifyHandLandmarks(hands[0]);
  const c1 = classifyHandLandmarks(hands[1]);

  // Order left-to-right so angle stays consistent
  const [left, right] =
    c0.centroid.x <= c1.centroid.x ? [c0, c1] : [c1, c0];

  const dx = right.centroid.x - left.centroid.x;
  const dy = right.centroid.y - left.centroid.y;
  const distance = Number(Math.hypot(dx, dy).toFixed(3));
  const angleDeg = Number(((Math.atan2(dy, Math.max(0.001, Math.abs(dx))) * 180) / Math.PI).toFixed(1));
  const frame: TwoHandFrame = { distance, angleDeg, t: nowMs };

  if (left.gesture === 'closed_fist' && right.gesture === 'closed_fist') {
    return { gesture: 'two_hand_fists', distance, angleDeg, frame };
  }

  if (prevFrame && nowMs - prevFrame.t <= maxGapMs) {
    const distDiff = distance - prevFrame.distance;
    const angleDiff = Math.abs(angleDeg - prevFrame.angleDeg);

    if (distDiff >= spreadDelta) {
      return { gesture: 'two_hand_spread', distance, angleDeg, frame };
    }
    if (distDiff <= -spreadDelta) {
      return { gesture: 'two_hand_pinch', distance, angleDeg, frame };
    }
    if (angleDiff >= tiltDeltaDeg && distance >= 0.18) {
      return { gesture: 'two_hand_tilt', distance, angleDeg, frame };
    }
  }

  if (left.gesture === 'open_palm' && right.gesture === 'open_palm') {
    return { gesture: 'two_hand_open', distance, angleDeg, frame };
  }

  return { gesture: null, distance, angleDeg, frame };
}

export interface StabilityResult {
  activeGesture: HandGestureId | null;
  progress: number;
  triggered: HandGestureId | null;
  coolingDown: boolean;
}

export class GestureStabilityTracker {
  private currentGesture: HandGestureId | null = null;
  private holdStartedAt = 0;
  private lastTriggeredAt = 0;

  reset() {
    this.currentGesture = null;
    this.holdStartedAt = 0;
  }

  update(
    gesture: HandGestureId | null,
    nowMs: number,
    holdMs: number,
    cooldownMs: number,
    instant = false
  ): StabilityResult {
    const coolingDown = nowMs - this.lastTriggeredAt < cooldownMs && this.lastTriggeredAt > 0;
    if (coolingDown) {
      return { activeGesture: gesture, progress: 0, triggered: null, coolingDown: true };
    }

    if (!gesture) {
      this.currentGesture = null;
      this.holdStartedAt = 0;
      return { activeGesture: null, progress: 0, triggered: null, coolingDown: false };
    }

    if (instant) {
      this.lastTriggeredAt = nowMs;
      this.currentGesture = null;
      this.holdStartedAt = 0;
      return { activeGesture: gesture, progress: 1, triggered: gesture, coolingDown: false };
    }

    if (gesture !== this.currentGesture) {
      this.currentGesture = gesture;
      this.holdStartedAt = nowMs;
      return { activeGesture: gesture, progress: 0, triggered: null, coolingDown: false };
    }

    const elapsed = Math.max(0, nowMs - this.holdStartedAt);
    const progress = Math.min(1, elapsed / Math.max(100, holdMs));
    if (progress >= 1) {
      this.lastTriggeredAt = nowMs;
      this.currentGesture = null;
      this.holdStartedAt = 0;
      return { activeGesture: gesture, progress: 1, triggered: gesture, coolingDown: false };
    }

    return { activeGesture: gesture, progress, triggered: null, coolingDown: false };
  }
}

export type AirDragPhase = 'idle' | 'pressing' | 'dragging';

export type AirDragEvent =
  | { type: 'none' }
  | { type: 'press_start'; x: number; y: number }
  | { type: 'drag_start'; startX: number; startY: number; x: number; y: number }
  | { type: 'drag_move'; x: number; y: number }
  | { type: 'drag_end'; x: number; y: number }
  | { type: 'click'; x: number; y: number };

export interface AirDragUpdate {
  phase: AirDragPhase;
  event: AirDragEvent;
}

/**
 * Pure state machine turning continuous pinch state + cursor position into
 * distinct left-click vs drag-and-drop pointer events, with brief release grace
 * so a single noisy frame does not drop an active drag.
 */
export class AirDragStateMachine {
  private phase: AirDragPhase = 'idle';
  private startX = 0;
  private startY = 0;
  private lastX = 0;
  private lastY = 0;
  private releaseStartedAt: number | null = null;

  reset(): void {
    this.phase = 'idle';
    this.startX = 0;
    this.startY = 0;
    this.lastX = 0;
    this.lastY = 0;
    this.releaseStartedAt = null;
  }

  getPhase(): AirDragPhase {
    return this.phase;
  }

  update(
    pinching: boolean,
    x: number,
    y: number,
    nowMs: number,
    options: { dragThresholdPx?: number; releaseGraceMs?: number } = {}
  ): AirDragUpdate {
    const dragThresholdPx = options.dragThresholdPx ?? 18;
    const releaseGraceMs = options.releaseGraceMs ?? 160;

    if (pinching) {
      this.releaseStartedAt = null;
      this.lastX = x;
      this.lastY = y;

      if (this.phase === 'idle') {
        this.phase = 'pressing';
        this.startX = x;
        this.startY = y;
        return { phase: this.phase, event: { type: 'press_start', x, y } };
      }

      if (this.phase === 'pressing') {
        if (Math.hypot(x - this.startX, y - this.startY) >= dragThresholdPx) {
          this.phase = 'dragging';
          return {
            phase: this.phase,
            event: { type: 'drag_start', startX: this.startX, startY: this.startY, x, y },
          };
        }
        return { phase: this.phase, event: { type: 'none' } };
      }

      return { phase: this.phase, event: { type: 'drag_move', x, y } };
    }

    // Pinch released
    if (this.phase === 'idle') {
      return { phase: 'idle', event: { type: 'none' } };
    }

    if (this.releaseStartedAt === null) {
      this.releaseStartedAt = nowMs;
      return { phase: this.phase, event: { type: 'none' } };
    }

    if (nowMs - this.releaseStartedAt < releaseGraceMs) {
      return { phase: this.phase, event: { type: 'none' } };
    }

    const prevPhase = this.phase;
    const dropX = this.lastX;
    const dropY = this.lastY;
    this.reset();

    if (prevPhase === 'dragging') {
      return { phase: 'idle', event: { type: 'drag_end', x: dropX, y: dropY } };
    }
    return { phase: 'idle', event: { type: 'click', x: dropX, y: dropY } };
  }
}

export type FistAirMouseEvent =
  | { type: 'none' }
  | { type: 'move'; x: number; y: number }
  | { type: 'click'; x: number; y: number }
  | { type: 'drag_start'; x: number; y: number }
  | { type: 'drag_move'; x: number; y: number }
  | { type: 'drag_end'; x: number; y: number };

export interface FistAirMouseResult {
  mode: 'idle' | 'move' | 'click' | 'dragging';
  dragging: boolean;
  event: FistAirMouseEvent;
}

/**
 * Natural Fist & Finger Air Mouse controller:
 *  - 1 finger up (`index_up`) -> Move Cursor
 *  - 2 fingers up (`peace`) -> Left Click / Select (debounced)
 *  - Closed fist / mutthi (`closed_fist`) -> Grab & Drag
 *  - Open palm (`open_palm`) while dragging -> Drop / Release
 */
export class FistAirMouseStateMachine {
  private dragging = false;
  private lastClickAt = -Infinity;
  private fistHoldSince: number | null = null;

  reset(): void {
    this.dragging = false;
    this.fistHoldSince = null;
  }

  isDragging(): boolean {
    return this.dragging;
  }

  update(
    gesture: HandGestureId | null,
    x: number,
    y: number,
    nowMs: number,
    options: { fistGrabMs?: number; clickCooldownMs?: number } = {}
  ): FistAirMouseResult {
    const fistGrabMs = options.fistGrabMs ?? 120;
    const clickCooldownMs = options.clickCooldownMs ?? 720;

    if (this.dragging) {
      if (gesture === 'open_palm') {
        this.dragging = false;
        this.fistHoldSince = null;
        return { mode: 'idle', dragging: false, event: { type: 'drag_end', x, y } };
      }
      return { mode: 'dragging', dragging: true, event: { type: 'drag_move', x, y } };
    }

    if (gesture === 'closed_fist') {
      if (this.fistHoldSince === null) {
        this.fistHoldSince = nowMs;
        return { mode: 'idle', dragging: false, event: { type: 'none' } };
      }
      if (nowMs - this.fistHoldSince >= fistGrabMs) {
        this.dragging = true;
        this.fistHoldSince = null;
        return { mode: 'dragging', dragging: true, event: { type: 'drag_start', x, y } };
      }
      return { mode: 'idle', dragging: false, event: { type: 'none' } };
    }

    this.fistHoldSince = null;

    if (gesture === 'peace') {
      if (nowMs - this.lastClickAt >= clickCooldownMs) {
        this.lastClickAt = nowMs;
        return { mode: 'click', dragging: false, event: { type: 'click', x, y } };
      }
      return { mode: 'click', dragging: false, event: { type: 'none' } };
    }

    if (gesture === 'index_up') {
      return { mode: 'move', dragging: false, event: { type: 'move', x, y } };
    }

    return { mode: 'idle', dragging: false, event: { type: 'none' } };
  }
}

export function getGestureMeta(id: HandGestureId): GestureMeta {
  return GESTURE_CATALOG.find((g) => g.id === id) ?? GESTURE_CATALOG[0];
}

export function getActionLabel(id: GestureSystemActionId): string {
  return GESTURE_ACTION_CATALOG.find((a) => a.id === id)?.label ?? 'Disabled';
}
