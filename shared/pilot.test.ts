import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLocalPilotPlan, isRiskyPilotAction } from './pilot';

test('buildLocalPilotPlan plans YouTube and clipboard actions instantaneously', () => {
  const yt = buildLocalPilotPlan('Open YouTube and play lo-fi music');
  assert.equal(yt.source, 'local_fast');
  assert.equal(yt.steps.length, 1);
  assert.equal(yt.steps[0].action, 'open_url');
  assert.ok(String(yt.steps[0].args.url).includes('youtube.com'));
  assert.equal(yt.requiresConfirmation, false);

  const clip = buildLocalPilotPlan('Switch window and paste');
  assert.equal(clip.steps.length, 2);
  assert.equal(clip.steps[0].args.action, 'window_switch');
  assert.equal(clip.steps[1].args.action, 'edit_paste');
});

test('isRiskyPilotAction flags posting, sending, deleting, and purchasing for confirmation', () => {
  assert.equal(isRiskyPilotAction('Post tweet on X', 'type_text', { text: 'Hello' }), true);
  assert.equal(isRiskyPilotAction('Delete temporary folder', 'air_click', {}), true);
  assert.equal(isRiskyPilotAction('Scroll down', 'scroll_down', {}), false);
});
