/**
 * Language detection adapted from OpenUltron.
 * Keeps replies aligned with the user's latest message language (English, Hindi, Hinglish, or other scripts).
 */

const HINGLISH =
  /\b(kya|kyu|kyun|kyon|hai|hain|nahi|nahin|mujhe|mera|meri|mere|tum|tumhara|aap|aapka|kaise|kaisa|kaun|kahan|kab|karo|karna|kar|raha|rahi|rahe|batao|bata|chahiye|accha|acha|theek|thik|haan|abhi|yaar|bhai|kitna|kitne|aur|mein|hoon|gaya|dikhao|chalao|kholo|bolo|suno|aaj|kal|mausam)\b/gi;

export function isHindi(text: string): boolean {
  const words = text.match(/[\p{L}\p{M}]+/gu) ?? [];
  if (!words.length) return false;
  const deva = words.filter((w) => /[\u0900-\u097f]/.test(w)).length;
  return deva > 0 && deva >= words.length / 3;
}

export function replyIn(said: string, lang = 'en'): string {
  if (!/^en/i.test(lang)) return '';
  const words = said.match(/[\p{L}\p{M}]+/gu) ?? [];
  if (!words.length) return '';
  const hinglish = said.match(HINGLISH)?.length ?? 0;
  if (
    isHindi(said) ||
    (hinglish >= 2 && hinglish >= words.length / 4) ||
    (hinglish === 1 && words.length <= 3)
  ) {
    return 'The user spoke Hindi/Hinglish: reply naturally in simple Hindi or Hinglish.';
  }
  if (words.some((w) => /[^\p{Script=Latin}\p{M}\u0900-\u097f]/u.test(w))) {
    return 'Reply in the same language as the user’s last message.';
  }
  return '';
}
