import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPlaybookContextBlock,
  buildReportFilename,
  classifyUploadedFile,
  extractEvidenceForTool,
  extractSeverityCountsFromOutputs,
  inferMappedDhiyamiTools,
  inferPlaybookCategory,
  isPdfMagicBytes,
  isPdfUrl,
  parsePlaybookExtraction,
  selectRelevantPlaybooks,
} from './playbooks';
import type { LearnedPlaybook } from './types';

test('isPdfMagicBytes and isPdfUrl accurately detect PDF files and links', () => {
  const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(isPdfMagicBytes(pdfBytes), true);
  assert.equal(isPdfMagicBytes(pngBytes), false);
  assert.equal(isPdfMagicBytes(new Uint8Array([0x25, 0x50])), false);

  assert.equal(isPdfUrl('https://owasp.org/guide/testing-guide.pdf?v=4'), true);
  assert.equal(isPdfUrl('https://example.com/book.PDF#page=10'), true);
  assert.equal(isPdfUrl('https://example.com/docs/overview'), false);
});

test('classifyUploadedFile supports PDFs and text docs while rejecting executables', () => {
  assert.deepEqual(classifyUploadedFile('nmap-book.pdf', 'application/pdf'), { ok: true, kind: 'pdf' });
  assert.deepEqual(classifyUploadedFile('notes.md', ''), { ok: true, kind: 'text' });
  assert.deepEqual(classifyUploadedFile('rules.json', 'application/json'), { ok: true, kind: 'text' });
  assert.deepEqual(classifyUploadedFile('malware.exe', 'application/octet-stream'), { ok: false, kind: 'unsupported' });
});

test('inferPlaybookCategory and inferMappedDhiyamiTools map pentest books to real defensive tools', () => {
  const sampleBook =
    'OWASP Web Application Penetration Testing Guide covering HTTP headers, CSP bypass, SQL injection code review, firewall ports, and CVSS triage.';
  assert.equal(inferPlaybookCategory(sampleBook), 'pentest_defense');
  const tools = inferMappedDhiyamiTools(sampleBook);
  assert.ok(tools.includes('http_header_audit'));
  assert.ok(tools.includes('csp_policy_analyzer'));
  assert.ok(tools.includes('code_static_audit'));
  assert.ok(tools.includes('firewall_policy_audit'));
  assert.ok(tools.includes('cvss_threat_scorer'));
});

test('extractEvidenceForTool parses HTTP headers, CSP, JWT, firewall JSON, logs, and code', () => {
  const raw = [
    'HTTP/1.1 200 OK',
    'Server: Apache/2.4.49',
    "Content-Security-Policy: default-src 'self'; script-src 'unsafe-inline'",
    'Access-Control-Allow-Origin: *',
    '```json',
    '[{"id":"fw-1","direction":"ingress","action":"allow","cidr":"0.0.0.0/0","port":22}]',
    '```',
    'Token: eyJhbGciOiJub25lIn0.eyJzdWIiOiIxMjMifQ.sig',
    '192.0.2.10 GET /admin 403',
    'v=DMARC1; p=none; rua=mailto:sec@example.com',
  ].join('\n');

  assert.ok(extractEvidenceForTool('http_header_audit', raw));
  assert.equal(
    (extractEvidenceForTool('csp_policy_analyzer', raw) as { header: string }).header,
    "default-src 'self'; script-src 'unsafe-inline'"
  );
  assert.ok(extractEvidenceForTool('firewall_policy_audit', raw));
  assert.ok(extractEvidenceForTool('jwt_hygiene_inspector', raw));
  assert.ok(extractEvidenceForTool('log_anomaly_monitor', raw));
  assert.equal(
    (extractEvidenceForTool('email_auth_audit', raw) as { dmarcRecord: string }).dmarcRecord,
    'v=DMARC1; p=none; rua=mailto:sec@example.com'
  );
  assert.equal(extractEvidenceForTool('ml_confusion_metrics', raw), null);
});

test('extractSeverityCountsFromOutputs aggregates findings, CVSS, and risk rating', () => {
  const result = extractSeverityCountsFromOutputs([
    {
      output: {
        score: 62,
        findings: [
          { severity: 'high', title: 'Missing HSTS' },
          { severity: 'medium', title: 'Weak CSP' },
        ],
      },
    },
    {
      output: {
        alerts: [{ severity: 'critical', title: 'SQLi probe' }],
      },
    },
    {
      output: {
        vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
        score: 9.8,
      },
    },
  ]);

  assert.equal(result.severityCounts.critical, 2);
  assert.equal(result.severityCounts.high, 1);
  assert.equal(result.severityCounts.medium, 1);
  assert.equal(result.overallRisk, 'Critical');
  assert.equal(result.score, 62);
  assert.equal(result.grade, 'C');
});

test('parsePlaybookExtraction sanitizes unknown tool names and provides safe defaults', () => {
  const extracted = parsePlaybookExtraction(
    JSON.stringify({
      title: 'Web Recon & Hardening Playbook',
      toolName: 'OWASP ZAP / Nmap',
      category: 'pentest_defense',
      purpose: 'Structured web audit playbook.',
      mappedDhiyamiTools: ['http_header_audit', 'evil_shell_exec', 'code_static_audit'],
      steps: [
        { phase: 'Phase 1', title: 'Header review', commandOrAction: 'Inspect headers', expectedEvidence: 'Header dump' },
      ],
    }),
    {
      title: 'Web Pentesting Book',
      sourceType: 'pdf',
      domain: 'cybersecurity',
      contentHint: 'http headers static code audit',
    }
  );

  assert.deepEqual(extracted.mappedDhiyamiTools, ['http_header_audit', 'code_static_audit']);
  assert.equal(extracted.category, 'pentest_defense');
  assert.equal(extracted.steps.length, 1);
  assert.ok(extracted.safetyRules.length > 0);
  assert.ok(extracted.reportTemplate.length > 0);
});

test('selectRelevantPlaybooks and buildPlaybookContextBlock inject matching book playbooks', () => {
  const pb: LearnedPlaybook = {
    id: 'pb-1',
    title: 'OWASP Web Pentest Playbook',
    toolName: 'OWASP ZAP',
    sourceTitle: 'OWASP Testing Guide v4.2 PDF',
    sourceType: 'pdf',
    domain: 'cybersecurity',
    category: 'pentest_defense',
    purpose: 'Audit web headers, CSP, and source code defensively.',
    prerequisites: ['Written authorization'],
    steps: [
      {
        phase: 'Phase 1',
        title: 'Inspect HTTP headers',
        commandOrAction: 'Run http_header_audit',
        expectedEvidence: 'Header table',
      },
    ],
    checklists: ['HSTS enabled'],
    mappedDhiyamiTools: ['http_header_audit', 'csp_policy_analyzer'],
    reportTemplate: ['Executive Summary'],
    safetyRules: ['Authorized targets only'],
    tags: ['owasp', 'pentest', 'headers'],
    enabled: true,
    runCount: 1,
    createdAt: '2026-12-22T00:00:00.000Z',
    updatedAt: '2026-12-22T00:00:00.000Z',
  };

  const matched = selectRelevantPlaybooks([pb], 'Run the OWASP ZAP playbook on my headers', 2);
  assert.equal(matched.length, 1);
  const block = buildPlaybookContextBlock(matched);
  assert.match(block, /OWASP Web Pentest Playbook/);
  assert.match(block, /http_header_audit/);
  assert.equal(
    buildReportFilename('OWASP Web Pentest', 'Acme Staging', 'md'),
    'dhiyami-owasp-web-pentest-acme-staging.md'
  );
});
