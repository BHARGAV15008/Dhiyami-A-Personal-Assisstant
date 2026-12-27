import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALL_DEFAULT_VOICE_PROFILES,
  BUILTIN_VOICE_PROFILES,
  DEFAULT_ASSISTANT_VOICE,
  DEFAULT_VOICE_ID,
  detectSpeechLanguage,
  DHIYAMI_SIGNATURE_VOICE,
  inferVoiceMimeType,
  inferVoiceProfileFromMetadata,
  parseExternalVoiceRef,
  resolveSpeechLanguage,
} from './voices';

test('BUILTIN_VOICE_PROFILES contains all 5 Gemini base voices and female companion voices', () => {
  assert.ok(BUILTIN_VOICE_PROFILES.length >= 9);
  const bases = new Set(BUILTIN_VOICE_PROFILES.map((v) => v.baseVoice));
  for (const expected of ['Charon', 'Fenrir', 'Kore', 'Zephyr', 'Puck'] as const) {
    assert.ok(bases.has(expected), `Missing baseVoice ${expected}`);
  }
  const ids = new Set(BUILTIN_VOICE_PROFILES.map((v) => v.id));
  for (const companionId of [
    'builtin-maya-friend',
    'builtin-aanya-girlfriend',
    'builtin-aria-romantic',
    'builtin-sora-companion',
  ]) {
    assert.ok(ids.has(companionId), `Missing companion voice ${companionId}`);
  }
});

test('parseExternalVoiceRef extracts ElevenLabs, Fish Audio, Hugging Face, and URL IDs cleanly', () => {
  const elRaw = parseExternalVoiceRef('elevenlabs', '21m00Tcm4TlvDq8ikWAM');
  assert.equal(elRaw.ok, true);
  if (elRaw.ok) assert.equal(elRaw.id, '21m00Tcm4TlvDq8ikWAM');

  const elUrl = parseExternalVoiceRef(
    'elevenlabs',
    'https://elevenlabs.io/app/voice-lab/share/abc123/21m00Tcm4TlvDq8ikWAM'
  );
  assert.equal(elUrl.ok, true);
  if (elUrl.ok) assert.equal(elUrl.id, '21m00Tcm4TlvDq8ikWAM');

  const fishUrl = parseExternalVoiceRef('fish_audio', 'https://fish.audio/m/7f92f8afb8ec43bf81429cc1c9199cb1/');
  assert.equal(fishUrl.ok, true);
  if (fishUrl.ok) assert.equal(fishUrl.id, '7f92f8afb8ec43bf81429cc1c9199cb1');

  const hfUrl = parseExternalVoiceRef('huggingface', 'https://huggingface.co/coqui/XTTS-v2');
  assert.equal(hfUrl.ok, true);
  if (hfUrl.ok) assert.equal(hfUrl.id, 'coqui/XTTS-v2');

  const badEl = parseExternalVoiceRef('elevenlabs', 'x');
  assert.equal(badEl.ok, false);

  const badUrl = parseExternalVoiceRef('audio_url', 'ftp://example.com/a.wav');
  assert.equal(badUrl.ok, false);
});

test('inferVoiceProfileFromMetadata maps vocal traits accurately', () => {
  const warmFemale = inferVoiceProfileFromMetadata({
    name: 'Maya',
    description: 'Warm, gentle, friendly female narrator',
    tags: ['soft', 'conversational'],
  });
  assert.equal(warmFemale.baseVoice, 'Zephyr');
  assert.ok(warmFemale.stylePrompt.includes('Warm'));

  const energetic = inferVoiceProfileFromMetadata({
    name: 'Bolt',
    description: 'Upbeat energetic gaming host',
    tags: ['fast', 'cheerful'],
  });
  assert.equal(energetic.baseVoice, 'Puck');

  const bold = inferVoiceProfileFromMetadata({
    name: 'Vanguard',
    description: 'Direct intense trailer narrator',
  });
  assert.equal(bold.baseVoice, 'Fenrir');
});

test('inferVoiceMimeType handles MIME headers and file extensions', () => {
  assert.equal(inferVoiceMimeType('sample.wav', ''), 'audio/wav');
  assert.equal(inferVoiceMimeType('clip.mp3', 'audio/mpeg'), 'audio/mpeg');
  assert.equal(inferVoiceMimeType('memo.m4a', ''), 'audio/mp4');
  assert.equal(inferVoiceMimeType('voice.ogg', ''), 'audio/ogg');
  assert.equal(inferVoiceMimeType('mic.webm', 'audio/webm;codecs=opus'), 'audio/webm');
});

test('Dhiyami signature voice is configured as the default mature woman voice', () => {
  assert.equal(DEFAULT_VOICE_ID, DHIYAMI_SIGNATURE_VOICE.id);
  assert.equal(DEFAULT_ASSISTANT_VOICE, 'Kore');
  assert.equal(DHIYAMI_SIGNATURE_VOICE.baseVoice, 'Kore');
  assert.equal(DHIYAMI_SIGNATURE_VOICE.name, 'Dhiyami');
  assert.match(DHIYAMI_SIGNATURE_VOICE.stylePrompt, /mature/i);
  assert.match(DHIYAMI_SIGNATURE_VOICE.stylePrompt, /alto/i);
  assert.equal(ALL_DEFAULT_VOICE_PROFILES[0].id, DHIYAMI_SIGNATURE_VOICE.id);
  assert.equal(ALL_DEFAULT_VOICE_PROFILES.length, BUILTIN_VOICE_PROFILES.length + 1);

  const mature = inferVoiceProfileFromMetadata({
    name: 'Elena',
    description: 'Mature, velvety alto woman voice with poised elegance',
    tags: ['sophisticated', 'warm'],
  });
  assert.equal(mature.baseVoice, 'Kore');
});

test('detectSpeechLanguage and resolveSpeechLanguage handle Hindi, Hinglish, Indian, and global scripts', () => {
  assert.equal(detectSpeechLanguage('नमस्ते, मैं धियामी हूँ।'), 'hi-IN');
  assert.equal(detectSpeechLanguage('Namaste, kaise ho aap? Main madad kar sakti hoon.'), 'hi-IN');
  assert.equal(detectSpeechLanguage('ladki jesi voice chahiye'), 'hi-IN');
  assert.equal(detectSpeechLanguage('नमस्कार, मी धियामी आहे.'), 'hi-IN');
  assert.equal(detectSpeechLanguage('नमस्कार, तुमची काळजी करू नका.'), 'mr-IN');
  assert.equal(detectSpeechLanguage('নমস্কার, আমি ধিয়ামি।'), 'bn-IN');
  assert.equal(detectSpeechLanguage('வணக்கம், நான் தியாமி.'), 'ta-IN');
  assert.equal(detectSpeechLanguage('నమస్కారం, నేను ధియామి.'), 'te-IN');
  assert.equal(detectSpeechLanguage('こんにちは、ディヤミです。'), 'ja-JP');
  assert.equal(detectSpeechLanguage('안녕하세요, 디야미입니다.'), 'ko-KR');
  assert.equal(detectSpeechLanguage('Hola, soy Dhiyami, gracias.'), 'es-ES');
  assert.equal(detectSpeechLanguage('Bonjour, je suis Dhiyami.'), 'fr-FR');
  assert.equal(detectSpeechLanguage('Good morning, systems are online.'), 'en-US');

  assert.equal(resolveSpeechLanguage('Hello world', 'auto'), 'en-US');
  assert.equal(resolveSpeechLanguage('नमस्ते', 'auto'), 'hi-IN');
  assert.equal(resolveSpeechLanguage('Hello world', 'hi-IN'), 'hi-IN');
});
