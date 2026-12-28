import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeCspPolicy,
  analyzeRagChunking,
  auditEmailAuthRecords,
  buildRoeDocument,
  computeClassificationMetrics,
  estimateTokenAndCost,
  evaluateLiteratureEvidence,
  evaluatePasswordPolicy,
  formatAcademicCitations,
  inspectJwtHygiene,
  scoreOwaspChecklist,
  scoreStrideRisk,
} from './domainSuite';

test('formatAcademicCitations and evaluateLiteratureEvidence produce structured research outputs', () => {
  const cites = formatAcademicCitations({
    authors: 'Vaswani, A. and Shazeer, N.',
    year: '2017',
    title: 'Attention Is All You Need',
    venue: 'NeurIPS',
    urlOrDoi: 'https://arxiv.org/abs/1706.03762',
  });
  assert.ok(cites.apa.includes('Attention Is All You Need'));
  assert.ok(cites.bibtex.includes('@article{'));

  const ev = evaluateLiteratureEvidence({
    title: 'Benchmark Study',
    year: new Date().getFullYear(),
    sampleSize: 1200,
    peerReviewed: true,
    hasReplication: true,
    openDataAvailable: true,
    clearMethodology: true,
  });
  assert.equal(ev.grade, 'A+');
  assert.equal(ev.score, 100);
});

test('estimateTokenAndCost, computeClassificationMetrics, and analyzeRagChunking compute accurate AI/ML stats', () => {
  const cost = estimateTokenAndCost({
    promptText: 'Summarize this architectural security report thoroughly.',
    expectedOutputTokens: 300,
    requestsPerDay: 500,
  });
  assert.ok(cost.inputTokens > 0);
  assert.equal(cost.models.length, 4);

  const m = computeClassificationMetrics({ tp: 90, fp: 10, fn: 5, tn: 95 });
  assert.equal(m.accuracy, 92.5);
  assert.equal(m.precision, 90);
  assert.ok(m.f1 > 90 && m.mcc > 0.8);

  const rag = analyzeRagChunking('Paragraph one explains RAG grounding. '.repeat(25), 300, 60);
  assert.ok(rag.chunkCount >= 2);
  assert.equal(rag.overlapPct, 20);
});

test('inspectJwtHygiene flags unsigned alg=none and sensitive claims offline', () => {
  const b64 = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj)).toString('base64url');
  const riskyJwt = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: 'u1', password: 'secret' })}.sig`;
  const report = inspectJwtHygiene(riskyJwt);
  assert.equal(report.validFormat, true);
  assert.equal(report.grade, 'F');
  assert.ok(report.findings.some((f) => f.severity === 'critical'));
  assert.ok(report.findings.some((f) => f.title.toLowerCase().includes('sensitive')));
});

test('analyzeCspPolicy, auditEmailAuthRecords, and evaluatePasswordPolicy grade hardening accurately', () => {
  const weakCsp = analyzeCspPolicy("script-src 'unsafe-inline' 'unsafe-eval' *");
  assert.ok(weakCsp.score < 40);

  const strongEmail = auditEmailAuthRecords({
    spfRecord: 'v=spf1 include:_spf.example.com -all',
    dmarcRecord: 'v=DMARC1; p=reject; rua=mailto:sec@example.com',
    dkimRecord: 'v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA',
  });
  assert.equal(strongEmail.grade, 'A+');

  const weakPw = evaluatePasswordPolicy('password123');
  const strongPw = evaluatePasswordPolicy('Solar!Timber#Quartz92-River');
  assert.ok(strongPw.entropyBits > weakPw.entropyBits + 50);
});

test('scoreOwaspChecklist, scoreStrideRisk, and buildRoeDocument support authorized defensive assessments', () => {
  const owasp = scoreOwaspChecklist({ w1: 'pass', w2: 'pass', w3: 'partial', l1: 'fail' });
  assert.equal(owasp.applicable, 4);
  assert.equal(owasp.prioritizedGaps.length, 2);

  assert.equal(scoreStrideRisk(5, 4).severity, 'critical');
  assert.equal(scoreStrideRisk(2, 2).severity, 'low');

  const roe = buildRoeDocument({
    orgName: 'Acme Corp',
    engagementName: 'Q4 Security Review',
    inScope: '- https://staging.acme.example',
    outOfScope: '- Production customer DB',
    windowLabel: 'Mon-Fri 09:00-17:00 UTC',
    emergencyContact: 'soc@acme.example',
  });
  assert.ok(roe.includes('Authorized Security Assessment'));
  assert.ok(roe.includes('Stop immediately'));
});
