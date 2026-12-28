import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  analyzeWebPostureSnapshot,
  extractRobotsSensitivePaths,
  parseSetCookieHeaders,
} from './webPostureAudit';

describe('webPostureAudit', () => {
  it('flags missing security headers, insecure cookies, mixed content, missing SRI, and unsafe forms', () => {
    const report = analyzeWebPostureSnapshot({
      requestedUrl: 'https://demo.example.com',
      finalUrl: 'https://demo.example.com',
      statusCode: 200,
      redirectChain: [],
      contentType: 'text/html; charset=utf-8',
      headers: {
        server: 'nginx/1.18.0',
        'x-powered-by': 'Express',
        'access-control-allow-origin': '*',
        'access-control-allow-credentials': 'true',
      },
      setCookieHeaders: ['session_id=abc123; Path=/; Domain=.example.com'],
      bodyHtml: `
        <!doctype html>
        <html>
          <head>
            <meta name="generator" content="WordPress 6.2">
            <script src="https://cdn.other.example/lib.js"></script>
          </head>
          <body>
            <!-- TODO: remove staging admin password note -->
            <img src="http://demo.example.com/logo.png">
            <a href="https://ext.example" target="_blank">External</a>
            <form action="http://demo.example.com/login" method="GET">
              <input type="password" name="pw">
            </form>
            <button onclick="doThing()">Click</button>
          </body>
        </html>
      `,
      securityTxt: { found: false },
      robotsTxt: {
        found: true,
        status: 200,
        sensitivePaths: ['/admin', '/backup'],
      },
      durationMs: 42,
    });

    assert.equal(report.mode, 'passive_posture_only');
    assert.ok(report.overallScore < 55, `Expected low posture score, got ${report.overallScore}`);
    assert.equal(report.overallGrade, 'F');
    assert.ok(report.findingCounts.critical >= 1, 'Expected critical finding for password GET / HTTP form');
    assert.ok(report.findings.some((f) => f.id === 'cookie-insecure-session_id'));
    assert.ok(report.findings.some((f) => f.id === 'cookie-no-httponly-session_id'));
    assert.ok(report.findings.some((f) => f.id === 'html-mixed-content'));
    assert.ok(report.findings.some((f) => f.id === 'supply-chain-missing-sri'));
    assert.ok(report.findings.some((f) => f.id === 'html-tabnabbing-blank'));
    assert.ok(report.findings.some((f) => f.id === 'html-password-get-form'));
    assert.ok(report.findings.some((f) => f.id === 'disclosure-robots-sensitive-paths'));
    assert.match(report.markdownReport, /Authorized Passive Website Security Posture Report/);
  });

  it('grades hardened HTTPS sites with secure headers, SRI, cookies, and security.txt high', () => {
    const report = analyzeWebPostureSnapshot({
      requestedUrl: 'http://hardened.example.com',
      finalUrl: 'https://hardened.example.com',
      statusCode: 200,
      redirectChain: ['http://hardened.example.com'],
      contentType: 'text/html; charset=utf-8',
      headers: {
        'strict-transport-security': 'max-age=31536000; includeSubDomains; preload',
        'content-security-policy': "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'",
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY',
        'referrer-policy': 'strict-origin-when-cross-origin',
        'permissions-policy': 'geolocation=(), camera=(), microphone=()',
        'cross-origin-opener-policy': 'same-origin',
        'cross-origin-resource-policy': 'same-origin',
      },
      setCookieHeaders: ['__Host-session=xyz; Secure; HttpOnly; SameSite=Strict; Path=/'],
      bodyHtml: `
        <!doctype html>
        <html>
          <head>
            <script src="https://cdn.example.net/app.js" integrity="sha384-abc" crossorigin="anonymous"></script>
          </head>
          <body>
            <a href="https://docs.example.net" target="_blank" rel="noopener noreferrer">Docs</a>
          </body>
        </html>
      `,
      securityTxt: { found: true, hasContact: true, expired: false },
      robotsTxt: { found: true, status: 200, sensitivePaths: [] },
      durationMs: 18,
    });

    assert.ok(report.overallScore >= 90, `Expected Grade A score, got ${report.overallScore}`);
    assert.equal(report.overallGrade, 'A');
    assert.equal(report.riskLevel, 'clean');
  });

  it('redacts accidental API keys/tokens found inside HTML output', () => {
    const fakeKey = 'AIzaSyTESTFAKEKEY1234567890ABCDEFGHIJKLM';
    const report = analyzeWebPostureSnapshot({
      requestedUrl: 'https://leak.example.com',
      finalUrl: 'https://leak.example.com',
      statusCode: 200,
      redirectChain: [],
      contentType: 'text/html',
      headers: {},
      setCookieHeaders: [],
      bodyHtml: `<html><script>const k = "${fakeKey}";</script></html>`,
      durationMs: 10,
    });

    assert.ok(report.findings.some((f) => f.id === 'exposure-html-secret-pattern'));
    assert.ok(!report.markdownReport.includes(fakeKey), 'Secret must never appear verbatim in report');
  });

  it('parses Set-Cookie flags and robots.txt sensitive paths cleanly', () => {
    const parsed = parseSetCookieHeaders(['auth=1; Secure; SameSite=Lax']);
    assert.equal(parsed[0].name, 'auth');
    assert.equal(parsed[0].secure, true);
    assert.equal(parsed[0].httpOnly, false);
    assert.equal(parsed[0].sameSite, 'Lax');

    const paths = extractRobotsSensitivePaths('User-agent: *\nDisallow: /admin/\nDisallow: /assets/\nDisallow: /backup.sql');
    assert.deepEqual(paths, ['/admin/', '/backup.sql']);
  });
});
