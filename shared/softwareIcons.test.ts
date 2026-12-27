import assert from 'node:assert/strict';
import test from 'node:test';
import { identifySoftwareApp } from './softwareIcons';

test('identifySoftwareApp maps OS processes, system subsystems, and Dhiyami modules to distinct badges', () => {
  const nodeBadge = identifySoftwareApp({ id: 'sys:proc:123', title: 'node', layer: 'system', shape: 'chip' });
  assert.equal(nodeBadge.iconKey, 'nodejs');
  assert.ok(nodeBadge.svgPath && nodeBadge.svgPath.length > 20, 'Node.js should carry real SVG path');

  const chromeBadge = identifySoftwareApp({ id: 'sys:proc:456', title: 'chrome-headless', layer: 'system', shape: 'chip' });
  assert.equal(chromeBadge.iconKey, 'chromium');
  assert.equal(chromeBadge.multiColor, 'chrome');

  const esbuildBadge = identifySoftwareApp({ id: 'sys:proc:789', title: 'esbuild', layer: 'system', shape: 'chip' });
  assert.equal(esbuildBadge.iconKey, 'build');
  assert.ok(esbuildBadge.svgPath && esbuildBadge.svgPath.length > 20);

  assert.equal(
    identifySoftwareApp({ id: 'sys:proc:101', title: 'postgres', layer: 'system', shape: 'chip' }).iconKey,
    'database'
  );
  const pyBadge = identifySoftwareApp({ id: 'sys:proc:102', title: 'python3', layer: 'system', shape: 'chip' });
  assert.equal(pyBadge.iconKey, 'python');
  assert.equal(pyBadge.multiColor, 'python');

  const netBadge = identifySoftwareApp({ id: 'sys:network', title: 'Network & Interfaces', layer: 'system', shape: 'server' });
  assert.equal(netBadge.iconKey, 'network');
  assert.ok(netBadge.strokePaths && netBadge.strokePaths.length > 0);

  const coreBadge = identifySoftwareApp({ id: 'core:dhiyami', title: 'Dhiyami Core', layer: 'core', shape: 'hexagon' });
  assert.equal(coreBadge.iconKey, 'core');
  assert.ok(coreBadge.strokePaths && coreBadge.strokePaths.length > 0);

  assert.equal(
    identifySoftwareApp({ id: 'agent:a1', title: 'Security Auditor', layer: 'intelligence', shape: 'diamond' }).iconKey,
    'bot'
  );
  assert.equal(
    identifySoftwareApp({ id: 'approval:ap1', title: 'send_email', layer: 'tasks', shape: 'shield' }).iconKey,
    'shield'
  );

  const unknownBadge = identifySoftwareApp({ id: 'sys:proc:999', title: 'ffmpeg', layer: 'system', shape: 'chip' });
  assert.equal(unknownBadge.needsLookup, true);
  assert.equal(unknownBadge.lookupQuery, 'ffmpeg');
});
