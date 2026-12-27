export interface WakeMatchResult {
  woken: boolean;
  phrase: string;
  trailingCommand: string;
}

const WAKE_RE =
  /\b(?:(?:hey|hi|hello|ok|okay|wake\s+up|yo|please)\s+)?(dhiyami|dhiyame|diyami|dhyami|diya\s+mi|dhiya\s+mi|ultron|open\s*ultron|maya|aanya|aria|sora)\b[,.!?:;\s]*(.*)$/i;

/**
 * Matches spoken transcripts for calling "Dhiyami" (including common speech-recognition
 * phonetic variants) and extracts any command spoken immediately after the wake word.
 */
export function matchWakeWord(transcript: string): WakeMatchResult {
  const cleaned = transcript.trim();
  if (!cleaned) {
    return { woken: false, phrase: '', trailingCommand: '' };
  }
  const match = WAKE_RE.exec(cleaned);
  if (!match) {
    return { woken: false, phrase: '', trailingCommand: '' };
  }
  const trailingCommand = (match[2] ?? '').trim().replace(/^[,.!?:;\s]+/, '');
  return {
    woken: true,
    phrase: match[0].slice(0, match[0].length - (match[2]?.length ?? 0)).trim(),
    trailingCommand,
  };
}

export function getWakeGreeting(localHour?: number): string {
  const hour = localHour ?? new Date().getHours();
  if (hour >= 5 && hour < 12) return 'Good morning. I am awake.';
  if (hour >= 12 && hour < 17) return 'Good afternoon. I am awake.';
  if (hour >= 17 && hour < 22) return 'Good evening. I am awake.';
  return 'I am awake and ready.';
}

export type WakeRouteTarget =
  | 'overview'
  | 'assistant'
  | 'startup'
  | 'career'
  | 'security'
  | 'agents'
  | 'learning'
  | 'tasks'
  | 'tools'
  | 'workflows'
  | 'gestures'
  | 'desktop'
  | 'pc'
  | 'settings';

export function resolveWakeNavigation(command: string): WakeRouteTarget | null {
  const q = command.trim().toLowerCase();
  if (!q) return null;
  if (/^(?:open|go to|show)\s+(?:the\s+)?startup\b/.test(q) || q === 'startup hub') return 'startup';
  if (/^(?:open|go to|show)\s+(?:the\s+)?(?:career|portfolio|jobs|freelance)\b/.test(q)) return 'career';
  if (/^(?:open|go to|show)\s+(?:the\s+)?security\b/.test(q)) return 'security';
  if (/^(?:open|go to|show)\s+(?:the\s+)?(?:overview|home|dashboard)\b/.test(q)) return 'overview';
  if (/^(?:open|go to|show)\s+(?:the\s+)?agents?\b/.test(q)) return 'agents';
  if (/^(?:open|go to|show)\s+(?:the\s+)?(?:self[- ]?learning|learning)\b/.test(q)) return 'learning';
  if (/^(?:open|go to|show)\s+(?:the\s+)?(?:tasks?|approvals?)\b/.test(q)) return 'tasks';
  if (/^(?:open|go to|show)\s+(?:the\s+)?tools?\b/.test(q)) return 'tools';
  if (/^(?:open|go to|show)\s+(?:the\s+)?workflows?\b/.test(q)) return 'workflows';
  if (/^(?:open|go to|show)\s+(?:the\s+)?(?:hand\s+)?gestures?\b/.test(q)) return 'gestures';
  if (/^(?:open|go to|show)\s+(?:the\s+)?(?:os\s+)?desktop\b/.test(q)) return 'desktop';
  if (/^(?:open|go to|show)\s+(?:the\s+)?(?:pc\s+scan|screen\s+scan)\b/.test(q)) return 'pc';
  if (/^(?:open|go to|show)\s+(?:the\s+)?assistant\b/.test(q)) return 'assistant';
  if (/^(?:open|go to|show)\s+(?:the\s+)?(?:settings?|secrets?|api\s*keys?)\b/.test(q)) return 'settings';
  return null;
}
