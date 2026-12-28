import type { CareerProfile, InvoiceRecord } from '../shared/types';

export function buildSeedInvoices(timestamp: string): InvoiceRecord[] {
  return [
    {
      id: 'inv-seed-1',
      number: 'INV-2026-001',
      kind: 'invoice',
      status: 'paid',
      issuerName: 'Dhiyami Advisory',
      issuerEmail: 'founder@dhiyami.example.com',
      clientName: 'FinGuard API',
      clientEmail: 'billing@finguard.example.com',
      issueDate: '2026-12-01',
      dueDate: '2026-12-15',
      taxRatePct: 0,
      items: [
        { description: 'Monthly Security Retainer — OpenAPI & Header Hardening', quantity: 1, unitPriceUsd: 4500 },
      ],
      notes: 'Thank you for your business. Paid via bank transfer.',
      linkedSource: 'FinGuard API',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    {
      id: 'inv-seed-2',
      number: 'QTE-2026-004',
      kind: 'quote',
      status: 'sent',
      issuerName: 'Dhiyami Advisory',
      issuerEmail: 'founder@dhiyami.example.com',
      clientName: 'Seed-Stage AI SaaS',
      issueDate: '2026-12-18',
      dueDate: '2027-01-02',
      taxRatePct: 0,
      items: [
        { description: 'SOC 2 Gap Assessment & Control Mapping', quantity: 1, unitPriceUsd: 2200 },
        { description: 'LLM Prompt Guardrails & RAG PII Scan', quantity: 1, unitPriceUsd: 1300 },
      ],
      notes: 'Quote valid for 14 days. 50% deposit upon kickoff, 50% on final sign-off report.',
      linkedSource: 'Seed-Stage AI SaaS',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  ];
}

export function buildDefaultCareerProfile(timestamp: string): CareerProfile {
  return {
    fullName: 'Founder & Engineer',
    headline: 'Full-Stack AI/ML & Product Security Engineer',
    email: 'technogenius1500@gmail.com',
    location: 'Remote / Worldwide',
    websiteUrl: '',
    githubUrl: '',
    linkedinUrl: '',
    summary:
      'Builder and startup founder creating reliable full-stack AI/ML platforms, multi-agent automation workflows, and defensive security tooling. Strong track record shipping TypeScript, React, Node.js, REST APIs, LLM evaluation pipelines, and compliance-ready cloud software.',
    skills: [
      'TypeScript',
      'React 19',
      'Node.js',
      'Express',
      'Tailwind CSS',
      'LLM Agents',
      'RAG',
      'OWASP AppSec',
      'OpenAPI',
      'Docker',
      'SOC 2',
      'EU AI Act',
      'Automated Testing',
    ],
    updatedAt: timestamp,
  };
}
