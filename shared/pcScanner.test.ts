import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyFileCategory,
  computeFrameActivityStats,
  detectScanIntent,
  formatFileSize,
  isProtectedWorkspacePath,
  isSensitiveHiddenName,
  validateSafeSegmentName,
} from './pcScanner';

test('classifyFileCategory maps extensions and folders accurately', () => {
  assert.equal(classifyFileCategory('src', true), 'folder');
  assert.equal(classifyFileCategory('App.tsx', false), 'code');
  assert.equal(classifyFileCategory('package.json', false), 'config');
  assert.equal(classifyFileCategory('events.csv', false), 'data');
  assert.equal(classifyFileCategory('README.md', false), 'docs');
  assert.equal(classifyFileCategory('logo.png', false), 'media');
  assert.equal(classifyFileCategory('archive.bin', false), 'other');
});

test('isProtectedWorkspacePath and isSensitiveHiddenName guard core files and secrets', () => {
  assert.equal(isProtectedWorkspacePath(''), true);
  assert.equal(isProtectedWorkspacePath('server.ts'), true);
  assert.equal(isProtectedWorkspacePath('data/dhiyami-store.json'), true);
  assert.equal(isProtectedWorkspacePath('node_modules/react'), true);
  assert.equal(isProtectedWorkspacePath('.env.local'), true);
  assert.equal(isProtectedWorkspacePath('notes/todo.txt'), false);

  assert.equal(isSensitiveHiddenName('.env'), true);
  assert.equal(isSensitiveHiddenName('private.key'), true);
  assert.equal(isSensitiveHiddenName('README.md'), false);

  assert.equal(validateSafeSegmentName('new-folder').ok, true);
  assert.equal(validateSafeSegmentName('../escape').ok, false);
  assert.equal(validateSafeSegmentName('').ok, false);
});

test('detectScanIntent recognizes English and Hinglish screen/window/file scan prompts', () => {
  assert.equal(detectScanIntent('scan current windows').target, 'window');
  assert.equal(detectScanIntent('please scan active tab now').target, 'window');
  assert.equal(detectScanIntent('current window scan karo').target, 'window');
  assert.equal(detectScanIntent('scan pc files and folders').target, 'files');
  assert.equal(detectScanIntent('list running windows on os').target, 'system');
  assert.equal(detectScanIntent('what is the weather in Tokyo').matched, false);
});

test('computeFrameActivityStats computes luminance, motion delta, and hot UI boxes', () => {
  const width = 16;
  const height = 12;
  const rgbaA = new Uint8ClampedArray(width * height * 4);
  const rgbaB = new Uint8ClampedArray(width * height * 4);

  // Fill rgbaA dark, add bright checkerboard in top-left quadrant of rgbaB
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      rgbaA[o] = 20;
      rgbaA[o + 1] = 20;
      rgbaA[o + 2] = 20;
      rgbaA[o + 3] = 255;

      const isTopLeft = x < 4 && y < 4;
      const val = isTopLeft ? ((x + y) % 2 === 0 ? 250 : 10) : 20;
      rgbaB[o] = val;
      rgbaB[o + 1] = val;
      rgbaB[o + 2] = val;
      rgbaB[o + 3] = 255;
    }
  }

  const first = computeFrameActivityStats(null, rgbaA, width, height);
  assert.equal(first.dominantTone, 'dark');
  assert.equal(first.motionDeltaPct, 0);

  const second = computeFrameActivityStats(first.lumaSnapshot, rgbaB, width, height);
  assert.ok(second.motionDeltaPct > 0);
  assert.ok(second.contrastEnergy > 0);
  assert.ok(second.hotBoxes.length >= 1);
  assert.equal(second.hotBoxes[0].x, 0);
  assert.equal(second.hotBoxes[0].y, 0);
  assert.equal(formatFileSize(1536), '1.5 KB');
});
