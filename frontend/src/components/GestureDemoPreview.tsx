import React from 'react';
import { GESTURE_CATALOG } from '../lib/gestureCatalog';
import { GESTURE_LABELS } from '../lib/handGestures';

type FingerMask = [boolean, boolean, boolean, boolean, boolean]; // [thumb, index, middle, ring, pinky]

const POSE_MASKS: Record<string, FingerMask> = {
  Open_Palm: [true, true, true, true, true],
  Closed_Fist: [false, false, false, false, false],
  Pointing_Up: [false, true, false, false, false],
  Victory: [false, true, true, false, false],
  Three_Fingers: [false, true, true, true, false],
  Four_Fingers: [false, true, true, true, true],
  Thumb_Up: [true, false, false, false, false],
  Thumb_Down: [true, false, false, false, false],
  Pinky_Up: [false, false, false, false, true],
  Call_Me: [true, false, false, false, true],
  Rock_On: [false, true, false, false, true],
  ILoveYou: [true, true, false, false, true],
  OK_Sign: [false, false, true, true, true],
  Pinch_Tap: [true, true, false, false, false],
  Middle_Pinch: [true, false, true, false, false],
  Ring_Pinch: [true, false, false, true, false],
  Pinky_Pinch: [true, false, false, false, true],
  Swipe_Left: [true, true, true, true, true],
  Swipe_Right: [true, true, true, true, true],
  Swipe_Up: [true, true, true, true, true],
  Swipe_Down: [true, true, true, true, true],
  Drag_Drop: [false, false, false, false, false],
};

function resolveTwoHandMasks(id: string): [FingerMask, FingerMask] {
  switch (id) {
    case 'TwoHand_Fists':
      return [POSE_MASKS.Closed_Fist, POSE_MASKS.Closed_Fist];
    case 'TwoHand_Victory':
      return [POSE_MASKS.Victory, POSE_MASKS.Victory];
    case 'TwoHand_ThumbsUp':
      return [POSE_MASKS.Thumb_Up, POSE_MASKS.Thumb_Up];
    case 'TwoHand_ThumbsDown':
      return [POSE_MASKS.Thumb_Down, POSE_MASKS.Thumb_Down];
    case 'TwoHand_Pointing':
      return [POSE_MASKS.Pointing_Up, POSE_MASKS.Pointing_Up];
    case 'TwoHand_ILoveYou':
      return [POSE_MASKS.ILoveYou, POSE_MASKS.ILoveYou];
    case 'TwoHand_Rock':
      return [POSE_MASKS.Rock_On, POSE_MASKS.Rock_On];
    case 'TwoHand_OK':
      return [POSE_MASKS.OK_Sign, POSE_MASKS.OK_Sign];
    case 'TwoHand_CallMe':
      return [POSE_MASKS.Call_Me, POSE_MASKS.Call_Me];
    case 'TwoHand_Stop_Speak':
      return [POSE_MASKS.Open_Palm, POSE_MASKS.Closed_Fist];
    case 'TwoHand_Mouse':
      return [POSE_MASKS.Pointing_Up, POSE_MASKS.Pinch_Tap];
    default:
      return [POSE_MASKS.Open_Palm, POSE_MASKS.Open_Palm];
  }
}

interface HandSilhouetteProps {
  mask: FingerMask;
  cx: number;
  cy: number;
  scale?: number;
  flipX?: boolean;
  flipY?: boolean;
  accent?: string;
  pinchTarget?: 'index' | 'middle' | 'ring' | 'pinky' | null;
}

/** Crisp 5-finger articulated SVG hand glyph showing extended vs curled fingers & pinch arcs. */
function HandSilhouette({
  mask,
  cx,
  cy,
  scale = 1,
  flipX = false,
  flipY = false,
  accent = '#22d3ee',
  pinchTarget = null,
}: HandSilhouetteProps) {
  const [thumb, index, middle, ring, pinky] = mask;

  // Coordinates in a local ~[-24..24] x [-34..18] palm coordinate space
  const tx = flipX ? -1 : 1;
  const ty = flipY ? -1 : 1;

  const fingerTipY = (extended: boolean, openY: number, curledY: number) => (extended ? openY : curledY);

  const tips: Array<{
    key: 'thumb' | 'index' | 'middle' | 'ring' | 'pinky';
    bx: number;
    by: number;
    tx: number;
    ty: number;
    extended: boolean;
  }> = [
    {
      key: 'thumb',
      bx: -11,
      by: 4,
      tx: thumb ? -22 : -6,
      ty: thumb ? -7 : 1,
      extended: thumb,
    },
    {
      key: 'index',
      bx: -8,
      by: -6,
      tx: pinchTarget === 'index' ? -13 : -10,
      ty: pinchTarget === 'index' ? -14 : fingerTipY(index, -29, -11),
      extended: index || pinchTarget === 'index',
    },
    {
      key: 'middle',
      bx: -2,
      by: -8,
      tx: pinchTarget === 'middle' ? -9 : -2,
      ty: pinchTarget === 'middle' ? -13 : fingerTipY(middle, -32, -12),
      extended: middle || pinchTarget === 'middle',
    },
    {
      key: 'ring',
      bx: 4,
      by: -7,
      tx: pinchTarget === 'ring' ? -6 : 5,
      ty: pinchTarget === 'ring' ? -11 : fingerTipY(ring, -29, -11),
      extended: ring || pinchTarget === 'ring',
    },
    {
      key: 'pinky',
      bx: 10,
      by: -4,
      tx: pinchTarget === 'pinky' ? -4 : 13,
      ty: pinchTarget === 'pinky' ? -9 : fingerTipY(pinky, -23, -9),
      extended: pinky || pinchTarget === 'pinky',
    },
  ];

  // Adjusted thumb target when pinching any finger
  if (pinchTarget && tips[0]) {
    const partner = tips.find((f) => f.key === pinchTarget);
    if (partner) {
      tips[0].tx = partner.tx - 2;
      tips[0].ty = partner.ty + 2;
      tips[0].extended = true;
    }
  }

  return (
    <g transform={`translate(${cx}, ${cy}) scale(${scale * tx}, ${scale * ty})`}>
      {/* Palm body */}
      <rect
        x={-11}
        y={-6}
        width={22}
        height={21}
        rx={7}
        fill="rgba(15, 23, 42, 0.9)"
        stroke="rgba(148, 163, 184, 0.55)"
        strokeWidth={1.6}
      />
      {/* Fingers */}
      {tips.map((f) => (
        <g key={f.key}>
          <line
            x1={f.bx}
            y1={f.by}
            x2={f.tx}
            y2={f.ty}
            stroke={f.extended ? accent : 'rgba(148, 163, 184, 0.42)'}
            strokeWidth={f.extended ? 4.2 : 3.2}
            strokeLinecap="round"
          />
          <circle
            cx={f.tx}
            cy={f.ty}
            r={f.extended ? 2.8 : 1.9}
            fill={f.extended ? '#ffffff' : 'rgba(148,163,184,0.55)'}
            stroke={f.extended ? accent : 'none'}
            strokeWidth={1}
          />
        </g>
      ))}
      {/* Pinch Contact Glow */}
      {pinchTarget && (
        <circle
          cx={tips[0].tx + 1}
          cy={tips[0].ty - 1}
          r={5.5}
          fill="none"
          stroke="#f59e0b"
          strokeWidth={1.6}
          strokeDasharray="2 2"
        >
          <animate attributeName="r" values="4;7;4" dur="1.2s" repeatCount="indefinite" />
        </circle>
      )}
    </g>
  );
}

function pinchTargetFor(gestureId: string): 'index' | 'middle' | 'ring' | 'pinky' | null {
  if (gestureId === 'Pinch_Tap' || gestureId === 'OK_Sign' || gestureId === 'TwoHand_OK') return 'index';
  if (gestureId === 'Middle_Pinch') return 'middle';
  if (gestureId === 'Ring_Pinch') return 'ring';
  if (gestureId === 'Pinky_Pinch') return 'pinky';
  return null;
}

/** Compact inline visual symbol badge used on tight rows/buttons. */
export function GestureSymbolIcon({ gestureId, className = 'w-8 h-8' }: { gestureId: string; className?: string }) {
  const isTwoHand = gestureId.startsWith('TwoHand_');
  const [maskA, maskB] = isTwoHand
    ? resolveTwoHandMasks(gestureId)
    : [POSE_MASKS[gestureId] || POSE_MASKS.Open_Palm, POSE_MASKS.Open_Palm];
  const pinch = pinchTargetFor(gestureId);
  const flipY = gestureId === 'Thumb_Down' || gestureId === 'TwoHand_ThumbsDown';

  return (
    <svg viewBox="0 0 64 52" className={className} aria-hidden="true">
      {isTwoHand ? (
        <>
          <HandSilhouette mask={maskA} cx={19} cy={30} scale={0.62} flipY={flipY} accent="#38bdf8" pinchTarget={pinch} />
          <HandSilhouette mask={maskB} cx={45} cy={30} scale={0.62} flipX flipY={flipY} accent="#10b981" pinchTarget={pinch} />
        </>
      ) : (
        <HandSilhouette mask={maskA} cx={32} cy={32} scale={0.84} flipY={flipY} accent="#22d3ee" pinchTarget={pinch} />
      )}
    </svg>
  );
}

/**
 * Interactive / Animated Mini Demo Box showing how the selected gesture moves & what OS effect it triggers.
 */
export function GestureDemoPreview({
  gestureId,
  compact = false,
}: {
  gestureId: string;
  compact?: boolean;
}) {
  const spec = GESTURE_CATALOG.find((g) => g.id === gestureId);
  const label = GESTURE_LABELS[gestureId];
  const isTwoHand = gestureId.startsWith('TwoHand_');
  const [maskA, maskB] = isTwoHand
    ? resolveTwoHandMasks(gestureId)
    : [POSE_MASKS[gestureId] || POSE_MASKS.Open_Palm, POSE_MASKS.Open_Palm];
  const pinch = pinchTargetFor(gestureId);
  const flipY = gestureId === 'Thumb_Down' || gestureId === 'TwoHand_ThumbsDown';

  const demoTag =
    gestureId === 'Closed_Fist' || gestureId === 'Drag_Drop'
      ? 'Close Fist -> Move -> Open Hand Drops'
      : gestureId === 'Pinch_Tap'
        ? 'Spread = Zoom + · Pinch = Zoom -'
        : gestureId === 'TwoHand_Zoom_In'
          ? 'Spread Hands Apart -> Zoom In (+)'
          : gestureId === 'TwoHand_Zoom_Out'
            ? 'Bring Hands Together -> Zoom Out (-)'
            : gestureId === 'TwoHand_DoubleClap'
              ? 'Clap 2x -> Show/Hide Nodes'
              : gestureId === 'Call_Me'
                ? 'Thumb+Pinky -> Next Tab'
                : gestureId === 'TwoHand_CallMe'
                  ? 'Both Shaka -> Prev Tab'
                  : gestureId.startsWith('Swipe_')
                    ? 'Brisk Flick -> Scroll / Workspace'
                    : gestureId === 'TwoHand_Mouse'
                      ? 'Hand 1 Steers + Hand 2 Acts'
                      : label?.hint || spec?.fingersBadge || 'Hold pose steady';

  const hClass = compact ? 'h-14 w-24' : 'h-20 w-36';

  return (
    <div className="relative flex items-center justify-center rounded-xl border border-cyan-500/30 bg-gradient-to-br from-slate-950 via-slate-900/90 to-cyan-950/30 overflow-hidden shrink-0">
      <svg viewBox="0 0 160 92" className={hClass} aria-label={`${gestureId} visual demo`}>
        {/* Subtle HUD grid */}
        <line x1="8" y1="76" x2="152" y2="76" stroke="rgba(148,163,184,0.16)" strokeWidth="1" />

        {/* Closed_Fist / Drag_Drop animated Fist-Grab -> Move -> Open-Drop Demo */}
        {(gestureId === 'Closed_Fist' || gestureId === 'Drag_Drop') && (
          <g>
            {/* Target item being dragged */}
            <rect x="44" y="54" width="18" height="14" rx="3" fill="rgba(245,158,11,0.28)" stroke="#f59e0b" strokeWidth="1.5">
              <animateTransform attributeName="transform" type="translate" values="0,0; 54,0; 54,0; 0,0" keyTimes="0;0.5;0.85;1" dur="2.8s" repeatCount="indefinite" />
            </rect>
            <g>
              <animateTransform attributeName="transform" type="translate" values="-26,0; 28,0; 28,0; -26,0" keyTimes="0;0.5;0.85;1" dur="2.8s" repeatCount="indefinite" />
              <HandSilhouette mask={POSE_MASKS.Closed_Fist} cx={80} cy={46} scale={0.95} accent="#f59e0b" />
            </g>
            <path d="M52 22 L108 22" stroke="#f59e0b" strokeWidth="1.5" strokeDasharray="3 3" />
            <polygon points="108,18 115,22 108,26" fill="#f59e0b" />
            <text x="80" y="15" textAnchor="middle" fill="#fcd34d" fontSize="8" fontWeight="700">
              ✊ GRAB → DRAG → 🖐 DROP
            </text>
          </g>
        )}

        {/* Pinch Zoom Caliper (1-Hand) */}
        {gestureId === 'Pinch_Tap' && (
          <g>
            <HandSilhouette mask={POSE_MASKS.Pinch_Tap} cx={62} cy={52} scale={1.0} accent="#22d3ee" pinchTarget="index" />
            <circle cx="118" cy="45" r="14" fill="rgba(34,211,238,0.12)" stroke="#22d3ee" strokeWidth="1.6">
              <animate attributeName="r" values="10;18;10" dur="2.1s" repeatCount="indefinite" />
            </circle>
            <text x="118" y="48" textAnchor="middle" fill="#a5f3fc" fontSize="11" fontWeight="700">
              🔍
            </text>
          </g>
        )}

        {/* Tab Switching Visual Demo */}
        {(gestureId === 'Call_Me' || gestureId === 'TwoHand_CallMe') && (
          <g>
            {isTwoHand ? (
              <>
                <HandSilhouette mask={maskA} cx={38} cy={54} scale={0.82} accent="#22d3ee" />
                <HandSilhouette mask={maskB} cx={122} cy={54} scale={0.82} flipX accent="#10b981" />
              </>
            ) : (
              <HandSilhouette mask={maskA} cx={48} cy={54} scale={0.95} accent="#22d3ee" />
            )}
            <rect x="74" y="18" width="30" height="16" rx="3" fill="rgba(148,163,184,0.2)" stroke="rgba(148,163,184,0.5)" strokeWidth="1" />
            <rect x="108" y="18" width="32" height="16" rx="3" fill="rgba(34,211,238,0.24)" stroke="#22d3ee" strokeWidth="1.5">
              <animate attributeName="opacity" values="0.45;1;0.45" dur="1.5s" repeatCount="indefinite" />
            </rect>
            <text x="89" y="29" textAnchor="middle" fill="#cbd5e1" fontSize="7">
              Tab 1
            </text>
            <text x="124" y="29" textAnchor="middle" fill="#ecfeff" fontSize="7" fontWeight="700">
              Tab 2
            </text>
          </g>
        )}

        {/* Two-Hand Zoom Spread / Squeeze */}
        {(gestureId === 'TwoHand_Zoom_In' || gestureId === 'TwoHand_Zoom_Out') && (
          <g>
            <g>
              <animateTransform
                attributeName="transform"
                type="translate"
                values={gestureId === 'TwoHand_Zoom_In' ? '12,0; -14,0; 12,0' : '-14,0; 12,0; -14,0'}
                dur="2.0s"
                repeatCount="indefinite"
              />
              <HandSilhouette mask={POSE_MASKS.Open_Palm} cx={52} cy={54} scale={0.88} accent="#38bdf8" />
            </g>
            <g>
              <animateTransform
                attributeName="transform"
                type="translate"
                values={gestureId === 'TwoHand_Zoom_In' ? '-12,0; 14,0; -12,0' : '14,0; -12,0; 14,0'}
                dur="2.0s"
                repeatCount="indefinite"
              />
              <HandSilhouette mask={POSE_MASKS.Open_Palm} cx={108} cy={54} scale={0.88} flipX accent="#10b981" />
            </g>
            <text x="80" y="16" textAnchor="middle" fill="#67e8f9" fontSize="8.5" fontWeight="700">
              {gestureId === 'TwoHand_Zoom_In' ? '← ZOOM IN →' : '→ ZOOM OUT ←'}
            </text>
          </g>
        )}

        {/* Double Clap Animation */}
        {gestureId === 'TwoHand_DoubleClap' && (
          <g>
            <g>
              <animateTransform attributeName="transform" type="translate" values="0,0; 18,0; 0,0; 18,0; 0,0" dur="1.8s" repeatCount="indefinite" />
              <HandSilhouette mask={POSE_MASKS.Open_Palm} cx={48} cy={52} scale={0.85} accent="#38bdf8" />
            </g>
            <g>
              <animateTransform attributeName="transform" type="translate" values="0,0; -18,0; 0,0; -18,0; 0,0" dur="1.8s" repeatCount="indefinite" />
              <HandSilhouette mask={POSE_MASKS.Open_Palm} cx={112} cy={52} scale={0.85} flipX accent="#f43f5e" />
            </g>
            <circle cx="80" cy="44" r="8" fill="none" stroke="#fde047" strokeWidth="1.5">
              <animate attributeName="r" values="4;18;4" dur="0.9s" repeatCount="indefinite" />
              <animate attributeName="opacity" values="0.9;0;0.9" dur="0.9s" repeatCount="indefinite" />
            </circle>
          </g>
        )}

        {/* Directional Swipes */}
        {gestureId.startsWith('Swipe_') && (
          <g>
            <g>
              <animateTransform
                attributeName="transform"
                type="translate"
                values={
                  gestureId === 'Swipe_Left'
                    ? '18,0; -18,0; 18,0'
                    : gestureId === 'Swipe_Right'
                      ? '-18,0; 18,0; -18,0'
                      : gestureId === 'Swipe_Up'
                        ? '0,12; 0,-12; 0,12'
                        : '0,-12; 0,12; 0,-12'
                }
                dur="1.6s"
                repeatCount="indefinite"
              />
              <HandSilhouette mask={POSE_MASKS.Four_Fingers} cx={80} cy={54} scale={0.95} accent="#22d3ee" />
            </g>
            <text x="80" y="15" textAnchor="middle" fill="#67e8f9" fontSize="9" fontWeight="700">
              {gestureId === 'Swipe_Left'
                ? '◀◀ FLICK LEFT'
                : gestureId === 'Swipe_Right'
                  ? 'FLICK RIGHT ▶▶'
                  : gestureId === 'Swipe_Up'
                    ? '▲▲ FLICK UP'
                    : '▼▼ FLICK DOWN'}
            </text>
          </g>
        )}

        {/* Default Single & Two-Hand Visual Pose + Action Pulse */}
        {gestureId !== 'Closed_Fist' &&
          gestureId !== 'Drag_Drop' &&
          gestureId !== 'Pinch_Tap' &&
          gestureId !== 'Call_Me' &&
          gestureId !== 'TwoHand_CallMe' &&
          gestureId !== 'TwoHand_Zoom_In' &&
          gestureId !== 'TwoHand_Zoom_Out' &&
          gestureId !== 'TwoHand_DoubleClap' &&
          !gestureId.startsWith('Swipe_') && (
            <g>
              {isTwoHand ? (
                <>
                  <HandSilhouette mask={maskA} cx={52} cy={54} scale={0.9} flipY={flipY} accent="#38bdf8" pinchTarget={pinch} />
                  <HandSilhouette
                    mask={maskB}
                    cx={108}
                    cy={54}
                    scale={0.9}
                    flipX
                    flipY={flipY}
                    accent={gestureId === 'TwoHand_Stop_Speak' ? '#f43f5e' : '#10b981'}
                    pinchTarget={gestureId === 'TwoHand_Mouse' ? 'index' : pinch}
                  />
                  {gestureId === 'TwoHand_Mouse' && (
                    <>
                      <text x="52" y="16" textAnchor="middle" fill="#38bdf8" fontSize="7.5" fontWeight="700">
                        AIM 🎯
                      </text>
                      <text x="108" y="16" textAnchor="middle" fill="#10b981" fontSize="7.5" fontWeight="700">
                        ACT ⚡
                      </text>
                    </>
                  )}
                </>
              ) : (
                <g>
                  <HandSilhouette
                    mask={maskA}
                    cx={80}
                    cy={flipY ? 38 : 56}
                    scale={1.08}
                    flipY={flipY}
                    accent="#22d3ee"
                    pinchTarget={pinch}
                  />
                  <circle cx="80" cy={flipY ? 38 : 48} r="22" fill="none" stroke="rgba(34,211,238,0.28)" strokeWidth="1.2">
                    <animate attributeName="r" values="18;26;18" dur="2.1s" repeatCount="indefinite" />
                  </circle>
                </g>
              )}
            </g>
          )}
      </svg>

      {!compact && (
        <span className="absolute bottom-1 left-1.5 right-1.5 text-center text-[8.5px] font-mono text-cyan-200/90 truncate bg-black/55 rounded px-1">
          {demoTag}
        </span>
      )}
    </div>
  );
}
