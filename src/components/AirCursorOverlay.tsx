import { Grab, MousePointer2 } from 'lucide-react';

interface AirCursorOverlayProps {
  visible: boolean;
  x: number;
  y: number;
  clicking: boolean;
  dragging?: boolean;
  holdProgress: number;
  label?: string;
}

export function AirCursorOverlay({
  visible,
  x,
  y,
  clicking,
  dragging = false,
  holdProgress,
  label,
}: AirCursorOverlayProps) {
  if (!visible) return null;

  const size = 40;
  const r = 16;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - Math.max(0, Math.min(1, holdProgress)));
  const activeFill = dragging
    ? 'rgba(245,158,11,0.3)'
    : clicking
      ? 'rgba(52,211,153,0.28)'
      : 'rgba(6,182,212,0.12)';
  const activeStroke = dragging ? '#fbbf24' : clicking ? '#34d399' : 'rgba(34,211,238,0.45)';

  return (
    <div
      className="pointer-events-none fixed left-0 top-0 z-[9999]"
      style={{ transform: `translate3d(${Math.round(x - size / 2)}px, ${Math.round(y - size / 2)}px, 0)` }}
      aria-hidden="true"
    >
      <div className="relative flex h-10 w-10 items-center justify-center">
        <svg className="absolute inset-0 h-10 w-10 -rotate-90" viewBox="0 0 40 40">
          <circle
            cx="20"
            cy="20"
            r={r}
            fill={activeFill}
            stroke={activeStroke}
            strokeWidth={dragging ? '2.25' : '1.5'}
          />
          {holdProgress > 0 && !dragging && (
            <circle
              cx="20"
              cy="20"
              r={r}
              fill="none"
              stroke="#22d3ee"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray={c}
              strokeDashoffset={offset}
            />
          )}
        </svg>
        {dragging ? (
          <Grab className="h-4 w-4 text-amber-300 drop-shadow" />
        ) : (
          <MousePointer2
            className={`h-4 w-4 drop-shadow transition-transform duration-75 ${
              clicking ? 'scale-90 text-emerald-300' : 'text-cyan-300'
            }`}
          />
        )}
      </div>
      {(label || dragging) && (
        <span
          className={`ml-8 -mt-2 block whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium shadow ${
            dragging ? 'bg-amber-950/90 text-amber-200 border border-amber-500/40' : 'bg-slate-950/85 text-cyan-200'
          }`}
        >
          {label || 'Dragging'}
        </span>
      )}
    </div>
  );
}
