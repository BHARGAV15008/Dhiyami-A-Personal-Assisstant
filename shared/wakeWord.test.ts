import assert from 'node:assert/strict';
import test from 'node:test';
import { getWakeGreeting, matchWakeWord, resolveWakeNavigation } from './wakeWord';

test('matchWakeWord detects direct, prefixed, and phonetic calls to Dhiyami', () => {
  assert.equal(matchWakeWord('Dhiyami').woken, true);
  assert.equal(matchWakeWord('Hey Dhiyami, what is on my list?').woken, true);
  assert.equal(matchWakeWord('wake up diyami').woken, true);
  assert.equal(matchWakeWord('ok dhyami open startup hub').woken, true);
  assert.equal(matchWakeWord('diya mi check tasks').woken, true);
  assert.equal(matchWakeWord('just talking about weather today').woken, false);
});

test('matchWakeWord extracts trailing command spoken immediately after the wake word', () => {
  const res = matchWakeWord('Hey Dhiyami, open startup hub');
  assert.equal(res.woken, true);
  assert.equal(res.trailingCommand, 'open startup hub');

  const res2 = matchWakeWord('Dhiyami draft a security summary');
  assert.equal(res2.trailingCommand, 'draft a security summary');
});

test('getWakeGreeting adapts cleanly by local hour', () => {
  assert.equal(getWakeGreeting(8), 'Good morning. I am awake.');
  assert.equal(getWakeGreeting(14), 'Good afternoon. I am awake.');
  assert.equal(getWakeGreeting(19), 'Good evening. I am awake.');
  assert.equal(getWakeGreeting(2), 'I am awake and ready.');
});

test('resolveWakeNavigation maps clear open commands to workspace sections', () => {
  assert.equal(resolveWakeNavigation('open startup hub'), 'startup');
  assert.equal(resolveWakeNavigation('go to portfolio'), 'career');
  assert.equal(resolveWakeNavigation('show security ops'), 'security');
  assert.equal(resolveWakeNavigation('open settings secrets'), 'settings');
  assert.equal(resolveWakeNavigation('summarize my invoices'), null);
});
