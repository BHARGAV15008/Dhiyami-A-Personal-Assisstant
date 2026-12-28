import assert from 'node:assert/strict';
import test from 'node:test';
import { assertSafePublicHost, safeFetchExternalResource } from './safeFetch';

test('assertSafePublicHost blocks private, loopback, link-local IPv4 and IPv6 addresses', async () => {
  const blockedUrls = [
    'http://127.0.0.1/secret',
    'http://10.0.0.5/internal',
    'http://172.16.0.1/admin',
    'http://192.168.1.10/router',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/local',
    'http://[fc00::1]/ula',
    'http://[fe80::1]/link',
    'http://[::ffff:127.0.0.1]/mapped',
  ];

  for (const raw of blockedUrls) {
    await assert.rejects(
      () => assertSafePublicHost(new URL(raw)),
      /Blocked private|loopback|reserved/i,
      `Expected ${raw} to be blocked`
    );
  }
});

test('assertSafePublicHost permits public numeric IP addresses', async () => {
  await assert.doesNotReject(() => assertSafePublicHost(new URL('https://93.184.216.34/')));
});

test('safeFetchExternalResource rejects unsafe schemes and local hosts before making network calls', async () => {
  await assert.rejects(() => safeFetchExternalResource('file:///etc/passwd'));
  await assert.rejects(() => safeFetchExternalResource('ftp://example.com/file.pdf'));
  await assert.rejects(() => safeFetchExternalResource('http://localhost:3000/api/state'));
  await assert.rejects(() => safeFetchExternalResource('http://127.0.0.1:47821/health'));
  await assert.rejects(() => safeFetchExternalResource('http://169.254.169.254/latest/meta-data/'));
});
