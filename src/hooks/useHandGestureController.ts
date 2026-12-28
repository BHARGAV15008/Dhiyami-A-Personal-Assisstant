import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AirDragStateMachine,
  classifyHandLandmarks,
  createDefaultGestureConfig,
  detectHandSwipe,
  detectPinchZoom,
  detectTwoHandGesture,
  FistAirMouseStateMachine,
  getActionLabel,
  getGestureMeta,
  GestureStabilityTracker,
  HAND_SKELETON_CONNECTIONS,
  mapAndSmoothCursor,
  sanitizeGestureConfig,
  type FingerStates,
  type GestureSystemActionId,
  type HandCentroidSample,
  type HandGestureConfig,
  type HandGestureId,
  type HandLandmark,
  type PinchSpreadSample,
  type TwoHandFrame,
} from '../../shared/handGestures';
import {
  BRIDGE_ACTION_URL,
  BRIDGE_PROXY_URL,
  BRIDGE_TOKEN_STORAGE_KEY,
  buildBridgeHeaders,
} from '../../shared/pcBridge';

/**
 * System-wide gesture actions go through the Dhiyami server proxy so the
 * browser never needs the bridge pairing token. If a manually-started bridge
 * with a different token is running, fall back to the direct loopback URL
 * using a token the user may have saved in PC Bridge Setup.
 */
async function postBridgeAction(payload: Record<string, unknown>): Promise<void> {
  try {
    const res = await fetch(BRIDGE_PROXY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) return;
  } catch {
    // Server proxy unreachable — try the direct loopback bridge below.
  }
  let token = '';
  try {
    token = localStorage.getItem(BRIDGE_TOKEN_STORAGE_KEY) ?? '';
  } catch {
    token = '';
  }
  if (token) {
    void fetch(BRIDGE_ACTION_URL, {
      method: 'POST',
      headers: buildBridgeHeaders(token),
      body: JSON.stringify(payload),
    }).catch(() => {});
  }
}

const STORAGE_KEY = 'dhiyami_gesture_config_v1';
const MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm';
const MEDIAPIPE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export type GestureEngineStatus =
  | 'idle'
  | 'loading_model'
  | 'active'
  | 'paused'
  | 'error';

export interface GestureEventEntry {
  id: string;
  timestamp: string;
  gesture: HandGestureId;
  action: GestureSystemActionId;
  actionLabel: string;
  source: 'camera' | 'simulator';
}

export interface LiveHandSnapshot {
  handDetected: boolean;
  handsDetected: number;
  gesture: HandGestureId | null;
  confidence: number;
  holdProgress: number;
  coolingDown: boolean;
  fingers: FingerStates;
  pinchDistance: number;
  twoHandDistance: number;
  twoHandAngleDeg: number;
  fps: number;
  landmarks: HandLandmark[] | null;
  allLandmarks: HandLandmark[][];
  cursor: { x: number; y: number; visible: boolean; clicking: boolean; dragging: boolean; modeLabel?: string };
}

const EMPTY_SNAPSHOT: LiveHandSnapshot = {
  handDetected: false,
  handsDetected: 0,
  gesture: null,
  confidence: 0,
  holdProgress: 0,
  coolingDown: false,
  fingers: { thumb: false, index: false, middle: false, ring: false, pinky: false },
  pinchDistance: 1,
  twoHandDistance: 0,
  twoHandAngleDeg: 0,
  fps: 0,
  landmarks: null,
  allLandmarks: [],
  cursor: { x: 0, y: 0, visible: false, clicking: false, dragging: false, modeLabel: undefined },
};

function renderSingleHand(
  ctx: CanvasRenderingContext2D,
  landmarks: HandLandmark[],
  w: number,
  h: number,
  mirror: boolean,
  activeGesture: HandGestureId | null,
  handIndex: number
) {
  const px = (lm: HandLandmark) => (mirror ? (1 - lm.x) * w : lm.x * w);
  const py = (lm: HandLandmark) => lm.y * h;
  const isSecond = handIndex === 1;
  const classified = classifyHandLandmarks(landmarks);
  const fingers = classified.fingers;

  ctx.save();
  ctx.lineWidth = Math.max(1.5, Math.min(3, w / 280));
  ctx.lineCap = 'round';
  ctx.strokeStyle = isSecond
    ? 'rgba(52, 211, 153, 0.88)'
    : activeGesture
      ? 'rgba(34, 211, 238, 0.92)'
      : 'rgba(56, 189, 248, 0.65)';
  ctx.shadowColor = isSecond ? 'rgba(16, 185, 129, 0.5)' : 'rgba(6, 182, 212, 0.55)';
  ctx.shadowBlur = 8;

  for (const [a, b] of HAND_SKELETON_CONNECTIONS) {
    ctx.beginPath();
    ctx.moveTo(px(landmarks[a]), py(landmarks[a]));
    ctx.lineTo(px(landmarks[b]), py(landmarks[b]));
    ctx.stroke();
  }
  ctx.restore();

  if (activeGesture === 'pinch' || activeGesture === 'pinch_in' || activeGesture === 'pinch_out') {
    ctx.save();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(px(landmarks[4]), py(landmarks[4]));
    ctx.lineTo(px(landmarks[8]), py(landmarks[8]));
    ctx.stroke();
    ctx.restore();
  }

  const tipExtended: Record<number, boolean> = {
    4: fingers.thumb,
    8: fingers.index,
    12: fingers.middle,
    16: fingers.ring,
    20: fingers.pinky,
  };

  for (let i = 0; i < landmarks.length; i++) {
    const x = px(landmarks[i]);
    const y = py(landmarks[i]);
    const isTip = i in tipExtended;
    const isExt = tipExtended[i];
    const r = isTip ? Math.max(3.5, Math.min(6, w / 120)) : Math.max(2, Math.min(3.5, w / 190));

    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = isTip ? (isExt ? (isSecond ? '#22d3ee' : '#34d399') : '#94a3b8') : '#e0f2fe';
    ctx.fill();
    if (isTip && isExt) {
      ctx.strokeStyle = isSecond ? 'rgba(52, 211, 153, 0.85)' : 'rgba(6, 182, 212, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
}

export function drawHandSkeletons(
  canvas: HTMLCanvasElement,
  allLandmarks: HandLandmark[][],
  mirror: boolean,
  activeGesture: HandGestureId | null,
  twoHandDistance = 0
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  if (!allLandmarks || allLandmarks.length === 0) return;

  allLandmarks.forEach((lm, idx) => {
    if (lm && lm.length >= 21) {
      renderSingleHand(ctx, lm, w, h, mirror, activeGesture, idx);
    }
  });

  // Two-hand spread tether line + live distance badge
  if (allLandmarks.length >= 2 && allLandmarks[0].length >= 21 && allLandmarks[1].length >= 21) {
    const px = (lm: HandLandmark) => (mirror ? (1 - lm.x) * w : lm.x * w);
    const py = (lm: HandLandmark) => lm.y * h;
    const x0 = px(allLandmarks[0][9]);
    const y0 = py(allLandmarks[0][9]);
    const x1 = px(allLandmarks[1][9]);
    const y1 = py(allLandmarks[1][9]);

    ctx.save();
    ctx.strokeStyle =
      activeGesture === 'two_hand_spread' || activeGesture === 'two_hand_pinch'
        ? '#fbbf24'
        : 'rgba(34, 211, 238, 0.72)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    if (twoHandDistance > 0) {
      const mx = (x0 + x1) / 2;
      const my = (y0 + y1) / 2;
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(2, 6, 23, 0.85)';
      ctx.fillRect(mx - 28, my - 10, 56, 20);
      ctx.fillStyle = '#67e8f9';
      ctx.font = 'bold 10px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${Math.round(twoHandDistance * 100)}%`, mx, my);
    }
    ctx.restore();
  }
}

export function drawHandSkeleton(
  canvas: HTMLCanvasElement,
  landmarks: HandLandmark[] | null,
  _fingers: FingerStates,
  mirror: boolean,
  activeGesture: HandGestureId | null
) {
  drawHandSkeletons(canvas, landmarks ? [landmarks] : [], mirror, activeGesture, 0);
}

const SYSTEM_CONTROL_MIGRATION_KEY = 'dhiyami_gesture_system_v1';

function loadStoredConfig(): HandGestureConfig {
  let config = createDefaultGestureConfig();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) config = sanitizeGestureConfig(JSON.parse(raw));
  } catch {
    config = createDefaultGestureConfig();
  }
  // One-time migration: hand control now drives the whole OS, not just this
  // tab. Enable system-wide delivery for existing configs (runs only once, so
  // a later explicit opt-out is respected).
  try {
    if (!localStorage.getItem(SYSTEM_CONTROL_MIGRATION_KEY)) {
      config = { ...config, pcBridgeEnabled: true, backgroundMode: true };
      localStorage.setItem(SYSTEM_CONTROL_MIGRATION_KEY, '1');
    }
  } catch {
    // Ignore storage errors
  }
  return config;
}

export function useHandGestureController(
  onAction: (action: GestureSystemActionId, gesture: HandGestureId, source: 'camera' | 'simulator') => void
) {
  const [config, setConfig] = useState<HandGestureConfig>(loadStoredConfig);
  const [status, setStatus] = useState<GestureEngineStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<LiveHandSnapshot>(EMPTY_SNAPSHOT);
  const [recentEvents, setRecentEvents] = useState<GestureEventEntry[]>([]);
  const [stream, setStream] = useState<MediaStream | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<{ detectForVideo: (image: HTMLVideoElement | HTMLCanvasElement, timestampMs: number) => { landmarks?: HandLandmark[][] }; close?: () => void } | null>(null);
  const rafRef = useRef<number | null>(null);
  const bgWorkerRef = useRef<{ worker: Worker; url: string } | null>(null);
  const trackerRef = useRef(new GestureStabilityTracker());
  const dragMachineRef = useRef(new AirDragStateMachine());
  const fistMouseRef = useRef(new FistAirMouseStateMachine());
  const dragSourceElRef = useRef<HTMLElement | null>(null);
  const centroidHistoryRef = useRef<HandCentroidSample[]>([]);
  const pinchHistoryRef = useRef<PinchSpreadSample[]>([]);
  const twoHandFrameRef = useRef<TwoHandFrame | null>(null);
  const cursorRef = useRef<{ x: number; y: number } | null>(null);
  const lastBridgeMoveRef = useRef(0);
  const configRef = useRef(config);
  const statusRef = useRef(status);
  const onActionRef = useRef(onAction);
  const lastFrameTimeRef = useRef(0);
  const lastUiUpdateRef = useRef(0);
  const fpsWindowRef = useRef<number[]>([]);
  // Background-tab frame capture: hidden tabs freeze <video>, so grab raw
  // camera frames via ImageCapture into an offscreen canvas for MediaPipe.
  const offCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastVideoTimeRef = useRef(-1);
  const bgBitmapRef = useRef<ImageBitmap | null>(null);
  const grabbingFrameRef = useRef(false);

  useEffect(() => {
    configRef.current = config;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      // Ignore storage errors
    }
  }, [config]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    onActionRef.current = onAction;
  }, [onAction]);

  const logAndExecute = useCallback(
    (gesture: HandGestureId, source: 'camera' | 'simulator') => {
      const action = configRef.current.mappings[gesture] ?? 'none';
      if (action === 'none') return;

      const entry: GestureEventEntry = {
        id: `ge-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        gesture,
        action,
        actionLabel: action === 'pause_gestures' ? 'Paused tracking' : getActionLabel(action),
        source,
      };
      setRecentEvents((prev) => [entry, ...prev].slice(0, 14));

      if (action === 'pause_gestures') {
        if (statusRef.current === 'active') {
          setStatus('paused');
        }
        return;
      }
      if (source === 'camera' && configRef.current.pcBridgeEnabled) {
        const bridgeActions = new Set([
          'air_click',
          'air_double_click',
          'air_right_click',
          'zoom_in',
          'zoom_out',
          'zoom_reset',
          'edit_copy',
          'edit_cut',
          'edit_paste',
          'edit_select_all',
          'edit_undo',
          'window_switch',
          'scroll_up',
          'scroll_down',
          'scroll_left',
          'scroll_right',
        ]);
        if (bridgeActions.has(action)) {
          postBridgeAction({ action });
        }
      }
      onActionRef.current(action, gesture, source);
    },
    []
  );

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (bgWorkerRef.current) {
      bgWorkerRef.current.worker.terminate();
      URL.revokeObjectURL(bgWorkerRef.current.url);
      bgWorkerRef.current = null;
    }
    releaseBackgroundFrames();
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    setStream(null);
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    trackerRef.current.reset();
    dragMachineRef.current.reset();
    fistMouseRef.current.reset();
    dragSourceElRef.current = null;
    centroidHistoryRef.current = [];
    pinchHistoryRef.current = [];
    twoHandFrameRef.current = null;
    setSnapshot(EMPTY_SNAPSHOT);
    setStatus('idle');
    setErrorMessage(null);
  }, []);

  /**
   * Returns the freshest camera image for MediaPipe. While the tab is visible
   * this is the <video> element itself; in background tabs the video freezes,
   * so we grab hardware frames via ImageCapture into an offscreen canvas.
   */
  const acquireFrame = useCallback((): HTMLVideoElement | HTMLCanvasElement | null => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || !video.videoWidth) return null;

    if (!document.hidden) {
      if (video.currentTime === lastVideoTimeRef.current) return null;
      lastVideoTimeRef.current = video.currentTime;
      return video;
    }

    // Hidden tab: kick off an async hardware frame grab (fire-and-forget).
    if (!grabbingFrameRef.current) {
      const track = streamRef.current?.getVideoTracks()?.[0];
      const ImgCap = (
        window as unknown as {
          ImageCapture?: new (track: MediaStreamTrack) => { grabFrame: () => Promise<ImageBitmap> };
        }
      ).ImageCapture;
      if (track && track.readyState === 'live' && typeof ImgCap === 'function') {
        grabbingFrameRef.current = true;
        try {
          const capture = new ImgCap(track);
          void capture
            .grabFrame()
            .then((bmp) => {
              bgBitmapRef.current?.close?.();
              bgBitmapRef.current = bmp;
            })
            .catch(() => undefined)
            .finally(() => {
              grabbingFrameRef.current = false;
            });
        } catch {
          grabbingFrameRef.current = false;
        }
      }
    }

    const bitmap = bgBitmapRef.current;
    if (!bitmap) return null;
    let canvas = offCanvasRef.current;
    if (!canvas) {
      canvas = document.createElement('canvas');
      offCanvasRef.current = canvas;
    }
    const scale = Math.min(1, 320 / Math.max(1, bitmap.width), 240 / Math.max(1, bitmap.height));
    canvas.width = Math.max(2, Math.round(bitmap.width * scale));
    canvas.height = Math.max(2, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    bgBitmapRef.current = null;
    return canvas;
  }, []);

  const releaseBackgroundFrames = useCallback(() => {
    bgBitmapRef.current?.close?.();
    bgBitmapRef.current = null;
    offCanvasRef.current = null;
    lastVideoTimeRef.current = -1;
    grabbingFrameRef.current = false;
  }, []);

  const startLoop = useCallback(() => {
    const processFrame = (now: number) => {
      if (!streamRef.current) return;

      // Cap detection around ~20 fps to keep the dashboard silky smooth
      if (now - lastFrameTimeRef.current < 48) return;
      const dt = now - lastFrameTimeRef.current;
      lastFrameTimeRef.current = now;

      const video = videoRef.current;
      const landmarker = landmarkerRef.current;
      if (!video || !landmarker) return;

      const frame = acquireFrame();
      if (!frame) return;

      let allDetected: HandLandmark[][] = [];
      try {
        const res = landmarker.detectForVideo(frame, now);
        if (res.landmarks && res.landmarks.length > 0) {
          allDetected = res.landmarks.filter((h) => Array.isArray(h) && h.length >= 21);
        }
      } catch {
        return;
      }
      const detected: HandLandmark[] | null = allDetected[0] ?? null;

      if (dt > 0) {
        fpsWindowRef.current.push(1000 / dt);
        if (fpsWindowRef.current.length > 10) fpsWindowRef.current.shift();
      }
      const avgFps =
        fpsWindowRef.current.length > 0
          ? Math.round(fpsWindowRef.current.reduce((s, n) => s + n, 0) / fpsWindowRef.current.length)
          : 0;

      if (!detected) {
        centroidHistoryRef.current = [];
        pinchHistoryRef.current = [];
        twoHandFrameRef.current = null;
        trackerRef.current.update(null, now, configRef.current.holdMs, configRef.current.cooldownMs);
        if (dragMachineRef.current.getPhase() === 'dragging' || fistMouseRef.current.isDragging()) {
          const lastPt = cursorRef.current ?? { x: 0, y: 0 };
          window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: lastPt.x, clientY: lastPt.y, pointerId: 1, button: 0, buttons: 0 }));
          if (configRef.current.pcBridgeEnabled) {
            postBridgeAction({ action: 'drag_end' });
          }
        }
        dragMachineRef.current.reset();
        fistMouseRef.current.reset();
        dragSourceElRef.current = null;
        if (now - lastUiUpdateRef.current > 90) {
          lastUiUpdateRef.current = now;
          setSnapshot((prev) =>
            prev.handDetected ? { ...EMPTY_SNAPSHOT, fps: avgFps } : { ...prev, fps: avgFps }
          );
        }
        return;
      }

      const cfg = configRef.current;
      const classified = classifyHandLandmarks(detected);

      // Two-hand gesture pipeline takes priority when 2 hands are visible
      let twoHandDistance = 0;
      let twoHandAngleDeg = 0;
      let twoHandGesture: HandGestureId | null = null;
      if (cfg.twoHandEnabled && allDetected.length >= 2) {
        const res2 = detectTwoHandGesture(twoHandFrameRef.current, allDetected, now);
        twoHandDistance = res2.distance;
        twoHandAngleDeg = res2.angleDeg;
        twoHandGesture = res2.gesture;
        if (
          !twoHandFrameRef.current ||
          twoHandGesture === 'two_hand_spread' ||
          twoHandGesture === 'two_hand_pinch' ||
          twoHandGesture === 'two_hand_tilt' ||
          now - twoHandFrameRef.current.t > 500
        ) {
          twoHandFrameRef.current = res2.frame;
        }
      } else {
        twoHandFrameRef.current = null;
      }

      const visualX = cfg.mirrorCamera ? 1 - classified.centroid.x : classified.centroid.x;
      centroidHistoryRef.current.push({ x: visualX, y: classified.centroid.y, t: now });
      centroidHistoryRef.current = centroidHistoryRef.current.filter((s) => now - s.t <= 560);

      pinchHistoryRef.current.push({ ratio: classified.pinchDistance, t: now });
      pinchHistoryRef.current = pinchHistoryRef.current.filter((s) => now - s.t <= 520);

      const swipe = allDetected.length === 1 ? detectHandSwipe(centroidHistoryRef.current) : null;
      const pinchZoom =
        allDetected.length === 1 &&
        dragMachineRef.current.getPhase() !== 'dragging' &&
        !fistMouseRef.current.isDragging()
          ? detectPinchZoom(pinchHistoryRef.current)
          : null;

      // Track palm center when fist/dragging so closed hand moves cursor steadily; fingertip otherwise
      const pointerLandmark =
        cfg.airMouseMode === 'fist_finger' && (classified.gesture === 'closed_fist' || fistMouseRef.current.isDragging())
          ? classified.centroid
          : detected[8];

      const cursorPoint = cfg.airCursorEnabled
        ? mapAndSmoothCursor(
            cursorRef.current,
            pointerLandmark,
            { width: window.innerWidth, height: window.innerHeight },
            { mirror: cfg.mirrorCamera, alpha: cfg.cursorSmoothing, margin: cfg.cursorMargin }
          )
        : { x: 0, y: 0 };

      let isDragging = false;
      let modeLabel: string | undefined;
      const sendBridge = (action: string) => {
        if (!cfg.pcBridgeEnabled) return;
        postBridgeAction({ action });
      };
      const emitPointerDown = (x: number, y: number) => {
        const target = document.elementFromPoint(x, y) as HTMLElement | null;
        dragSourceElRef.current = target;
        if (target) {
          target.dispatchEvent(
            new PointerEvent('pointerdown', {
              bubbles: true,
              cancelable: true,
              clientX: x,
              clientY: y,
              pointerId: 1,
              button: 0,
              buttons: 1,
            })
          );
        }
        sendBridge('drag_start');
      };
      const emitPointerMove = (x: number, y: number) => {
        window.dispatchEvent(
          new PointerEvent('pointermove', {
            bubbles: true,
            clientX: x,
            clientY: y,
            pointerId: 1,
            button: 0,
            buttons: 1,
          })
        );
      };
      const emitPointerDrop = (x: number, y: number) => {
        window.dispatchEvent(
          new PointerEvent('pointerup', {
            bubbles: true,
            clientX: x,
            clientY: y,
            pointerId: 1,
            button: 0,
            buttons: 0,
          })
        );
        const dropTarget = document.elementFromPoint(x, y);
        if (dragSourceElRef.current && dropTarget) {
          window.dispatchEvent(
            new CustomEvent('dhiyami-air-drop', {
              detail: { source: dragSourceElRef.current, target: dropTarget, x, y },
            })
          );
        }
        dragSourceElRef.current = null;
        sendBridge('drag_end');
      };

      const usingFistAirMouse =
        cfg.airCursorEnabled && cfg.airMouseMode === 'fist_finger' && statusRef.current === 'active';
      const pinchHandledByDrag =
        cfg.airCursorEnabled &&
        !usingFistAirMouse &&
        cfg.mappings.pinch === 'air_click' &&
        statusRef.current === 'active';

      if (cfg.airCursorEnabled) {
        cursorRef.current = cursorPoint;
        if (statusRef.current === 'active' && cfg.pcBridgeEnabled && now - lastBridgeMoveRef.current > 65) {
          lastBridgeMoveRef.current = now;
          postBridgeAction({
            action: 'move',
            nx: cursorPoint.x / Math.max(1, window.innerWidth),
            ny: cursorPoint.y / Math.max(1, window.innerHeight),
          });
        }

        if (usingFistAirMouse && allDetected.length === 1 && !pinchZoom) {
          const fistRes = fistMouseRef.current.update(
            classified.gesture,
            cursorPoint.x,
            cursorPoint.y,
            now
          );
          isDragging = fistRes.dragging;
          if (fistRes.mode === 'move') modeLabel = 'Move';
          else if (fistRes.mode === 'click') modeLabel = 'Click (2F)';
          else if (fistRes.mode === 'dragging') modeLabel = 'Dragging (Mutthi)';

          if (fistRes.event.type === 'drag_start') {
            emitPointerDown(fistRes.event.x, fistRes.event.y);
          } else if (fistRes.event.type === 'drag_move') {
            emitPointerMove(fistRes.event.x, fistRes.event.y);
          } else if (fistRes.event.type === 'drag_end') {
            emitPointerDrop(fistRes.event.x, fistRes.event.y);
            modeLabel = 'Dropped';
          } else if (fistRes.event.type === 'click') {
            if (!document.hidden || !cfg.pcBridgeEnabled) {
              const el = document.elementFromPoint(fistRes.event.x, fistRes.event.y) as HTMLElement | null;
              el?.focus?.();
              el?.click?.();
            }
            sendBridge('air_click');
            const entry: GestureEventEntry = {
              id: `ge-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
              gesture: 'peace',
              action: 'air_click',
              actionLabel: '2-Finger Click',
              source: 'camera',
            };
            setRecentEvents((prev) => [entry, ...prev].slice(0, 14));
          }
        } else if (pinchHandledByDrag) {
          const update = dragMachineRef.current.update(
            classified.gesture === 'pinch',
            cursorPoint.x,
            cursorPoint.y,
            now
          );
          isDragging = update.phase === 'dragging';
          if (isDragging) modeLabel = 'Dragging';

          if (update.event.type === 'drag_start') {
            emitPointerDown(update.event.startX, update.event.startY);
          } else if (update.event.type === 'drag_move') {
            emitPointerMove(update.event.x, update.event.y);
          } else if (update.event.type === 'drag_end') {
            emitPointerDrop(update.event.x, update.event.y);
          } else if (update.event.type === 'click') {
            logAndExecute('pinch', 'camera');
          }
        }
      }

      let holdProgress = 0;
      let coolingDown = false;
      const handledByFistMouse =
        usingFistAirMouse &&
        (classified.gesture === 'index_up' ||
          classified.gesture === 'peace' ||
          classified.gesture === 'closed_fist' ||
          (classified.gesture === 'open_palm' && isDragging));

      if (statusRef.current === 'active' && !isDragging) {
        if (twoHandGesture) {
          const isMotion2H =
            twoHandGesture === 'two_hand_spread' ||
            twoHandGesture === 'two_hand_pinch' ||
            twoHandGesture === 'two_hand_tilt';
          const res = trackerRef.current.update(twoHandGesture, now, cfg.holdMs, cfg.cooldownMs, isMotion2H);
          holdProgress = res.progress;
          coolingDown = res.coolingDown;
          if (res.triggered) {
            logAndExecute(res.triggered, 'camera');
          }
        } else if (pinchZoom) {
          const res = trackerRef.current.update(pinchZoom, now, cfg.holdMs, Math.min(480, cfg.cooldownMs), true);
          holdProgress = res.progress;
          coolingDown = res.coolingDown;
          modeLabel = pinchZoom === 'pinch_out' ? 'Zoom In' : 'Zoom Out';
          if (res.triggered) {
            pinchHistoryRef.current = [];
            logAndExecute(res.triggered, 'camera');
          }
        } else if (swipe) {
          const res = trackerRef.current.update(swipe, now, cfg.holdMs, cfg.cooldownMs, true);
          holdProgress = res.progress;
          coolingDown = res.coolingDown;
          if (res.triggered) {
            centroidHistoryRef.current = [];
            logAndExecute(res.triggered, 'camera');
          }
        } else if (!handledByFistMouse && !(pinchHandledByDrag && classified.gesture === 'pinch')) {
          const res = trackerRef.current.update(classified.gesture, now, cfg.holdMs, cfg.cooldownMs, false);
          holdProgress = res.progress;
          coolingDown = res.coolingDown;
          if (res.triggered) {
            logAndExecute(res.triggered, 'camera');
          }
        }
      }

      const displayGesture = twoHandGesture ?? pinchZoom ?? swipe ?? classified.gesture;
      setSnapshot({
        handDetected: true,
        handsDetected: allDetected.length,
        gesture: displayGesture,
        confidence: classified.confidence,
        holdProgress,
        coolingDown,
        fingers: classified.fingers,
        pinchDistance: classified.pinchDistance,
        twoHandDistance,
        twoHandAngleDeg,
        fps: avgFps,
        landmarks: detected,
        allLandmarks: allDetected,
        cursor: {
          x: cursorPoint.x,
          y: cursorPoint.y,
          visible: cfg.airCursorEnabled && statusRef.current === 'active',
          clicking: classified.gesture === 'pinch' || (usingFistAirMouse && classified.gesture === 'peace'),
          dragging: isDragging,
          modeLabel,
        },
      });
    };

    const tick = (now: number) => {
      if (!streamRef.current) return;
      rafRef.current = requestAnimationFrame(tick);
      processFrame(now);
    };
    rafRef.current = requestAnimationFrame(tick);

    // Web Worker ticker avoids browser 1fps throttling on hidden/background tabs
    if (bgWorkerRef.current) {
      bgWorkerRef.current.worker.terminate();
      URL.revokeObjectURL(bgWorkerRef.current.url);
      bgWorkerRef.current = null;
    }
    try {
      const workerBlob = new Blob(
        ['setInterval(() => postMessage(0), 45);'],
        { type: 'application/javascript' }
      );
      const workerUrl = URL.createObjectURL(workerBlob);
      const worker = new Worker(workerUrl);
      worker.onmessage = () => {
        if (
          document.hidden &&
          (configRef.current.backgroundMode || configRef.current.pcBridgeEnabled) &&
          statusRef.current === 'active'
        ) {
          processFrame(performance.now());
        }
      };
      bgWorkerRef.current = { worker, url: workerUrl };
    } catch {
      // Fallback if Worker creation is restricted
    }
  }, [logAndExecute]);

  const startCamera = useCallback(async () => {
    if (streamRef.current) {
      setStatus('active');
      return;
    }
    setErrorMessage(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('error');
      setErrorMessage('Camera access is not available in this browser. Use the Practice Pad below to test every gesture.');
      return;
    }

    setStatus('loading_model');
    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = mediaStream;
      setStream(mediaStream);

      if (videoRef.current) {
        videoRef.current.srcObject = mediaStream;
        await videoRef.current.play().catch(() => {});
      }

      if (!landmarkerRef.current) {
        const vision = await import('@mediapipe/tasks-vision');
        const fileset = await vision.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
        landmarkerRef.current = await vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: MEDIAPIPE_MODEL_URL },
          runningMode: 'VIDEO',
          numHands: 2,
        });
      }

      trackerRef.current.reset();
      centroidHistoryRef.current = [];
      statusRef.current = 'active';
      setStatus('active');
      startLoop();

      // Make sure the loopback OS bridge is alive so gestures control the
      // entire desktop (cursor, clicks, drags, shortcuts) — not just this tab.
      if (configRef.current.pcBridgeEnabled) {
        void fetch('/api/pc/bridge/start', { method: 'POST' }).catch(() => {});
      }
    } catch (err) {
      if (streamRef.current) {
        for (const t of streamRef.current.getTracks()) t.stop();
        streamRef.current = null;
      }
      setStream(null);
      setStatus('error');
      const msg = err instanceof Error ? err.message : String(err);
      if (/denied|notallowed/i.test(msg)) {
        setErrorMessage('Camera permission was denied. Allow webcam access in your browser, or test gestures with the Practice Pad.');
      } else if (/notfound|device/i.test(msg)) {
        setErrorMessage('No webcam detected. Plug in a camera or use the interactive Practice Pad below.');
      } else {
        setErrorMessage(`Could not initialize hand tracking: ${msg}`);
      }
    }
  }, [startLoop]);

  const togglePause = useCallback(() => {
    setStatus((prev) => {
      if (prev === 'active') return 'paused';
      if (prev === 'paused') {
        trackerRef.current.reset();
        return 'active';
      }
      return prev;
    });
  }, []);

  const simulateGesture = useCallback(
    (gesture: HandGestureId) => {
      const meta = getGestureMeta(gesture);
      const mockFingers: FingerStates = {
        thumb: gesture === 'open_palm' || gesture === 'thumbs_up' || gesture === 'thumbs_down' || gesture === 'pinch',
        index:
          gesture === 'open_palm' ||
          gesture === 'index_up' ||
          gesture === 'peace' ||
          gesture === 'three_fingers' ||
          gesture === 'rock_on' ||
          gesture === 'swipe_left' ||
          gesture === 'swipe_right',
        middle:
          gesture === 'open_palm' ||
          gesture === 'peace' ||
          gesture === 'three_fingers' ||
          gesture === 'swipe_left' ||
          gesture === 'swipe_right',
        ring: gesture === 'open_palm' || gesture === 'three_fingers',
        pinky: gesture === 'open_palm' || gesture === 'rock_on',
      };
      const isTwoHandSim = gesture.startsWith('two_hand_');
      setSnapshot((prev) => ({
        ...prev,
        handDetected: true,
        handsDetected: isTwoHandSim ? 2 : 1,
        gesture,
        confidence: 0.96,
        holdProgress: 1,
        coolingDown: false,
        fingers: mockFingers,
        pinchDistance: gesture === 'pinch' || gesture === 'pinch_in' ? 0.14 : gesture === 'pinch_out' ? 1.15 : 0.92,
        twoHandDistance: gesture === 'two_hand_spread' ? 0.72 : gesture === 'two_hand_pinch' ? 0.22 : isTwoHandSim ? 0.45 : 0,
      }));
      logAndExecute(meta.id, 'simulator');
      window.setTimeout(() => {
        setSnapshot((prev) => (streamRef.current ? prev : { ...EMPTY_SNAPSHOT }));
      }, 1100);
    },
    [logAndExecute]
  );

  const updateMapping = useCallback((gesture: HandGestureId, action: GestureSystemActionId) => {
    setConfig((prev) => ({
      ...prev,
      mappings: { ...prev.mappings, [gesture]: action },
    }));
  }, []);

  const resetConfig = useCallback(() => {
    setConfig(createDefaultGestureConfig());
  }, []);

  // Ensure the hidden video ref always tracks the latest stream
  useEffect(() => {
    if (videoRef.current && stream && videoRef.current.srcObject !== stream) {
      videoRef.current.srcObject = stream;
      void videoRef.current.play().catch(() => {});
    }
  }, [stream]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (bgWorkerRef.current) {
        bgWorkerRef.current.worker.terminate();
        URL.revokeObjectURL(bgWorkerRef.current.url);
        bgWorkerRef.current = null;
      }
      releaseBackgroundFrames();
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) track.stop();
      }
      try {
        landmarkerRef.current?.close?.();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

  return {
    config,
    setConfig,
    updateMapping,
    resetConfig,
    status,
    errorMessage,
    snapshot,
    recentEvents,
    stream,
    videoRef,
    startCamera,
    stopCamera,
    togglePause,
    simulateGesture,
  };
}
