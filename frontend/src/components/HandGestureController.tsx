import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Camera,
  Check,
  ClipboardCopy,
  ClipboardPaste,
  Crosshair,
  ExternalLink,
  Hand,
  Lock,
  Monitor,
  MousePointer2,
  Pin,
  Play,
  RefreshCw,
  Scissors,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sun,
  Unlock,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { authHeaders } from '../lib/api';
import { hub } from '../lib/phone';
import {
  cropFacePatchDataUrl,
  createLocalFaceTracker,
  extractFaceDescriptor,
  fetchBiometricStatus,
  verifyFaceSample,
  type BiometricAuthStatus,
  type LocalFaceTracker,
} from '../lib/faceAuth';
import {
  DEFAULT_MAPPINGS,
  DoubleClapTracker,
  FistDragMachine,
  FINGER_TIPS,
  GESTURE_LABELS,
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
  detectPinchState,
  isThumbIndexZoomPosture,
  mapIndexTipToCursor,
  resolveTwoHandRoles,
  type GestureConfig,
  type HandPt,
  type PalmSample,
  type SystemGestureStatus,
  type TrackedHand,
} from '../lib/handGestures';
import { createLocalMediaPipeTracker, type MediaPipeTrackerInstance } from '../lib/mediapipeTracker';
import { GestureDemoPreview, GestureSymbolIcon } from './GestureDemoPreview';

type GestureTab = 'control' | 'mappings';

interface ActionToast {
  id: number;
  label: string;
  ok: boolean;
  ts: string;
}

export function HandGestureController({
  accent = '#ff2a2a',
  initialAirMouse = true,
  initialCompact = false,
  isBackgroundWindow = false,
  onClose,
  onAskCamera,
  onStopSpeech,
  onWindowScanResult,
  onCursorPreview,
  onToggleNodes,
  onDetectedGesture,
}: {
  accent?: string;
  initialAirMouse?: boolean;
  initialCompact?: boolean;
  isBackgroundWindow?: boolean;
  onClose: () => void;
  onAskCamera?: () => void;
  onStopSpeech?: () => void;
  onWindowScanResult?: (scan: unknown) => void;
  onCursorPreview?: (cursor: { x: number; y: number; dragging: boolean } | null) => void;
  onToggleNodes?: () => void;
  onDetectedGesture?: (gestureId: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [tab, setTab] = useState<GestureTab>('control');
  const [demoGesture, setDemoGesture] = useState<string>('Closed_Fist');
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [camRetry, setCamRetry] = useState(0);
  const [camError, setCamError] = useState('');
  const [trackState, setTrackState] = useState<'loading' | 'on' | 'failed'>('loading');
  const [trackDelegate, setTrackDelegate] = useState<'CPU' | 'GPU' | ''>('');
  const [trackErr, setTrackErr] = useState('');
  const [fps, setFps] = useState(0);
  const [handCount, setHandCount] = useState(0);
  const [paused, setPaused] = useState(false);
  const [compact, setCompact] = useState(initialCompact);
  const [cursorActive, setCursorActive] = useState(initialAirMouse);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  const [status, setStatus] = useState<SystemGestureStatus | null>(null);
  const [config, setConfig] = useState<GestureConfig>({
    enabled: true,
    osControlEnabled: true,
    airMouseEnabled: initialAirMouse,
    twoHandEnabled: true,
    singleHandPinchZoom: true,
    fistDragEnabled: true,
    zoomTarget: 'wheel',
    cursorAnchor: 'palm',
    sensitivity: 1.15,
    holdMs: 700,
    cooldownMs: 1000,
    pinchMode: 'zoom',
    mappings: { ...DEFAULT_MAPPINGS },
  });
  const [liveBadge, setLiveBadge] = useState<{
    gesture: string;
    score: number;
    action: string;
    pinched: boolean;
    dragging: boolean;
    twoHandSpan?: number;
  } | null>(null);
  const [toasts, setToasts] = useState<ActionToast[]>([]);
  const [bioStatus, setBioStatus] = useState<BiometricAuthStatus | null>(null);
  const bioBlockedRef = useRef(false);
  bioBlockedRef.current = Boolean(
    bioStatus &&
      bioStatus.authMode !== 'off' &&
      bioStatus.gateGestures &&
      !bioStatus.authorized,
  );
  const bioReasonRef = useRef('Verify Face or Voice');
  bioReasonRef.current = bioStatus?.reason || 'Verify Face or Voice';

  // Target Point (for particular point zoom & actions) + Live Point Zoom Loupe
  const activeCursorRef = useRef<{ x: number; y: number }>({ x: 0.5, y: 0.5 });
  const [cursorCoords, setCursorCoords] = useState<{ x: number; y: number }>({ x: 0.5, y: 0.5 });
  const [pinnedPoint, setPinnedPoint] = useState<{ x: number; y: number } | null>(null);
  const pinnedPointRef = useRef<{ x: number; y: number } | null>(null);
  pinnedPointRef.current = pinnedPoint;
  const [loupeEnabled, setLoupeEnabled] = useState(false);
  const loupeEnabledRef = useRef(false);
  loupeEnabledRef.current = loupeEnabled;
  const [loupeZoom, setLoupeZoom] = useState(2.2);
  const loupeZoomRef = useRef(2.2);
  loupeZoomRef.current = loupeZoom;
  const [loupeData, setLoupeData] = useState<{
    x: number;
    y: number;
    px: number;
    py: number;
    zoomLevel: number;
    imageDataUrl?: string;
    targetWindow?: { title?: string; app?: string } | null;
  } | null>(null);
  const loupeBusyRef = useRef(false);

  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const cursorActiveRef = useRef(cursorActive);
  cursorActiveRef.current = cursorActive;
  const configRef = useRef(config);
  configRef.current = config;

  // Non-queuing Air Cursor network dispatcher (never piles up HTTP requests)
  const cursorBusyRef = useRef(false);
  const pendingCursorRef = useRef<{ x: number; y: number } | null>(null);

  const callbacksRef = useRef({ onAskCamera, onStopSpeech, onWindowScanResult, onCursorPreview, onToggleNodes, onDetectedGesture });
  callbacksRef.current = { onAskCamera, onStopSpeech, onWindowScanResult, onCursorPreview, onToggleNodes, onDetectedGesture };

  useEffect(() => {
    callbacksRef.current.onDetectedGesture?.(liveBadge?.gesture ?? '');
  }, [liveBadge?.gesture]);

  const pushToast = useCallback((label: string, ok: boolean) => {
    const item: ActionToast = {
      id: Date.now() + Math.random(),
      label,
      ok,
      ts: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    };
    setToasts((prev) => [item, ...prev].slice(0, 6));
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      const r = await fetch(`${hub()}/v1/ops/hand-gesture/status`, { headers: authHeaders() });
      if (!r.ok) return;
      const d = (await r.json()) as SystemGestureStatus;
      setStatus(d);
      if (d.config) {
        setConfig((prev) => ({
          ...prev,
          ...d.config,
          mappings: { ...DEFAULT_MAPPINGS, ...(d.config.mappings || {}) },
        }));
      }
    } catch {
      /* backend offline */
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
    const id = setInterval(() => void refreshStatus(), 6000);
    return () => clearInterval(id);
  }, [refreshStatus]);

  // Poll Biometric Auth status and continuously verify face on active webcam when Face ID is enrolled
  useEffect(() => {
    let alive = true;
    const pollBio = async () => {
      const st = await fetchBiometricStatus();
      if (alive && st) setBioStatus(st);
    };
    void pollBio();
    const t = window.setInterval(() => {
      void pollBio();
    }, 3500);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, []);

  const bioFaceEnrolled = Boolean(bioStatus?.faceEnrolled);
  const bioAuthMode = bioStatus?.authMode ?? 'off';

  useEffect(() => {
    if (!bioFaceEnrolled || bioAuthMode === 'off' || trackState !== 'on') return;
    let cancelled = false;
    let faceTracker: LocalFaceTracker | null = null;
    let checking = false;

    void createLocalFaceTracker()
      .then((ft) => {
        if (cancelled) {
          ft.close();
          return;
        }
        faceTracker = ft;
      })
      .catch(() => undefined);

    const iv = window.setInterval(async () => {
      const v = videoRef.current;
      if (cancelled || checking || !faceTracker || !v || v.readyState < 2 || !v.videoWidth) return;
      checking = true;
      try {
        const pts = faceTracker.detect(v, performance.now());
        if (pts && pts.length >= 468) {
          const desc = extractFaceDescriptor(pts);
          if (desc) {
            const patch = cropFacePatchDataUrl(v, pts);
            const res = await verifyFaceSample(desc, patch, true);
            if (!cancelled) {
              setBioStatus((prev) =>
                prev
                  ? {
                      ...prev,
                      authorized: res.authorized ?? prev.authorized,
                      faceVerified: res.owner,
                      lastFaceScore: res.score ?? prev.lastFaceScore,
                      reason: res.reason ?? prev.reason,
                    }
                  : prev,
              );
            }
          }
        }
      } catch {
        /* ignore transient frame error */
      } finally {
        checking = false;
      }
    }, 950);

    return () => {
      cancelled = true;
      window.clearInterval(iv);
      faceTracker?.close();
    };
  }, [bioFaceEnrolled, bioAuthMode, trackState]);

  const updateConfig = useCallback(async (patch: Partial<GestureConfig>) => {
    setConfig((prev) => ({
      ...prev,
      ...patch,
      mappings: patch.mappings ? { ...prev.mappings, ...patch.mappings } : prev.mappings,
    }));
    try {
      const r = await fetch(`${hub()}/v1/ops/hand-gesture/config`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(patch),
      });
      if (r.ok) {
        const d = (await r.json()) as { config?: GestureConfig };
        if (d.config) setConfig(d.config);
      }
    } catch {
      /* keep optimistic local config */
    }
  }, []);

  const sendCursorMove = useCallback((coords: { x: number; y: number }) => {
    if (bioBlockedRef.current) return;
    if (!pinnedPointRef.current) {
      activeCursorRef.current = coords;
      setCursorCoords((prev) =>
        Math.abs(prev.x - coords.x) > 0.015 || Math.abs(prev.y - coords.y) > 0.015 ? coords : prev,
      );
    }
    if (cursorBusyRef.current) {
      pendingCursorRef.current = coords;
      return;
    }
    const flush = async (pt: { x: number; y: number }) => {
      cursorBusyRef.current = true;
      try {
        await fetch(`${hub()}/v1/ops/hand-gesture/execute`, {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ action: 'cursor_move', params: pt }),
        });
      } catch {
        /* ignore transient cursor network failure */
      } finally {
        cursorBusyRef.current = false;
        const next = pendingCursorRef.current;
        if (next) {
          pendingCursorRef.current = null;
          void flush(next);
        }
      }
    };
    void flush(coords);
  }, []);

  const refreshPointLoupe = useCallback(
    async (nx: number, ny: number, zLevel: number) => {
      if (loupeBusyRef.current || bioBlockedRef.current) return;
      loupeBusyRef.current = true;
      try {
        const r = await fetch(`${hub()}/v1/ops/hand-gesture/loupe`, {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ x: nx, y: ny, zoomLevel: zLevel }),
        });
        const d = await r.json().catch(() => ({}));
        if (r.ok && d.ok) {
          setLoupeData({
            x: d.x ?? nx,
            y: d.y ?? ny,
            px: d.px ?? 0,
            py: d.py ?? 0,
            zoomLevel: d.zoomLevel ?? zLevel,
            imageDataUrl: d.imageDataUrl,
            targetWindow: d.targetWindow ?? null,
          });
        }
      } catch {
        /* ignore transient loupe error */
      } finally {
        loupeBusyRef.current = false;
      }
    },
    [],
  );

  const executeSystemAction = useCallback(
    async (action: string, params: Record<string, unknown> = {}, silent = false) => {
      if (!action || action === 'none') return;
      if (bioBlockedRef.current) {
        if (!silent) pushToast(`Locked: ${bioReasonRef.current}`, false);
        return;
      }
      if (action === 'pause_gestures') {
        setPaused((p) => {
          const next = !p;
          pushToast(next ? 'Gestures paused (safety lock)' : 'Gestures armed', true);
          return next;
        });
        return;
      }
      if (action === 'dhiyami_ask') {
        callbacksRef.current.onAskCamera?.();
        if (!silent) pushToast('Asked Dhiyami from camera', true);
        return;
      }
      if (action === 'dhiyami_stop') {
        callbacksRef.current.onStopSpeech?.();
        if (!silent) pushToast('Stopped Dhiyami speech', true);
        return;
      }
      if (action === 'toggle_nodes') {
        callbacksRef.current.onToggleNodes?.();
        try {
          const ch = new BroadcastChannel('dhiyami-gesture-sync');
          ch.postMessage({ type: 'toggle_nodes', ts: Date.now() });
          ch.close();
        } catch {
          /* ignore */
        }
        if (!silent) pushToast('👏 Double Clap → Toggled Process & Activity Nodes', true);
        return;
      }

      const targetPt = pinnedPointRef.current || activeCursorRef.current;
      const includeCoords = params.x !== undefined && params.y !== undefined ? true : Boolean(pinnedPointRef.current || cursorActiveRef.current);
      const pointAwareParams: Record<string, unknown> = includeCoords
        ? {
            ...params,
            x: params.x !== undefined ? params.x : targetPt.x,
            y: params.y !== undefined ? params.y : targetPt.y,
            zoomTarget: configRef.current.zoomTarget || 'wheel',
          }
        : { ...params, zoomTarget: configRef.current.zoomTarget || 'wheel' };

      if (action === 'point_zoom_loupe') {
        setLoupeEnabled(true);
        void refreshPointLoupe(Number(pointAwareParams.x), Number(pointAwareParams.y), loupeZoomRef.current);
        if (!silent) {
          pushToast(`Point Zoom Lens (${Math.round(Number(pointAwareParams.x) * 100)}%, ${Math.round(Number(pointAwareParams.y) * 100)}%)`, true);
        }
        return;
      }

      if (action === 'zoom_in' || action === 'zoom_out' || action === 'zoom_reset' || action === 'pinch_in' || action === 'pinch_out') {
        const px = Number(pointAwareParams.x ?? 0.5);
        const py = Number(pointAwareParams.y ?? 0.5);
        const zoomEvt = new CustomEvent('dhiyami-gesture-zoom', {
          cancelable: true,
          detail: { action, originX: px, originY: py },
        });
        const unhandled = window.dispatchEvent(zoomEvt);
        try {
          const ch = new BroadcastChannel('dhiyami-gesture-sync');
          ch.postMessage({ type: 'point_zoom', action, originX: px, originY: py, ts: Date.now() });
          ch.close();
        } catch {
          /* ignore */
        }
        let nextZ = loupeZoomRef.current;
        if (action === 'zoom_in' || action === 'pinch_out') nextZ = Math.min(4.5, Number((nextZ + 0.35).toFixed(2)));
        else if (action === 'zoom_out' || action === 'pinch_in') nextZ = Math.max(1.4, Number((nextZ - 0.35).toFixed(2)));
        else nextZ = 2.0;
        setLoupeZoom(nextZ);
        if (loupeEnabledRef.current) {
          void refreshPointLoupe(px, py, nextZ);
        }
        // If an internal canvas/3D scene/image in this tab handled zoom directly, avoid OS-level page zoom!
        if (!unhandled && (configRef.current.zoomTarget || 'wheel') !== 'page') {
          if (!silent) {
            pushToast(`Zoomed element inside tab (${action.replace(/_/g, ' ')})`, true);
          }
          return;
        }
      }
      try {
        const r = await fetch(`${hub()}/v1/ops/hand-gesture/execute`, {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ action, params: pointAwareParams }),
        });
        const d = (await r.json().catch(() => ({}))) as {
          ok?: boolean;
          blocked?: boolean;
          detail?: string;
          volumePct?: number | null;
          muted?: boolean | null;
          brightnessPct?: number | null;
          clipboardPreview?: string;
          scan?: unknown;
        };
        if (r.status === 403 || d.blocked) {
          void fetchBiometricStatus().then((st) => st && setBioStatus(st));
        }
        if (d.scan && callbacksRef.current.onWindowScanResult) {
          callbacksRef.current.onWindowScanResult(d.scan);
        }
        if (
          d.volumePct !== undefined ||
          d.muted !== undefined ||
          d.brightnessPct !== undefined ||
          d.clipboardPreview !== undefined
        ) {
          setStatus((prev) =>
            prev
              ? {
                  ...prev,
                  volumePct: d.volumePct !== undefined ? d.volumePct : prev.volumePct,
                  muted: d.muted !== undefined ? d.muted : prev.muted,
                  brightnessPct: d.brightnessPct !== undefined ? d.brightnessPct : prev.brightnessPct,
                  clipboardPreview: d.clipboardPreview !== undefined ? d.clipboardPreview : prev.clipboardPreview,
                }
              : prev,
          );
        }
        if (!silent) {
          pushToast(d.detail || action.replace(/_/g, ' '), !!d.ok);
        }
      } catch (err) {
        if (!silent) {
          pushToast(`Failed: ${err instanceof Error ? err.message : action}`, false);
        }
      }
    },
    [pushToast],
  );

  // Open webcam with automatic constraint fallback
  useEffect(() => {
    let mine: MediaStream | null = null;
    let dead = false;
    setCamError('');
    setStream(null);

    const openCam = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Browser camera API unavailable (use localhost or HTTPS)');
      }
      if (isBackgroundWindow) {
        await new Promise((r) => setTimeout(r, 220));
      }
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          return await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 30 } },
            audio: false,
          });
        } catch (err) {
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 420));
            continue;
          }
          return await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
      }
      return await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    };

    openCam()
      .then((s) => {
        if (dead) s.getTracks().forEach((t) => t.stop());
        else setStream((mine = s));
      })
      .catch((e: Error) => {
        if (!dead) setCamError(`${e.name || 'CameraError'}: ${e.message}`);
      });

    return () => {
      dead = true;
      mine?.getTracks().forEach((t) => t.stop());
    };
  }, [camRetry, isBackgroundWindow]);

  const attachVideo = useCallback(
    (v: HTMLVideoElement | null) => {
      videoRef.current = v;
      if (v && stream && v.srcObject !== stream) {
        v.srcObject = stream;
        void v.play().catch(() => undefined);
      }
    },
    [stream],
  );

  // Unified MediaPipe Loop: 1-Hand & 2-Hand Gestures, Air Cursor, Pinch-Zoom, & Drag-and-Drop
  useEffect(() => {
    if (!stream) return;
    let cancelled = false;
    let tracker: MediaPipeTrackerInstance | null = null;
    let raf = 0;

    const tipFilter = new OneEuroFilter2D(1.15, 0.12, 1.0);
    const pinchMachine = new PinchSelectionMachine(0.29, 0.44, 340, 460);
    const fistDrag = new FistDragMachine(180, 80);
    const splitFistDrag = new FistDragMachine(180, 80);
    const twoHandZoom = new TwoHandZoomTracker(0.11, 380);
    const oneHandZoom = new SingleHandPinchZoomTracker(0.28, 420);
    const doubleClap = new DoubleClapTracker(0.15, 0.24, 1500, 2000);
    const ptFiltersA: OneEuroFilter2D[] = Array.from({ length: 21 }, () => new OneEuroFilter2D(1.5, 0.09, 1.0));
    const ptFiltersB: OneEuroFilter2D[] = Array.from({ length: 21 }, () => new OneEuroFilter2D(1.5, 0.09, 1.0));

    let hands: TrackedHand[] = [];
    let seenAt = 0;
    const hist: string[] = [];
    const twoHist: string[] = [];
    const palmTrail: PalmSample[] = [];
    let hold: { g: string; t: number } | null = null;
    let twoHold: { g: string; t: number } | null = null;
    const actHist: string[] = [];
    let actHold: { g: string; t: number } | null = null;
    const actPalmTrail: PalmSample[] = [];
    let splitThreeStartMs: number | null = null;
    let splitThreeDragging = false;
    let splitMidPinchStartMs: number | null = null;
    let splitWasMidPinch = false;
    let splitRolesNow: { mouseIdx: number; actIdx: number } | null = null;
    let flash: { text: string; until: number } | null = null;
    let cooldownUntil = 0;
    let midPinchStartMs: number | null = null;
    let wasMidPinch = false;
    let singleZoomHoldSince: number | null = null;
    let splitZoomHoldSince: number | null = null;
    let pinchLastAdjust = 0;
    let twoHandSpanNow = 0;
    let lastInferAt = 0;
    let threeStartMs: number | null = null;
    let threeDragging = false;
    let frameCounter = 0;
    let fpsTimer = performance.now();
    let consecutiveErrors = 0;

    setTrackState('loading');
    setTrackErr('');

    createLocalMediaPipeTracker('CPU')
      .then((inst) => {
        if (cancelled) {
          inst.close();
          return;
        }
        tracker = inst;
        setTrackDelegate(inst.delegate);
        setTrackState('on');
      })
      .catch((err) => {
        if (!cancelled) {
          setTrackState('failed');
          setTrackErr(err instanceof Error ? err.message : String(err));
        }
      });

    const smoothHand = (h: TrackedHand, filters: OneEuroFilter2D[], now: number): TrackedHand => {
      const sPts: HandPt[] = h.pts.map((p, idx) => filters[idx].filter(p, now));
      const strong = classifyStrongGesture(sPts, h.gesture, h.score);
      return { ...h, pts: sPts, gesture: strong.gesture, score: strong.score };
    };

    const processFrame = (now: number) => {
      const v = videoRef.current;
      if (tracker && v && v.readyState >= 2 && v.videoWidth && now - lastInferAt >= 26) {
        try {
          const detected = tracker.recognize(v, now);
          if (detected === null) return; // video frame unchanged; skip redundant work
          lastInferAt = now;
          consecutiveErrors = 0;
          const near = detected.filter(
            (h) => Math.max(...h.pts.map((p) => p[1])) - Math.min(...h.pts.map((p) => p[1])) > 0.11,
          );

          frameCounter += 1;
          if (now - fpsTimer >= 1000) {
            setFps(frameCounter);
            frameCounter = 0;
            fpsTimer = now;
          }

          if (near.length > 0) {
            seenAt = now;
            setHandCount(near.length);

            // Order detected hands consistently left-to-right in screen coordinates
            const sorted = [...near].sort((a, b) => a.pts[9][0] - b.pts[9][0]);
            const handA = smoothHand(sorted[0], ptFiltersA, now);
            const handB = sorted[1] ? smoothHand(sorted[1], ptFiltersB, now) : null;
            hands = handB ? [handA, handB] : [handA];

            const cfg = configRef.current;

            // --- TWO-HAND MODE: Split Mouse+Activity, Pinch-Zoom, Double Clap, or Dual Combos ---
            if (handB && cfg.twoHandEnabled) {
              const pinchA = detectPinchState(handA.pts, 0.34, 8);
              const pinchB = detectPinchState(handB.pts, 0.34, 8);
              const roles = resolveTwoHandRoles(handA, handB);
              const targetLock = pinnedPointRef.current;

              if (roles.mode === 'split') {
                // Cooperative Dual-Hand Control: Mouse Hand aims cursor at any tab/window point; Activity Hand executes!
                const mouseIdx = roles.mouseSide === 'A' ? 0 : 1;
                const actIdx = mouseIdx === 0 ? 1 : 0;
                splitRolesNow = { mouseIdx, actIdx };
                twoHold = null;
                twoHist.length = 0;

                const mHand = roles.mouseHand;
                const aHand = roles.activityHand;
                const actPinch = detectPinchState(aHand.pts, 0.30, 8);
                const actMidPinch = detectPinchState(aHand.pts, 0.24, 12);
                const actFingers = computeFingerStates(aHand.pts);
                const splitFistActive = cfg.fistDragEnabled !== false && cursorActiveRef.current;
                const sfState =
                  !pausedRef.current && cfg.osControlEnabled && splitFistActive && !splitThreeDragging
                    ? splitFistDrag.step(aHand.gesture, actFingers, now)
                    : { grabbing: false, dragging: false, event: { type: 'none' as const } };

                const aim = computeStableAimPoint(mHand.pts, cfg.cursorAnchor, 1);
                const smoothAim = tipFilter.filter(aim, now);
                const liveCursor = mapIndexTipToCursor(smoothAim, cfg.sensitivity);
                const targetPt = targetLock || liveCursor;

                if (!pausedRef.current && cursorActiveRef.current && cfg.osControlEnabled && !targetLock) {
                  callbacksRef.current.onCursorPreview?.({
                    x: liveCursor.x,
                    y: liveCursor.y,
                    dragging: splitThreeDragging || sfState.dragging || (cfg.pinchMode === 'click' && actPinch.pinched),
                  });
                  sendCursorMove(liveCursor);
                }

                // Track Activity Hand palm trail for vertical/horizontal swipes
                actPalmTrail.push({ x: 1 - aHand.pts[9][0], y: aHand.pts[9][1], t: now });
                while (actPalmTrail.length > 14 || (actPalmTrail.length > 1 && now - actPalmTrail[0].t > 700)) {
                  actPalmTrail.shift();
                }

                if (!pausedRef.current && cfg.osControlEnabled) {
                  // 0. Activity Hand Fist Grab -> Move Mouse Hand -> Open Activity Hand to Drop
                  if (sfState.event.type === 'drag_start') {
                    void executeSystemAction('cursor_drag_start', targetPt);
                    flash = { text: '✊ Fist Drag Grab · Open hand to drop', until: now + 1100 };
                  } else if (sfState.event.type === 'drag_end') {
                    void executeSystemAction('cursor_drag_end', targetPt);
                    cooldownUntil = now + 750;
                    actHold = null;
                    actHist.length = 0;
                    actPalmTrail.length = 0;
                    flash = { text: '🖐️ Dropped at target', until: now + 950 };
                  }

                  // A. Activity Hand Thumb + Index Caliper -> Point-Targeted Zoom In / Zoom Out (debounced)
                  if ((cfg.pinchMode === 'zoom' || cfg.singleHandPinchZoom) && !splitThreeDragging && !sfState.dragging && isThumbIndexZoomPosture(aHand.pts)) {
                    if (splitZoomHoldSince === null) splitZoomHoldSince = now;
                    const zAct = now - splitZoomHoldSince >= 130 ? oneHandZoom.update(actPinch.ratio, now) : null;
                    if (zAct) {
                      void executeSystemAction(zAct, targetPt);
                      flash = {
                        text: zAct === 'zoom_in' ? `🔍 Point Zoom+ (${Math.round(targetPt.x * 100)}%,${Math.round(targetPt.y * 100)}%)` : `🔍 Point Zoom-`,
                        until: now + 850,
                      };
                    }
                  } else {
                    splitZoomHoldSince = null;
                    oneHandZoom.reset();
                  }

                  // B. Activity Hand Pinch Click / Double Click / Drag when Pinch Mode = click
                  if (cfg.pinchMode === 'click') {
                    const pState = pinchMachine.step(actPinch.ratio, now);
                    if (pState.event.type === 'click') {
                      void executeSystemAction('cursor_click', targetPt);
                      flash = { text: '🎯 2-Hand Click', until: now + 800 };
                    } else if (pState.event.type === 'double_click') {
                      void executeSystemAction('cursor_double_click', targetPt);
                      flash = { text: '🎯 2-Hand Dbl Click', until: now + 900 };
                    } else if (pState.event.type === 'drag_start') {
                      void executeSystemAction('cursor_drag_start', targetPt);
                      flash = { text: '🎯 2-Hand Drag Grab', until: now + 1000 };
                    } else if (pState.event.type === 'drag_end') {
                      void executeSystemAction('cursor_drag_end', targetPt);
                      flash = { text: '🎯 2-Hand Drop', until: now + 900 };
                    }
                  }

                  // C. Activity Hand 3-Finger Drag & Drop / Right Click at Mouse Hand point
                  if (aHand.gesture === 'Three_Fingers') {
                    if (splitThreeStartMs === null) {
                      splitThreeStartMs = now;
                    } else if (!splitThreeDragging && now - splitThreeStartMs >= 360) {
                      splitThreeDragging = true;
                      void executeSystemAction('cursor_drag_start', targetPt);
                      flash = { text: '🤟 2-Hand Drag Grab', until: now + 950 };
                    }
                  } else if (splitThreeStartMs !== null) {
                    if (splitThreeDragging) {
                      splitThreeDragging = false;
                      void executeSystemAction('cursor_drag_end', targetPt);
                      flash = { text: '🤟 Dropped', until: now + 900 };
                    } else if (now - splitThreeStartMs >= 150 && now > cooldownUntil) {
                      cooldownUntil = now + Math.max(700, cfg.cooldownMs);
                      void executeSystemAction(cfg.mappings.Three_Fingers || 'cursor_right_click', targetPt);
                      flash = { text: '🤟 Right Click', until: now + 850 };
                    }
                    splitThreeStartMs = null;
                  }

                  // D. Activity Hand Middle Pinch (Copy) at Target Point (require >= 180ms hold)
                  if (actMidPinch.pinched) {
                    if (splitMidPinchStartMs === null) splitMidPinchStartMs = now;
                    if (!splitWasMidPinch && now - splitMidPinchStartMs >= 180 && now > cooldownUntil) {
                      splitWasMidPinch = true;
                      cooldownUntil = now + Math.max(850, cfg.cooldownMs);
                      void executeSystemAction(cfg.mappings.Middle_Pinch || 'edit_copy', targetPt);
                      flash = { text: '🫰 Copy at Point', until: now + 900 };
                    }
                  } else {
                    splitMidPinchStartMs = null;
                    splitWasMidPinch = false;
                  }

                  // E. Activity Hand Directional Swipes (Four Fingers flick only to avoid accidental cursor triggers)
                  if (!splitThreeDragging && !sfState.dragging && now > cooldownUntil && aHand.gesture === 'Four_Fingers') {
                    const swipe = detectDirectionalSwipe(actPalmTrail, 0.36, 400);
                    if (swipe) {
                      const swAct = cfg.mappings[swipe];
                      if (swAct && swAct !== 'none') {
                        cooldownUntil = now + cfg.cooldownMs;
                        actPalmTrail.length = 0;
                        actHold = null;
                        void executeSystemAction(swAct, targetPt);
                        flash = { text: `${GESTURE_LABELS[swipe]?.icon ?? ''} ${swAct.replace(/_/g, ' ')}`, until: now + 1000 };
                      }
                    }
                  }
                }

                actHist.push(aHand.score >= 0.68 ? aHand.gesture : 'None');
                if (actHist.length > 8) actHist.shift();

                setLiveBadge({
                  gesture: sfState.dragging ? 'Closed_Fist' : aHand.gesture !== 'None' ? aHand.gesture : 'TwoHand_Mouse',
                  score: Math.min(mHand.score, aHand.score),
                  action: sfState.dragging
                    ? `✊ Fist Dragging (${Math.round(targetPt.x * 100)}%,${Math.round(targetPt.y * 100)}%)`
                    : `Aim ${Math.round(targetPt.x * 100)}%,${Math.round(targetPt.y * 100)}% + ${cfg.mappings[aHand.gesture] || aHand.gesture}`,
                  pinched: actPinch.pinched || actMidPinch.pinched,
                  dragging: splitThreeDragging || sfState.dragging,
                  twoHandSpan: twoHandSpanNow,
                });
              } else {
                splitRolesNow = null;
                actHist.length = 0;
                actHold = null;
                actPalmTrail.length = 0;
                splitThreeStartMs = null;
                if (splitThreeDragging || splitFistDrag.isDragging()) {
                  splitThreeDragging = false;
                  splitFistDrag.reset();
                  void executeSystemAction('cursor_drag_end');
                }
                const combo = roles.mode === 'combo' ? roles.combo : null;
                const zoomRes = twoHandZoom.update(handA.pts, handB.pts, now);
                twoHandSpanNow = zoomRes.span;
                const targetPt = targetLock || activeCursorRef.current;

                if (doubleClap.step(zoomRes.span, now)) {
                  const clapAct = cfg.mappings.TwoHand_DoubleClap || 'toggle_nodes';
                  void executeSystemAction(clapAct, targetPt);
                  flash = { text: '👏 Double Clap → Process Nodes', until: now + 1150 };
                  cooldownUntil = now + 900;
                } else if (zoomRes.event && !pausedRef.current && cfg.osControlEnabled && now > cooldownUntil) {
                  const mapped = cfg.mappings[zoomRes.event] || (zoomRes.event === 'TwoHand_Zoom_In' ? 'zoom_in' : 'zoom_out');
                  void executeSystemAction(mapped, targetPt);
                  flash = {
                    text: zoomRes.event === 'TwoHand_Zoom_In' ? '👐 Pinch Out → Point Zoom+' : '🙏 Pinch In → Point Zoom-',
                    until: now + 900,
                  };
                }

                twoHist.push(combo || 'None');
                if (twoHist.length > 8) twoHist.shift();
                setLiveBadge({
                  gesture: combo || (zoomRes.event ?? 'TwoHand_Zoom'),
                  score: Math.min(handA.score, handB.score),
                  action: combo ? cfg.mappings[combo] || combo : `Span ${Math.round(zoomRes.span * 100)}%`,
                  pinched: pinchA.pinched || pinchB.pinched,
                  dragging: false,
                  twoHandSpan: zoomRes.span,
                });
              }
            } else {
              // --- SINGLE-HAND MODE ---
              splitRolesNow = null;
              actHist.length = 0;
              actHold = null;
              actPalmTrail.length = 0;
              splitThreeStartMs = null;
              if (splitThreeDragging || splitFistDrag.isDragging()) {
                splitThreeDragging = false;
                splitFistDrag.reset();
                void executeSystemAction('cursor_drag_end');
              }
              twoHandZoom.reset();
              doubleClap.reset();
              twoHist.length = 0;
              twoHold = null;
              twoHandSpanNow = 0;
              ptFiltersB.forEach((f) => f.reset());

              const pinch = detectPinchState(handA.pts, 0.30, 8);
              const midPinch = detectPinchState(handA.pts, 0.24, 12);
              const sFingers = computeFingerStates(handA.pts);
              const fistDragActive = cfg.fistDragEnabled !== false && cursorActiveRef.current;

              const palmMirroredX = 1 - handA.pts[9][0];
              const palmY = handA.pts[9][1];
              palmTrail.push({ x: palmMirroredX, y: palmY, t: now });
              while (palmTrail.length > 14 || (palmTrail.length > 1 && now - palmTrail[0].t > 700)) {
                palmTrail.shift();
              }

              const fState =
                !pausedRef.current && cfg.osControlEnabled && fistDragActive && !threeDragging
                  ? fistDrag.step(handA.gesture, sFingers, now)
                  : { grabbing: false, dragging: false, event: { type: 'none' as const } };

              // Cursor shifts smoothly where your hand lies, including during Fist Grab & Drag!
              const editingHold =
                handA.gesture === 'Four_Fingers' ||
                handA.gesture === 'ILoveYou' ||
                (handA.gesture === 'Closed_Fist' && !fistDragActive) ||
                handA.gesture === 'Thumb_Up' ||
                handA.gesture === 'Thumb_Down' ||
                handA.gesture === 'Pinky_Up' ||
                handA.gesture === 'Call_Me' ||
                handA.gesture === 'Rock_On' ||
                handA.gesture === 'OK_Sign' ||
                handA.gesture === 'Ring_Pinch' ||
                handA.gesture === 'Pinky_Pinch';

              // Lock anchor to palm (landmark 9) during fist grab/drag so curling fingers never nudges pointer off target!
              const anchorThisFrame =
                fistDragActive && (handA.gesture === 'Closed_Fist' || fState.grabbing || fState.dragging)
                  ? 'palm'
                  : cfg.cursorAnchor;
              const aim = computeStableAimPoint(handA.pts, anchorThisFrame, pinch.ratio);
              const smoothAim = tipFilter.filter(aim, now);
              const cursor = mapIndexTipToCursor(smoothAim, cfg.sensitivity);

              const pinchIsClickMode = cfg.pinchMode === 'click' && !fState.grabbing && !fState.dragging;
              const pState =
                !pausedRef.current && cfg.osControlEnabled && pinchIsClickMode
                  ? pinchMachine.step(pinch.ratio, now)
                  : { active: pinch.pinched, dragging: false, event: { type: 'none' as const } };

              const shouldSteerCursor =
                !pausedRef.current &&
                cursorActiveRef.current &&
                cfg.osControlEnabled &&
                (!editingHold || threeDragging || pState.dragging || fState.dragging || fState.grabbing);

              if (shouldSteerCursor) {
                callbacksRef.current.onCursorPreview?.({
                  x: cursor.x,
                  y: cursor.y,
                  dragging: pState.dragging || threeDragging || fState.dragging,
                });
                sendCursorMove(cursor);
              } else if (!cursorActiveRef.current) {
                callbacksRef.current.onCursorPreview?.(null);
              }

              if (!pausedRef.current && cfg.osControlEnabled) {
                // 0. Fist Grab & Drag -> Open Hand to Drop right there!
                if (fState.event.type === 'drag_start') {
                  void executeSystemAction('cursor_drag_start', cursor);
                  flash = { text: '✊ Fist Grab! Move fist to drag · Open hand to drop', until: now + 1150 };
                } else if (fState.event.type === 'drag_end') {
                  void executeSystemAction('cursor_drag_end', cursor);
                  cooldownUntil = now + 750;
                  palmTrail.length = 0;
                  hold = null;
                  hist.length = 0;
                  flash = { text: '🖐️ Dropped!', until: now + 950 };
                }

                // 3-Finger Drag & Drop / Right Click:
                // Hold 3 fingers >= 360ms -> Drag & Drop while hand moves -> Drop on release. Quick tap (>=150ms) -> Right Click.
                if (!fState.dragging && !fState.grabbing && handA.gesture === 'Three_Fingers') {
                  if (threeStartMs === null) {
                    threeStartMs = now;
                  } else if (!threeDragging && now - threeStartMs >= 360) {
                    threeDragging = true;
                    void executeSystemAction('cursor_drag_start', cursor);
                    flash = { text: '🤟 3-Finger Drag Grab', until: now + 1000 };
                  }
                } else if (threeStartMs !== null) {
                  if (threeDragging) {
                    threeDragging = false;
                    void executeSystemAction('cursor_drag_end', cursor);
                    flash = { text: '🤟 Dropped', until: now + 900 };
                  } else if (now - threeStartMs >= 150 && now > cooldownUntil) {
                    cooldownUntil = now + Math.max(700, cfg.cooldownMs);
                    void executeSystemAction(cfg.mappings.Three_Fingers || 'cursor_right_click', cursor);
                    flash = { text: '🤟 Right Click', until: now + 850 };
                  }
                  threeStartMs = null;
                }

                // Thumb + Index Finger => Zoom In / Zoom Out (require 130ms caliper settle first)
                const thumbIdxZoomActive =
                  (cfg.pinchMode === 'zoom' || cfg.singleHandPinchZoom) &&
                  !threeDragging &&
                  !fState.dragging &&
                  !fState.grabbing &&
                  isThumbIndexZoomPosture(handA.pts);
                if (thumbIdxZoomActive) {
                  if (singleZoomHoldSince === null) singleZoomHoldSince = now;
                  const zAct = now - singleZoomHoldSince >= 130 ? oneHandZoom.update(pinch.ratio, now) : null;
                  if (zAct) {
                    const tPt = pinnedPointRef.current || activeCursorRef.current;
                    void executeSystemAction(zAct, tPt);
                    flash = { text: zAct === 'zoom_in' ? '🔍 Zoom In (+)' : '🔍 Zoom Out (-)', until: now + 800 };
                  }
                } else {
                  singleZoomHoldSince = null;
                  oneHandZoom.reset();
                }

                if (pinchIsClickMode) {
                  if (pState.event.type === 'click') {
                    void executeSystemAction('cursor_click', shouldSteerCursor ? cursor : {});
                    flash = { text: 'Click', until: now + 850 };
                  } else if (pState.event.type === 'double_click') {
                    void executeSystemAction('cursor_double_click', shouldSteerCursor ? cursor : {});
                    flash = { text: 'Double Click', until: now + 950 };
                  } else if (pState.event.type === 'drag_start') {
                    void executeSystemAction('cursor_drag_start', shouldSteerCursor ? cursor : {});
                    flash = { text: 'Drag & Drop Grab', until: now + 1100 };
                  } else if (pState.event.type === 'drag_end') {
                    void executeSystemAction('cursor_drag_end', shouldSteerCursor ? cursor : {});
                    flash = { text: 'Dropped', until: now + 950 };
                  }
                } else if ((cfg.pinchMode === 'volume' || cfg.pinchMode === 'brightness') && pinch.pinched && now - pinchLastAdjust > 260) {
                  pinchLastAdjust = now;
                  const lvl = Math.round(Math.max(5, Math.min(100, (1 - palmY) * 105)));
                  const act = cfg.pinchMode === 'volume' ? 'volume_set' : 'brightness_set';
                  void executeSystemAction(act, { level: lvl }, true);
                }

                // Require >= 180ms deliberate Middle Pinch so brushing fingers never triggers Ctrl+C accidentally
                if (midPinch.pinched) {
                  if (midPinchStartMs === null) midPinchStartMs = now;
                  if (!wasMidPinch && !pState.active && now - midPinchStartMs >= 180 && now > cooldownUntil) {
                    wasMidPinch = true;
                    cooldownUntil = now + Math.max(850, cfg.cooldownMs);
                    void executeSystemAction(cfg.mappings.Middle_Pinch || 'edit_copy', shouldSteerCursor ? cursor : {});
                    flash = { text: '🫰 Copy / Action', until: now + 900 };
                  }
                } else {
                  midPinchStartMs = null;
                  wasMidPinch = false;
                }

                // Swipes only fire on brisk Four_Fingers flick (>= 36% in <= 400ms), or Open_Palm when Air Cursor is OFF
                const swipeAllowedPose = cursorActiveRef.current
                  ? handA.gesture === 'Four_Fingers'
                  : handA.gesture === 'Four_Fingers' || handA.gesture === 'Open_Palm';
                if (
                  !pState.active &&
                  !threeDragging &&
                  !fState.dragging &&
                  !fState.grabbing &&
                  now > cooldownUntil &&
                  swipeAllowedPose
                ) {
                  const swipe = detectDirectionalSwipe(palmTrail, 0.36, 400);
                  if (swipe) {
                    const act = cfg.mappings[swipe];
                    if (act && act !== 'none') {
                      cooldownUntil = now + cfg.cooldownMs;
                      palmTrail.length = 0;
                      hold = null;
                      void executeSystemAction(act);
                      flash = { text: `${GESTURE_LABELS[swipe]?.icon ?? ''} ${act.replace(/_/g, ' ')}`, until: now + 1100 };
                    }
                  }
                }
              }

              hist.push(handA.score >= 0.68 ? handA.gesture : 'None');
              if (hist.length > 9) hist.shift();

              setLiveBadge({
                gesture: pState.dragging || threeDragging || fState.dragging ? 'Drag_Drop' : handA.gesture,
                score: handA.score,
                action: fState.dragging
                  ? `✊ Fist Drag (${Math.round(cursor.x * 100)}%, ${Math.round(cursor.y * 100)}%) · Open hand to drop`
                  : pState.dragging || threeDragging
                    ? `Drag & Drop (${Math.round(cursor.x * 100)}%, ${Math.round(cursor.y * 100)}%)`
                    : shouldSteerCursor
                      ? `Cursor → ${Math.round(cursor.x * 100)}%, ${Math.round(cursor.y * 100)}%`
                      : cfg.mappings[handA.gesture] || 'none',
                pinched: pState.active || midPinch.pinched,
                dragging: pState.dragging || threeDragging || fState.dragging,
              });
            }
          } else if (now - seenAt > 380) {
            if (threeDragging || fistDrag.isDragging() || splitFistDrag.isDragging()) {
              threeDragging = false;
              void executeSystemAction('cursor_drag_end');
            }
            fistDrag.reset();
            splitFistDrag.reset();
            threeStartMs = null;
            splitThreeStartMs = null;
            splitThreeDragging = false;
            splitRolesNow = null;
            setHandCount(0);
            hands = [];
            hist.length = 0;
            twoHist.length = 0;
            actHist.length = 0;
            palmTrail.length = 0;
            actPalmTrail.length = 0;
            hold = null;
            twoHold = null;
            actHold = null;
            twoHandSpanNow = 0;
            pinchMachine.reset();
            twoHandZoom.reset();
            doubleClap.reset();
            oneHandZoom.reset();
            tipFilter.reset();
            ptFiltersA.forEach((f) => f.reset());
            ptFiltersB.forEach((f) => f.reset());
            callbacksRef.current.onCursorPreview?.(null);
            setLiveBadge(null);
          }
        } catch (err) {
          consecutiveErrors += 1;
          if (consecutiveErrors === 5) {
            setTrackErr(err instanceof Error ? err.message : String(err));
          }
        }
      }

      // Draw skeletons + 2-hand zoom beam + hold ring on overlay canvas
      const c = canvasRef.current;
      if (!c || !v?.videoWidth) return;
      const dpr = window.devicePixelRatio || 1;
      const cw = c.clientWidth;
      const ch = c.clientHeight;
      if (c.width !== Math.round(cw * dpr)) c.width = Math.round(cw * dpr);
      if (c.height !== Math.round(ch * dpr)) c.height = Math.round(ch * dpr);
      const g = c.getContext('2d');
      if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, cw, ch);

      const k = Math.max(cw / v.videoWidth, ch / v.videoHeight);
      const ox = (cw - v.videoWidth * k) / 2;
      const oy = (ch - v.videoHeight * k) / 2;
      const X = (x: number) => cw - (ox + x * v.videoWidth * k);
      const Y = (y: number) => oy + y * v.videoHeight * k;
      const fresh = now - seenAt < 400;
      const cfg = configRef.current;

      if (fresh && hands.length > 0) {
        // Two-hand energy span beam between both palms
        if (hands.length >= 2) {
          const [ax, ay] = [X(hands[0].pts[9][0]), Y(hands[0].pts[9][1])];
          const [bx, by] = [X(hands[1].pts[9][0]), Y(hands[1].pts[9][1])];
          g.save();
          g.strokeStyle = '#22d3ee';
          g.lineWidth = 2.5;
          g.setLineDash([6, 4]);
          g.beginPath();
          g.moveTo(ax, ay);
          g.lineTo(bx, by);
          g.stroke();
          g.setLineDash([]);
          drawCanvasChip(
            g,
            `2-HAND SPAN ${Math.round(twoHandSpanNow * 100)}%`,
            (ax + bx) / 2,
            (ay + by) / 2 - 14,
            'rgba(8,145,178,0.85)',
          );
          g.restore();
        }

        hands.forEach((h, hi) => {
          const handColor = hi === 0 ? accent : '#10b981';
          g.save();
          g.strokeStyle = pausedRef.current ? 'rgba(148,163,184,0.5)' : `${handColor}dd`;
          g.lineWidth = 2.4;
          g.lineCap = 'round';
          g.beginPath();
          for (const [a, b] of HAND_BONE_PAIRS) {
            g.moveTo(X(h.pts[a][0]), Y(h.pts[a][1]));
            g.lineTo(X(h.pts[b][0]), Y(h.pts[b][1]));
          }
          g.stroke();

          const pinch = detectPinchState(h.pts, 0.34, 8);
          g.strokeStyle = pinch.pinched ? '#22d3ee' : 'rgba(255,255,255,0.45)';
          g.lineWidth = pinch.pinched ? 3 : 1.5;
          g.setLineDash([4, 4]);
          g.beginPath();
          g.moveTo(X(h.pts[4][0]), Y(h.pts[4][1]));
          g.lineTo(X(h.pts[8][0]), Y(h.pts[8][1]));
          g.stroke();
          g.setLineDash([]);

          for (let i = 0; i < h.pts.length; i++) {
            const isTip = (FINGER_TIPS as readonly number[]).includes(i);
            g.fillStyle = isTip ? (pinch.pinched && (i === 4 || i === 8) ? '#22d3ee' : '#fff') : handColor;
            g.beginPath();
            g.arc(X(h.pts[i][0]), Y(h.pts[i][1]), isTip ? 5.2 : 2.8, 0, Math.PI * 2);
            g.fill();
          }

          if (cursorActiveRef.current && !pausedRef.current && (splitRolesNow ? hi === splitRolesNow.mouseIdx : hi === 0)) {
            const aim = computeStableAimPoint(h.pts, cfg.cursorAnchor, pinch.ratio);
            const ix = X(aim[0]);
            const iy = Y(aim[1]);
            g.strokeStyle = '#22d3ee';
            g.lineWidth = 2;
            g.beginPath();
            g.arc(ix, iy, 13, 0, Math.PI * 2);
            g.stroke();
          }
          if (splitRolesNow && hands.length >= 2) {
            const roleLabel = hi === splitRolesNow.mouseIdx ? 'MOUSE 🎯' : 'ACTIVITY ⚡';
            const roleBg = hi === splitRolesNow.mouseIdx ? 'rgba(8,145,178,0.88)' : 'rgba(217,119,6,0.88)';
            drawCanvasChip(g, roleLabel, X(h.pts[0][0]), Math.max(18, Y(h.pts[0][1]) - 12), roleBg);
          }
          g.restore();
        });

        // Two-Hand Split Activity Hold Ring (when Hand 1 aims Mouse & Hand 2 executes Activities)
        if (hands.length >= 2 && splitRolesNow) {
          const actHand = hands[splitRolesNow.actIdx];
          const actCand =
            Object.keys(cfg.mappings).find(
              (n) =>
                !n.startsWith('TwoHand_') &&
                n !== 'Swipe_Left' &&
                n !== 'Swipe_Right' &&
                n !== 'Swipe_Up' &&
                n !== 'Swipe_Down' &&
                n !== 'Pinch_Tap' &&
                n !== 'Middle_Pinch' &&
                n !== 'Three_Fingers' &&
                n !== 'Open_Palm' &&
                n !== 'Pointing_Up' &&
                !((cfg.fistDragEnabled !== false && cursorActiveRef.current) && n === 'Closed_Fist') &&
                actHist.filter((x) => x === n).length >= 6,
            ) ?? null;
          const mappedAct = actCand ? cfg.mappings[actCand] : 'none';
          const canTriggerAct =
            actCand &&
            mappedAct &&
            mappedAct !== 'none' &&
            now > cooldownUntil &&
            (!pausedRef.current || mappedAct === 'pause_gestures');

          if (!canTriggerAct) actHold = null;
          else if (!actHold || actHold.g !== actCand) actHold = { g: actCand, t: now };

          if (actHold && mappedAct && actHand) {
            const p = Math.min(1, (now - actHold.t) / cfg.holdMs);
            drawHoldRing(
              g,
              X(actHand.pts[9][0]),
              Y(actHand.pts[9][1]),
              p,
              '#f59e0b',
              `${GESTURE_LABELS[actHold.g]?.icon ?? '⚡'} ${mappedAct.replace(/_/g, ' ')}`,
            );
            if (p >= 1) {
              const targetPt = pinnedPointRef.current || activeCursorRef.current;
              void executeSystemAction(mappedAct, targetPt);
              flash = { text: `⚡ ${mappedAct.replace(/_/g, ' ')}`, until: now + 1100 };
              cooldownUntil = now + cfg.cooldownMs;
              actHold = null;
              actHist.length = 0;
            }
          }
        } else if (hands.length >= 2) {
          // Cooperative Symmetric / Guard Two-Hand Combo Hold Ring
          const comboCand =
            Object.keys(cfg.mappings).find(
              (cName) =>
                cName.startsWith('TwoHand_') &&
                cName !== 'TwoHand_Zoom_In' &&
                cName !== 'TwoHand_Zoom_Out' &&
                cName !== 'TwoHand_DoubleClap' &&
                twoHist.filter((x) => x === cName).length >= 6,
            ) ?? null;
          const mappedCombo = comboCand ? cfg.mappings[comboCand] : 'none';
          const canTriggerCombo =
            comboCand &&
            mappedCombo &&
            mappedCombo !== 'none' &&
            now > cooldownUntil &&
            (!pausedRef.current || mappedCombo === 'pause_gestures');

          if (!canTriggerCombo) twoHold = null;
          else if (!twoHold || twoHold.g !== comboCand) twoHold = { g: comboCand, t: now };

          if (twoHold && mappedCombo) {
            const p = Math.min(1, (now - twoHold.t) / cfg.holdMs);
            const mx = (X(hands[0].pts[9][0]) + X(hands[1].pts[9][0])) / 2;
            const my = (Y(hands[0].pts[9][1]) + Y(hands[1].pts[9][1])) / 2;
            drawHoldRing(g, mx, my, p, '#10b981', `${GESTURE_LABELS[twoHold.g]?.icon ?? '🙌'} ${mappedCombo.replace(/_/g, ' ')}`);
            if (p >= 1) {
              const targetPt = pinnedPointRef.current || activeCursorRef.current;
              void executeSystemAction(mappedCombo, targetPt);
              flash = { text: `✓ ${mappedCombo.replace(/_/g, ' ')}`, until: now + 1100 };
              cooldownUntil = now + cfg.cooldownMs;
              twoHold = null;
              twoHist.length = 0;
            }
          }
        } else if (hands[0]) {
          // Single-Hand Discrete Hold Ring
          const candidate =
            Object.keys(cfg.mappings).find(
              (n) =>
                !n.startsWith('TwoHand_') &&
                n !== 'Swipe_Left' &&
                n !== 'Swipe_Right' &&
                n !== 'Swipe_Up' &&
                n !== 'Swipe_Down' &&
                n !== 'Pinch_Tap' &&
                n !== 'Middle_Pinch' &&
                n !== 'Three_Fingers' &&
                n !== 'Open_Palm' &&
                !((cfg.fistDragEnabled !== false && cursorActiveRef.current) && n === 'Closed_Fist') &&
                !(cursorActiveRef.current && n === 'Pointing_Up') &&
                hist.filter((x) => x === n).length >= 6,
            ) ?? null;
          const mappedAction = candidate ? cfg.mappings[candidate] : 'none';
          const canTrigger =
            candidate &&
            mappedAction &&
            mappedAction !== 'none' &&
            now > cooldownUntil &&
            (!pausedRef.current || mappedAction === 'pause_gestures');

          if (!canTrigger) hold = null;
          else if (!hold || hold.g !== candidate) hold = { g: candidate, t: now };

          const palmX = X(hands[0].pts[9][0]);
          const palmY = Y(hands[0].pts[9][1]);
          if (hold && mappedAction) {
            const p = Math.min(1, (now - hold.t) / cfg.holdMs);
            drawHoldRing(
              g,
              palmX,
              palmY,
              p,
              accent,
              `${GESTURE_LABELS[hold.g]?.icon ?? '✋'} ${mappedAction.replace(/^edit_/, '').replace(/_/g, ' ')}`,
            );
            if (p >= 1) {
              if (cfg.osControlEnabled || mappedAction === 'pause_gestures' || mappedAction.startsWith('dhiyami_')) {
                void executeSystemAction(mappedAction);
              }
              flash = { text: `✓ ${mappedAction.replace(/^edit_/, '').replace(/_/g, ' ')}`, until: now + 1100 };
              cooldownUntil = now + cfg.cooldownMs;
              hold = null;
              hist.length = 0;
            }
          }
          if (flash && now < flash.until) {
            drawCanvasChip(g, flash.text, palmX, palmY - 46, accent);
          }
        }
      }
    };

    const drawLoop = () => {
      raf = requestAnimationFrame(drawLoop);
      const now = performance.now();
      if (!document.hidden) {
        processFrame(now);
      }
    };

    // Unthrottled Web Worker timer keeps tracking running in background/minimized windows
    let bgWorker: Worker | null = null;
    let bgTimer: number | null = null;
    let silentCtx: AudioContext | null = null;
    try {
      const workerSrc = 'setInterval(() => postMessage(1), 44);';
      const blobUrl = URL.createObjectURL(new Blob([workerSrc], { type: 'application/javascript' }));
      bgWorker = new Worker(blobUrl);
      URL.revokeObjectURL(blobUrl);
      bgWorker.onmessage = () => {
        if (document.hidden) processFrame(performance.now());
      };
    } catch {
      bgTimer = window.setInterval(() => {
        if (document.hidden) processFrame(performance.now());
      }, 60);
    }

    // Gentle silent AudioContext keepalive prevents browser tab throttling when in background
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      silentCtx = new AudioCtx();
      const osc = silentCtx.createOscillator();
      const gain = silentCtx.createGain();
      gain.gain.value = 0.0001;
      osc.connect(gain);
      gain.connect(silentCtx.destination);
      osc.start();
    } catch {
      /* optional keepalive */
    }

    // Detect tab hidden on non-floating tracker and notify user to pop out All-Apps Float
    const onVisChange = () => {
      if (document.hidden && !isBackgroundWindow && !cancelled) {
        pushToast('Browser hid this tab — click "All-Apps Float" to track across every window & workspace', false);
      }
    };
    document.addEventListener('visibilitychange', onVisChange);

    raf = requestAnimationFrame(drawLoop);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisChange);
      cancelAnimationFrame(raf);
      bgWorker?.terminate();
      if (bgTimer !== null) clearInterval(bgTimer);
      if (silentCtx) void silentCtx.close().catch(() => undefined);
      tracker?.close();
      callbacksRef.current.onCursorPreview?.(null);
    };
  }, [stream, accent, executeSystemAction, sendCursorMove]);

  const openBackgroundPopout = () => {
    const popup = window.open(
      `${window.location.origin}/hand-bg`,
      'DhiyamiHandBg',
      'popup=yes,width=318,height=252,resizable=yes',
    );
    if (popup) {
      // Release camera in main tab so the sticky background popup owns /dev/video0 cleanly
      onClose();
    } else {
      pushToast('Popup blocked — allow popups for All-Apps sticky float', false);
    }
  };

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, select, input')) return;
    const el = e.currentTarget.parentElement;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ox = e.clientX - rect.left;
    const oy = e.clientY - rect.top;
    const onMove = (ev: PointerEvent) => {
      setPos({
        x: Math.max(8, Math.min(window.innerWidth - rect.width - 8, ev.clientX - ox)),
        y: Math.max(8, Math.min(window.innerHeight - rect.height - 8, ev.clientY - oy)),
      });
    };
    const onUp = () => {
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerup', onUp);
    };
    addEventListener('pointermove', onMove);
    addEventListener('pointerup', onUp);
  };

  const actionOptions = useMemo(() => status?.supportedActions ?? [], [status]);

  return (
    <div
      className="fixed z-50 rounded-2xl border bg-slate-950/95 text-slate-100 shadow-2xl backdrop-blur-xl flex flex-col overflow-hidden"
      style={{
        borderColor: paused ? 'rgba(148,163,184,0.45)' : accent,
        boxShadow: `0 20px 60px rgba(0,0,0,0.75), 0 0 28px ${accent}33`,
        width: compact ? 315 : 490,
        maxWidth: 'calc(100vw - 16px)',
        maxHeight: 'calc(100vh - 24px)',
        ...(pos ? { left: pos.x, top: pos.y } : { right: 18, bottom: 86 }),
      }}
      role="dialog"
      aria-label="Dhiyami MediaPipe Two-Hand Gesture PC Controller"
    >
      {/* Header */}
      <div
        onPointerDown={startDrag}
        className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-white/10 bg-black/50 cursor-grab select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="h-2.5 w-2.5 rounded-full shrink-0"
            style={{
              background: paused ? '#94a3b8' : trackState === 'on' ? '#22c55e' : accent,
              boxShadow: paused ? 'none' : `0 0 10px ${trackState === 'on' ? '#22c55e' : accent}`,
            }}
          />
          <Hand className="h-4 w-4 shrink-0" style={{ color: accent }} />
          <div className="min-w-0">
            <div className="text-xs font-bold tracking-wide truncate">
              MediaPipe 2-Hand PC Control
            </div>
            <div className="text-[10px] text-slate-400 truncate">
              {paused
                ? 'Paused (Safety Lock)'
                : camError
                  ? camError.slice(0, 48)
                  : trackState === 'on'
                    ? `${trackDelegate || 'CPU'} · ${handCount} hand${handCount === 1 ? '' : 's'} · ${fps} FPS`
                    : trackState === 'failed'
                      ? `MediaPipe error: ${trackErr.slice(0, 42)}`
                      : 'Loading local MediaPipe WASM…'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {bioStatus && bioStatus.authMode !== 'off' && (
            <button
              type="button"
              onClick={() => window.open('/auth', '_blank', 'noopener,noreferrer')}
              className={`rounded-lg border px-2 py-1 text-[10px] font-semibold flex items-center gap-1 ${
                bioStatus.authorized
                  ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                  : 'border-rose-500/70 bg-rose-500/25 text-rose-100 animate-pulse'
              }`}
              title={`Biometric Auth (${bioStatus.authMode}): ${bioStatus.reason}. Click to configure Face/Voice Auth.`}
            >
              {bioStatus.authorized ? <ShieldCheck className="h-3 w-3" /> : <ShieldAlert className="h-3 w-3" />}
              {bioStatus.authorized ? 'ID OK' : 'Locked'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className={`rounded-lg border px-2 py-1 text-[10px] font-semibold flex items-center gap-1 ${
              paused
                ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
            }`}
          >
            {paused ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
            {paused ? 'Paused' : 'Armed'}
          </button>
          {!isBackgroundWindow && (
            <button
              type="button"
              onClick={openBackgroundPopout}
              className="rounded-lg border border-cyan-400/70 bg-cyan-500/20 px-2 py-1 text-[10px] font-semibold text-cyan-100 hover:bg-cyan-500/30 inline-flex items-center gap-1"
              title="Open sticky always-on-top corner tracker so gestures work across EVERY app, terminal, IDE & workspace"
            >
              <ExternalLink className="h-3 w-3" /> All-Apps Float
            </button>
          )}
          <button
            type="button"
            onClick={() => setCompact((c) => !c)}
            className="rounded-lg border border-white/15 px-2 py-1 text-[10px] text-slate-300 hover:text-white"
          >
            {compact ? 'Expand' : 'Mini'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:text-white"
            aria-label="Close hand gesture controller"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Live OS Telemetry */}
      <div className="grid grid-cols-3 gap-1.5 px-3 py-2 border-b border-white/10 bg-black/30 text-[10px]">
        <div className="rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 flex items-center gap-1.5">
          {status?.muted ? (
            <VolumeX className="h-3.5 w-3.5 text-rose-400 shrink-0" />
          ) : (
            <Volume2 className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
          )}
          <span className="truncate">
            Vol: <b>{status?.volumePct !== null && status?.volumePct !== undefined ? `${status.volumePct}%` : '--'}</b>
          </span>
        </div>
        <div className="rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 flex items-center gap-1.5">
          <Sun className="h-3.5 w-3.5 text-amber-400 shrink-0" />
          <span className="truncate">
            Bright: <b>{status?.brightnessPct !== null && status?.brightnessPct !== undefined ? `${status.brightnessPct}%` : '--'}</b>
          </span>
        </div>
        <div className="rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 flex items-center gap-1.5">
          <Monitor className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          <span className="truncate" title={status?.focusedWindow?.title || ''}>
            WS <b>{status?.activeWorkspace || '-'}</b> · {status?.windowCount ?? 0}w
          </span>
        </div>
      </div>

      {/* Control Mode Bar */}
      {!compact && (
        <div className="flex flex-wrap items-center gap-1.5 px-3 pt-2 text-[10.5px]">
          <button
            type="button"
            onClick={() => setTab('control')}
            className={`flex-1 flex items-center justify-center gap-1 rounded-lg py-1.5 px-2 font-medium border transition ${
              tab === 'control' ? 'text-white bg-white/10' : 'border-white/10 text-slate-400 hover:text-white'
            }`}
            style={tab === 'control' ? { borderColor: accent } : undefined}
          >
            <Hand className="h-3.5 w-3.5" /> Live Control
          </button>
          <button
            type="button"
            onClick={() => setCursorActive((c) => !c)}
            className={`flex items-center justify-center gap-1 rounded-lg py-1.5 px-2 font-medium border transition ${
              cursorActive
                ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200'
                : 'border-white/10 text-slate-400 hover:text-white'
            }`}
          >
            <MousePointer2 className="h-3.5 w-3.5" /> {cursorActive ? 'Cursor ON' : 'Cursor OFF'}
          </button>
          <button
            type="button"
            onClick={() => void updateConfig({ twoHandEnabled: !config.twoHandEnabled })}
            className={`flex items-center justify-center gap-1 rounded-lg py-1.5 px-2 font-medium border transition ${
              config.twoHandEnabled
                ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-200'
                : 'border-white/10 text-slate-400 hover:text-white'
            }`}
            title="Enable 2-hand pinch-zoom and dual-hand mouse control"
          >
            2-Hand {config.twoHandEnabled ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => setTab('mappings')}
            className={`flex items-center justify-center gap-1 rounded-lg py-1.5 px-2 font-medium border transition ${
              tab === 'mappings' ? 'text-white bg-white/10' : 'border-white/10 text-slate-400 hover:text-white'
            }`}
            style={tab === 'mappings' ? { borderColor: accent } : undefined}
          >
            <Sliders className="h-3.5 w-3.5" /> Map
          </button>
        </div>
      )}

      {!compact && !isBackgroundWindow && (
        <div className="mx-3 mt-1.5 flex items-center justify-between gap-2 rounded-lg border border-cyan-500/30 bg-cyan-950/35 px-2.5 py-1.5 text-[10px]">
          <span className="text-cyan-100 truncate">
            Using <b>File Manager (Thunar)</b> or another app? Pop out sticky overlay so camera stays live:
          </span>
          <button
            type="button"
            onClick={openBackgroundPopout}
            className="shrink-0 rounded-md border border-cyan-400/70 bg-cyan-500/25 hover:bg-cyan-500/40 px-2 py-0.5 font-semibold text-white"
          >
            📌 Pin Over All Apps
          </button>
        </div>
      )}

      {/* Body */}
      <div className="p-3 space-y-2 overflow-y-auto">
        {tab === 'control' && (
          <div className="relative rounded-xl overflow-hidden border border-white/15 bg-black aspect-[4/3]">
            {stream ? (
              <>
                <video
                  ref={attachVideo}
                  autoPlay
                  muted
                  playsInline
                  className="w-full h-full object-cover"
                  style={{ transform: 'scaleX(-1)' }}
                />
                <canvas
                  ref={canvasRef}
                  className="absolute inset-0 w-full h-full pointer-events-none"
                />
              </>
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center text-xs text-slate-300 gap-2">
                <Camera className="h-6 w-6 text-rose-400" />
                <span>{camError || 'Starting webcam for MediaPipe…'}</span>
                {camError && (
                  <button
                    type="button"
                    onClick={() => setCamRetry((n) => n + 1)}
                    className="rounded-lg border border-cyan-400/50 bg-cyan-500/20 px-3 py-1 text-[11px] font-semibold text-cyan-100 inline-flex items-center gap-1"
                  >
                    <RefreshCw className="h-3 w-3" /> Retry Camera
                  </button>
                )}
              </div>
            )}

            <div className="absolute left-2 top-2 right-2 flex items-center justify-between gap-2 pointer-events-none">
              <span className="rounded-full bg-black/80 border border-white/15 px-2.5 py-1 text-[10px] font-mono text-white backdrop-blur truncate">
                {trackState === 'failed'
                  ? `Error: ${trackErr}`
                  : liveBadge
                    ? `${GESTURE_LABELS[liveBadge.gesture]?.icon ?? '🖐️'} ${liveBadge.gesture} (${Math.round(liveBadge.score * 100)}%) → ${liveBadge.action}`
                    : trackState === 'on'
                      ? 'Show 1 or 2 hands to steer, pinch-zoom & control'
                      : 'Loading MediaPipe hand tracker…'}
              </span>
              {liveBadge?.dragging ? (
                <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-bold text-black shrink-0">
                  DRAG &amp; DROP
                </span>
              ) : liveBadge?.pinched ? (
                <span className="rounded-full bg-cyan-400 px-2 py-0.5 text-[10px] font-bold text-black shrink-0">
                  PINCH
                </span>
              ) : null}
            </div>
          </div>
        )}

        {/* Quick PC Edit + Zoom Controls */}
        {!compact && (
          <div className="grid grid-cols-7 gap-1 text-[10px]">
            <button
              type="button"
              onClick={() => void executeSystemAction('edit_select_all')}
              className="rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/10 py-1 px-1.5 font-medium"
              title="Select All (Ctrl+A)"
            >
              Sel All
            </button>
            <button
              type="button"
              onClick={() => void executeSystemAction('edit_cut')}
              className="rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/10 py-1 px-1.5 font-medium inline-flex items-center justify-center gap-0.5"
              title="Cut (Ctrl+X)"
            >
              <Scissors className="h-3 w-3 text-amber-300" /> Cut
            </button>
            <button
              type="button"
              onClick={() => void executeSystemAction('edit_copy')}
              className="rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/10 py-1 px-1.5 font-medium inline-flex items-center justify-center gap-0.5"
              title="Copy (Ctrl+C)"
            >
              <ClipboardCopy className="h-3 w-3 text-cyan-300" /> Copy
            </button>
            <button
              type="button"
              onClick={() => void executeSystemAction('edit_paste')}
              className="rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/10 py-1 px-1.5 font-medium inline-flex items-center justify-center gap-0.5"
              title="Paste (Ctrl+V)"
            >
              <ClipboardPaste className="h-3 w-3 text-emerald-300" /> Paste
            </button>
            <button
              type="button"
              onClick={() => void executeSystemAction('zoom_out')}
              className="rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/10 py-1 px-1.5 font-medium inline-flex items-center justify-center"
              title="Pinch In / Zoom Out (Ctrl+-)"
            >
              <ZoomOut className="h-3.5 w-3.5 text-rose-300" />
            </button>
            <button
              type="button"
              onClick={() => void executeSystemAction('zoom_reset')}
              className="rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/10 py-1 px-1 font-mono"
              title="Zoom Reset 100%"
            >
              100%
            </button>
            <button
              type="button"
              onClick={() => void executeSystemAction('zoom_in')}
              className="rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/10 py-1 px-1.5 font-medium inline-flex items-center justify-center"
              title="Pinch Out / Zoom In (Ctrl+=)"
            >
              <ZoomIn className="h-3.5 w-3.5 text-cyan-300" />
            </button>
          </div>
        )}
        {!compact && (
          <div className="grid grid-cols-4 gap-1 text-[10px]">
            <button
              type="button"
              onClick={() => void executeSystemAction('tab_prev')}
              className="rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/10 py-1 px-1.5 font-medium"
              title="Switch to Previous Browser/App Tab"
            >
              ◀ Prev Tab
            </button>
            <button
              type="button"
              onClick={() => void executeSystemAction('tab_next')}
              className="rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/10 py-1 px-1.5 font-medium"
              title="Switch to Next Browser/App Tab"
            >
              Next Tab ▶
            </button>
            <button
              type="button"
              onClick={() => void executeSystemAction('workspace_prev')}
              className="rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/10 py-1 px-1.5 font-medium"
              title="Previous OS Workspace"
            >
              ◀ Prev WS
            </button>
            <button
              type="button"
              onClick={() => void executeSystemAction('workspace_next')}
              className="rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/10 py-1 px-1.5 font-medium"
              title="Next OS Workspace"
            >
              Next WS ▶
            </button>
          </div>
        )}

        {/* Particular Point Lock & Live Desktop Point Zoom Lens */}
        {!compact && tab === 'control' && (
          <div className="rounded-lg border border-white/10 bg-black/35 px-2.5 py-2 space-y-2 text-[10px]">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <Pin className={`h-3 w-3 shrink-0 ${pinnedPoint ? 'text-amber-300' : 'text-cyan-400'}`} />
                <span className="font-mono text-slate-200 truncate">
                  Target: <b>{Math.round((pinnedPoint || cursorCoords).x * 100)}%</b>, <b>{Math.round((pinnedPoint || cursorCoords).y * 100)}%</b>
                  {pinnedPoint ? ' (Pinned)' : ' (Live Hand)'}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (pinnedPoint) setPinnedPoint(null);
                    else setPinnedPoint({ ...activeCursorRef.current });
                  }}
                  className={`rounded px-2 py-0.5 border font-semibold ${
                    pinnedPoint
                      ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                      : 'border-white/15 bg-white/5 text-slate-300 hover:text-white'
                  }`}
                  title="Lock zoom & actions to the current window/tab coordinate"
                >
                  {pinnedPoint ? 'Unpin Point' : 'Pin Point'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = !loupeEnabled;
                    setLoupeEnabled(next);
                    if (next) {
                      const pt = pinnedPoint || activeCursorRef.current;
                      void refreshPointLoupe(pt.x, pt.y, loupeZoom);
                    }
                  }}
                  className={`rounded px-2 py-0.5 border font-semibold inline-flex items-center gap-1 ${
                    loupeEnabled
                      ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200'
                      : 'border-white/15 bg-white/5 text-slate-300 hover:text-white'
                  }`}
                  title="Live desktop magnifier focused right on the pointed spot of any open tab or window"
                >
                  <Search className="h-3 w-3" /> {loupeEnabled ? `Lens ${loupeZoom.toFixed(1)}x` : 'Point Lens'}
                </button>
              </div>
            </div>

            {loupeEnabled && loupeData?.imageDataUrl && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[9.5px] text-slate-400">
                  <span className="truncate">
                    {loupeData.targetWindow?.app ? `${loupeData.targetWindow.app}: ` : ''}
                    {loupeData.targetWindow?.title || `Desktop (${loupeData.px}, ${loupeData.py})`}
                  </span>
                  <span className="font-mono text-cyan-300 shrink-0">{loupeData.zoomLevel}x</span>
                </div>
                <img
                  src={loupeData.imageDataUrl}
                  alt="Magnified point zoom view"
                  className="w-full rounded-lg border border-cyan-500/40 object-contain bg-black"
                />
              </div>
            )}
          </div>
        )}

        {/* Cursor Anchor + Gain + Gesture Legend */}
        {!compact && tab === 'control' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.02] px-2.5 py-1.5 text-[10px]">
              <span className="text-slate-300 flex items-center gap-1 shrink-0">
                <Crosshair className="h-3 w-3 text-cyan-400" /> Gain {config.sensitivity.toFixed(2)}x
              </span>
              <input
                type="range"
                min="0.7"
                max="2.2"
                step="0.05"
                value={config.sensitivity}
                onChange={(e) => void updateConfig({ sensitivity: parseFloat(e.target.value) })}
                className="flex-1 min-w-[90px] accent-cyan-400"
              />
              <button
                type="button"
                onClick={() =>
                  void updateConfig({ cursorAnchor: config.cursorAnchor === 'tip' ? 'palm' : 'tip' })
                }
                className="rounded border border-white/15 bg-black/50 px-1.5 py-0.5 text-[9.5px] text-slate-200 hover:text-white"
                title="Switch pointer anchor between Hand Center (where hand lies) and Index Tip"
              >
                Cursor: {config.cursorAnchor === 'palm' ? 'Hand' : 'Tip'}
              </button>
              <button
                type="button"
                onClick={() => void updateConfig({ singleHandPinchZoom: !config.singleHandPinchZoom })}
                className={`rounded border px-1.5 py-0.5 text-[9.5px] ${
                  config.singleHandPinchZoom
                    ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                    : 'border-white/15 bg-black/50 text-slate-300'
                }`}
                title="Allow Thumb + Index spread/pinch to Zoom In & Zoom Out"
              >
                Thumb+Idx Zoom {config.singleHandPinchZoom ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() => void updateConfig({ fistDragEnabled: !(config.fistDragEnabled !== false) })}
                className={`rounded border px-1.5 py-0.5 text-[9.5px] ${
                  config.fistDragEnabled !== false
                    ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                    : 'border-white/15 bg-black/50 text-slate-300'
                }`}
                title="Close Fist to Grab & Drag · Open Hand to Drop"
              >
                ✊ Fist Drag {config.fistDragEnabled !== false ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const order: Array<'wheel' | 'ctrl_wheel' | 'page'> = ['wheel', 'ctrl_wheel', 'page'];
                  const cur = config.zoomTarget || 'wheel';
                  const next = order[(order.indexOf(cur) + 1) % order.length];
                  void updateConfig({ zoomTarget: next });
                }}
                className="rounded border border-cyan-400/50 bg-cyan-500/15 px-1.5 py-0.5 text-[9.5px] text-cyan-200 hover:text-white"
                title="Switch zoom between Inner Element Wheel (maps/3D/images), Ctrl+Wheel (PDF/Figma), or Whole Page"
              >
                Zoom: {config.zoomTarget === 'ctrl_wheel' ? 'Ctrl+Wh' : config.zoomTarget === 'page' ? 'Page' : 'Element'}
              </button>
            </div>

            {/* Live Small Demo + Hand Symbol Spotlight */}
            {(() => {
              const liveG = liveBadge?.gesture && liveBadge.gesture !== 'None' && liveBadge.gesture !== 'TwoHand_Zoom'
                ? liveBadge.gesture
                : null;
              const spotlightId = liveG || demoGesture;
              const spInfo = GESTURE_LABELS[spotlightId] || GESTURE_LABELS.Closed_Fist;
              const spAct =
                spotlightId === 'Closed_Fist' && config.fistDragEnabled !== false
                  ? 'Fist Grab · Move · Open Drop'
                  : (config.mappings[spotlightId] || 'none').replace(/^edit_/, '').replace(/_/g, ' ');
              return (
                <div className="flex items-center gap-2.5 rounded-xl border border-cyan-500/25 bg-black/40 p-2">
                  <GestureDemoPreview gestureId={spotlightId} />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-[11px] font-bold text-white">
                        {spInfo?.icon} {spInfo?.name || spotlightId}
                      </span>
                      <span className="shrink-0 rounded bg-cyan-500/15 border border-cyan-400/30 px-1.5 py-0.5 text-[9px] font-mono text-cyan-200">
                        {spAct}
                      </span>
                    </div>
                    <p className="text-[9.5px] leading-snug text-slate-300 line-clamp-2">
                      {spotlightId === 'Closed_Fist' && config.fistDragEnabled !== false
                        ? 'Hover cursor on item -> Close fist to grab & drag -> Open hand flat to drop there.'
                        : spInfo?.hint || 'Hold pose steady inside the ring to trigger.'}
                    </p>
                  </div>
                </div>
              );
            })()}

            <div className="grid grid-cols-2 gap-1.5 text-[10px]">
              {(
                [
                  'Closed_Fist',
                  'Call_Me',
                  'TwoHand_CallMe',
                  'Pinch_Tap',
                  'TwoHand_Zoom_In',
                  'TwoHand_Zoom_Out',
                  'Victory',
                  'Three_Fingers',
                  'Middle_Pinch',
                  'Four_Fingers',
                  'Swipe_Left',
                  'Swipe_Right',
                ] as const
              ).map((gk) => {
                const info = GESTURE_LABELS[gk];
                const actId = config.mappings[gk] || 'none';
                const actLabel =
                  gk === 'Closed_Fist' && config.fistDragEnabled !== false
                    ? 'grab · drop'
                    : actId.replace(/^edit_/, '').replace(/_/g, ' ');
                const selected = demoGesture === gk;
                return (
                  <button
                    key={gk}
                    type="button"
                    onMouseEnter={() => setDemoGesture(gk)}
                    onFocus={() => setDemoGesture(gk)}
                    onClick={() => {
                      setDemoGesture(gk);
                      if (!(gk === 'Closed_Fist' && config.fistDragEnabled !== false)) {
                        void executeSystemAction(actId);
                      }
                    }}
                    className={`flex items-center justify-between gap-1.5 rounded-lg border px-1.5 py-1 text-left transition ${
                      selected
                        ? 'border-cyan-400/60 bg-cyan-500/10'
                        : 'border-white/10 bg-white/[0.03] hover:bg-white/10'
                    }`}
                    title={info.hint}
                  >
                    <span className="flex items-center gap-1 min-w-0 font-medium text-slate-200">
                      <GestureSymbolIcon gestureId={gk} className="w-7 h-5 shrink-0" />
                      <span className="truncate">{info.icon} {info.name.split(' (')[0]}</span>
                    </span>
                    <span className="shrink-0 text-[8.5px] font-mono text-cyan-300">
                      {actLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {/* Mappings & Config Tab */}
        {!compact && tab === 'mappings' && (
          <div className="space-y-2.5 text-[11px]">
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">Pinch Mode</span>
                <select
                  value={config.pinchMode}
                  onChange={(e) =>
                    void updateConfig({
                      pinchMode: e.target.value as 'click' | 'volume' | 'brightness' | 'zoom',
                    })
                  }
                  className="rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-[10.5px] text-white"
                >
                  <option value="click">Pinch = Click / Drag &amp; Drop</option>
                  <option value="zoom">Pinch = 1-Hand Pinch In/Out Zoom</option>
                  <option value="volume">Pinch &amp; Slide = Volume %</option>
                  <option value="brightness">Pinch &amp; Slide = Brightness %</option>
                </select>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">Zoom Target</span>
                <select
                  value={config.zoomTarget || 'wheel'}
                  onChange={(e) =>
                    void updateConfig({
                      zoomTarget: e.target.value as 'wheel' | 'ctrl_wheel' | 'page',
                    })
                  }
                  className="rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-[10.5px] text-white"
                >
                  <option value="wheel">Inner Canvas / Map / 3D Wheel (No Tab Zoom)</option>
                  <option value="ctrl_wheel">Ctrl + Wheel (PDF / Figma / Docs)</option>
                  <option value="page">Entire Tab / Window (Ctrl+±)</option>
                </select>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Sensitivity Preset</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void updateConfig({ sensitivity: 0.95, holdMs: 850, cooldownMs: 1200 })}
                    className="rounded border border-emerald-400/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-2 py-0.5 text-[10px] font-semibold text-emerald-200"
                  >
                    Calm
                  </button>
                  <button
                    type="button"
                    onClick={() => void updateConfig({ sensitivity: 1.15, holdMs: 700, cooldownMs: 1000 })}
                    className="rounded border border-cyan-400/40 bg-cyan-500/15 hover:bg-cyan-500/25 px-2 py-0.5 text-[10px] font-semibold text-cyan-200"
                  >
                    Balanced
                  </button>
                  <button
                    type="button"
                    onClick={() => void updateConfig({ sensitivity: 1.4, holdMs: 450, cooldownMs: 700 })}
                    className="rounded border border-white/15 bg-white/5 hover:bg-white/10 px-2 py-0.5 text-[10px] text-slate-300"
                  >
                    Fast
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Hold Duration ({config.holdMs}ms)</span>
                <input
                  type="range"
                  min="300"
                  max="1400"
                  step="50"
                  value={config.holdMs}
                  onChange={(e) => void updateConfig({ holdMs: parseInt(e.target.value, 10) })}
                  className="w-36 accent-rose-500"
                />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Cooldown ({config.cooldownMs}ms)</span>
                <input
                  type="range"
                  min="400"
                  max="2000"
                  step="50"
                  value={config.cooldownMs}
                  onChange={(e) => void updateConfig({ cooldownMs: parseInt(e.target.value, 10) })}
                  className="w-36 accent-cyan-400"
                />
              </div>
            </div>

            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
              {Object.entries(GESTURE_LABELS).map(([gk, info]) => (
                <div
                  key={gk}
                  className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <GestureSymbolIcon gestureId={gk} className="w-7 h-6 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-white truncate">
                        {info.icon} {info.name}
                      </div>
                      <div className="text-[9.5px] text-slate-400 truncate">{info.hint}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <select
                      value={config.mappings[gk] || 'none'}
                      onChange={(e) =>
                        void updateConfig({ mappings: { ...config.mappings, [gk]: e.target.value } })
                      }
                      className="rounded border border-white/15 bg-slate-900 px-1.5 py-1 text-[10px] text-slate-100 max-w-[140px]"
                    >
                      {(actionOptions.length
                        ? actionOptions
                        : Object.values(DEFAULT_MAPPINGS).map((id) => ({
                            id,
                            label: id.replace(/_/g, ' '),
                            category: 'System',
                          }))
                      ).map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void executeSystemAction(config.mappings[gk] || 'none')}
                      className="rounded border border-white/15 px-1.5 py-1 text-[10px] text-cyan-300 hover:bg-white/10"
                      title="Execute action now"
                    >
                      <Play className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {status?.clipboardPreview && !compact && (
          <div className="rounded-lg border border-white/10 bg-slate-900/80 px-2.5 py-1 text-[10px] text-slate-300 truncate font-mono">
            Clipboard: &quot;{status.clipboardPreview}&quot;
          </div>
        )}
        {toasts.length > 0 && (
          <div className="rounded-xl border border-white/10 bg-black/45 px-2.5 py-1.5 space-y-1">
            {toasts.slice(0, compact ? 2 : 3).map((t) => (
              <div key={t.id} className="flex items-center justify-between gap-2 text-[10px]">
                <span className={`truncate flex items-center gap-1 ${t.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
                  {t.ok ? <Check className="h-3 w-3 shrink-0" /> : <Activity className="h-3 w-3 shrink-0" />}
                  {t.label}
                </span>
                <span className="text-slate-500 font-mono shrink-0">{t.ts}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function drawHoldRing(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  progress: number,
  color: string,
  label: string,
) {
  g.save();
  g.lineWidth = 4.5;
  g.strokeStyle = 'rgba(255,255,255,0.25)';
  g.beginPath();
  g.arc(cx, cy, 32, 0, Math.PI * 2);
  g.stroke();

  g.strokeStyle = color;
  g.beginPath();
  g.arc(cx, cy, 32, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
  g.stroke();

  drawCanvasChip(g, label, cx, cy - 46, 'rgba(10,12,18,0.88)');
  g.restore();
}

function drawCanvasChip(g: CanvasRenderingContext2D, text: string, x: number, y: number, bg: string) {
  g.save();
  g.font = '600 12px system-ui, sans-serif';
  const w = g.measureText(text).width + 18;
  const clampedX = Math.max(w / 2 + 6, Math.min(g.canvas.width / (window.devicePixelRatio || 1) - w / 2 - 6, x));
  const clampedY = Math.max(22, y);
  g.fillStyle = bg;
  g.beginPath();
  g.roundRect(clampedX - w / 2, clampedY - 12, w, 24, 12);
  g.fill();
  g.fillStyle = '#fff';
  g.textBaseline = 'middle';
  g.fillText(text, clampedX - w / 2 + 9, clampedY);
  g.restore();
}
