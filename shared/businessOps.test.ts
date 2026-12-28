import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildClientSecurityPackMarkdown,
  buildInterviewPrepMarkdown,
  buildInvoiceDraftFromQuote,
  buildInvoiceMarkdown,
  buildOutreachMarkdown,
  buildResumeMarkdown,
  computeInvoiceTotals,
  summarizeInvoices,
} from './businessOps';

test('computeInvoiceTotals calculates subtotal, tax, and rounded total accurately', () => {
  const totals = computeInvoiceTotals(
    [
      { description: 'Security Audit', quantity: 1, unitPriceUsd: 3000 },
      { description: 'Retest Hours', quantity: 2, unitPriceUsd: 250 },
    ],
    10
  );
  assert.equal(totals.subtotal, 3500);
  assert.equal(totals.taxAmount, 350);
  assert.equal(totals.total, 3850);
});

test('summarizeInvoices aggregates paid, sent, overdue, and draft buckets', () => {
  const summary = summarizeInvoices([
    {
      id: '1', number: 'INV-1', kind: 'invoice', status: 'paid', issuerName: 'Me', clientName: 'A',
      issueDate: '2026-12-01', dueDate: '2026-12-15', taxRatePct: 0,
      items: [{ description: 'Work', quantity: 1, unitPriceUsd: 2000 }], notes: '', createdAt: '', updatedAt: '',
    },
    {
      id: '2', number: 'INV-2', kind: 'invoice', status: 'overdue', issuerName: 'Me', clientName: 'B',
      issueDate: '2026-11-01', dueDate: '2026-11-15', taxRatePct: 0,
      items: [{ description: 'Work', quantity: 1, unitPriceUsd: 1000 }], notes: '', createdAt: '', updatedAt: '',
    },
    {
      id: '3', number: 'Q-1', kind: 'quote', status: 'draft', issuerName: 'Me', clientName: 'C',
      issueDate: '2026-12-10', dueDate: '2026-12-24', taxRatePct: 0,
      items: [{ description: 'Work', quantity: 1, unitPriceUsd: 1500 }], notes: '', createdAt: '', updatedAt: '',
    },
  ]);

  assert.equal(summary.paidTotal, 2000);
  assert.equal(summary.overdueTotal, 1000);
  assert.equal(summary.outstandingTotal, 1000);
  assert.equal(summary.draftTotal, 1500);
  assert.equal(summary.invoiceCount, 2);
  assert.equal(summary.quoteCount, 1);
});

test('buildInvoiceMarkdown outputs itemized invoice Markdown', () => {
  const md = buildInvoiceMarkdown({
    id: '1', number: 'INV-2026-001', kind: 'invoice', status: 'sent',
    issuerName: 'Dhiyami Studio', clientName: 'FinGuard API',
    issueDate: '2026-12-20', dueDate: '2027-01-03', taxRatePct: 0,
    items: [{ description: 'API Security Review', quantity: 1, unitPriceUsd: 4500 }],
    notes: 'Net 14 payment terms.', createdAt: '', updatedAt: '',
  });
  assert.ok(md.includes('# INVOICE — INV-2026-001'));
  assert.ok(md.includes('FinGuard API'));
  assert.ok(md.includes('$4500.00'));
});

test('buildResumeMarkdown orders featured projects first', () => {
  const md = buildResumeMarkdown(
    {
      fullName: 'Founder Name',
      headline: 'Full-Stack AI & Security Engineer',
      email: 'me@example.com',
      location: 'Remote',
      summary: 'Builds resilient AI systems.',
      skills: ['TypeScript', 'React'],
      updatedAt: '',
    },
    [
      { id: '1', title: 'Secondary App', tagline: 't', category: 'fullstack', role: 'Dev', techStack: ['JS'], impactMetrics: 'm', summary: 's', featured: false, createdAt: '', updatedAt: '' },
      { id: '2', title: 'Featured AI Suite', tagline: 't', category: 'ai_ml', role: 'Founder', techStack: ['TS'], impactMetrics: 'm', summary: 's', featured: true, createdAt: '', updatedAt: '' },
    ]
  );
  assert.ok(md.indexOf('Featured AI Suite') < md.indexOf('Secondary App'));
  assert.ok(md.includes('Founder Name'));
});

test('buildOutreachMarkdown formats cover letter, linkedin DM, and followup', () => {
  const dm = buildOutreachMarkdown({
    channel: 'linkedin_dm', senderName: 'Sam', companyOrClient: 'Acme',
    roleOrProject: 'AI Engineer', projectTitle: 'Dhiyami', projectImpact: '35 tools shipped',
  });
  const cl = buildOutreachMarkdown({
    channel: 'cover_letter', senderName: 'Sam', companyOrClient: 'Acme',
    roleOrProject: 'AI Engineer', projectTitle: 'Dhiyami', projectImpact: '35 tools shipped',
  });
  const fu = buildOutreachMarkdown({
    channel: 'freelance_followup', senderName: 'Sam', companyOrClient: 'Acme',
    roleOrProject: 'SOC 2 Audit', projectTitle: 'Dhiyami', projectImpact: '35 tools shipped',
  });

  assert.ok(dm.includes('Acme'));
  assert.ok(cl.includes('Dear Acme Hiring Team'));
  assert.ok(fu.includes('Quick follow-up'));
});

test('buildClientSecurityPackMarkdown combines scope, readiness, gaps, and model cards', () => {
  const md = buildClientSecurityPackMarkdown({
    client: {
      id: 'c1', name: 'FinGuard', industry: 'FinTech', contactName: 'Riya',
      stage: 'active', monthlyRetainerUsd: 4500, scopeSummary: 'OpenAPI & SOC 2 review',
      createdAt: '', updatedAt: '',
    },
    controls: [
      { id: '1', framework: 'SOC 2', code: 'CC6.1', title: 'Auth', status: 'passing', evidenceNote: 'Done', updatedAt: '' },
      { id: '2', framework: 'ISO 27001', code: 'A.8.28', title: 'SBOM', status: 'gap', evidenceNote: 'Pending', updatedAt: '' },
    ],
    modelCards: [
      { id: 'm1', modelName: 'Triage Bot', version: 'v1.0', provider: 'LLM', owner: 'Lead', riskTier: 'limited', intendedUse: 'u', evalMetrics: 'e', guardrails: 'g', limitations: 'l', complianceTags: [], createdAt: '', updatedAt: '' },
    ],
  });

  assert.ok(md.includes('Client Security & Compliance Pack — FinGuard'));
  assert.ok(md.includes('**50%**'));
  assert.ok(md.includes('ISO 27001 A.8.28'));
  assert.ok(md.includes('Triage Bot'));
});

test('buildInvoiceDraftFromQuote converts quote line items into a draft invoice with net-14 due date', () => {
  const draft = buildInvoiceDraftFromQuote(
    {
      id: 'q1', number: 'QTE-2026-004', kind: 'quote', status: 'sent',
      issuerName: 'Dhiyami Advisory', issuerEmail: 'me@example.com',
      clientName: 'Nova AI', clientEmail: 'ap@nova.ai',
      issueDate: '2026-12-10', dueDate: '2026-12-24', taxRatePct: 5,
      items: [{ description: 'LLM Audit', quantity: 2, unitPriceUsd: 1500 }],
      notes: 'Original quote note.', linkedSource: 'Nova AI Lead',
      createdAt: '', updatedAt: '',
    },
    3,
    '2026-12-20'
  );
  assert.equal(draft.kind, 'invoice');
  assert.equal(draft.status, 'draft');
  assert.equal(draft.number, 'INV-2026-004');
  assert.equal(draft.issueDate, '2026-12-20');
  assert.equal(draft.dueDate, '2027-01-03');
  assert.equal(draft.taxRatePct, 5);
  assert.equal(draft.items[0].unitPriceUsd, 1500);
  assert.ok(draft.notes.includes('QTE-2026-004'));
});

test('buildInterviewPrepMarkdown detects security vs AI/ML tracks and embeds anchor project proof', () => {
  const secKit = buildInterviewPrepMarkdown({
    job: { company: 'CloudSec Corp', role: 'AppSec Engineer', location: 'Remote', matchScore: 84, notes: 'OWASP & SOC 2 focus' },
    project: { title: 'Release Gate', role: 'Lead', impactMetrics: '< 5ms audits', techStack: ['TypeScript', 'Docker'], summary: 's' },
  });
  assert.ok(secKit.includes('Application & Product Security'));
  assert.ok(secKit.includes('Release Gate'));
  assert.ok(secKit.includes('BOLA/IDOR'));

  const aiKit = buildInterviewPrepMarkdown({
    job: { company: 'GenAI Labs', role: 'Full-Stack AI Engineer', location: 'Remote', notes: 'RAG agents' },
  });
  assert.ok(aiKit.includes('AI / ML & LLM Systems'));
  assert.ok(aiKit.includes('human-in-the-loop'));
});
