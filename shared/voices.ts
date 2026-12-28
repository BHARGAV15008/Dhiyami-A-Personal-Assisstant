import type { AssistantVoice, VoiceProfile, VoiceProvider } from './types';

export const VOICE_PROVIDER_LABELS: Record<VoiceProvider, string> = {
  builtin: 'Built-in',
  cloned_audio: 'Cloned from audio',
  elevenlabs: 'ElevenLabs',
  fish_audio: 'Fish Audio',
  huggingface: 'Hugging Face',
  audio_url: 'Audio URL',
};

export const DHIYAMI_SIGNATURE_VOICE_ID = 'dhiyami-signature';
export const DEFAULT_VOICE_ID = DHIYAMI_SIGNATURE_VOICE_ID;
export const DEFAULT_ASSISTANT_VOICE: AssistantVoice = 'Kore';

export const DHIYAMI_MULTILINGUAL_FEMALE_DIRECTIVE =
  'Speak strictly as a natural, mature, warm, attractive woman with a smooth velvet alto voice and graceful feminine cadence in whatever language the text is written — Hindi, Hinglish, Marathi, Gujarati, Bengali, Tamil, Telugu, Punjabi, Urdu, Arabic, Spanish, French, German, Japanese, Korean, Chinese, or English. Keep pronunciation native and effortless for that language; never sound male, robotic, shrill, or rushed.';

export interface SpeechLanguageOption {
  code: string;
  label: string;
  previewText?: string;
}

export const SUPPORTED_SPEECH_LANGUAGES: SpeechLanguageOption[] = [
  { code: 'auto', label: 'Auto (all languages)' },
  { code: 'hi-IN', label: 'Hindi / Hinglish', previewText: 'नमस्ते, मैं धियामी हूँ। मैं आपकी मदद के लिए तैयार हूँ।' },
  { code: 'en-IN', label: 'English (India)' },
  { code: 'en-US', label: 'English (US)' },
  { code: 'mr-IN', label: 'Marathi', previewText: 'नमस्कार, मी धियामी आहे. मी तुमच्या मदतीसाठी तयार आहे.' },
  { code: 'bn-IN', label: 'Bengali', previewText: 'নমস্কার, আমি ধিয়ামি। আমি আপনাকে সাহায্য করতে প্রস্তুত।' },
  { code: 'gu-IN', label: 'Gujarati', previewText: 'નમસ્તે, હું ધિયામી છું. હું તમારી મદદ માટે તૈયાર છું.' },
  { code: 'ta-IN', label: 'Tamil', previewText: 'வணக்கம், நான் தியாமி. உங்களுக்கு உதவத் தயாராக உள்ளேன்.' },
  { code: 'te-IN', label: 'Telugu', previewText: 'నమస్కారం, నేను ధియామి. మీకు సహాయం చేయడానికి సిద్ధంగా ఉన్నాను.' },
  { code: 'kn-IN', label: 'Kannada' },
  { code: 'ml-IN', label: 'Malayalam' },
  { code: 'pa-IN', label: 'Punjabi', previewText: 'ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ, ਮੈਂ ਧਿਆਮੀ ਹਾਂ। ਮੈਂ ਤੁਹਾਡੀ ਮਦਦ ਲਈ ਤਿਆਰ ਹਾਂ।' },
  { code: 'ur-PK', label: 'Urdu' },
  { code: 'ar-XA', label: 'Arabic', previewText: 'مرحبًا، أنا ذيامي. أنا جاهزة لمساعدتك.' },
  { code: 'es-ES', label: 'Spanish', previewText: 'Hola, soy Dhiyami. Estoy lista para ayudarte.' },
  { code: 'fr-FR', label: 'French', previewText: 'Bonjour, je suis Dhiyami. Je suis prête à vous aider.' },
  { code: 'de-DE', label: 'German', previewText: 'Hallo, ich bin Dhiyami. Ich bin bereit, dir zu helfen.' },
  { code: 'pt-BR', label: 'Portuguese', previewText: 'Olá, eu sou Dhiyami. Estou pronta para ajudar você.' },
  { code: 'it-IT', label: 'Italian', previewText: 'Ciao, sono Dhiyami. Sono pronta ad aiutarti.' },
  { code: 'ru-RU', label: 'Russian', previewText: 'Привет, я Дхиями. Я готова помочь вам.' },
  { code: 'ja-JP', label: 'Japanese', previewText: 'こんにちは、ディヤミです。いつでもお手伝いします。' },
  { code: 'ko-KR', label: 'Korean', previewText: '안녕하세요, 디야미입니다. 언제든지 도와드릴게요.' },
  { code: 'cmn-CN', label: 'Chinese (Mandarin)', previewText: '你好，我是 Dhiyami。我随时准备好为你提供帮助。' },
];

const HINGLISH_MARKERS = new Set([
  'namaste', 'shukriya', 'dhanyawad', 'kaise', 'kaisi', 'kaisa', 'kya', 'karo', 'karein', 'karna',
  'nahi', 'nahin', 'mera', 'meri', 'mere', 'aap', 'aapka', 'aapki', 'aapke', 'tum', 'tumhara',
  'hum', 'humara', 'bahut', 'accha', 'acha', 'theek', 'thik', 'ladki', 'batao', 'bataiye', 'samajh',
  'matlab', 'abhi', 'zaroor', 'bilkul', 'kyun', 'kyunki', 'lekin', 'aur', 'mein', 'hoon', 'hun',
  'hai', 'hain', 'tha', 'thi', 'hoga', 'hogi', 'raha', 'rahi', 'suno', 'dekho', 'chalo', 'yaar',
  'dost', 'kaam', 'ghar', 'paise', 'paisa', 'kuch', 'sab', 'ji', 'madad', 'taiyar', 'bhai',
]);

/**
 * Detects the dominant spoken language (BCP-47 tag) from text script or Hinglish vocabulary
 * so Dhiyami speaks with native pronunciation across all languages.
 */
export function detectSpeechLanguage(text: string): string {
  const sample = (text || '').trim();
  if (!sample) return 'en-US';

  if (/[\u0980-\u09FF]/.test(sample)) return 'bn-IN';
  if (/[\u0A00-\u0A7F]/.test(sample)) return 'pa-IN';
  if (/[\u0A80-\u0AFF]/.test(sample)) return 'gu-IN';
  if (/[\u0B80-\u0BFF]/.test(sample)) return 'ta-IN';
  if (/[\u0C00-\u0C7F]/.test(sample)) return 'te-IN';
  if (/[\u0C80-\u0CFF]/.test(sample)) return 'kn-IN';
  if (/[\u0D00-\u0D7F]/.test(sample)) return 'ml-IN';
  if (/[\u0900-\u0963\u0966-\u097F]/.test(sample)) {
    // Distinguish Marathi-specific characters (ळ / ऱ / ॲ / ऑ)
    if (/[ळऱॲऑ]/.test(sample)) return 'mr-IN';
    return 'hi-IN';
  }
  if (/[\u0600-\u06FF]/.test(sample)) {
    // Urdu-specific extended Arabic letters
    if (/[ٹڈڑںےہپچژگ]/.test(sample)) return 'ur-PK';
    return 'ar-XA';
  }
  if (/[\u3040-\u30FF]/.test(sample)) return 'ja-JP';
  if (/[\uAC00-\uD7AF]/.test(sample)) return 'ko-KR';
  if (/[\u4E00-\u9FFF]/.test(sample)) return 'cmn-CN';
  if (/[\u0400-\u04FF]/.test(sample)) return 'ru-RU';

  // Romanized Hinglish detection
  const words = sample.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  let hinglishHits = 0;
  let strongHit = false;
  for (const w of words) {
    if (HINGLISH_MARKERS.has(w)) {
      hinglishHits += 1;
      if (w === 'namaste' || w === 'shukriya' || w === 'dhanyawad' || w === 'ladki' || w === 'bataiye') {
        strongHit = true;
      }
    }
  }
  if (strongHit || hinglishHits >= 2) return 'hi-IN';

  // Lightweight accented Latin cues
  if (/[ñ¿¡]/i.test(sample) || /\b(hola|gracias|por favor|cómo|estoy|buenos días)\b/i.test(sample)) {
    return 'es-ES';
  }
  if (/[œçàâêîôû]/i.test(sample) || /\b(bonjour|merci|comment|je suis|prête)\b/i.test(sample)) {
    return 'fr-FR';
  }
  if (/[äöüß]/i.test(sample) || /\b(hallo|danke|ich bin|hilfe|guten tag)\b/i.test(sample)) {
    return 'de-DE';
  }
  if (/[ãõ]/i.test(sample) || /\b(olá|obrigado|obrigada|você|pronta)\b/i.test(sample)) {
    return 'pt-BR';
  }
  if (/\b(ciao|grazie|sono|pronta|buongiorno)\b/i.test(sample)) {
    return 'it-IT';
  }

  return 'en-US';
}

export function resolveSpeechLanguage(text: string, preferredLanguage?: string): string {
  const pref = (preferredLanguage ?? '').trim();
  if (pref && pref.toLowerCase() !== 'auto') {
    return pref;
  }
  return detectSpeechLanguage(text);
}

export const DHIYAMI_SIGNATURE_VOICE: VoiceProfile = {
  id: DHIYAMI_SIGNATURE_VOICE_ID,
  name: 'Dhiyami',
  provider: 'builtin',
  baseVoice: 'Kore',
  stylePrompt:
    `Mature, warm, attractive woman in her mid-30s with a smooth velvet alto voice, natural warmth, poised confidence, unhurried graceful cadence, rich resonance, and clear effortless articulation. ${DHIYAMI_MULTILINGUAL_FEMALE_DIRECTIVE}`,
  description: 'Signature mature, warm woman voice — Hindi, Hinglish, English & all languages',
  language: 'auto',
  tags: ['signature', 'woman', 'mature', 'all languages', 'warm'],
  isBuiltin: true,
  createdAt: '2026-01-01T00:00:00.000Z',
};

export const BUILTIN_VOICE_PROFILES: VoiceProfile[] = [
  {
    id: 'builtin-charon',
    name: 'Charon',
    provider: 'builtin',
    baseVoice: 'Charon',
    stylePrompt: 'Calm, articulate, composed baritone with steady executive pacing',
    description: 'Calm baritone — ideal for briefings and technical reviews',
    language: 'en-US',
    isBuiltin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin-fenrir',
    name: 'Fenrir',
    provider: 'builtin',
    baseVoice: 'Fenrir',
    stylePrompt: 'Direct, crisp, confident delivery with focused energy',
    description: 'Direct & confident — great for incident command and fast answers',
    language: 'en-US',
    isBuiltin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin-kore',
    name: 'Kore',
    provider: 'builtin',
    baseVoice: 'Kore',
    stylePrompt: 'Clear, polished, crisp articulation with poised warmth',
    description: 'Crisp & clear — ideal for explanations and documentation',
    language: 'en-US',
    isBuiltin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin-zephyr',
    name: 'Zephyr',
    provider: 'builtin',
    baseVoice: 'Zephyr',
    stylePrompt: 'Warm, relaxed, natural conversational tone with gentle cadence',
    description: 'Warm & relaxed — ideal for casual everyday conversation',
    language: 'en-US',
    isBuiltin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin-puck',
    name: 'Puck',
    provider: 'builtin',
    baseVoice: 'Puck',
    stylePrompt: 'Bright, upbeat, energetic pacing with friendly expressiveness',
    description: 'Bright & energetic — great for brainstorming and quick banter',
    language: 'en-US',
    isBuiltin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

export const DHIYAMI_COMPANION_VOICES: VoiceProfile[] = [
  {
    id: 'dhiyami-friend',
    name: 'Riya · Best Friend',
    provider: 'builtin',
    baseVoice: 'Zephyr',
    stylePrompt:
      `Young, lively, warm woman with a natural smiling voice — sounds like a loyal, witty best friend laughing, chatting casually, and cheering you on. ${DHIYAMI_MULTILINGUAL_FEMALE_DIRECTIVE}`,
    description: 'Cheerful, witty best-friend female voice — Hindi, Hinglish, English & all languages',
    language: 'auto',
    tags: ['female', 'friend', 'warm', 'playful', 'all languages'],
    isBuiltin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'dhiyami-partner',
    name: 'Aanya · Partner',
    provider: 'builtin',
    baseVoice: 'Kore',
    stylePrompt:
      `Warm, soft, affectionate woman with a gentle velvet tone, intimate calm pacing, tender smile, and deeply caring cadence — like a loving, supportive romantic partner checking in on you. ${DHIYAMI_MULTILINGUAL_FEMALE_DIRECTIVE}`,
    description: 'Soft, affectionate romantic partner female voice — works across all languages',
    language: 'auto',
    tags: ['female', 'partner', 'affectionate', 'soft', 'all languages'],
    isBuiltin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'dhiyami-velvet',
    name: 'Naina · Velvet',
    provider: 'builtin',
    baseVoice: 'Kore',
    stylePrompt:
      `Alluring, poised, confident mature woman with a silky velvet alto voice, warm charismatic resonance, smooth unhurried phrasing, subtle playful smile, and captivating natural charm — graceful and magnetic without ever sounding robotic or rushed. ${DHIYAMI_MULTILINGUAL_FEMALE_DIRECTIVE}`,
    description: 'Silky, alluring, confident velvet female voice — captivating across Hindi, Hinglish, English & all languages',
    language: 'auto',
    tags: ['female', 'velvet', 'alluring', 'attractive', 'mature', 'all languages'],
    isBuiltin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'dhiyami-confidante',
    name: 'Meera · Confidante',
    provider: 'builtin',
    baseVoice: 'Zephyr',
    stylePrompt:
      `Calm, gentle, deeply empathetic woman with a soothing, comforting, unhurried late-night voice that feels peaceful, patient, and genuinely reassuring. ${DHIYAMI_MULTILINGUAL_FEMALE_DIRECTIVE}`,
    description: 'Gentle, comforting confidante female voice — ideal for relaxing & deep talks',
    language: 'auto',
    tags: ['female', 'calm', 'empathetic', 'soothing', 'all languages'],
    isBuiltin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

export const ALL_DEFAULT_VOICE_PROFILES: VoiceProfile[] = [
  DHIYAMI_SIGNATURE_VOICE,
  ...DHIYAMI_COMPANION_VOICES,
  ...BUILTIN_VOICE_PROFILES,
];

export interface ParsedExternalVoiceRef {
  ok: true;
  provider: Exclude<VoiceProvider, 'builtin' | 'cloned_audio'>;
  id: string;
  canonicalUrl?: string;
}

export interface ParsedExternalVoiceError {
  ok: false;
  error: string;
}

/**
 * Extracts a clean voice/model ID or validated URL from popular voice library sites.
 */
export function parseExternalVoiceRef(
  provider: Exclude<VoiceProvider, 'builtin' | 'cloned_audio'>,
  rawInput: string
): ParsedExternalVoiceRef | ParsedExternalVoiceError {
  const input = rawInput.trim();
  if (!input) {
    return { ok: false, error: 'Please paste a voice ID or URL.' };
  }

  if (provider === 'elevenlabs') {
    // Share URL format: https://elevenlabs.io/app/voice-lab/share/<id>/<voiceId>
    const shareMatch = input.match(/elevenlabs\.io\/app\/voice-lab\/share\/[^/]+\/([A-Za-z0-9]{10,40})/i);
    if (shareMatch) {
      return {
        ok: true,
        provider,
        id: shareMatch[1],
        canonicalUrl: `https://elevenlabs.io/app/voice-library?voice_id=${shareMatch[1]}`,
      };
    }
    const queryMatch = input.match(/[?&]voice_id=([A-Za-z0-9]{10,40})/i);
    if (queryMatch) {
      return {
        ok: true,
        provider,
        id: queryMatch[1],
        canonicalUrl: `https://elevenlabs.io/app/voice-library?voice_id=${queryMatch[1]}`,
      };
    }
    if (/^[A-Za-z0-9]{10,40}$/.test(input)) {
      return {
        ok: true,
        provider,
        id: input,
        canonicalUrl: `https://elevenlabs.io/app/voice-library?voice_id=${input}`,
      };
    }
    return {
      ok: false,
      error: 'Enter a valid ElevenLabs Voice ID (10–40 alphanumeric chars) or share URL.',
    };
  }

  if (provider === 'fish_audio') {
    // URL format: https://fish.audio/m/<32-hex-id>/
    const urlMatch = input.match(/fish\.audio\/m\/([a-f0-9]{16,64})/i);
    if (urlMatch) {
      const id = urlMatch[1].toLowerCase();
      return { ok: true, provider, id, canonicalUrl: `https://fish.audio/m/${id}/` };
    }
    if (/^[a-f0-9]{16,64}$/i.test(input)) {
      const id = input.toLowerCase();
      return { ok: true, provider, id, canonicalUrl: `https://fish.audio/m/${id}/` };
    }
    return {
      ok: false,
      error: 'Enter a valid Fish Audio model ID (hex) or https://fish.audio/m/<id> URL.',
    };
  }

  if (provider === 'huggingface') {
    // URL format: https://huggingface.co/<owner>/<repo>
    const hfMatch = input.match(/huggingface\.co\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)/i);
    if (hfMatch) {
      const id = hfMatch[1].replace(/\.git$/i, '');
      return { ok: true, provider, id, canonicalUrl: `https://huggingface.co/${id}` };
    }
    if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(input)) {
      return { ok: true, provider, id: input, canonicalUrl: `https://huggingface.co/${input}` };
    }
    return {
      ok: false,
      error: 'Enter a Hugging Face repo ID (e.g. owner/voice-model) or URL.',
    };
  }

  // Direct public audio sample URL
  if (/^https?:\/\//i.test(input)) {
    return { ok: true, provider: 'audio_url', id: input, canonicalUrl: input };
  }
  return { ok: false, error: 'Enter a public http(s) audio sample URL.' };
}

/**
 * Deterministically maps real voice metadata (name, description, tags) to the closest
 * Gemini Voice Design base speaker and expressive speaking style prompt.
 */
export function inferVoiceProfileFromMetadata(params: {
  name: string;
  description?: string;
  tags?: string[];
}): { baseVoice: AssistantVoice; stylePrompt: string } {
  const text = `${params.name} ${params.description ?? ''} ${(params.tags ?? []).join(' ')}`.toLowerCase();

  let baseVoice: AssistantVoice = DEFAULT_ASSISTANT_VOICE;
  if (/\b(energetic|upbeat|excited|playful|young|youthful|fast|cheerful|bright|gaming|cartoon|puck)\b/.test(text)) {
    baseVoice = 'Puck';
  } else if (/\b(mature|alto|velvet|silky|poised|sultry|sophisticated|attractive|magnetic|elegant|husky)\b/.test(text)) {
    baseVoice = 'Kore';
  } else if (/\b(female|woman|girl|lady|she|her|soft|warm|gentle|soothing|friendly|casual|zephyr)\b/.test(text)) {
    baseVoice = 'Zephyr';
  } else if (/\b(bold|direct|command|aggressive|intense|strong|epic|trailer|hero|fenrir|rasp)\b/.test(text)) {
    baseVoice = 'Fenrir';
  } else if (/\b(crisp|clear|anchor|news|narrator|professional|articulate|assistant|kore|british female|soprano)\b/.test(text)) {
    baseVoice = 'Kore';
  } else {
    baseVoice = 'Charon';
  }

  const traits: string[] = [];
  if (params.description?.trim()) {
    traits.push(params.description.trim().slice(0, 180));
  }
  if (params.tags && params.tags.length > 0) {
    traits.push(`Vocal traits: ${params.tags.slice(0, 6).join(', ')}`);
  }

  const fallbackDesc =
    baseVoice === 'Zephyr'
      ? 'Warm, natural, relaxed vocal delivery'
      : baseVoice === 'Kore'
        ? 'Crisp, clear, articulate vocal delivery'
        : baseVoice === 'Puck'
          ? 'Bright, expressive, upbeat vocal delivery'
          : baseVoice === 'Fenrir'
            ? 'Confident, direct, resonant vocal delivery'
            : 'Calm, deep, composed vocal delivery';

  return {
    baseVoice,
    stylePrompt: traits.length > 0 ? traits.join('. ') : fallbackDesc,
  };
}

/**
 * Normalizes uploaded audio MIME types into supported Gemini multimodal/transcription types.
 */
export function inferVoiceMimeType(
  fileName: string,
  reportedMime?: string
): 'audio/wav' | 'audio/mpeg' | 'audio/mp4' | 'audio/ogg' | 'audio/webm' {
  const mime = (reportedMime ?? '').toLowerCase();
  if (mime.includes('wav')) return 'audio/wav';
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'audio/mpeg';
  if (mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac')) return 'audio/mp4';
  if (mime.includes('ogg')) return 'audio/ogg';
  if (mime.includes('webm')) return 'audio/webm';

  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  if (ext === 'wav') return 'audio/wav';
  if (ext === 'mp3') return 'audio/mpeg';
  if (ext === 'm4a' || ext === 'mp4' || ext === 'aac') return 'audio/mp4';
  if (ext === 'ogg') return 'audio/ogg';
  return 'audio/webm';
}
