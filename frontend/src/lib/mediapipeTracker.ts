/**
 * Local MediaPipe GestureRecognizer loader & fast 320x240 deduped runner for Dhiyami.
 * Downscales input frames into an offscreen 320x240 canvas (4x fewer pixels than 640x480)
 * and skips duplicate webcam frames (`video.currentTime` unchanged) for 3-4x lower latency.
 */
import { FilesetResolver, GestureRecognizer } from '@mediapipe/tasks-vision';
import type { HandPt, TrackedHand } from './handGestures';

export interface MediaPipeTrackerInstance {
  delegate: 'CPU' | 'GPU';
  recognize: (video: HTMLVideoElement, timestampMs: number) => TrackedHand[] | null;
  close: () => void;
}

const round4 = (v: number) => Math.round(v * 1e4) / 1e4;

export async function createLocalMediaPipeTracker(
  preferredDelegate: 'CPU' | 'GPU' = 'CPU',
): Promise<MediaPipeTrackerInstance> {
  const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
  let delegate: 'CPU' | 'GPU' = preferredDelegate;
  let recognizer: GestureRecognizer;

  const createWith = (d: 'CPU' | 'GPU') =>
    GestureRecognizer.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: '/mediapipe/gesture_recognizer.task',
        delegate: d,
      },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.62,
      minHandPresenceConfidence: 0.62,
      minTrackingConfidence: 0.60,
    });

  try {
    recognizer = await createWith(preferredDelegate);
  } catch {
    const fallback: 'CPU' | 'GPU' = preferredDelegate === 'CPU' ? 'GPU' : 'CPU';
    delegate = fallback;
    recognizer = await createWith(fallback);
  }

  let lastTs = 0;
  let lastVideoTime = -1;

  // Offscreen 320x240 canvas cuts MediaPipe CPU preprocessing pixels by 4x on 640x480+ cameras
  const offCanvas = document.createElement('canvas');
  offCanvas.width = 320;
  offCanvas.height = 240;
  const offCtx = offCanvas.getContext('2d', { willReadFrequently: false });

  // Direct hardware frame fallback via ImageCapture when tab is hidden on supporting browsers
  let bgBitmap: ImageBitmap | null = null;
  let grabbingBg = false;
  const grabBackgroundBitmap = (video: HTMLVideoElement) => {
    if (grabbingBg) return;
    const stream = video.srcObject as MediaStream | null;
    const track = stream?.getVideoTracks()?.[0];
    const ImgCap = (window as unknown as { ImageCapture?: new (t: MediaStreamTrack) => { grabFrame: () => Promise<ImageBitmap> } }).ImageCapture;
    if (!track || track.readyState !== 'live' || typeof ImgCap !== 'function') return;
    grabbingBg = true;
    try {
      const cap = new ImgCap(track);
      void cap
        .grabFrame()
        .then((bmp) => {
          bgBitmap?.close?.();
          bgBitmap = bmp;
        })
        .catch(() => undefined)
        .finally(() => {
          grabbingBg = false;
        });
    } catch {
      grabbingBg = false;
    }
  };

  return {
    delegate,
    recognize(video: HTMLVideoElement, timestampMs: number): TrackedHand[] | null {
      if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;
      if (video.paused) {
        void video.play().catch(() => undefined);
      }

      let source: HTMLVideoElement | HTMLCanvasElement = video;
      if (document.hidden && video.currentTime === lastVideoTime) {
        // Trigger async track frame capture for Chromium/Electron when DOM video freezes in background tabs
        grabBackgroundBitmap(video);
        if (bgBitmap && offCtx) {
          offCtx.drawImage(bgBitmap, 0, 0, 320, 240);
          bgBitmap.close();
          bgBitmap = null;
          source = offCanvas;
        } else {
          return null;
        }
      } else {
        if (video.currentTime === lastVideoTime) return null;
        lastVideoTime = video.currentTime;
        if (offCtx && (video.videoWidth > 360 || video.videoHeight > 270)) {
          offCtx.drawImage(video, 0, 0, 320, 240);
          source = offCanvas;
        }
      }

      const ts = Math.max(Math.round(timestampMs), lastTs + 1);
      lastTs = ts;

      const res = recognizer.recognizeForVideo(source, ts);
      const out: TrackedHand[] = [];
      for (let i = 0; i < (res.landmarks?.length ?? 0); i++) {
        const lm = res.landmarks[i];
        if (!lm || lm.length < 21) continue;
        const pts: HandPt[] = lm.map((p) => [round4(p.x), round4(p.y)]);
        const gesture = res.gestures?.[i]?.[0]?.categoryName ?? 'None';
        const score = round4(res.gestures?.[i]?.[0]?.score ?? 0);
        const handedness = res.handedness?.[i]?.[0]?.categoryName ?? 'Unknown';
        out.push({ pts, gesture, score, handedness });
      }
      return out;
    },
    close() {
      try {
        bgBitmap?.close?.();
        bgBitmap = null;
        recognizer.close();
      } catch {
        /* already closed */
      }
    },
  };
}
