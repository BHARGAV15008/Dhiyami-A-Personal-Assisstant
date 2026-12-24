/**
 * Complete catalog of Single-Hand and Both-Hand (Dual) MediaPipe gestures
 * with posture recipes, kinematic explanations ("How It Works"), and default OS commands.
 */

export type GestureGroup = 'single' | 'both';

export interface GestureSpec {
  id: string;
  group: GestureGroup;
  icon: string;
  name: string;
  fingersBadge: string;
  howToPerform: string;
  howItWorks: string;
  defaultAction: string;
  configurable: boolean;
}

export const GESTURE_CATALOG: GestureSpec[] = [
  // ---- SINGLE-HAND GESTURES ----
  {
    id: 'Open_Palm',
    group: 'single',
    icon: '✋',
    name: 'Open Hand (Shift Cursor)',
    fingersBadge: 'All 5 fingers extended',
    howToPerform: 'Hold one open hand facing the camera and move it naturally across the frame.',
    howItWorks:
      'Computes radial wrist-to-tip distances & joint angles across all 5 fingers. While your hand stays open, your palm center (landmark 9) smoothly shifts the OS mouse cursor via One-Euro filtering and Sway IPC.',
    defaultAction: 'window_scan',
    configurable: true,
  },
  {
    id: 'Pointing_Up',
    group: 'single',
    icon: '☝️',
    name: 'Single Index Finger',
    fingersBadge: 'Index up · others folded',
    howToPerform: 'Raise only your index finger upright and point toward the target.',
    howItWorks:
      'Verifies index PIP/DIP flexion angle > 138° while middle, ring, and pinky stay curled. Steers the OS cursor accurately when Air Cursor is active, or triggers the mapped action when held.',
    defaultAction: 'brightness_up',
    configurable: true,
  },
  {
    id: 'Victory',
    group: 'single',
    icon: '✌️',
    name: 'Two Fingers (Cursor & Left Click)',
    fingersBadge: 'Index + Middle raised',
    howToPerform: 'Raise index and middle fingers together (Peace/V sign) over where you want to click.',
    howItWorks:
      'Uses kinematic 2-finger verification (index & middle extended, ring & pinky curled). Smoothly steers the cursor to your hand position and executes your mapped command (default: Left Click).',
    defaultAction: 'cursor_click',
    configurable: true,
  },
  {
    id: 'Three_Fingers',
    group: 'single',
    icon: '🤟',
    name: 'Three Fingers (Drag & Drop / Right Click)',
    fingersBadge: 'Index + Middle + Ring raised',
    howToPerform:
      'Tap 3 fingers briefly for Right Click, OR hold 3 fingers raised for 260ms and move your hand to Drag & Drop, then lower fingers to drop.',
    howItWorks:
      'Custom 21-point geometric classifier checks index, middle, and ring extension while pinky stays folded. Starts a button1 drag after 260ms hold while steering via One-Euro filter, or triggers your mapped tap command on quick release.',
    defaultAction: 'cursor_right_click',
    configurable: true,
  },
  {
    id: 'Four_Fingers',
    group: 'single',
    icon: '🖖',
    name: 'Four Fingers (Select All)',
    fingersBadge: '4 fingers up · thumb tucked',
    howToPerform: 'Hold index, middle, ring, and pinky straight up while tucking your thumb inward.',
    howItWorks:
      'Distinguished from Open Palm via thumb-to-ring/pinky abduction ratio. Locks the cursor target steady and charges the hold ring before firing your command (default: Ctrl+A Select All).',
    defaultAction: 'edit_select_all',
    configurable: true,
  },
  {
    id: 'Pinch_Tap',
    group: 'single',
    icon: '🤏',
    name: 'Thumb + Index (Zoom In/Out or Click)',
    fingersBadge: 'Thumb tip (4) ↔ Index tip (8)',
    howToPerform:
      'With middle/ring/pinky curled, spread Thumb & Index apart to Zoom In (+), or pinch them closer together to Zoom Out (-). Switch Pinch Mode to Click/Drag anytime.',
    howItWorks:
      'Measures scale-invariant normalized distance dist(4, 8) / dist(0, 9) smoothed through a One-Euro filter. In Zoom mode tracks aperture delta step-by-step; in Click mode differentiates quick tap, double tap, and drag hold.',
    defaultAction: 'zoom_out',
    configurable: true,
  },
  {
    id: 'Middle_Pinch',
    group: 'single',
    icon: '🫰',
    name: 'Thumb + Middle Pinch (Copy)',
    fingersBadge: 'Thumb tip (4) ↔ Middle tip (12)',
    howToPerform: 'Touch your thumb tip and middle fingertip together while keeping index relaxed.',
    howItWorks:
      'Checks normalized ratio dist(4, 12) / handScale < 0.30 with index unpinched. Fires immediately with cooldown gating (default: Ctrl+C Copy).',
    defaultAction: 'edit_copy',
    configurable: true,
  },
  {
    id: 'ILoveYou',
    group: 'single',
    icon: '🤙',
    name: 'Thumb + Index + Pinky (Paste)',
    fingersBadge: 'Thumb + Index + Pinky out',
    howToPerform: 'Extend thumb, index finger, and pinky while folding middle and ring fingers.',
    howItWorks:
      'Verified both by MediaPipe GestureRecognizer and kinematic 5-finger mask [T=1, I=1, M=0, R=0, P=1]. Holds cursor steady while charging (default: Ctrl+V Paste).',
    defaultAction: 'edit_paste',
    configurable: true,
  },
  {
    id: 'Thumb_Up',
    group: 'single',
    icon: '👍',
    name: 'Thumb Up',
    fingersBadge: 'Thumb pointing up · fist curled',
    howToPerform: 'Close your fingers and point your thumb upward.',
    howItWorks:
      'Recognized by MediaPipe ML gesture head when thumb points upward above curled MCP knuckles and held for the hold duration (default: Volume Up +6%).',
    defaultAction: 'volume_up',
    configurable: true,
  },
  {
    id: 'Thumb_Down',
    group: 'single',
    icon: '👎',
    name: 'Thumb Down',
    fingersBadge: 'Thumb pointing down · fist curled',
    howToPerform: 'Close your fingers and point your thumb downward.',
    howItWorks:
      'Recognized by MediaPipe ML gesture head when thumb points downward below curled knuckles (default: Volume Down -6%).',
    defaultAction: 'volume_down',
    configurable: true,
  },
  {
    id: 'Closed_Fist',
    group: 'single',
    icon: '✊',
    name: 'Closed Fist (Grab & Drag · Open to Drop)',
    fingersBadge: 'Close fist to Grab · Open hand to Drop',
    howToPerform:
      'Point the mouse over any item, close your fist (muthi) to grab it, move your fist to drag it anywhere, then open your hand flat to drop it there. (When Fist Drag is toggled OFF, executes mapped Pause/Lock command.)',
    howItWorks:
      'All radial tip-to-wrist ratios collapse below curl threshold. Locks anchor to palm center (landmark 9) so pointer never jumps while curling fingers, presses mouse button1 after 140ms hold, steers continuously during the drag, and releases button1 when fingers open.',
    defaultAction: 'pause_gestures',
    configurable: true,
  },
  {
    id: 'Swipe_Left',
    group: 'single',
    icon: '👈',
    name: 'Swipe Left',
    fingersBadge: 'Horizontal hand sweep left',
    howToPerform: 'Hold an open hand and sweep briskly to the left across the camera view.',
    howItWorks:
      'Evaluates a 650ms sliding window of mirrored palm X coordinates (landmark 9), requiring horizontal displacement >= 22% with minimal vertical drift.',
    defaultAction: 'workspace_prev',
    configurable: true,
  },
  {
    id: 'Swipe_Right',
    group: 'single',
    icon: '👉',
    name: 'Swipe Right',
    fingersBadge: 'Horizontal hand sweep right',
    howToPerform: 'Hold an open hand and sweep briskly to the right across the camera view.',
    howItWorks:
      'Evaluates the 650ms sliding palm window for rapid rightward displacement >= 22% to switch workspace or tab cleanly.',
    defaultAction: 'workspace_next',
    configurable: true,
  },
  {
    id: 'Swipe_Up',
    group: 'single',
    icon: '👆',
    name: 'Swipe Up (Scroll Up)',
    fingersBadge: 'Vertical hand sweep up',
    howToPerform: 'Hold an open hand and sweep briskly upward across the camera frame.',
    howItWorks:
      'Monitors vertical palm trajectory (landmark 9) across 650ms; upward travel >= 22% with <= 75% horizontal drift triggers Scroll Up.',
    defaultAction: 'scroll_up',
    configurable: true,
  },
  {
    id: 'Swipe_Down',
    group: 'single',
    icon: '👇',
    name: 'Swipe Down (Scroll Down)',
    fingersBadge: 'Vertical hand sweep down',
    howToPerform: 'Hold an open hand and sweep briskly downward across the camera frame.',
    howItWorks:
      'Monitors vertical palm displacement (landmark 9) downward >= 22% within 650ms to emit smooth OS page scrolling.',
    defaultAction: 'scroll_down',
    configurable: true,
  },
  {
    id: 'OK_Sign',
    group: 'single',
    icon: '👌',
    name: 'OK Ring (Press Enter)',
    fingersBadge: 'Thumb+Index loop · 3 fingers up',
    howToPerform: 'Touch your thumb tip and index tip into a circle while holding middle, ring, and pinky upright.',
    howItWorks:
      'Requires thumb–index Euclidean pinch ratio < 0.34 paired with extended middle, ring, and pinky joints—distinguishing it cleanly from closed Pinch Tap.',
    defaultAction: 'key_enter',
    configurable: true,
  },
  {
    id: 'Rock_On',
    group: 'single',
    icon: '🤘',
    name: 'Rock Horns (Media Play/Pause)',
    fingersBadge: 'Index + Pinky up · thumb tucked',
    howToPerform: 'Raise your index and pinky fingers straight up while tucking your thumb, middle, and ring fingers.',
    howItWorks:
      'Kinematic finger classifier checks !thumb && index && !middle && !ring && pinky so it never collides with I-Love-You (Paste) or Victory.',
    defaultAction: 'media_play_pause',
    configurable: true,
  },
  {
    id: 'Call_Me',
    group: 'single',
    icon: '🤙',
    name: 'Call Me / Shaka (Next Tab)',
    fingersBadge: 'Thumb + Pinky out · others curled',
    howToPerform: 'Extend your thumb and pinky outward (phone/shaka hand) with index, middle, and ring folded.',
    howItWorks:
      'Measures radial thumb abduction + pinky extension while index, middle, and ring PIP angles remain curled.',
    defaultAction: 'tab_next',
    configurable: true,
  },
  {
    id: 'Pinky_Up',
    group: 'single',
    icon: '🤏',
    name: 'Pinky Only (Cut Selection)',
    fingersBadge: 'Pinky up · others curled',
    howToPerform: 'Raise only your pinky finger vertically with your thumb and other three fingers curled.',
    howItWorks:
      'Isolates solo pinky extension (!thumb && !index && !middle && !ring && pinky) and freezes cursor drift during the hold ring to cut cleanly (Ctrl+X).',
    defaultAction: 'edit_cut',
    configurable: true,
  },
  {
    id: 'Ring_Pinch',
    group: 'single',
    icon: '💍',
    name: 'Thumb + Ring Pinch (Undo)',
    fingersBadge: 'Thumb tip + Ring tip pinch',
    howToPerform: 'Pinch your thumb tip (4) directly to your ring fingertip (16) while holding for the hold ring.',
    howItWorks:
      'Detects normalized thumb-to-ring distance < 0.30 × hand scale while index and middle remain lowered, safely firing Undo (Ctrl+Z).',
    defaultAction: 'edit_undo',
    configurable: true,
  },
  {
    id: 'Pinky_Pinch',
    group: 'single',
    icon: '🪄',
    name: 'Thumb + Pinky Pinch (Mute Audio)',
    fingersBadge: 'Thumb tip + Pinky tip pinch',
    howToPerform: 'Pinch your thumb tip (4) to your pinky fingertip (20) with the remaining fingers relaxed/curled.',
    howItWorks:
      'Evaluates normalized thumb-to-pinky distance < 0.30 × hand scale across !index && !middle && !ring to toggle Mute safely.',
    defaultAction: 'volume_mute',
    configurable: true,
  },

  // ---- BOTH-HAND (DUAL) GESTURES ----
  {
    id: 'TwoHand_Zoom_In',
    group: 'both',
    icon: '👐',
    name: 'Two-Hand Spread (Pinch Out → Zoom In)',
    fingersBadge: '2 hands moving apart',
    howToPerform: 'Show both hands in view and pull them apart smoothly like stretching an image.',
    howItWorks:
      'Measures Euclidean span between Left palm (9) and Right palm (9) smoothed by a One-Euro filter. Each +6.8% span increase advances the anchor and emits Zoom In.',
    defaultAction: 'zoom_in',
    configurable: true,
  },
  {
    id: 'TwoHand_Zoom_Out',
    group: 'both',
    icon: '🙏',
    name: 'Two-Hand Squeeze (Pinch In → Zoom Out)',
    fingersBadge: '2 hands moving closer',
    howToPerform: 'Show both hands apart and bring them closer together smoothly.',
    howItWorks:
      'Measures smoothed inter-palm span; each -6.8% squeeze step triggers Zoom Out without jittery bounces.',
    defaultAction: 'zoom_out',
    configurable: true,
  },
  {
    id: 'TwoHand_DoubleClap',
    group: 'both',
    icon: '👏',
    name: 'Two-Hand Double Clap',
    fingersBadge: '2 quick claps (< 1.5s)',
    howToPerform: 'Clap both hands together twice quickly in front of the camera (also works via Clap Mic!).',
    howItWorks:
      'DoubleClapTracker enforces a state cycle (open > 22% → closed < 17% → open > 22% → closed < 17%) with >= 120ms gap so steady holds never misfire.',
    defaultAction: 'toggle_nodes',
    configurable: true,
  },
  {
    id: 'TwoHand_Overview',
    group: 'both',
    icon: '🙌',
    name: 'Both Palms Open Steady',
    fingersBadge: 'Left Open_Palm + Right Open_Palm',
    howToPerform: 'Hold both open palms steady side-by-side without sliding them apart or together.',
    howItWorks:
      'Requires 4 of 6 frames matching Open_Palm on both hands simultaneously while span stays stable, then fills the hold ring.',
    defaultAction: 'window_scan',
    configurable: true,
  },
  {
    id: 'TwoHand_Fists',
    group: 'both',
    icon: '🤜',
    name: 'Both Fists Closed',
    fingersBadge: 'Left Closed_Fist + Right Closed_Fist',
    howToPerform: 'Make closed fists with both hands and hold for the hold duration.',
    howItWorks:
      'Dual-hand consensus check prevents false triggers; ideal as a deliberate two-hand safety lock/resume switch.',
    defaultAction: 'pause_gestures',
    configurable: true,
  },
  {
    id: 'TwoHand_Victory',
    group: 'both',
    icon: '✌️',
    name: 'Both Peace Signs',
    fingersBadge: 'Left Victory + Right Victory',
    howToPerform: 'Hold 2-finger Peace/Victory signs on both hands simultaneously.',
    howItWorks:
      'Verifies independent 2-finger extension geometry on both left and right skeletons before executing the mapped command.',
    defaultAction: 'screenshot',
    configurable: true,
  },
  {
    id: 'TwoHand_ThumbsUp',
    group: 'both',
    icon: '👍',
    name: 'Both Thumbs Up',
    fingersBadge: 'Left Thumb_Up + Right Thumb_Up',
    howToPerform: 'Give a steady Thumbs Up with both hands at the same time.',
    howItWorks:
      'Confirms dual Thumb_Up classification across 4+ frames to trigger Zoom Reset (100%) or any command you assign.',
    defaultAction: 'zoom_reset',
    configurable: true,
  },
  {
    id: 'TwoHand_ThumbsDown',
    group: 'both',
    icon: '👎',
    name: 'Both Thumbs Down',
    fingersBadge: 'Left Thumb_Down + Right Thumb_Down',
    howToPerform: 'Point thumbs downward with both hands simultaneously.',
    howItWorks:
      'Dual-hand consensus verifies Thumb_Down across both skeletons before stepping down display brightness (or any mapped command).',
    defaultAction: 'brightness_down',
    configurable: true,
  },
  {
    id: 'TwoHand_Pointing',
    group: 'both',
    icon: '☝️',
    name: 'Both Index Fingers Pointing',
    fingersBadge: 'Left Pointing_Up + Right Pointing_Up',
    howToPerform: 'Raise only the index finger upward on both hands at the same time.',
    howItWorks:
      'Matches independent single-index extension on both hands so you can switch to the next OS window cleanly.',
    defaultAction: 'window_next',
    configurable: true,
  },
  {
    id: 'TwoHand_ILoveYou',
    group: 'both',
    icon: '🤟',
    name: 'Both I-Love-You Signs',
    fingersBadge: 'Left ILoveYou + Right ILoveYou',
    howToPerform: 'Show Thumb + Index + Pinky extended on both hands simultaneously.',
    howItWorks:
      'Dual-hand ILoveYou check triggers Ask Dhiyami (Camera) with zero accidental triggers from single-hand paste holds.',
    defaultAction: 'dhiyami_ask',
    configurable: true,
  },
  {
    id: 'TwoHand_Rock',
    group: 'both',
    icon: '🤘',
    name: 'Both Rock Horns',
    fingersBadge: 'Left Rock_On + Right Rock_On',
    howToPerform: 'Hold Index + Pinky upright (thumbs folded) on both hands together.',
    howItWorks:
      'Dual kinematic Rock_On symmetry detection advances media to the next track or runs any command you bind.',
    defaultAction: 'media_next',
    configurable: true,
  },
  {
    id: 'TwoHand_OK',
    group: 'both',
    icon: '👌',
    name: 'Both OK Rings',
    fingersBadge: 'Left OK_Sign + Right OK_Sign',
    howToPerform: 'Form OK rings with both hands simultaneously while keeping 3 fingers upright.',
    howItWorks:
      'Combines dual thumb–index loop verification with 3-finger extension on both hands to toggle window fullscreen safely.',
    defaultAction: 'window_fullscreen',
    configurable: true,
  },
  {
    id: 'TwoHand_CallMe',
    group: 'both',
    icon: '🤙',
    name: 'Both Call Me / Shaka',
    fingersBadge: 'Left Call_Me + Right Call_Me',
    howToPerform: 'Extend thumb + pinky on both hands simultaneously.',
    howItWorks:
      'Verifies dual Shaka geometry on left and right hands to jump back to the previous browser or editor tab.',
    defaultAction: 'tab_prev',
    configurable: true,
  },
  {
    id: 'TwoHand_Stop_Speak',
    group: 'both',
    icon: '🛑',
    name: 'Palm + Fist Guard (Stop Speech)',
    fingersBadge: 'One Open_Palm + One Closed_Fist',
    howToPerform: 'Hold one hand wide open alongside your other hand closed in a firm fist.',
    howItWorks:
      'Asymmetric two-hand guard (Open_Palm + Closed_Fist in either left/right order) acts as an unmistakable emergency silence trigger.',
    defaultAction: 'dhiyami_stop',
    configurable: true,
  },
  {
    id: 'TwoHand_Mouse',
    group: 'both',
    icon: '🎯',
    name: 'Split Dual-Hand Control (Mouse Hand + Activity Hand)',
    fingersBadge: 'Hand 1 Aims ☝️/✋ + Hand 2 Triggers ⚡',
    howToPerform:
      'Point or hold one hand open to aim the cursor at any point on a tab or window, while your second hand pinches to Zoom at that spot, Clicks, Drags, Cuts/Copies/Pastes, Scrolls, or fires any mapped gesture.',
    howItWorks:
      'resolveTwoHandRoles() splits kinematics so Hand 1 locks/moves the One-Euro cursor target (X, Y) and Hand 2 triggers point-targeted zoom, clicks, edits, or swipes centered right on that exact point.',
    defaultAction: 'cursor_click',
    configurable: false,
  },
];
