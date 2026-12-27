import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeJobMatch,
  buildFreelanceProposalMarkdown,
  buildPortfolioCaseStudyMarkdown,
  computeCareerMetrics,
} from './careerSuite';

test('analyzeJobMatch calculates match score, matched/missing skills, and suggestions', () => {
  const result = analyzeJobMatch(
    'Built full-stack TypeScript, React, Node.js, Express, and Tailwind apps with 104 unit tests passing and OWASP hardening.',
    'Looking for a Senior Engineer with TypeScript, React, Node.js, Docker, Kubernetes, and PostgreSQL experience.'
  );

  assert.ok(result.matchedSkills.includes('typescript'));
  assert.ok(result.matchedSkills.includes('react'));
  assert.ok(result.matchedSkills.includes('node.js'));
  assert.ok(result.missingSkills.includes('docker'));
  assert.ok(result.missingSkills.includes('kubernetes'));
  assert.ok(result.matchScore >= 30 && result.matchScore <= 80);
  assert.ok(result.suggestions.length >= 1);
});

test('analyzeJobMatch rejects empty input', () => {
  assert.throws(() => analyzeJobMatch('', 'TypeScript React'), /required/i);
  assert.throws(() => analyzeJobMatch('React developer', '   '), /required/i);
});

test('buildPortfolioCaseStudyMarkdown formats structured case study Markdown', () => {
  const md = buildPortfolioCaseStudyMarkdown({
    id: 'p-1',
    title: 'Dhiyami Workspace',
    tagline: 'AI/ML & security operations suite',
    category: 'ai_ml',
    role: 'Founder & Lead Engineer',
    techStack: ['TypeScript', 'React', 'Node.js'],
    impactMetrics: '35 tools, 21 agents, 100+ unit tests',
    summary: 'Built an end-to-end workspace with compliance readiness and deterministic audits.',
    liveUrl: 'https://example.com',
    featured: true,
    createdAt: '2026-12-23T00:00:00.000Z',
    updatedAt: '2026-12-23T00:00:00.000Z',
  });

  assert.ok(md.includes('# Dhiyami Workspace'));
  assert.ok(md.includes('AI / ML Engineering'));
  assert.ok(md.includes('`TypeScript`'));
  assert.ok(md.includes('https://example.com'));
});

test('buildFreelanceProposalMarkdown includes client, timeline, budget, and proof point', () => {
  const md = buildFreelanceProposalMarkdown({
    senderName: 'Alex Founder',
    clientName: 'Acme AI',
    projectTitle: 'RAG Security Hardening',
    budgetUsd: 3500,
    timeline: '2 weeks',
    problemSummary: 'Need prompt injection protection and PII scrubbing.',
    proposedApproach: 'Audit pipelines, add guardrails, ship tests.',
    proofProjectTitle: 'Dhiyami Workspace',
    proofMetrics: '35 built-in audit tools',
  });

  assert.ok(md.includes('Hi Acme AI,'));
  assert.ok(md.includes('$3,500 USD'));
  assert.ok(md.includes('2 weeks'));
  assert.ok(md.includes('Dhiyami Workspace'));
  assert.ok(md.includes('Alex Founder'));
});

test('computeCareerMetrics aggregates portfolio, jobs, and freelance pipelines', () => {
  const metrics = computeCareerMetrics({
    projects: [
      {
        id: 'p1',
        title: 'A',
        tagline: 't',
        category: 'saas',
        role: 'Founder',
        techStack: [],
        impactMetrics: 'm',
        summary: 's',
        featured: true,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'p2',
        title: 'B',
        tagline: 't',
        category: 'security',
        role: 'Eng',
        techStack: [],
        impactMetrics: 'm',
        summary: 's',
        featured: false,
        createdAt: '',
        updatedAt: '',
      },
    ],
    jobs: [
      { id: 'j1', company: 'X', role: 'SWE', location: 'Remote', stage: 'interview', notes: '', createdAt: '', updatedAt: '' },
      { id: 'j2', company: 'Y', role: 'SWE', location: 'Remote', stage: 'rejected', notes: '', createdAt: '', updatedAt: '' },
      { id: 'j3', company: 'Z', role: 'ML', location: 'Remote', stage: 'offer', notes: '', createdAt: '', updatedAt: '' },
    ],
    leads: [
      { id: 'l1', clientName: 'C1', platform: 'Upwork', projectTitle: 'API Audit', stage: 'proposal_sent', budgetUsd: 2000, timeline: '2w', scopeSummary: 's', createdAt: '', updatedAt: '' },
      { id: 'l2', clientName: 'C2', platform: 'Direct', projectTitle: 'AI App', stage: 'won', budgetUsd: 5000, timeline: '4w', scopeSummary: 's', createdAt: '', updatedAt: '' },
    ],
  });

  assert.equal(metrics.totalPortfolio, 2);
  assert.equal(metrics.featuredPortfolio, 1);
  assert.equal(metrics.activeJobs, 2);
  assert.equal(metrics.interviews, 1);
  assert.equal(metrics.offers, 1);
  assert.equal(metrics.openLeads, 1);
  assert.equal(metrics.pipelineValueUsd, 2000);
  assert.equal(metrics.wonRevenueUsd, 5000);
});
