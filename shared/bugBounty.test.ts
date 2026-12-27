import assert from 'node:assert/strict';
import test from 'node:test';
import {
  auditCorsAndCookies,
  buildBugBountyMarkdownReport,
  evaluateAssetScope,
  gradeFindingReport,
  OPEN_SECURITY_STANDARDS,
} from './bugBounty';

test('OPEN_SECURITY_STANDARDS contains official free defensive frameworks with HTTPS links', () => {
  assert.ok(OPEN_SECURITY_STANDARDS.length >= 7);
  for (const s of OPEN_SECURITY_STANDARDS) {
    assert.ok(s.url.startsWith('https://'), `Expected HTTPS URL for ${s.title}`);
    assert.ok(s.keyTakeaways.length >= 3);
  }
});

test('evaluateAssetScope matches exact hosts, wildcards, and prioritizes out-of-scope rules', () => {
  const inScope = ['*.example.com', 'api.partner.org/v1/*'];
  const outOfScope = ['admin.example.com', 'blog.example.com'];

  assert.equal(evaluateAssetScope({ asset: 'https://app.example.com/login', inScopePatterns: inScope, outOfScopePatterns: outOfScope }).status, 'in_scope');
  assert.equal(evaluateAssetScope({ asset: 'example.com', inScopePatterns: inScope, outOfScopePatterns: outOfScope }).status, 'in_scope');
  assert.equal(evaluateAssetScope({ asset: 'https://admin.example.com/panel', inScopePatterns: inScope, outOfScopePatterns: outOfScope }).status, 'out_of_scope');
  assert.equal(evaluateAssetScope({ asset: 'https://api.partner.org/v1/users', inScopePatterns: inScope, outOfScopePatterns: outOfScope }).status, 'in_scope');
  assert.equal(evaluateAssetScope({ asset: 'https://api.partner.org/v2/users', inScopePatterns: inScope, outOfScopePatterns: outOfScope }).status, 'unmatched');
  assert.equal(evaluateAssetScope({ asset: 'https://other.io', inScopePatterns: inScope, outOfScopePatterns: outOfScope }).status, 'unmatched');
});

test('auditCorsAndCookies flags wildcard+credentials, null origin, and missing cookie flags', () => {
  const risky = `HTTP/2 200
Access-Control-Allow-Origin: *
Access-Control-Allow-Credentials: true
Set-Cookie: sid=xyz; Path=/`;

  const report = auditCorsAndCookies(risky);
  assert.ok(report.score < 50);
  assert.ok(report.findings.some((f) => f.id === 'cors-wildcard-creds' && f.severity === 'critical'));
  assert.ok(report.findings.some((f) => f.id === 'cookie-secure-0'));
  assert.ok(report.findings.some((f) => f.id === 'cookie-httponly-0'));
  assert.ok(report.findings.some((f) => f.id === 'cookie-samesite-0'));

  const hardened = `HTTP/2 200
Access-Control-Allow-Origin: https://app.example.com
Vary: Origin
Set-Cookie: __Host-sid=xyz; Path=/; Secure; HttpOnly; SameSite=Lax`;

  const cleanReport = auditCorsAndCookies(hardened);
  assert.equal(cleanReport.score, 100);
  assert.equal(cleanReport.grade, 'A');
  assert.equal(cleanReport.findings.length, 0);
});

test('gradeFindingReport and buildBugBountyMarkdownReport score completeness and block out-of-scope', () => {
  const input = {
    title: 'Missing SameSite and HttpOnly flags on session cookie',
    asset: 'https://app.example.com/api/session',
    category: 'CWE-614 / OWASP A05',
    cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:L/I:L/A:N',
    summary: 'The session cookie returned by /api/session omits Secure, HttpOnly, and SameSite flags.',
    impact: 'Increases exposure to cross-site request forgery and client-side token exposure.',
    verificationNotes: 'Observed Set-Cookie header in staging response without hardening flags.',
    remediation: 'Emit Secure, HttpOnly, and SameSite=Lax on all authentication cookies server-side.',
    retestCriteria: 'Confirm Set-Cookie includes Secure, HttpOnly, and SameSite=Lax on fresh sign-in.',
  };

  const scope = evaluateAssetScope({
    asset: input.asset,
    inScopePatterns: ['*.example.com'],
    outOfScopePatterns: [],
  });
  const ready = gradeFindingReport(input, scope.status);
  assert.equal(ready.score, 100);
  assert.equal(ready.grade, 'Ready');

  const md = buildBugBountyMarkdownReport({
    input,
    scope,
    cvssScore: 5.4,
    cvssSeverity: 'medium',
    readiness: ready,
  });
  assert.match(md, /# Security Finding:/);
  assert.match(md, /IN_SCOPE/);
  assert.match(md, /CVSS v3\.1: 5\.4/);

  const blocked = gradeFindingReport(input, 'out_of_scope');
  assert.equal(blocked.grade, 'Incomplete');
  assert.ok(blocked.missing.some((m) => /OUT-OF-SCOPE/i.test(m)));
});
