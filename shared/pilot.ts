export type PilotActionKind =
  | 'move'
  | 'air_click'
  | 'air_double_click'
  | 'air_right_click'
  | 'type_text'
  | 'hotkey'
  | 'scroll_up'
  | 'scroll_down'
  | 'open_url'
  | 'wait';

export interface PilotStep {
  id: string;
  action: PilotActionKind;
  label: string;
  args: Record<string, unknown>;
  risky: boolean;
  status: 'pending' | 'awaiting_confirm' | 'done' | 'skipped' | 'stopped' | 'error';
  detail?: string;
}

export interface PilotPlan {
  goal: string;
  summary: string;
  steps: PilotStep[];
  requiresConfirmation: boolean;
  source: 'ai' | 'local_fast';
}

const RISKY_KEYWORDS =
  /\b(post|tweet|send|submit|delete|remove|drop|buy|purchase|checkout|pay|transfer|publish|uninstall|format|shutdown|reboot)\b/i;

export function isRiskyPilotAction(label: string, action: PilotActionKind, args: Record<string, unknown>): boolean {
  if (RISKY_KEYWORDS.test(label)) return true;
  if (action === 'type_text' && typeof args.text === 'string' && RISKY_KEYWORDS.test(args.text)) {
    return true;
  }
  if (action === 'hotkey' && typeof args.keys === 'string' && /\b(delete|backspace)\b/i.test(args.keys)) {
    return true;
  }
  return false;
}

function makeStep(
  idx: number,
  action: PilotActionKind,
  label: string,
  args: Record<string, unknown> = {}
): PilotStep {
  return {
    id: `pilot-step-${idx + 1}`,
    action,
    label,
    args,
    risky: isRiskyPilotAction(label, action, args),
    status: 'pending',
  };
}

/**
 * Deterministic <5ms local Pilot planner for common OS & browser commands
 * (inspired by OpenUltron's instant Pilot fast-path).
 */
export function buildLocalPilotPlan(goal: string): PilotPlan {
  const clean = goal.trim();
  const lower = clean.toLowerCase();
  const steps: PilotStep[] = [];

  if (!clean) {
    return {
      goal: '',
      summary: 'Enter a goal for Pilot Mode.',
      steps: [],
      requiresConfirmation: false,
      source: 'local_fast',
    };
  }

  // Open URL / popular site shortcuts
  const urlMatch = clean.match(/https?:\/\/[^\s]+/i);
  if (urlMatch) {
    steps.push(makeStep(steps.length, 'open_url', `Open ${urlMatch[0]}`, { url: urlMatch[0] }));
  } else if (/\byoutube\b/.test(lower)) {
    const queryMatch = clean.match(/(?:play|search|watch)\s+(.+)$/i);
    const q = queryMatch?.[1]?.trim();
    const url = q
      ? `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`
      : 'https://www.youtube.com';
    steps.push(makeStep(steps.length, 'open_url', q ? `Search YouTube for "${q}"` : 'Open YouTube', { url }));
  } else if (/\bgoogle\b/.test(lower)) {
    const queryMatch = clean.match(/(?:search|for|about)\s+(.+)$/i);
    const q = queryMatch?.[1]?.trim();
    const url = q ? `https://www.google.com/search?q=${encodeURIComponent(q)}` : 'https://www.google.com';
    steps.push(makeStep(steps.length, 'open_url', q ? `Search Google for "${q}"` : 'Open Google', { url }));
  } else if (/\bgithub\b/.test(lower)) {
    steps.push(makeStep(steps.length, 'open_url', 'Open GitHub', { url: 'https://github.com' }));
  }

  // Typing
  const typeMatch = clean.match(/(?:type|write)\s+["']?([^"']+)["']?$/i);
  if (typeMatch && !/\byoutube\b|\bgoogle\b/.test(lower)) {
    const text = typeMatch[1].trim();
    steps.push(makeStep(steps.length, 'type_text', `Type "${text.slice(0, 40)}"`, { text }));
  }

  // Window switching first, then clipboard & scroll actions
  if (/\bswitch window|alt tab|next window\b/.test(lower)) {
    steps.push(makeStep(steps.length, 'hotkey', 'Switch active window (Alt+Tab)', { action: 'window_switch' }));
  }
  if (/\bselect all\b/.test(lower)) steps.push(makeStep(steps.length, 'hotkey', 'Select all (Ctrl+A)', { action: 'edit_select_all' }));
  if (/\bcopy\b/.test(lower)) steps.push(makeStep(steps.length, 'hotkey', 'Copy selection (Ctrl+C)', { action: 'edit_copy' }));
  if (/\bcut\b/.test(lower)) steps.push(makeStep(steps.length, 'hotkey', 'Cut selection (Ctrl+X)', { action: 'edit_cut' }));
  if (/\bpaste\b/.test(lower)) steps.push(makeStep(steps.length, 'hotkey', 'Paste clipboard (Ctrl+V)', { action: 'edit_paste' }));
  if (/\bundo\b/.test(lower)) steps.push(makeStep(steps.length, 'hotkey', 'Undo last action (Ctrl+Z)', { action: 'edit_undo' }));
  if (/\bscroll down\b/.test(lower)) steps.push(makeStep(steps.length, 'scroll_down', 'Scroll down', {}));
  if (/\bscroll up\b/.test(lower)) steps.push(makeStep(steps.length, 'scroll_up', 'Scroll up', {}));
  if (/\bdouble click\b/.test(lower)) steps.push(makeStep(steps.length, 'air_double_click', 'Double click at cursor', {}));
  else if (/\bright click\b/.test(lower)) steps.push(makeStep(steps.length, 'air_right_click', 'Right click at cursor', {}));
  else if (/\bclick\b/.test(lower)) steps.push(makeStep(steps.length, 'air_click', 'Click at cursor', {}));

  // Fallback generic pause + click if nothing matched
  if (steps.length === 0) {
    steps.push(makeStep(0, 'wait', `Prepare Pilot for: ${clean.slice(0, 60)}`, { ms: 250 }));
  }

  return {
    goal: clean,
    summary: `Planned ${steps.length} step${steps.length === 1 ? '' : 's'} for "${clean.slice(0, 64)}"`,
    steps,
    requiresConfirmation: steps.some((s) => s.risky),
    source: 'local_fast',
  };
}
