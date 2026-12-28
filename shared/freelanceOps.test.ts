import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDefaultDeliveryChecklist,
  buildDeliveryReportMarkdown,
  buildInvoiceDraftFromLead,
  buildPortfolioDraftFromLead,
  computeDeliveryProgress,
  findBestPortfolioProof,
} from './freelanceOps';
import type { FreelanceLead, PortfolioProject } from './types';

const sampleLead: FreelanceLead = {
  id: 'lead-test-1',
  clientName: 'Nova FinTech',
  platform: 'Upwork',
  projectTitle: 'API Security Audit & LLM Guardrails',
  stage: 'qa_testing',
  budgetUsd: 4200,
  timeline: '2 weeks',
  scopeSummary: 'Audit Node.js OpenAPI endpoints for OWASP risks and harden RAG LLM prompts.',
  deliveryNotes: 'Fixed missing CORS allowlist and added prompt injection tests.',
  checklist: buildDefaultDeliveryChecklist('API Security Audit & LLM Guardrails'),
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-10T00:00:00.000Z',
};

test('computeDeliveryProgress accurately counts milestones, QA tests, and readiness', () => {
  const items = buildDefaultDeliveryChecklist('Demo Build');
  assert.equal(items.length, 7);
  const initial = computeDeliveryProgress(items);
  assert.equal(initial.percent, 0);
  assert.equal(initial.readyForHandoff, false);

  items[2].status = 'fail';
  const withFail = computeDeliveryProgress(items);
  assert.equal(withFail.failed, 1);
  assert.equal(withFail.qaFailed, 1);

  for (const item of items) item.status = 'pass';
  const done = computeDeliveryProgress(items);
  assert.equal(done.percent, 100);
  assert.equal(done.readyForHandoff, true);
});

test('findBestPortfolioProof picks the closest matching case study for a freelance brief', () => {
  const projects: PortfolioProject[] = [
    {
      id: 'p1',
      title: 'Recipe Blog UI',
      tagline: 'Static CSS layout',
      category: 'fullstack',
      role: 'Designer',
      techStack: ['HTML', 'CSS'],
      impactMetrics: 'Fast load',
      summary: 'Simple marketing blog',
      featured: true,
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'p2',
      title: 'Dhiyami Security Lab',
      tagline: 'OWASP & LLM Guardrails Audit Suite',
      category: 'security',
      role: 'Founder',
      techStack: ['Node.js', 'OpenAPI', 'OWASP', 'LLM'],
      impactMetrics: '123 tests passing',
      summary: 'RAG prompt audit and API hardening toolkit',
      featured: false,
      createdAt: '',
      updatedAt: '',
    },
  ];
  const proof = findBestPortfolioProof(sampleLead, projects);
  assert.equal(proof?.id, 'p2');
});

test('buildPortfolioDraftFromLead and buildInvoiceDraftFromLead produce valid drafts', () => {
  const doneLead: FreelanceLead = {
    ...sampleLead,
    checklist: sampleLead.checklist!.map((i) => ({ ...i, status: 'pass' as const })),
  };
  const portfolio = buildPortfolioDraftFromLead(doneLead);
  assert.equal(portfolio.category, 'security');
  assert.ok(portfolio.techStack.includes('Node.js'));
  assert.ok(portfolio.techStack.includes('OWASP'));
  assert.match(portfolio.impactMetrics, /7\/7/);

  const invoice = buildInvoiceDraftFromLead(doneLead, 4, {
    name: 'Alex Engineer',
    email: 'alex@example.com',
  });
  assert.equal(invoice.kind, 'invoice');
  assert.equal(invoice.status, 'draft');
  assert.equal(invoice.issuerName, 'Alex Engineer');
  assert.equal(invoice.issuerEmail, 'alex@example.com');
  assert.match(invoice.issueDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(invoice.linkedSource, `freelance:${doneLead.id}`);
  assert.equal(invoice.items[0].unitPriceUsd, 4200);
  assert.match(invoice.number, /^INV-\d{4}-004$/);

  const report = buildDeliveryReportMarkdown(doneLead, 'Alex');
  assert.match(report, /Ready for final client delivery/);
  assert.match(report, /Nova FinTech/);
});
