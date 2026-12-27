import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  SecretValidationError,
  SecretsStore,
  maskSecretValue,
  normalizeSecretValue,
} from './secretsStore';

function tempSecretsPath(): { dir: string; filePath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhiyami-secrets-test-'));
  return { dir, filePath: path.join(dir, 'dhiyami-secrets.json') };
}

test('normalizeSecretValue trims valid keys and rejects unsafe values', () => {
  assert.equal(normalizeSecretValue('  AIzaSyTestKey1234567890  '), 'AIzaSyTestKey1234567890');
  assert.throws(() => normalizeSecretValue(''), SecretValidationError);
  assert.throws(() => normalizeSecretValue('short'), SecretValidationError);
  assert.throws(() => normalizeSecretValue('AIza key with spaces 12345'), SecretValidationError);
  assert.throws(() => normalizeSecretValue('AIzaKey\nInjected=value'), SecretValidationError);
  assert.throws(() => normalizeSecretValue(42), SecretValidationError);
  assert.equal(maskSecretValue('AIzaSyTestKey1234567890'), '••••••••7890');
  assert.equal(maskSecretValue('short'), '••••••••');
});

test('saving GEMINI_API_KEY persists securely, hydrates env, and enables all live features', () => {
  const { dir, filePath } = tempSecretsPath();
  try {
    const env: NodeJS.ProcessEnv = {};
    const store = new SecretsStore({ filePath, env });
    store.load();

    const before = store.getResponse();
    assert.equal(before.features.assistantReplies, false);
    assert.equal(before.features.voiceSynthesis, false);
    assert.equal(before.features.micTranscription, false);

    const key = 'AIzaSyTestKey1234567890';
    const status = store.save('GEMINI_API_KEY', key);
    assert.equal(status.configured, true);
    assert.equal(status.source, 'settings');
    assert.equal(status.maskedValue, '••••••••7890');
    assert.equal(env.GEMINI_API_KEY, key);

    const response = store.getResponse();
    assert.equal(response.features.assistantReplies, true);
    assert.equal(response.features.voiceSynthesis, true);
    assert.equal(response.features.micTranscription, true);
    assert.equal(response.features.elevenLabsVoice, false);

    const savedRaw = fs.readFileSync(filePath, 'utf8');
    assert.ok(!JSON.stringify(response).includes(key), 'status response must not leak the key');
    assert.equal(JSON.parse(savedRaw).GEMINI_API_KEY.value, key);
    if (process.platform !== 'win32') {
      const mode = fs.statSync(filePath).mode & 0o777;
      assert.equal(mode, 0o600);
    }

    // A fresh store loads persisted secrets back into a clean environment.
    const cleanEnv: NodeJS.ProcessEnv = {};
    const reloaded = new SecretsStore({ filePath, env: cleanEnv });
    reloaded.load();
    assert.equal(cleanEnv.GEMINI_API_KEY, key);
    assert.equal(reloaded.getStatus('GEMINI_API_KEY').source, 'settings');

    // Removing a settings-managed key clears env and disables features.
    const removed = reloaded.remove('GEMINI_API_KEY');
    assert.equal(removed.configured, false);
    assert.equal(removed.source, 'none');
    assert.equal(cleanEnv.GEMINI_API_KEY, undefined);
    assert.equal(reloaded.getResponse().features.assistantReplies, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('environment-provided keys take precedence and are not deleted from the UI', () => {
  const { dir, filePath } = tempSecretsPath();
  try {
    const env: NodeJS.ProcessEnv = { GEMINI_API_KEY: 'env-provided-key-123456' };
    const store = new SecretsStore({ filePath, env });
    store.load();

    const initial = store.getStatus('GEMINI_API_KEY');
    assert.equal(initial.configured, true);
    assert.equal(initial.source, 'environment');

    const removed = store.remove('GEMINI_API_KEY');
    assert.equal(removed.configured, true);
    assert.equal(removed.source, 'environment');
    assert.equal(env.GEMINI_API_KEY, 'env-provided-key-123456');

    // Saving from Settings replaces the live key immediately and can then be removed.
    const saved = store.save('GEMINI_API_KEY', 'settings-provided-key-123456');
    assert.equal(saved.source, 'settings');
    assert.equal(env.GEMINI_API_KEY, 'settings-provided-key-123456');
    const cleared = store.remove('GEMINI_API_KEY');
    assert.equal(cleared.configured, false);
    assert.equal(env.GEMINI_API_KEY, undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ELEVENLABS_API_KEY is optional and invalid stored entries are ignored safely', () => {
  const { dir, filePath } = tempSecretsPath();
  try {
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        GEMINI_API_KEY: { value: 'bad key with spaces', updatedAt: '2026-01-01T00:00:00.000Z' },
      }),
      'utf8'
    );
    const env: NodeJS.ProcessEnv = {};
    const store = new SecretsStore({ filePath, env });
    store.load();
    assert.equal(store.getStatus('GEMINI_API_KEY').configured, false);

    const eleven = store.save('ELEVENLABS_API_KEY', 'sk_elevenlabs_test_123456');
    assert.equal(eleven.configured, true);
    const response = store.getResponse();
    assert.equal(response.features.elevenLabsVoice, true);
    assert.equal(response.features.assistantReplies, false);
    // Voice synthesis can use ElevenLabs directly even without Gemini.
    assert.equal(response.features.voiceSynthesis, true);
    assert.equal(response.features.micTranscription, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
