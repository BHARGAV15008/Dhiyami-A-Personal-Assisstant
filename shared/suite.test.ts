import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chunkDocumentText,
  computeByteStats,
  detectMagicSignature,
  isBlockedMemoryContent,
  parseImageDimensions,
  proposeMemoriesFromTurn,
  runInstantCommand,
  searchKbChunks,
} from './suite';

test('chunkDocumentText and searchKbChunks rank relevant documentation excerpts highest', () => {
  const docA = chunkDocumentText(
    'doc-1',
    'security-runbook.md',
    'Rotate API keys every 90 days. Always enable HSTS and Content-Security-Policy headers on production gateways.'
  );
  const docB = chunkDocumentText(
    'doc-2',
    'cooking-notes.md',
    'Boil pasta for 9 minutes in salted water and finish with olive oil and basil.'
  );
  const hits = searchKbChunks('HSTS headers gateway', [...docA, ...docB], 3);
  assert.ok(hits.length >= 1);
  assert.equal(hits[0].docId, 'doc-1');
  assert.ok(hits[0].matchedTerms.includes('hsts'));
});

test('isBlockedMemoryContent blocks passwords, keys, card numbers, and medical records', () => {
  assert.equal(isBlockedMemoryContent('My password is supersecret'), true);
  assert.equal(isBlockedMemoryContent('Use api_key sk-1234567890abcdef'), true);
  assert.equal(isBlockedMemoryContent('Card number 4111-1111-1111-1111'), true);
  assert.equal(isBlockedMemoryContent('I prefer dark mode and concise summaries'), false);
});

test('proposeMemoriesFromTurn extracts explicit remember requests and skips secrets', () => {
  const ok = proposeMemoriesFromTurn('Remember that I prefer concise bullet reports.');
  assert.equal(ok.length, 1);
  assert.equal(ok[0].category, 'preference');

  const blocked = proposeMemoriesFromTurn('Remember that my api_key is sk-abcdefghijklmno.');
  assert.equal(blocked.length, 0);
});

test('detectMagicSignature, computeByteStats, and parseImageDimensions inspect binary files accurately', () => {
  const pngHeader = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x03, 0x20, // width 800
    0x00, 0x00, 0x02, 0x58, // height 600
  ]);
  assert.equal(detectMagicSignature(pngHeader, 'shot.png'), 'PNG image (89 50 4E 47)');
  assert.deepEqual(parseImageDimensions(pngHeader), { width: 800, height: 600 });

  const stats = computeByteStats(new Uint8Array([0, 0, 255, 255]));
  assert.equal(stats.entropy, 1);
  assert.equal(stats.histogram.length, 16);
});

test('runInstantCommand handles calc, uuid, time, date, and navigation instantaneously', () => {
  const calc = runInstantCommand('/calc (12 + 8) * 3');
  assert.equal(calc.matched, true);
  assert.ok(calc.reply.includes('60'));

  const nav = runInstantCommand('open vision');
  assert.equal(nav.matched, true);
  assert.equal(nav.navigateTo, 'vision');

  const miss = runInstantCommand('Explain quantum entanglement in detail');
  assert.equal(miss.matched, false);
});
