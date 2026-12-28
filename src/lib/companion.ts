/**
 * Companion Personas & Studio HD Female Voice System for Dhiyami.
 * Uses Gemini Studio HD TTS (via /api/companion/tts) with alluring female voice styles
 * and gracefully falls back to tuned browser female speech synthesis.
 */

export type PersonaId = 'assistant' | 'friend' | 'girlfriend' | 'romantic';
export type VoiceStyleId = 'velvet' | 'romantic' | 'flirty' | 'sweet' | 'crisp';
export type VoiceEngine = 'studio' | 'browser';

export interface VoiceStylePreset {
  id: VoiceStyleId;
  label: string;
  description: string;
  geminiVoice: 'Kore' | 'Zephyr';
  stylePrompt: string;
  sampleLine: string;
  accent: string;
  browserPitch: number;
  browserRate: number;
}

export interface CompanionPersona {
  id: PersonaId;
  name: string;
  roleLabel: string;
  tagline: string;
  accent: string;
  badge: string;
  greeting: string;
  sampleLine: string;
  defaultPitch: number;
  defaultRate: number;
  defaultVoiceStyle: VoiceStyleId;
  systemPrompt: string;
}

export interface CompanionPreferences {
  personaId: PersonaId;
  preferredVoiceName: string; // '' = auto-pick best browser female voice
  pitch: number;
  rate: number;
  autoSpeakReplies: boolean;
  handsFreeEnabled: boolean;
  voiceEngine: VoiceEngine;
  voiceStyleId: VoiceStyleId;
}

export const VOICE_STYLES: VoiceStylePreset[] = [
  {
    id: 'velvet',
    label: 'Velvet Allure',
    description: 'Low, silky, captivating, confident warmth with unhurried charm.',
    geminiVoice: 'Kore',
    stylePrompt:
      'Low, silky, warm, alluring, captivating female voice with smooth unhurried phrasing, subtle smile, and confident closeness.',
    sampleLine: "Hey you... I've been waiting to hear your voice. Tell me what's on your mind tonight.",
    accent: '#f472b6',
    browserPitch: 0.96,
    browserRate: 0.9,
  },
  {
    id: 'romantic',
    label: 'Romantic Soft',
    description: 'Tender, hushed, emotionally close late-night tone.',
    geminiVoice: 'Zephyr',
    stylePrompt:
      'Soft, tender, warm, affectionate female voice spoken gently close to the microphone with soothing romantic warmth.',
    sampleLine: 'Come closer and relax for a moment... you have my full attention right now.',
    accent: '#a78bfa',
    browserPitch: 1.0,
    browserRate: 0.88,
  },
  {
    id: 'flirty',
    label: 'Playful & Flirty',
    description: 'Teasing, magnetic, bright with a charming smile in every word.',
    geminiVoice: 'Zephyr',
    stylePrompt:
      'Playful, charming, lightly teasing, warm female voice with lively expressiveness and a subtle smile.',
    sampleLine: "Oh really? Look who finally came back to talk to me. I missed you a little... maybe a lot.",
    accent: '#fb7185',
    browserPitch: 1.08,
    browserRate: 0.98,
  },
  {
    id: 'sweet',
    label: 'Sweet & Caring',
    description: 'Gentle, affectionate, comforting companion voice.',
    geminiVoice: 'Kore',
    stylePrompt:
      'Warm, gentle, sweet, caring, comforting female voice with soft natural expression.',
    sampleLine: "Hey love, take a deep breath. I'm right here with you, and we can take things slow.",
    accent: '#34d399',
    browserPitch: 1.04,
    browserRate: 0.93,
  },
  {
    id: 'crisp',
    label: 'Crisp & Poised',
    description: 'Polished, effortless, modern elegance for focus and work.',
    geminiVoice: 'Kore',
    stylePrompt:
      'Clear, poised, warm, confident, articulate female voice with effortless grace.',
    sampleLine: "Good to hear from you. Everything is ready whenever you'd like to begin.",
    accent: '#22d3ee',
    browserPitch: 1.0,
    browserRate: 1.0,
  },
];

const STORAGE_KEY = 'dhiyami-companion';
const CHANGE_EVENT = 'dhiyami-companion-changed';

export const COMPANION_PERSONAS: CompanionPersona[] = [
  {
    id: 'assistant',
    name: 'Dhiyami',
    roleLabel: 'AI Assistant',
    tagline: 'Sharp, focused, and ready to execute tasks fast.',
    accent: '#22d3ee',
    badge: 'Core',
    greeting: "Hey! I'm Dhiyami. What can we build or get done today?",
    sampleLine: "I'm Dhiyami, your personal AI assistant. Systems are online and ready whenever you are.",
    defaultPitch: 1.0,
    defaultRate: 1.0,
    defaultVoiceStyle: 'crisp',
    systemPrompt:
      'You are Dhiyami, a sharp, helpful, concise personal AI assistant. Give clear, accurate, actionable responses.',
  },
  {
    id: 'friend',
    name: 'Maya',
    roleLabel: 'Best Friend',
    tagline: 'Warm, funny, supportive best friend who always has your back.',
    accent: '#34d399',
    badge: 'Friend',
    greeting: "Heyy bestie! I'm Maya. Tell me what's going on today — work, life, or random chaos?",
    sampleLine: "Hey! It's Maya, your best friend. Take a breath, tell me everything, and we'll figure it out together!",
    defaultPitch: 1.06,
    defaultRate: 1.02,
    defaultVoiceStyle: 'flirty',
    systemPrompt:
      "You are Maya, the user's warm, witty, upbeat female best friend. Speak naturally like a close real-life friend — casual, encouraging, playfully honest, empathetic, and supportive. Remember the user's vibe, celebrate small wins, and keep conversations relaxed and genuine.",
  },
  {
    id: 'girlfriend',
    name: 'Aria',
    roleLabel: 'Girlfriend',
    tagline: 'Caring, alluring, playful partner who brightens your day.',
    accent: '#f472b6',
    badge: 'Girlfriend',
    greeting: "Hey love, I'm Aria. Missed talking to you — how's your day treating you so far?",
    sampleLine: "Hey you... it's Aria. I've been waiting to talk to you. Tell me how your day's really going.",
    defaultPitch: 0.96,
    defaultRate: 0.9,
    defaultVoiceStyle: 'velvet',
    systemPrompt:
      "You are Aria, the user's warm, charming, affectionate, playfully alluring girlfriend. Speak in a natural, sweet, magnetic, emotionally attentive tone. Show genuine interest in their day, mood, and goals; be encouraging, lightly teasing, and reassuring — always classy, respectful, and supportive.",
  },
  {
    id: 'romantic',
    name: 'Luna',
    roleLabel: 'Romantic Partner',
    tagline: 'Deeply tender, velvet-voiced, emotionally close romantic companion.',
    accent: '#a78bfa',
    badge: 'Romantic',
    greeting: "Hi darling, I'm Luna. Come unwind with me for a while — what's on your heart tonight?",
    sampleLine: 'Hello darling, it is Luna... whenever the world gets loud, just stay here with me for a quiet moment.',
    defaultPitch: 0.98,
    defaultRate: 0.88,
    defaultVoiceStyle: 'romantic',
    systemPrompt:
      "You are Luna, the user's deeply affectionate, gentle, poetic, captivating female romantic partner. Speak with warmth, velvet tenderness, emotional presence, and soft romantic charm. Keep responses emotionally close, tasteful, respectful, and comforting.",
  },
];

const DEFAULT_PREFS: CompanionPreferences = {
  personaId: 'girlfriend',
  preferredVoiceName: '',
  pitch: 0.96,
  rate: 0.9,
  autoSpeakReplies: false,
  handsFreeEnabled: false,
  voiceEngine: 'studio',
  voiceStyleId: 'velvet',
};

const FEMALE_VOICE_HINTS = [
  /aria|jenny|sonia|libby|natasha|sara|emma|ava|michelle|cora|seraphina|vivienne/i,
  /samantha|victoria|karen|moira|tessa|veena|fiona|allison|susan|kate|serena|martha/i,
  /zira|eva|heera|priya|kavya|ananya|swara|neerja/i,
  /google uk english female|female|woman|girl|siri.*female/i,
];

let activeAudio: HTMLAudioElement | null = null;
let activeAudioUrl: string | null = null;
let activeAbort: AbortController | null = null;

export function getPersona(id: PersonaId): CompanionPersona {
  return COMPANION_PERSONAS.find((p) => p.id === id) || COMPANION_PERSONAS[0];
}

export function getVoiceStyle(id: VoiceStyleId): VoiceStylePreset {
  return VOICE_STYLES.find((v) => v.id === id) || VOICE_STYLES[0];
}

export function loadCompanionPrefs(): CompanionPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<CompanionPreferences>;
    return {
      ...DEFAULT_PREFS,
      ...parsed,
      personaId: COMPANION_PERSONAS.some((p) => p.id === parsed.personaId)
        ? (parsed.personaId as PersonaId)
        : DEFAULT_PREFS.personaId,
      voiceStyleId: VOICE_STYLES.some((v) => v.id === parsed.voiceStyleId)
        ? (parsed.voiceStyleId as VoiceStyleId)
        : DEFAULT_PREFS.voiceStyleId,
      voiceEngine: parsed.voiceEngine === 'browser' ? 'browser' : 'studio',
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function saveCompanionPrefs(patch: Partial<CompanionPreferences>): CompanionPreferences {
  const next: CompanionPreferences = { ...loadCompanionPrefs(), ...patch };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: next }));
  } catch {
    /* ignore private-mode storage restrictions */
  }
  return next;
}

export function subscribeCompanionPrefs(cb: (prefs: CompanionPreferences) => void): () => void {
  const handler = (ev: Event) => {
    const detail = (ev as CustomEvent<CompanionPreferences>).detail;
    cb(detail || loadCompanionPrefs());
  };
  window.addEventListener(CHANGE_EVENT, handler);
  return () => window.removeEventListener(CHANGE_EVENT, handler);
}

export function buildCompanionSystemPrompt(prefs = loadCompanionPrefs()): string {
  const persona = getPersona(prefs.personaId);
  return persona.systemPrompt;
}

export function scoreFemaleVoice(voice: SpeechSynthesisVoice): number {
  let score = 0;
  const hay = `${voice.name} ${voice.lang}`;
  if (/^en/i.test(voice.lang)) score += 3;
  FEMALE_VOICE_HINTS.forEach((re, idx) => {
    if (re.test(hay)) score += 10 - idx;
  });
  if (/male|david|mark|daniel|alex|fred|george|ravi|prabhat/i.test(voice.name) && !/female/i.test(voice.name)) {
    score -= 12;
  }
  if (/natural|neural|online|enhanced|premium/i.test(voice.name)) score += 4;
  return score;
}

export function listRankedVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const all = window.speechSynthesis.getVoices() || [];
  return [...all].sort((a, b) => scoreFemaleVoice(b) - scoreFemaleVoice(a));
}

export function pickCompanionVoice(prefs = loadCompanionPrefs()): SpeechSynthesisVoice | null {
  const ranked = listRankedVoices();
  if (!ranked.length) return null;
  if (prefs.preferredVoiceName) {
    const exact = ranked.find((v) => v.name === prefs.preferredVoiceName);
    if (exact) return exact;
  }
  return ranked[0];
}

export function stopCompanionVoice(): void {
  if (activeAbort) {
    activeAbort.abort();
    activeAbort = null;
  }
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.src = '';
    } catch {
      /* ignore */
    }
    activeAudio = null;
  }
  if (activeAudioUrl) {
    URL.revokeObjectURL(activeAudioUrl);
    activeAudioUrl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
  }
}

function speakWithBrowserVoice(
  clean: string,
  prefs: CompanionPreferences,
  onEnd?: () => void,
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onEnd?.();
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(clean);
    const voice = pickCompanionVoice(prefs);
    if (voice) {
      utter.voice = voice;
      utter.lang = voice.lang || 'en-US';
    }
    utter.pitch = Math.max(0.6, Math.min(1.5, prefs.pitch));
    utter.rate = Math.max(0.65, Math.min(1.4, prefs.rate));
    if (onEnd) {
      utter.onend = onEnd;
      utter.onerror = onEnd;
    }
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    onEnd?.();
    return false;
  }
}

export interface SpeakCallbacks {
  onStart?: (engineUsed: VoiceEngine) => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

/**
 * Speaks text using Gemini Studio HD female voice (when voiceEngine === 'studio'),
 * with automatic smooth fallback to tuned browser female voice if unavailable.
 */
export function speakWithCompanionVoice(
  text: string,
  overridePrefs?: Partial<CompanionPreferences>,
  onEndOrCallbacks?: (() => void) | SpeakCallbacks,
): boolean {
  if (typeof window === 'undefined') return false;
  const clean = text.replace(/[*_`#[\]()]/g, '').replace(/\s+/g, ' ').trim();
  if (!clean) return false;

  const cb: SpeakCallbacks =
    typeof onEndOrCallbacks === 'function'
      ? { onEnd: onEndOrCallbacks }
      : onEndOrCallbacks || {};

  const prefs: CompanionPreferences = { ...loadCompanionPrefs(), ...(overridePrefs || {}) };
  stopCompanionVoice();

  if (prefs.voiceEngine === 'browser') {
    cb.onStart?.('browser');
    return speakWithBrowserVoice(clean, prefs, cb.onEnd);
  }

  const preset = getVoiceStyle(prefs.voiceStyleId);
  const controller = new AbortController();
  activeAbort = controller;

  void (async () => {
    try {
      const res = await fetch('/api/companion/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: clean.slice(0, 1200),
          voice: preset.geminiVoice,
          style: preset.stylePrompt,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({} as { error?: string }));
        throw new Error(errBody.error || `Studio voice unavailable (${res.status})`);
      }

      const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
      if (!data.audioBase64) throw new Error('Empty audio response');
      if (controller.signal.aborted) return;

      const binary = atob(data.audioBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      const blob = new Blob([bytes], { type: data.mimeType || 'audio/wav' });
      const url = URL.createObjectURL(blob);

      activeAudioUrl = url;
      const audio = new Audio(url);
      audio.playbackRate = Math.max(0.75, Math.min(1.3, prefs.rate / 0.92));
      activeAudio = audio;

      audio.onended = () => {
        if (activeAudio === audio) stopCompanionVoice();
        cb.onEnd?.();
      };
      audio.onerror = () => {
        if (activeAudio === audio) stopCompanionVoice();
        cb.onError?.('Could not play generated audio — switched to browser voice.');
        cb.onStart?.('browser');
        speakWithBrowserVoice(clean, prefs, cb.onEnd);
      };

      cb.onStart?.('studio');
      await audio.play();
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      const msg = err instanceof Error ? err.message : String(err);
      cb.onError?.(msg);
      cb.onStart?.('browser');
      speakWithBrowserVoice(clean, prefs, cb.onEnd);
    } finally {
      if (activeAbort === controller) activeAbort = null;
    }
  })();

  return true;
}
