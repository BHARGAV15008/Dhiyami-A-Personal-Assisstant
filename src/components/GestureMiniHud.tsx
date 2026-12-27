import { Hand, Maximize2, Pause, Play, Square } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { getActionLabel, getGestureMeta } from '../../shared/handGestures';
import {
  drawHandSkeletons,
  type GestureEngineStatus,
  type LiveHandSnapshot,
} from '../hooks/useHandGestureController';
import { GestureSymbol } from './GestureSymbol';

interface GestureMiniHudProps {
  stream: MediaStream | null;
  status: GestureEngineStatus;
  snapshot: LiveHandSnapshot;
  mirror: boolean;
  showSkeleton: boolean;
  mappedActionLabel?: string;
  onTogglePause: () => void;
  onStop: () => void;
  onOpenStudio: () => void;
}

export function GestureMiniHud({
  stream,
  status,
  snapshot,
  mirror,
  showSkeleton,
  mappedActionLabel,
  onTogglePause,
  onStop,
  onOpenStudio,
}: GestureMiniHudProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (videoRef.current && stream && videoRef.current.srcObject !== stream) {
      videoRef.current.srcObject = stream;
      void videoRef.current.play().catch(() => {});
    }
  }, [stream]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!showSkeleton) {
      canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    drawHandSkeletons(
      canvas,
      snapshot.allLandmarks.length > 0 ? snapshot.allLandmarks : snapshot.landmarks ? [snapshot.landmarks] : [],
      mirror,
      snapshot.gesture,
      snapshot.twoHandDistance
    );
  }, [mirror, showSkeleton, snapshot]);

  if (!stream || (status !== 'active' && status !== 'paused')) return null;

  const meta = snapshot.gesture ? getGestureMeta(snapshot.gesture) : null;

  return (
    <div className="fixed bottom-4 left-4 z-40 w-[236px] overflow-hidden rounded-xl border border-cyan-500/40 bg-slate-950/92 text-slate-100 shadow-xl backdrop-blur-md">
      <div className="relative h-[126px] w-full bg-slate-950">
        <video
          ref={videoRef}
          muted
          playsInline
          className={`h-full w-full object-cover opacity-80 ${mirror ? 'scale-x-[-1]' : ''}`}
        />
        <canvas
          ref={canvasRef}
          width={236}
          height={126}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />
        <div className="absolute left-2 top-2 inline-flex items-center gap-1.5 rounded-full bg-slate-950/75 px-2 py-0.5 text-[10px] font-medium">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              status === 'active' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
            }`}
          />
          {status === 'active'
            ? snapshot.handsDetected >= 2
              ? '2-Hand Live'
              : 'Hand Control'
            : 'Paused'}
        </div>
        {snapshot.holdProgress > 0 && status === 'active' && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-slate-800">
            <div
              className="h-full bg-cyan-400 transition-[width] duration-75"
              style={{ width: `${Math.round(snapshot.holdProgress * 100)}%` }}
            />
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 px-2.5 py-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 truncate text-xs font-semibold text-white">
            {snapshot.gesture ? (
              <GestureSymbol gesture={snapshot.gesture} className="h-5 w-5 shrink-0 text-cyan-400" />
            ) : (
              <Hand className="h-3.5 w-3.5 shrink-0 text-cyan-400" aria-hidden="true" />
            )}
            {meta ? meta.label : 'Show hand…'}
          </p>
          <p className="truncate text-[10px] text-slate-400">
            {snapshot.cursor.modeLabel ??
              mappedActionLabel ??
              (meta ? getActionLabel(meta.defaultAction) : 'Waiting for pose')}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onTogglePause}
            aria-label={status === 'active' ? 'Pause hand control' : 'Resume hand control'}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-slate-800 text-slate-200 hover:bg-slate-700"
          >
            {status === 'active' ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
          </button>
          <button
            type="button"
            onClick={onOpenStudio}
            aria-label="Open hand gesture studio"
            className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-slate-800 text-slate-200 hover:bg-slate-700"
          >
            <Maximize2 className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop camera"
            className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-rose-900/70 text-rose-200 hover:bg-rose-800"
          >
            <Square className="h-2.5 w-2.5 fill-current" />
          </button>
        </div>
      </div>
    </div>
  );
}
