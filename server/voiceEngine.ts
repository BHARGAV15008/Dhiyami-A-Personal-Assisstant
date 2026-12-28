import { validateSafeExternalUrl } from '../shared/rules';
import type { AssistantVoice, VoiceProfile, VoiceProvider } from '../shared/types';
import {
  DHIYAMI_MULTILINGUAL_FEMALE_DIRECTIVE,
  DHIYAMI_SIGNATURE_VOICE_ID,
  inferVoiceMimeType,
  inferVoiceProfileFromMetadata,
  parseExternalVoiceRef,
  resolveSpeechLanguage,
} from '../shared/voices';
import { getAudioGeminiClient, getGeminiClient } from './gemini';
import { safeFetchExternalResource } from './safeFetch';
import { addVoiceProfile, makeId } from './store';

const MAX_METADATA_BYTES = 512 * 1024;

async function readJsonCapped<T>(resp: Response): Promise<T> {
  if (!resp.body) {
    const text = await resp.text();
    if (text.length > MAX_METADATA_BYTES) {
      throw new Error('Remote metadata response exceeded the 512 KB limit.');
    }
    return JSON.parse(text) as T;
  }
  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > MAX_METADATA_BYTES) {
      await reader.cancel().catch(() => {});
      throw new Error('Remote metadata response exceeded the 512 KB limit.');
    }
    chunks.push(value);
  }
  const buf = Buffer.concat(
    chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)),
    total
  );
  return JSON.parse(buf.toString('utf8')) as T;
}

const VOICE_ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    baseVoice: {
      type: 'string',
      enum: ['Charon', 'Fenrir', 'Kore', 'Puck', 'Zephyr'],
      description: 'Closest matching Gemini base voice timbre.',
    },
    stylePrompt: {
      type: 'string',
      description: 'Detailed, practical speaking-style prompt describing pitch, warmth, cadence, energy, accent cues, and tone.',
    },
    description: {
      type: 'string',
      description: 'Short 1-sentence human-readable summary of how this voice sounds.',
    },
    tags: {
      type: 'array',
      items: { type: 'string' },
      description: '3 to 5 short lowercase voice trait tags.',
    },
  },
  required: ['baseVoice', 'stylePrompt', 'description', 'tags'],
};

export function isElevenLabsConfigured(): boolean {
  return Boolean(process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_API_KEY.trim().length > 0);
}

/**
 * Analyzes an uploaded or recorded audio clip to clone its acoustic persona
 * (register, warmth, cadence, energy, articulation) into a reusable VoiceProfile
 * rendered through Gemini 3.8 Flash TTS Voice Design.
 */
export async function cloneVoiceFromAudio(params: {
  name: string;
  base64Audio: string;
  mimeType: 'audio/wav' | 'audio/mpeg' | 'audio/mp4' | 'audio/ogg' | 'audio/webm';
  sampleFileName?: string;
  userStyleHint?: string;
}): Promise<VoiceProfile> {
  const ai = getGeminiClient();
  const promptLines = [
    'Listen carefully to the speaker in this audio sample and build a faithful speaking-persona profile so a voice synthesizer can match their vocal style.',
    'Focus on: vocal register (deep/mid/bright), warmth, speaking pace/cadence, energy level, articulation, breathiness/resonance, and accent/inflection style.',
    'Do not identify private individuals by name; describe acoustic qualities only.',
    params.userStyleHint?.trim() ? `Operator notes: ${params.userStyleHint.trim()}` : '',
  ].filter(Boolean);

  let baseVoice: AssistantVoice = 'Zephyr';
  let stylePrompt = params.userStyleHint?.trim() || 'Natural, expressive, warm vocal delivery matching the provided sample';
  let description = 'Cloned vocal persona from uploaded audio sample';
  let tags: string[] = ['cloned', 'custom'];

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input: [
        {
          type: 'audio',
          data: params.base64Audio,
          mime_type: params.mimeType,
        },
        {
          type: 'text',
          text: promptLines.join('\n'),
        },
      ],
      system_instruction: 'You are an expert acoustic voice profiler. Return structured JSON.',
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: VOICE_ANALYSIS_SCHEMA,
      },
      generation_config: { thinking_level: 'minimal' },
      store: false,
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
      baseVoice?: AssistantVoice;
      stylePrompt?: string;
      description?: string;
      tags?: string[];
    };
    const allowed: AssistantVoice[] = ['Charon', 'Fenrir', 'Kore', 'Puck', 'Zephyr'];
    if (parsed.baseVoice && allowed.includes(parsed.baseVoice)) {
      baseVoice = parsed.baseVoice;
    }
    if (parsed.stylePrompt?.trim()) {
      stylePrompt = params.userStyleHint?.trim()
        ? `${parsed.stylePrompt.trim()}. Extra tone note: ${params.userStyleHint.trim()}`
        : parsed.stylePrompt.trim();
    }
    if (parsed.description?.trim()) {
      description = parsed.description.trim().slice(0, 220);
    }
    if (Array.isArray(parsed.tags) && parsed.tags.length > 0) {
      tags = parsed.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 6);
    }
  } catch (err) {
    // If Gemini analysis fails with non-quota error, rethrow cleanly; if quota hit, allow deterministic hint save
    const msg = err instanceof Error ? err.message : '';
    const isQuota = /429|rate limit|quota/i.test(msg);
    if (!isQuota && !params.userStyleHint?.trim()) {
      throw err;
    }
    const inferred = inferVoiceProfileFromMetadata({
      name: params.name,
      description: params.userStyleHint || params.sampleFileName,
      tags: ['cloned'],
    });
    baseVoice = inferred.baseVoice;
    stylePrompt = inferred.stylePrompt;
    description = params.userStyleHint?.trim()
      ? `Custom voice profile (${params.userStyleHint.trim().slice(0, 140)})`
      : 'Saved from audio sample (analysis skipped due to rate limit — update style anytime)';
  }

  const profile: VoiceProfile = {
    id: makeId('voice'),
    name: params.name.trim().slice(0, 60),
    provider: 'cloned_audio',
    baseVoice,
    stylePrompt: stylePrompt.slice(0, 500),
    description,
    sampleFileName: params.sampleFileName?.slice(0, 120),
    tags,
    isBuiltin: false,
    createdAt: new Date().toISOString(),
  };
  addVoiceProfile(profile);
  return profile;
}

/**
 * Fetches real voice metadata from popular voice sites (Fish Audio, ElevenLabs,
 * Hugging Face) or downloads a public audio sample URL (SSRF-guarded) to clone its persona.
 */
export async function importVoiceFromExternalSite(params: {
  provider: Exclude<VoiceProvider, 'builtin' | 'cloned_audio'>;
  rawIdOrUrl: string;
  customName?: string;
}): Promise<VoiceProfile> {
  const ref = parseExternalVoiceRef(params.provider, params.rawIdOrUrl);
  if (!ref.ok) {
    throw new Error(ref.error);
  }

  if (ref.provider === 'audio_url') {
    const check = validateSafeExternalUrl(ref.id);
    if (!check.ok) throw new Error(check.error);

    const fetched = await safeFetchExternalResource(check.url.toString(), {
      maxBytes: 4_000_000,
      timeoutMs: 12_000,
      maxRedirects: 3,
    });
    if (fetched.truncated) {
      throw new Error('Remote audio sample exceeds the 4 MB limit.');
    }
    if (fetched.buffer.byteLength < 1000) {
      throw new Error('Remote audio sample is too small or empty.');
    }
    const finalParsed = new URL(fetched.finalUrl);
    const fileName = finalParsed.pathname.split('/').pop() || 'remote-sample.wav';
    const mimeType = inferVoiceMimeType(fileName, fetched.contentType);
    const base64Audio = fetched.buffer.toString('base64');
    const cloned = await cloneVoiceFromAudio({
      name: params.customName?.trim() || fileName.replace(/\.[a-z0-9]+$/i, '') || 'Imported Audio Voice',
      base64Audio,
      mimeType,
      sampleFileName: fileName,
    });
    // Annotate origin URL
    cloned.provider = 'audio_url';
    cloned.sourceUrl = fetched.finalUrl;
    return cloned;
  }

  if (ref.provider === 'fish_audio') {
    const apiUrl = `https://api.fish.audio/model/${encodeURIComponent(ref.id)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const resp = await fetch(apiUrl, {
        redirect: 'error',
        headers: { Accept: 'application/json', 'User-Agent': 'Dhiyami-VoiceFetcher/1.0' },
        signal: controller.signal,
      });
      if (!resp.ok) {
        throw new Error(`Fish Audio returned HTTP ${resp.status} for ID "${ref.id}". Verify the model is public.`);
      }
      const data = await readJsonCapped<{
        title?: string;
        description?: string;
        tags?: string[];
        languages?: string[];
      }>(resp);
      const name = params.customName?.trim() || data.title?.trim() || `Fish Voice ${ref.id.slice(0, 6)}`;
      const tags = Array.isArray(data.tags) ? data.tags.map(String).slice(0, 6) : [];
      const mapped = inferVoiceProfileFromMetadata({ name, description: data.description, tags });
      const profile: VoiceProfile = {
        id: makeId('voice'),
        name: name.slice(0, 60),
        provider: 'fish_audio',
        externalId: ref.id,
        sourceUrl: ref.canonicalUrl,
        baseVoice: mapped.baseVoice,
        stylePrompt: mapped.stylePrompt,
        description: data.description?.trim().slice(0, 220) || 'Fetched from Fish Audio',
        language: Array.isArray(data.languages) && data.languages[0] ? String(data.languages[0]) : undefined,
        tags,
        isBuiltin: false,
        createdAt: new Date().toISOString(),
      };
      addVoiceProfile(profile);
      return profile;
    } finally {
      clearTimeout(timer);
    }
  }

  if (ref.provider === 'huggingface') {
    const apiUrl = `https://huggingface.co/api/models/${ref.id}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const resp = await fetch(apiUrl, {
        redirect: 'error',
        headers: { Accept: 'application/json', 'User-Agent': 'Dhiyami-VoiceFetcher/1.0' },
        signal: controller.signal,
      });
      if (!resp.ok) {
        throw new Error(`Hugging Face returned HTTP ${resp.status} for "${ref.id}".`);
      }
      const data = await readJsonCapped<{
        id?: string;
        cardData?: { description?: string; language?: string | string[] };
        tags?: string[];
        pipeline_tag?: string;
      }>(resp);
      const repoName = ref.id.split('/').pop() || ref.id;
      const name = params.customName?.trim() || repoName;
      const tags = Array.isArray(data.tags) ? data.tags.map(String).slice(0, 6) : [];
      const rawLang = data.cardData?.language;
      const language = Array.isArray(rawLang) ? rawLang[0] : rawLang;
      const description =
        data.cardData?.description?.trim() ||
        `Imported from Hugging Face (${data.pipeline_tag || 'voice model'})`;
      const mapped = inferVoiceProfileFromMetadata({ name, description, tags });
      const profile: VoiceProfile = {
        id: makeId('voice'),
        name: name.slice(0, 60),
        provider: 'huggingface',
        externalId: ref.id,
        sourceUrl: ref.canonicalUrl,
        baseVoice: mapped.baseVoice,
        stylePrompt: mapped.stylePrompt,
        description: description.slice(0, 220),
        language: language ? String(language) : undefined,
        tags,
        isBuiltin: false,
        createdAt: new Date().toISOString(),
      };
      addVoiceProfile(profile);
      return profile;
    } finally {
      clearTimeout(timer);
    }
  }

  // ElevenLabs lookup (direct API if server key attached, otherwise public shared-voices search)
  const elKey = process.env.ELEVENLABS_API_KEY?.trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    let foundName = params.customName?.trim() || '';
    let foundDesc = '';
    let foundTags: string[] = [];
    let directPlayback = false;

    if (elKey) {
      const resp = await fetch(`https://api.elevenlabs.io/v1/voices/${encodeURIComponent(ref.id)}`, {
        redirect: 'error',
        headers: { 'xi-api-key': elKey, Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!resp.ok) {
        throw new Error(`ElevenLabs returned HTTP ${resp.status} for voice ID "${ref.id}".`);
      }
      const data = await readJsonCapped<{
        name?: string;
        description?: string;
        labels?: Record<string, string>;
      }>(resp);
      foundName = foundName || data.name?.trim() || `ElevenLabs ${ref.id.slice(0, 6)}`;
      foundDesc = data.description?.trim() || '';
      foundTags = data.labels ? Object.values(data.labels).filter(Boolean).slice(0, 6) : [];
      directPlayback = true;
    } else {
      // Attempt public shared voices lookup without requiring a private key
      const resp = await fetch(
        `https://api.elevenlabs.io/v1/shared-voices?page_size=5&search=${encodeURIComponent(ref.id)}`,
        {
          redirect: 'error',
          headers: { Accept: 'application/json', 'User-Agent': 'Dhiyami-VoiceFetcher/1.0' },
          signal: controller.signal,
        }
      );
      if (!resp.ok) {
        throw new Error(
          `ElevenLabs public lookup returned HTTP ${resp.status}. Attach ELEVENLABS_API_KEY in Settings > Secrets for direct ElevenLabs playback, or use Fish Audio / Hugging Face / audio file cloning.`
        );
      }
      const data = await readJsonCapped<{
        voices?: Array<{
          voice_id?: string;
          name?: string;
          description?: string;
          accent?: string;
          gender?: string;
          age?: string;
          use_case?: string;
        }>;
      }>(resp);
      const match =
        data.voices?.find((v) => v.voice_id === ref.id) ??
        data.voices?.[0];
      if (!match) {
        throw new Error(
          `No public ElevenLabs shared voice matched ID "${ref.id}". Verify the ID is public or use an audio sample upload.`
        );
      }
      foundName = foundName || match.name?.trim() || `ElevenLabs ${ref.id.slice(0, 6)}`;
      foundDesc = match.description?.trim() || '';
      foundTags = [match.accent, match.gender, match.age, match.use_case]
        .filter((x): x is string => Boolean(x))
        .slice(0, 6);
    }

    const mapped = inferVoiceProfileFromMetadata({
      name: foundName,
      description: foundDesc,
      tags: foundTags,
    });
    const profile: VoiceProfile = {
      id: makeId('voice'),
      name: foundName.slice(0, 60),
      provider: 'elevenlabs',
      externalId: ref.id,
      sourceUrl: ref.canonicalUrl,
      baseVoice: mapped.baseVoice,
      stylePrompt: mapped.stylePrompt,
      description: foundDesc.slice(0, 220) || 'Imported from ElevenLabs',
      tags: foundTags,
      isBuiltin: false,
      directProviderPlayback: directPlayback,
      createdAt: new Date().toISOString(),
    };
    addVoiceProfile(profile);
    return profile;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Synthesizes speech using either direct ElevenLabs API (when configured for an ElevenLabs voice ID),
 * Gemini 3.8 Flash TTS Voice Design (for custom/cloned persona profiles), or Gemini 3.8 Flash Lite TTS.
 */
export async function synthesizeWithVoiceProfile(params: {
  text: string;
  profile: VoiceProfile;
  toneStyle?: string;
  language?: string;
}): Promise<{ data: string; mimeType: string; engine: string; language: string }> {
  const resolvedLanguage = resolveSpeechLanguage(
    params.text,
    params.language || params.profile.language || 'auto'
  );
  const elKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (params.profile.provider === 'elevenlabs' && params.profile.externalId && elKey) {
    const resp = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(params.profile.externalId)}`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': elKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text: params.text,
          model_id: 'eleven_flash_v2_5',
        }),
      }
    );
    if (!resp.ok) {
      throw new Error(`ElevenLabs TTS returned HTTP ${resp.status}.`);
    }
    const audioBuf = Buffer.from(await resp.arrayBuffer());
    return {
      data: audioBuf.toString('base64'),
      mimeType: 'audio/mpeg',
      engine: 'elevenlabs',
      language: resolvedLanguage,
    };
  }

  const audioAi = getAudioGeminiClient();
  const isSignature = params.profile.id === DHIYAMI_SIGNATURE_VOICE_ID;
  const isCompanion = params.profile.id.startsWith('dhiyami-');
  const isDesigned = !params.profile.isBuiltin || isSignature || isCompanion;
  const styleParts = [params.profile.stylePrompt];
  if (isSignature || isCompanion) {
    styleParts.push(DHIYAMI_MULTILINGUAL_FEMALE_DIRECTIVE);
  }
  if (params.toneStyle) {
    styleParts.push(`Situation tone: ${params.toneStyle}`);
  }
  const combinedStyle = styleParts.join('. ');

  const interaction = await audioAi.interactions.create({
    model: isDesigned ? 'gemini-3.8-flash-tts' : 'gemini-3.8-flash-lite-tts',
    input: [
      {
        type: 'text',
        text: params.text,
        annotations: [
          {
            type: 'speech_metadata',
            style: combinedStyle,
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language: resolvedLanguage,
          voice: params.profile.baseVoice,
        },
      ],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('Speech synthesis returned no audio data.');
  }
  return {
    data: audio.data,
    mimeType: audio.mime_type || 'audio/wav',
    engine: isDesigned ? 'gemini-3.8-flash-tts' : 'gemini-3.8-flash-lite-tts',
    language: resolvedLanguage,
  };
}
