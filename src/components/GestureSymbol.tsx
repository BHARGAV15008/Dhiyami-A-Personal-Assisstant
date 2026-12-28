import { Check, Clipboard, Copy, FileText, Hand, MousePointer2, Pause, Scissors, X } from 'lucide-react';
import { getActionLabel, getGestureMeta, type GestureSystemActionId, type HandGestureId } from '../../shared/handGestures';

interface SingleHandPoseProps {
  thumb?: boolean;
  index?: boolean;
  middle?: boolean;
  ring?: boolean;
  pinky?: boolean;
  pinched?: boolean;
  /** Optional override for thumb direction */
  thumbDir?: 'up' | 'down' | 'side';
  /** Highlight stroke color class */
  activeColor?: string;
}

/**
 * Clean geometric hand illustration built from palm + finger capsules
 * so every raised/curled posture reads unmistakably at both 24px and 96px.
 */
function SingleHandDrawing({
  thumb = false,
  index = false,
  middle = false,
  ring = false,
  pinky = false,
  pinched = false,
  thumbDir = 'side',
  activeColor = 'currentColor',
}: SingleHandPoseProps) {
  if (thumbDir === 'up' || thumbDir === 'down') {
    return (
      <g transform={thumbDir === 'down' ? 'translate(0,64) scale(1,-1)' : undefined}>
        {/* Fist body */}
        <rect x="20" y="30" width="26" height="22" rx="7" fill={activeColor} fillOpacity="0.16" stroke={activeColor} strokeWidth="2.4" />
        {/* Curled finger knuckles */}
        <line x1="25" y1="36" x2="41" y2="36" stroke={activeColor} strokeWidth="2" strokeLinecap="round" strokeOpacity="0.6" />
        <line x1="25" y1="42" x2="41" y2="42" stroke={activeColor} strokeWidth="2" strokeLinecap="round" strokeOpacity="0.6" />
        <line x1="25" y1="47" x2="39" y2="47" stroke={activeColor} strokeWidth="2" strokeLinecap="round" strokeOpacity="0.6" />
        {/* Extended Thumb */}
        <path
          d="M28 30 L28 16 C28 12 35 12 35 16 L35 30"
          fill={activeColor}
          fillOpacity="0.32"
          stroke={activeColor}
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
        {/* Wrist cuff */}
        <rect x="22" y="52" width="22" height="5" rx="2.5" fill={activeColor} fillOpacity="0.35" />
      </g>
    );
  }

  return (
    <g>
      {/* Palm */}
      <path
        d="M19 34 C19 29 22 27 26 27 L41 27 C45 27 47 29 47 34 L46 47 C46 52 41 55 33 55 C24 55 19 52 19 47 Z"
        fill={activeColor}
        fillOpacity="0.18"
        stroke={activeColor}
        strokeWidth="2.2"
        strokeLinejoin="round"
      />

      {/* Index Finger */}
      {pinched ? (
        <path
          d="M24 28 C23 20 18 16 14 21 C12 24 14 27 17 28"
          fill={activeColor}
          fillOpacity="0.35"
          stroke={activeColor}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : index ? (
        <rect
          x="21"
          y="9"
          width="6"
          height="21"
          rx="3"
          fill={activeColor}
          fillOpacity="0.35"
          stroke={activeColor}
          strokeWidth="2.2"
        />
      ) : (
        <rect x="21.5" y="24" width="5.5" height="9" rx="2.75" fill={activeColor} fillOpacity="0.22" stroke={activeColor} strokeWidth="1.9" />
      )}

      {/* Middle Finger */}
      {middle ? (
        <rect
          x="29"
          y="6"
          width="6"
          height="23"
          rx="3"
          fill={activeColor}
          fillOpacity="0.35"
          stroke={activeColor}
          strokeWidth="2.2"
        />
      ) : (
        <rect x="29.2" y="24" width="5.6" height="9" rx="2.8" fill={activeColor} fillOpacity="0.22" stroke={activeColor} strokeWidth="1.9" />
      )}

      {/* Ring Finger */}
      {ring ? (
        <rect
          x="36.5"
          y="9"
          width="5.8"
          height="21"
          rx="2.9"
          fill={activeColor}
          fillOpacity="0.35"
          stroke={activeColor}
          strokeWidth="2.2"
        />
      ) : (
        <rect x="36.5" y="24.5" width="5.6" height="9" rx="2.8" fill={activeColor} fillOpacity="0.22" stroke={activeColor} strokeWidth="1.9" />
      )}

      {/* Pinky Finger */}
      {pinky ? (
        <rect
          x="43.2"
          y="15"
          width="5.2"
          height="18"
          rx="2.6"
          fill={activeColor}
          fillOpacity="0.35"
          stroke={activeColor}
          strokeWidth="2.2"
        />
      ) : (
        <rect x="43" y="26.5" width="5" height="8.5" rx="2.5" fill={activeColor} fillOpacity="0.22" stroke={activeColor} strokeWidth="1.9" />
      )}

      {/* Thumb */}
      {pinched ? (
        <>
          <path
            d="M20 42 C15 39 13 33 15 26"
            fill="none"
            stroke={activeColor}
            strokeWidth="5"
            strokeLinecap="round"
            strokeOpacity="0.35"
          />
          <path
            d="M20 42 C15 39 13 33 15 26"
            fill="none"
            stroke={activeColor}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          {/* Pinch contact spark */}
          <circle cx="15" cy="24" r="3.2" fill="#34d399" />
        </>
      ) : thumb ? (
        <path
          d="M20 42 L10 31"
          stroke={activeColor}
          strokeWidth="6"
          strokeLinecap="round"
          strokeOpacity="0.35"
        />
      ) : (
        <path
          d="M20 40 C17 37 18 33 22 33"
          fill="none"
          stroke={activeColor}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      )}
      {!pinched && thumb && (
        <path d="M20 42 L10 31" stroke={activeColor} strokeWidth="2.2" strokeLinecap="round" />
      )}
    </g>
  );
}

interface GestureSymbolProps {
  gesture: HandGestureId;
  className?: string;
}

/**
 * Distinct vector hand symbol for every gesture in GESTURE_CATALOG.
 */
export function GestureSymbol({ gesture, className = 'h-7 w-7' }: GestureSymbolProps) {
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      {gesture === 'open_palm' && (
        <SingleHandDrawing thumb index middle ring pinky />
      )}

      {gesture === 'closed_fist' && (
        <g transform="translate(0, 5)">
          <SingleHandDrawing />
          <line x1="23" y1="36" x2="43" y2="36" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeOpacity="0.6" />
        </g>
      )}

      {gesture === 'index_up' && (
        <SingleHandDrawing index />
      )}

      {gesture === 'peace' && (
        <SingleHandDrawing index middle />
      )}

      {gesture === 'three_fingers' && (
        <SingleHandDrawing index middle ring />
      )}

      {gesture === 'rock_on' && (
        <SingleHandDrawing index pinky thumb />
      )}

      {gesture === 'pinch' && (
        <SingleHandDrawing pinched middle ring pinky />
      )}

      {gesture === 'pinch_out' && (
        <g>
          <SingleHandDrawing thumb index />
          {/* Spread arrows */}
          <path d="M9 19 L5 13 M5 13 L11 13 M5 13 L5 19" stroke="#10b981" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M31 11 L37 6 M37 6 L31 6 M37 6 L37 12" stroke="#10b981" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}

      {gesture === 'pinch_in' && (
        <g>
          <SingleHandDrawing thumb index />
          {/* Pinch-together arrows */}
          <path d="M6 14 L12 20 M12 20 L6 20 M12 20 L12 14" stroke="#f59e0b" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M38 7 L31 14 M31 14 L37 14 M31 14 L31 8" stroke="#f59e0b" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}

      {gesture === 'thumbs_up' && (
        <SingleHandDrawing thumbDir="up" />
      )}

      {gesture === 'thumbs_down' && (
        <SingleHandDrawing thumbDir="down" />
      )}

      {gesture === 'swipe_left' && (
        <g>
          <g transform="translate(8, 2) scale(0.84)">
            <SingleHandDrawing thumb index middle ring pinky />
          </g>
          <path d="M22 30 L7 30 M7 30 L13 24 M7 30 L13 36" stroke="#06b6d4" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}

      {gesture === 'swipe_right' && (
        <g>
          <g transform="translate(-2, 2) scale(0.84)">
            <SingleHandDrawing thumb index middle ring pinky />
          </g>
          <path d="M42 30 L57 30 M57 30 L51 24 M57 30 L51 36" stroke="#06b6d4" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}

      {gesture === 'two_hand_spread' && (
        <g>
          <g transform="translate(-2, 11) scale(0.56)">
            <SingleHandDrawing thumb index middle ring pinky />
          </g>
          <g transform="translate(66, 11) scale(-0.56, 0.56)">
            <SingleHandDrawing thumb index middle ring pinky />
          </g>
          <path d="M27 50 L12 50 M12 50 L17 45 M12 50 L17 55" stroke="#10b981" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M37 50 L52 50 M52 50 L47 45 M52 50 L47 55" stroke="#10b981" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}

      {gesture === 'two_hand_pinch' && (
        <g>
          <g transform="translate(1, 11) scale(0.56)">
            <SingleHandDrawing thumb index middle ring pinky />
          </g>
          <g transform="translate(63, 11) scale(-0.56, 0.56)">
            <SingleHandDrawing thumb index middle ring pinky />
          </g>
          <path d="M8 50 L24 50 M24 50 L19 45 M24 50 L19 55" stroke="#f59e0b" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M56 50 L40 50 M40 50 L45 45 M40 50 L45 55" stroke="#f59e0b" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}

      {gesture === 'two_hand_open' && (
        <g>
          <g transform="translate(0, 12) scale(0.56)">
            <SingleHandDrawing thumb index middle ring pinky />
          </g>
          <g transform="translate(64, 12) scale(-0.56, 0.56)">
            <SingleHandDrawing thumb index middle ring pinky />
          </g>
        </g>
      )}

      {gesture === 'two_hand_tilt' && (
        <g>
          <g transform="translate(-1, 18) rotate(-14 16 32) scale(0.52)">
            <SingleHandDrawing thumb index middle ring pinky />
          </g>
          <g transform="translate(65, 10) rotate(-14 48 32) scale(-0.52, 0.52)">
            <SingleHandDrawing thumb index middle ring pinky />
          </g>
          <path d="M18 14 A 18 18 0 0 1 46 14" stroke="#06b6d4" strokeWidth="2.2" strokeLinecap="round" strokeDasharray="3 3" />
          <path d="M43 10 L47 14 L41 16" stroke="#06b6d4" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}

      {gesture === 'two_hand_fists' && (
        <g>
          <g transform="translate(0, 12) scale(0.56)">
            <SingleHandDrawing />
          </g>
          <g transform="translate(64, 12) scale(-0.56, 0.56)">
            <SingleHandDrawing />
          </g>
          <rect x="29" y="45" width="2.4" height="9" rx="1" fill="#f59e0b" />
          <rect x="33.2" y="45" width="2.4" height="9" rx="1" fill="#f59e0b" />
        </g>
      )}
    </svg>
  );
}

interface GestureDemoStageProps {
  gesture: HandGestureId;
  mappedAction?: GestureSystemActionId;
  airMouseMode?: 'fist_finger' | 'classic_pose';
  compact?: boolean;
  onTest?: () => void;
}

/**
 * Interactive mini demonstration showing both HOW to form the hand pose/motion
 * and WHAT happens on screen when Dhiyami detects it.
 */
export function GestureDemoStage({
  gesture,
  mappedAction,
  airMouseMode = 'fist_finger',
  compact = false,
  onTest,
}: GestureDemoStageProps) {
  const meta = getGestureMeta(gesture);
  const fistModeOverride =
    airMouseMode === 'fist_finger'
      ? gesture === 'index_up'
        ? { label: 'Move Cursor', desc: 'Raise 1 index finger and glide to move the Air Cursor across the screen.' }
        : gesture === 'peace'
          ? { label: 'Left Click / Select', desc: 'Raise 2 fingers (peace sign) to click or select whatever the cursor points at.' }
          : gesture === 'closed_fist'
            ? { label: 'Grab & Drag', desc: 'Close your palm into a fist (mutthi) and move to drag the selected item.' }
            : gesture === 'open_palm'
              ? { label: 'Drop / Release', desc: 'Open all 5 fingers while dragging to release and drop the item.' }
              : null
      : null;
  const actionLabel = fistModeOverride ? fistModeOverride.label : getActionLabel(mappedAction ?? meta.defaultAction);
  const descriptionText = fistModeOverride ? fistModeOverride.desc : meta.description;

  const handAnimClass =
    gesture === 'index_up'
      ? 'animate-gesture-move'
      : gesture === 'peace' || gesture === 'pinch'
        ? 'animate-gesture-tap'
        : gesture === 'closed_fist'
          ? 'animate-gesture-drag'
          : gesture === 'swipe_left'
            ? 'animate-gesture-swipe-left'
            : gesture === 'swipe_right'
              ? 'animate-gesture-swipe-right'
              : gesture === 'pinch_out' || gesture === 'two_hand_spread'
                ? 'animate-gesture-zoom-in'
                : gesture === 'pinch_in' || gesture === 'two_hand_pinch'
                  ? 'animate-gesture-zoom-out'
                  : gesture === 'two_hand_tilt'
                    ? 'animate-gesture-tilt'
                    : 'animate-gesture-float';

  const renderScreenResult = () => {
    switch (gesture) {
      case 'index_up':
        return (
          <div className="relative h-full w-full overflow-hidden">
            <div className="grid h-full w-full grid-cols-3 grid-rows-3 opacity-20">
              {Array.from({ length: 9 }).map((_, i) => (
                <div key={i} className="border border-cyan-400/40" />
              ))}
            </div>
            <div className="animate-gesture-move absolute left-1/2 top-1/2 -ml-2 -mt-2 text-cyan-300 drop-shadow">
              <MousePointer2 className="h-5 w-5 fill-cyan-400/40" />
            </div>
          </div>
        );

      case 'peace':
      case 'pinch':
        return (
          <div className="relative flex h-full w-full items-center justify-center">
            <div className="relative flex h-7 w-16 items-center justify-center rounded-md border border-cyan-400/60 bg-cyan-500/20 text-[10px] font-semibold text-cyan-200">
              Select
              <span className="animate-gesture-ripple pointer-events-none absolute inset-0 rounded-md border border-emerald-400" />
            </div>
          </div>
        );

      case 'closed_fist':
        return (
          <div className="relative flex h-full w-full items-center justify-center px-3">
            <div className="w-full border-b border-dashed border-amber-400/40" />
            <div className="animate-gesture-drag absolute flex items-center gap-1 rounded-md border border-amber-400/70 bg-amber-500/25 px-2 py-1 text-[10px] font-medium text-amber-100 shadow">
              <FileText className="h-3 w-3" />
              Item
            </div>
          </div>
        );

      case 'open_palm':
        return (
          <div className="relative flex h-full w-full flex-col items-center justify-center gap-1">
            <div className="flex h-8 w-14 items-center justify-center rounded-md border border-dashed border-sky-400/70 bg-sky-500/15 text-[10px] font-medium text-sky-200">
              Dropped
            </div>
            <span className="animate-gesture-ripple absolute h-9 w-16 rounded-md border border-sky-400/60" />
          </div>
        );

      case 'three_fingers':
        return (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-rose-300">
            <Scissors className="animate-gesture-tap h-5 w-5" />
            <span className="font-mono text-[10px]">Ctrl + X</span>
          </div>
        );

      case 'rock_on':
        return (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-violet-300">
            <Clipboard className="animate-gesture-tap h-5 w-5" />
            <span className="font-mono text-[10px]">Ctrl + V</span>
          </div>
        );

      case 'pinch_out':
      case 'two_hand_spread':
        return (
          <div className="flex h-full w-full items-center justify-center">
            <div className="animate-gesture-zoom-in flex h-10 w-14 items-center justify-center rounded-md border border-emerald-400/70 bg-emerald-500/20 font-mono text-[10px] font-semibold text-emerald-200">
              +120%
            </div>
          </div>
        );

      case 'pinch_in':
      case 'two_hand_pinch':
        return (
          <div className="flex h-full w-full items-center justify-center">
            <div className="animate-gesture-zoom-out flex h-10 w-14 items-center justify-center rounded-md border border-amber-400/70 bg-amber-500/20 font-mono text-[10px] font-semibold text-amber-200">
              −80%
            </div>
          </div>
        );

      case 'two_hand_open':
        return (
          <div className="flex h-full w-full items-center justify-center">
            <div className="flex h-10 w-14 items-center justify-center rounded-md border border-cyan-400/70 bg-cyan-500/20 font-mono text-[10px] font-semibold text-cyan-200">
              100%
            </div>
          </div>
        );

      case 'two_hand_tilt':
        return (
          <div className="relative flex h-full w-full items-center justify-center">
            <div className="animate-gesture-tilt flex h-9 w-16 items-center justify-center rounded-md border border-cyan-400/60 bg-slate-800/80 text-[10px] font-medium text-cyan-200">
              Alt+Tab
            </div>
          </div>
        );

      case 'swipe_left':
        return (
          <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
            <div className="animate-gesture-swipe-left flex items-center gap-1">
              <div className="h-9 w-10 rounded border border-cyan-400/60 bg-cyan-500/25" />
              <div className="h-9 w-10 rounded border border-slate-600 bg-slate-800/80" />
            </div>
          </div>
        );

      case 'swipe_right':
        return (
          <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
            <div className="animate-gesture-swipe-right flex items-center gap-1">
              <div className="h-9 w-10 rounded border border-slate-600 bg-slate-800/80" />
              <div className="h-9 w-10 rounded border border-cyan-400/60 bg-cyan-500/25" />
            </div>
          </div>
        );

      case 'thumbs_up':
        return (
          <div className="flex h-full w-full items-center justify-center">
            <div className="inline-flex items-center gap-1 rounded-md border border-emerald-400/70 bg-emerald-500/20 px-2.5 py-1 text-[10px] font-semibold text-emerald-200">
              <Check className="h-3.5 w-3.5" />
              Approve
            </div>
          </div>
        );

      case 'thumbs_down':
        return (
          <div className="flex h-full w-full items-center justify-center">
            <div className="inline-flex items-center gap-1 rounded-md border border-rose-400/70 bg-rose-500/20 px-2.5 py-1 text-[10px] font-semibold text-rose-200">
              <X className="h-3.5 w-3.5" />
              Deny
            </div>
          </div>
        );

      case 'two_hand_fists':
        return (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-amber-300">
            <Pause className="h-5 w-5" />
            <span className="text-[10px] font-medium">Paused</span>
          </div>
        );

      default:
        return (
          <div className="flex h-full w-full items-center justify-center text-cyan-300">
            {mappedAction === 'edit_copy' ? <Copy className="h-5 w-5" /> : <Hand className="h-5 w-5" />}
          </div>
        );
    }
  };

  return (
    <div
      className={`flex w-full flex-col items-center justify-center gap-3 ${
        compact ? 'max-w-sm' : 'max-w-lg'
      }`}
    >
      {/* Hand motion -> Screen result stage */}
      <div className="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-2.5 sm:gap-4">
        {/* Animated Hand Symbol */}
        <div className="flex h-24 items-center justify-center rounded-xl border border-cyan-500/30 bg-slate-900/80 text-cyan-300 sm:h-28">
          <div className={handAnimClass}>
            <GestureSymbol gesture={gesture} className="h-16 w-16 sm:h-20 sm:w-20" />
          </div>
        </div>

        {/* Arrow connector */}
        <span className="font-mono text-sm font-semibold text-cyan-400/80" aria-hidden="true">
          →
        </span>

        {/* Live Action Effect Mini Screen */}
        <div className="h-24 overflow-hidden rounded-xl border border-slate-700/80 bg-slate-950/90 sm:h-28">
          {renderScreenResult()}
        </div>
      </div>

      {/* Caption */}
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-xs">
        <span className="font-semibold text-white">{meta.label}</span>
        <span className="text-slate-500" aria-hidden="true">·</span>
        <span className="text-cyan-300">{meta.cue}</span>
        <span className="text-slate-500" aria-hidden="true">→</span>
        <span className="text-slate-300">{actionLabel}</span>
      </div>

      <p className="max-w-md text-center text-[11px] leading-relaxed text-slate-400">
        {descriptionText}
      </p>

      {onTest && (
        <button
          type="button"
          onClick={onTest}
          className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 transition-colors hover:bg-cyan-500/25"
        >
          Try {meta.label} now
        </button>
      )}
    </div>
  );
}
