import { GoogleGenAI } from '@google/genai';
import {
  DHIYAMI_MULTILINGUAL_FEMALE_DIRECTIVE,
  resolveSpeechLanguage,
} from '../shared/voices';

let cachedClient: GoogleGenAI | null = null;
let cachedKey: string | undefined;

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

export function getGeminiClient(): GoogleGenAI {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    const err = new Error('GEMINI_API_KEY is not configured. Open Settings > Secrets to attach your API key.');
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }
  if (!cachedClient || cachedKey !== key) {
    cachedClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedKey = key;
  }
  return cachedClient;
}

export function extractCitations(steps: Array<Record<string, unknown>> | undefined): Array<{ url: string; title?: string }> {
  const seen = new Set<string>();
  const citations: Array<{ url: string; title?: string }> = [];
  for (const step of steps ?? []) {
    if (step.type !== 'model_output' || !Array.isArray(step.content)) continue;
    for (const block of step.content) {
      if (!block || typeof block !== 'object' || (block as { type?: string }).type !== 'text') continue;
      const annotations = (block as { annotations?: Array<Record<string, unknown>> }).annotations;
      if (!Array.isArray(annotations)) continue;
      for (const ann of annotations) {
        if (ann.type === 'url_citation' && typeof ann.url === 'string' && !seen.has(ann.url)) {
          seen.add(ann.url);
          citations.push({
            url: ann.url,
            title: typeof ann.title === 'string' ? ann.title : undefined,
          });
        }
      }
    }
  }
  return citations;
}

export async function runGroundedWebSearch(query: string): Promise<{ text: string; citations: Array<{ url: string; title?: string }> }> {
  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: query,
    tools: [{ type: 'google_search' }],
    store: false,
  });
  const citations = extractCitations(interaction.steps as Array<Record<string, unknown>> | undefined);
  return {
    text: interaction.output_text?.trim() || 'No web search summary returned.',
    citations,
  };
}

export async function runReasoningStep(thought: string): Promise<string> {
  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: thought,
    system_instruction:
      'You are Dhiyami executing a single step inside a structured automation workflow. Respond clearly, concisely, and directly in plain markdown without unnecessary preamble.',
    generation_config: { thinking_level: 'low' },
    store: false,
  });
  return interaction.output_text?.trim() || '';
}

let cachedAudioClient: GoogleGenAI | null = null;
let cachedAudioKey: string | undefined;

export function getAudioGeminiClient(): GoogleGenAI {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    const err = new Error('GEMINI_API_KEY is not configured. Open Settings > Secrets to attach your API key.');
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }
  if (!cachedAudioClient || cachedAudioKey !== key) {
    cachedAudioClient = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedAudioKey = key;
  }
  return cachedAudioClient;
}

export async function synthesizeSpeech(params: {
  text: string;
  voice?: 'Charon' | 'Fenrir' | 'Kore' | 'Puck' | 'Zephyr';
  style?: string;
  language?: string;
}): Promise<{ data: string; mimeType: string; language: string }> {
  const audioAi = getAudioGeminiClient();
  const voice = params.voice ?? 'Kore';
  const language = resolveSpeechLanguage(params.text, params.language);
  const style =
    params.style ??
    `Mature, warm, attractive woman in her mid-30s with a smooth velvet alto voice, natural warmth, poised confidence, unhurried graceful cadence, and clear effortless articulation. ${DHIYAMI_MULTILINGUAL_FEMALE_DIRECTIVE}`;

  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.8-flash-lite-tts',
    input: [
      {
        type: 'text',
        text: params.text,
        annotations: [
          {
            type: 'speech_metadata',
            style,
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language,
          voice,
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
    language,
  };
}

export async function transcribeAudio(params: {
  data: string;
  mimeType: string;
}): Promise<string> {
  const audioAi = getAudioGeminiClient();
  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.5-transcribe',
    input: [
      {
        type: 'audio',
        data: params.data,
        mime_type: params.mimeType,
      },
      {
        type: 'text',
        text: 'Transcribe this audio accurately. Return only the spoken text.',
      },
    ],
    store: false,
  });

  return interaction.output_text?.trim() || '';
}
