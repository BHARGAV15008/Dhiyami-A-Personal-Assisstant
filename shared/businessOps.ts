import { computeComplianceSummary } from './startupSuite';
import type {
  CareerProfile,
  ComplianceControl,
  InvoiceLineItem,
  InvoiceRecord,
  JobApplication,
  ModelCardEntry,
  PortfolioProject,
  StartupClient,
} from './types';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface InvoiceTotals {
  subtotal: number;
  taxAmount: number;
  total: number;
}

export function computeInvoiceTotals(items: InvoiceLineItem[], taxRatePct: number): InvoiceTotals {
  const safeTax = Math.max(0, Math.min(50, Number(taxRatePct) || 0));
  const subtotal = items.reduce((sum, item) => {
    const qty = Math.max(0, Number(item.quantity) || 0);
    const price = Math.max(0, Number(item.unitPriceUsd) || 0);
    return sum + qty * price;
  }, 0);
  const taxAmount = (subtotal * safeTax) / 100;
  return {
    subtotal: round2(subtotal),
    taxAmount: round2(taxAmount),
    total: round2(subtotal + taxAmount),
  };
}

export interface InvoiceSummary {
  paidTotal: number;
  outstandingTotal: number;
  overdueTotal: number;
  draftTotal: number;
  invoiceCount: number;
  quoteCount: number;
}

export function summarizeInvoices(invoices: InvoiceRecord[]): InvoiceSummary {
  let paidTotal = 0;
  let outstandingTotal = 0;
  let overdueTotal = 0;
  let draftTotal = 0;
  let invoiceCount = 0;
  let quoteCount = 0;

  for (const inv of invoices) {
    if (inv.kind === 'quote') quoteCount += 1;
    else invoiceCount += 1;
    const { total } = computeInvoiceTotals(inv.items, inv.taxRatePct);
    if (inv.status === 'paid') paidTotal += total;
    else if (inv.status === 'overdue') {
      overdueTotal += total;
      outstandingTotal += total;
    } else if (inv.status === 'sent') {
      outstandingTotal += total;
    } else {
      draftTotal += total;
    }
  }

  return {
    paidTotal: round2(paidTotal),
    outstandingTotal: round2(outstandingTotal),
    overdueTotal: round2(overdueTotal),
    draftTotal: round2(draftTotal),
    invoiceCount,
    quoteCount,
  };
}

export function buildInvoiceMarkdown(inv: InvoiceRecord): string {
  const totals = computeInvoiceTotals(inv.items, inv.taxRatePct);
  const heading = inv.kind === 'quote' ? 'QUOTE' : 'INVOICE';
  return [
    `# ${heading} — ${inv.number}`,
    '',
    `**Status:** ${inv.status.toUpperCase()}`,
    `**From:** ${inv.issuerName}${inv.issuerEmail ? ` (${inv.issuerEmail})` : ''}`,
    `**Bill To:** ${inv.clientName}${inv.clientEmail ? ` (${inv.clientEmail})` : ''}`,
    `**Issue Date:** ${inv.issueDate}  |  **Due Date:** ${inv.dueDate}`,
    '',
    '| Description | Qty | Unit Price (USD) | Line Total (USD) |',
    '| --- | ---: | ---: | ---: |',
    ...inv.items.map((item) => {
      const lineTotal = round2(Math.max(0, item.quantity) * Math.max(0, item.unitPriceUsd));
      return `| ${item.description} | ${item.quantity} | $${item.unitPriceUsd.toFixed(2)} | $${lineTotal.toFixed(2)} |`;
    }),
    '',
    `- **Subtotal:** $${totals.subtotal.toFixed(2)}`,
    `- **Tax (${inv.taxRatePct}%):** $${totals.taxAmount.toFixed(2)}`,
    `- **Total Due:** **$${totals.total.toFixed(2)} USD**`,
    ...(inv.notes.trim() ? ['', '## Notes & Payment Terms', inv.notes.trim()] : []),
  ].join('\n');
}

export function buildResumeMarkdown(profile: CareerProfile, projects: PortfolioProject[]): string {
  const ordered = [...projects].sort((a, b) => Number(b.featured) - Number(a.featured));
  const links = [
    profile.email ? profile.email : '',
    profile.location ? profile.location : '',
    profile.websiteUrl ? profile.websiteUrl : '',
    profile.githubUrl ? profile.githubUrl : '',
    profile.linkedinUrl ? profile.linkedinUrl : '',
  ].filter(Boolean);

  return [
    `# ${profile.fullName}`,
    `**${profile.headline}**`,
    links.join(' · '),
    '',
    '## Summary',
    profile.summary,
    '',
    '## Core Skills',
    profile.skills.join(' · '),
    '',
    '## Selected Projects & Impact',
    ...ordered.flatMap((p) => [
      `### ${p.title} — *${p.role}*`,
      `${p.tagline}`,
      `- **Impact:** ${p.impactMetrics}`,
      `- **Stack:** ${p.techStack.join(', ')}`,
      ...(p.liveUrl ? [`- **Live:** ${p.liveUrl}`] : []),
      ...(p.repoUrl ? [`- **Repo:** ${p.repoUrl}`] : []),
      '',
    ]),
  ].join('\n');
}

export type OutreachChannel = 'cover_letter' | 'linkedin_dm' | 'freelance_followup';

export interface OutreachParams {
  channel: OutreachChannel;
  senderName: string;
  companyOrClient: string;
  roleOrProject: string;
  projectTitle: string;
  projectImpact: string;
  customAngle?: string;
}

export function buildOutreachMarkdown(params: OutreachParams): string {
  const sender = params.senderName.trim() || 'Founder & Engineer';
  const target = params.companyOrClient.trim() || 'your team';
  const roleOrProject = params.roleOrProject.trim() || 'this opportunity';
  const proof = params.projectTitle.trim() || 'Dhiyami Workspace';
  const impact = params.projectImpact.trim() || 'production AI/ML and security systems shipped end-to-end';
  const angle = params.customAngle?.trim();

  if (params.channel === 'linkedin_dm') {
    return [
      `Hi ${target} team — I saw you're hiring for **${roleOrProject}** and wanted to reach out directly.`,
      '',
      `I recently built **${proof}** (${impact}).${angle ? ` ${angle}` : ''}`,
      '',
      `Would love to share a quick 2-minute demo or tailored note if helpful. Happy to connect!`,
      `— ${sender}`,
    ].join('\n');
  }

  if (params.channel === 'freelance_followup') {
    return [
      `Subject: Quick follow-up — ${roleOrProject}`,
      '',
      `Hi ${target},`,
      '',
      `Just checking in on the proposal I shared for **${roleOrProject}**.`,
      angle ? `${angle}\n` : '',
      `As a quick reference, here's closely related work I shipped: **${proof}** (${impact}).`,
      '',
      `Let me know if you'd like to adjust scope, timeline, or hop on a quick 10-minute call this week.`,
      '',
      `Best,`,
      sender,
    ]
      .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
      .join('\n');
  }

  return [
    `Subject: Application — ${roleOrProject}`,
    '',
    `Dear ${target} Hiring Team,`,
    '',
    `I am writing to apply for the **${roleOrProject}** role. I build production full-stack AI/ML and security software with a strong focus on reliability, measurable outcomes, and clean architecture.`,
    '',
    `Most recently, I created **${proof}**, delivering ${impact}.${angle ? ` ${angle}` : ''}`,
    '',
    `I would welcome the chance to discuss how this hands-on experience can help ${target} ship faster and safer. Thank you for your time and consideration.`,
    '',
    `Best regards,`,
    sender,
  ].join('\n');
}

export function buildClientSecurityPackMarkdown(params: {
  client: StartupClient;
  controls: ComplianceControl[];
  modelCards: ModelCardEntry[];
}): string {
  const { client, controls, modelCards } = params;
  const summary = computeComplianceSummary(controls);
  const gaps = controls.filter((c) => c.status === 'gap');
  const inProgress = controls.filter((c) => c.status === 'in_progress');
  const dateStr = new Date().toISOString().slice(0, 10);

  return [
    `# Client Security & Compliance Pack — ${client.name}`,
    '',
    `| Field | Details |`,
    `| --- | --- |`,
    `| Client | ${client.name} (${client.industry}) |`,
    `| Contact | ${client.contactName || '—'} |`,
    `| Engagement Stage | ${client.stage.toUpperCase()} |`,
    `| Target Date | ${client.targetDate || '—'} |`,
    `| Prepared On | ${dateStr} |`,
    `| Overall Readiness | **${summary.overallPercent}%** (${summary.passing}/${summary.total} passing) |`,
    '',
    '## Authorized Engagement Scope',
    client.scopeSummary,
    '',
    '## Framework Readiness',
    ...summary.byFramework.map(
      (fw) =>
        `- **${fw.framework}:** ${fw.percent}% (Pass: ${fw.passing} · In Progress: ${fw.inProgress} · Gap: ${fw.gap})`
    ),
    '',
    '## Priority Gaps Requiring Remediation',
    ...(gaps.length > 0
      ? gaps.map((g) => `- **${g.framework} ${g.code}** — ${g.title} _(${g.evidenceNote || 'Evidence pending'})_`)
      : ['- No critical gaps currently open.']),
    '',
    '## In-Progress Controls',
    ...(inProgress.length > 0
      ? inProgress.map((c) => `- **${c.framework} ${c.code}** — ${c.title}`)
      : ['- None pending.']),
    '',
    '## Documented AI Model Cards',
    ...(modelCards.length > 0
      ? modelCards.map(
          (m) => `- **${m.modelName}** (\`${m.version}\`, ${m.riskTier.toUpperCase()} risk) — ${m.owner}`
        )
      : ['- No model cards attached yet.']),
  ].join('\n');
}

export function buildInvoiceDraftFromQuote(
  quote: InvoiceRecord,
  existingInvoiceCount: number,
  issueDate?: string,
  dueDate?: string
): Omit<InvoiceRecord, 'id' | 'createdAt' | 'updatedAt'> {
  const today = issueDate ?? new Date().toISOString().slice(0, 10);
  const due =
    dueDate ??
    new Date(new Date(`${today}T00:00:00Z`).getTime() + 14 * 86_400_000)
      .toISOString()
      .slice(0, 10);
  const year = today.slice(0, 4);
  const seq = String(Math.max(1, existingInvoiceCount + 1)).padStart(3, '0');
  return {
    number: `INV-${year}-${seq}`,
    kind: 'invoice',
    status: 'draft',
    issuerName: quote.issuerName,
    issuerEmail: quote.issuerEmail,
    clientName: quote.clientName,
    clientEmail: quote.clientEmail,
    issueDate: today,
    dueDate: due,
    taxRatePct: quote.taxRatePct,
    items: quote.items.map((it) => ({
      description: it.description,
      quantity: it.quantity,
      unitPriceUsd: it.unitPriceUsd,
    })),
    notes: `Converted from quote ${quote.number}. Payment due within 14 days via bank transfer.`,
    linkedSource: quote.linkedSource ?? quote.number,
  };
}

export type InterviewFocusTrack = 'auto' | 'ai_ml' | 'security' | 'fullstack';

export function buildInterviewPrepMarkdown(params: {
  job: Pick<JobApplication, 'company' | 'role' | 'location' | 'notes' | 'matchScore'>;
  project?: Pick<PortfolioProject, 'title' | 'role' | 'impactMetrics' | 'techStack' | 'summary'>;
  focusTrack?: InterviewFocusTrack;
}): string {
  const { job, project } = params;
  const roleLower = `${job.role} ${job.notes ?? ''}`.toLowerCase();
  const track: Exclude<InterviewFocusTrack, 'auto'> =
    params.focusTrack && params.focusTrack !== 'auto'
      ? params.focusTrack
      : /security|appsec|secops|pentest|soc\s*2|owasp|cloud sec/.test(roleLower)
        ? 'security'
        : /\bai\b|\bml\b|llm|agent|rag|data|nlp/.test(roleLower)
          ? 'ai_ml'
          : 'fullstack';

  const trackTitle =
    track === 'security'
      ? 'Application & Product Security'
      : track === 'ai_ml'
        ? 'AI / ML & LLM Systems'
        : 'Full-Stack Architecture & Delivery';

  const technicalQuestions =
    track === 'security'
      ? [
          'How do you triage and prioritize findings across OpenAPI specs, dependencies (SBOM), and containers under tight release deadlines?',
          'Walk through how you protect multi-tenant APIs against BOLA/IDOR, SSRF, and overly permissive CORS.',
          'How do you secure LLM-powered features against prompt injection, indirect data poisoning, and excessive tool agency?',
          'What practical controls take an early-stage startup from ad-hoc security to SOC 2 / EU AI Act readiness fastest?',
        ]
      : track === 'ai_ml'
        ? [
            'How do you evaluate RAG and agentic workflows deterministically before shipping prompt or model updates?',
            'Where do you enforce human-in-the-loop approvals vs autonomous tool execution, and how do you handle timeouts/fallbacks?',
            'How do you balance inference cost, latency, and quality (e.g., routing, caching, token budgets, context pruning)?',
            'How do you keep PII and secrets out of training/RAG datasets and LLM prompts?',
          ]
        : [
            'Design an end-to-end async workflow engine with schema validation, retries, audit logs, and graceful error handling.',
            'How do you keep TypeScript frontend state and backend API contracts cleanly synced without brittle duplication?',
            'What testing pyramid gives solo builders or small teams high confidence without slowing down shipping?',
            'Walk through a performance or reliability bottleneck you diagnosed and fixed in production.',
          ];

  const proofTitle = project?.title ?? 'Dhiyami Workspace';
  const proofImpact = project?.impactMetrics ?? 'production full-stack AI/ML & security tooling shipped end-to-end';
  const proofStack = project?.techStack?.join(', ') || 'TypeScript, React, Node.js, Express';

  return [
    `# Interview Prep Kit — ${job.company}`,
    `**Role:** ${job.role} (${job.location})${job.matchScore !== undefined ? ` · **Match:** ${job.matchScore}%` : ''}`,
    `**Focus Track:** ${trackTitle}`,
    '',
    '## Anchor Proof Story (STAR Framing)',
    `- **Project:** ${proofTitle} (${project?.role ?? 'Founder & Lead Engineer'})`,
    `- **Stack:** ${proofStack}`,
    `- **Measurable Impact:** ${proofImpact}`,
    `- **Key Talking Point:** Frame the problem, your architectural trade-offs (deterministic checks vs LLM calls, safety tiers, atomic persistence), and the concrete outcome.`,
    ...(job.notes?.trim() ? [`- **Role Note:** ${job.notes.trim()}`] : []),
    '',
    `## Likely Technical & System Design Questions (${trackTitle})`,
    ...technicalQuestions.map((q, i) => `${i + 1}. ${q}`),
    '',
    '## Ownership & Behavioral Prompts',
    '1. Tell me about a high-ambiguity product or security problem you owned from scoping to launch.',
    '2. Describe a time you made a pragmatic trade-off between speed to ship and long-term reliability or security.',
    '3. How do you communicate technical risk (e.g., critical findings or model limits) to non-technical founders or stakeholders?',
    '',
    '## Smart Questions to Ask Them',
    `1. What does success look like in the first 60–90 days for this ${job.role} role at ${job.company}?`,
    '2. Where is your biggest friction today between shipping velocity, evaluation/testing, and security compliance?',
    '3. How does the team decide when to use deterministic rules vs LLM-powered automation?',
  ].join('\n');
}
