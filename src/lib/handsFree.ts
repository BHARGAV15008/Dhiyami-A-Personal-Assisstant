/**
 * Hands-free wake-word control logic adapted from OpenUltron for Dhiyami.
 * Supports Dhiyami plus the active companion name (Maya, Aria, Luna).
 */

export interface AutoStartMicInput {
  autoListen: boolean;
  tourOpen: boolean;
  onPhone: boolean;
  alreadyAttempted: boolean;
  micActive: boolean;
}

export function shouldAutoStartMic({
  autoListen,
  tourOpen,
  onPhone,
  alreadyAttempted,
  micActive,
}: AutoStartMicInput): boolean {
  if (!autoListen) return false;
  if (tourOpen || onPhone || alreadyAttempted || micActive) return false;
  return true;
}

export function transcriptStandbyHint(
  autoListen: boolean,
  wakeWord: boolean,
  assistantName = 'Dhiyami',
): string {
  if (autoListen) {
    return wakeWord
      ? `Hands-free is on — say "${assistantName}", then speak.`
      : 'Hands-free is on — speak anytime without pressing a button.';
  }
  return `Tap the mic or enable Hands-free and say "${assistantName}".`;
}

/**
 * Matches a wake word at the start of a recognized phrase and returns the trailing command.
 * Returns null if no wake word was spoken.
 */
export function extractWakeCommand(
  transcript: string,
  extraNames: string[] = [],
): string | null {
  const clean = transcript.trim();
  if (!clean) return null;
  const names = ['dhiyami', 'ultron', 'maya', 'aria', 'luna', ...extraNames.map((n) => n.toLowerCase())];
  const escaped = Array.from(new Set(names)).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`^(?:(?:hey|ok|okay|hi)\\s+)?(?:${escaped.join('|')})[\\s,.!:;-]*(.*)$`, 'i');
  const match = clean.match(re);
  if (!match) return null;
  return (match[1] ?? '').trim();
}
