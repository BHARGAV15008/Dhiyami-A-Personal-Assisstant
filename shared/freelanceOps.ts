import type {
  FreelanceChecklistItem,
  FreelanceLead,
  FreelanceStage,
  InvoiceRecord,
  PortfolioProject,
} from './types';

export const FREELANCE_STAGE_LABELS: Record<FreelanceStage, string> = {
  lead: 'New Lead',
  proposal_sent: 'Bid Sent',
  negotiation: 'Negotiation',
  won: 'Won',
  in_progress: 'Building',
  qa_testing: 'QA Testing',
  delivered: 'Delivered',
  lost: 'Lost',
};

export const FREELANCE_WON_STAGES: ReadonlySet<FreelanceStage> = new Set([
  'won',
  'in_progress',
  'qa_testing',
  'delivered',
]);

export function buildDefaultDeliveryChecklist(projectTitle: string): FreelanceChecklistItem[] {
  const shortTitle = (projectTitle || 'project').trim().slice(0, 48);
  return [
    {
      id: 'chk-scope',
      title: `Confirm scope, deliverables & acceptance criteria for ${shortTitle}`,
      kind: 'milestone',
      status: 'todo',
    },
    {
      id: 'chk-build',
      title: 'Complete core feature implementation & code review',
      kind: 'milestone',
      status: 'todo',
    },
    {
      id: 'chk-qa-func',
      title: 'Co-test main user flows, error states & edge cases',
      kind: 'qa_test',
      status: 'todo',
    },
    {
      id: 'chk-qa-ui',
      title: 'Verify responsive layout, accessibility & zero console errors',
      kind: 'qa_test',
      status: 'todo',
    },
    {
      id: 'chk-qa-sec',
      title: 'Security sanity check (auth, input validation, secrets & headers)',
      kind: 'qa_test',
      status: 'todo',
    },
    {
      id: 'chk-staging',
      title: 'Walk client through staging preview and resolve feedback',
      kind: 'handoff',
      status: 'todo',
    },
    {
      id: 'chk-handoff',
      title: 'Deliver documentation, send invoice & archive case study to portfolio',
      kind: 'handoff',
      status: 'todo',
    },
  ];
}

export interface DeliveryProgressSummary {
  total: number;
  passed: number;
  failed: number;
  todo: number;
  qaTotal: number;
  qaPassed: number;
  qaFailed: number;
  percent: number;
  readyForHandoff: boolean;
}

export function computeDeliveryProgress(
  items: FreelanceChecklistItem[] | undefined
): DeliveryProgressSummary {
  const list = Array.isArray(items) ? items : [];
  const total = list.length;
  const passed = list.filter((i) => i.status === 'pass').length;
  const failed = list.filter((i) => i.status === 'fail').length;
  const todo = total - passed - failed;
  const qaList = list.filter((i) => i.kind === 'qa_test');
  const qaTotal = qaList.length;
  const qaPassed = qaList.filter((i) => i.status === 'pass').length;
  const qaFailed = qaList.filter((i) => i.status === 'fail').length;
  const percent = total > 0 ? Math.round((passed / total) * 100) : 0;
  const readyForHandoff = total > 0 && failed === 0 && qaFailed === 0 && passed === total;

  return {
    total,
    passed,
    failed,
    todo,
    qaTotal,
    qaPassed,
    qaFailed,
    percent,
    readyForHandoff,
  };
}

function tokenize(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/)
    .filter((w) => w.length >= 3);
}

/**
 * Selects the strongest matching portfolio project to cite as proof of work inside a bid/proposal.
 */
export function findBestPortfolioProof(
  lead: Pick<FreelanceLead, 'projectTitle' | 'scopeSummary'>,
  projects: PortfolioProject[]
): PortfolioProject | null {
  if (!projects || projects.length === 0) return null;
  const targetTokens = new Set(tokenize(`${lead.projectTitle} ${lead.scopeSummary}`));
  let best: PortfolioProject = projects[0];
  let bestScore = -1;

  for (const proj of projects) {
    const projTokens = tokenize(
      `${proj.title} ${proj.tagline} ${proj.summary} ${proj.category} ${proj.techStack.join(' ')}`
    );
    let score = proj.featured ? 1.5 : 0;
    const seen = new Set<string>();
    for (const tok of projTokens) {
      if (seen.has(tok)) continue;
      seen.add(tok);
      if (targetTokens.has(tok)) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      best = proj;
    }
  }
  return best;
}

const KNOWN_STACK_WORDS = [
  'TypeScript',
  'JavaScript',
  'React',
  'Next.js',
  'Node.js',
  'Express',
  'Python',
  'FastAPI',
  'Django',
  'PostgreSQL',
  'MongoDB',
  'Redis',
  'Docker',
  'Kubernetes',
  'AWS',
  'GCP',
  'RAG',
  'LLM',
  'OpenAPI',
  'OWASP',
  'SOC 2',
  'Tailwind CSS',
  'Playwright',
  'REST API',
  'GraphQL',
];

export function inferProjectCategory(text: string): PortfolioProject['category'] {
  const lower = (text || '').toLowerCase();
  if (/\b(security|audit|pentest|owasp|soc\s*2|vulnerability|firewall|appsec|threat)\b/.test(lower)) {
    return 'security';
  }
  if (/\b(ai|ml|llm|rag|agent|model|pytorch|openai|gemini|embedding)\b/.test(lower)) {
    return 'ai_ml';
  }
  if (/\b(saas|subscription|billing|dashboard|stripe|mvp)\b/.test(lower)) {
    return 'saas';
  }
  if (/\b(research|paper|benchmark|eval|study)\b/.test(lower)) {
    return 'research';
  }
  return 'fullstack';
}

export function buildPortfolioDraftFromLead(
  lead: FreelanceLead,
  roleLabel = 'Freelance Engineer & Consultant'
): Omit<PortfolioProject, 'id' | 'createdAt' | 'updatedAt'> {
  const combined = `${lead.projectTitle} ${lead.scopeSummary} ${lead.deliveryNotes ?? ''}`;
  const lower = combined.toLowerCase();
  const stack = KNOWN_STACK_WORDS.filter((term) => lower.includes(term.toLowerCase()));
  const progress = computeDeliveryProgress(lead.checklist);
  const qaLine =
    progress.total > 0
      ? `${progress.passed}/${progress.total} delivery & QA checks passed`
      : 'Delivered end-to-end with verified testing';

  return {
    title: lead.projectTitle.trim().slice(0, 140),
    tagline: `Delivered for ${lead.clientName} via ${lead.platform} in ${lead.timeline}`.slice(0, 200),
    category: inferProjectCategory(combined),
    role: roleLabel,
    techStack: stack.length > 0 ? stack.slice(0, 8) : ['TypeScript', 'React', 'Node.js'],
    impactMetrics: `${qaLine}${lead.budgetUsd > 0 ? ` · $${lead.budgetUsd.toLocaleString()} engagement` : ''}`,
    summary: [lead.scopeSummary.trim(), lead.deliveryNotes?.trim()].filter(Boolean).join('\n\n'),
    liveUrl: lead.contactOrUrl?.startsWith('http') ? lead.contactOrUrl : undefined,
    featured: true,
  };
}

export function buildInvoiceDraftFromLead(
  lead: FreelanceLead,
  nextSequenceNumber: number,
  issuer?: { name?: string; email?: string }
): Omit<InvoiceRecord, 'id' | 'createdAt' | 'updatedAt'> {
  const now = new Date();
  const year = now.getFullYear();
  const seq = String(Math.max(1, nextSequenceNumber)).padStart(3, '0');
  const issueDate = now.toISOString().slice(0, 10);
  const dueDate = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  return {
    number: `INV-${year}-${seq}`,
    kind: 'invoice',
    status: 'draft',
    issuerName: issuer?.name?.trim() || 'Founder & Engineer',
    issuerEmail: issuer?.email?.trim() || undefined,
    clientName: lead.clientName,
    issueDate,
    dueDate,
    taxRatePct: 0,
    items: [
      {
        description: `${lead.projectTitle} (${lead.timeline} engagement)`,
        quantity: 1,
        unitPriceUsd: Math.max(0, Math.round(lead.budgetUsd || 0)),
      },
    ],
    notes: lead.deliveryNotes?.trim() || `Delivered via ${lead.platform}. Thank you for your business!`,
    linkedSource: `freelance:${lead.id}`,
  };
}

export function buildDeliveryReportMarkdown(lead: FreelanceLead, senderName: string): string {
  const progress = computeDeliveryProgress(lead.checklist);
  const statusIcon: Record<FreelanceChecklistItem['status'], string> = {
    pass: '[PASS]',
    fail: '[FAIL]',
    todo: '[TODO]',
  };
  const kindLabel: Record<FreelanceChecklistItem['kind'], string> = {
    milestone: 'Milestone',
    qa_test: 'QA Test',
    handoff: 'Handoff',
  };

  const rows = (lead.checklist ?? []).map(
    (item) =>
      `| ${kindLabel[item.kind]} | ${item.title} | ${statusIcon[item.status]} | ${item.notes ? item.notes.replace(/\|/g, '/') : '—'} |`
  );

  return [
    `# Delivery & QA Sign-Off Report — ${lead.projectTitle}`,
    '',
    `| Field | Details |`,
    `| --- | --- |`,
    `| Client | ${lead.clientName} |`,
    `| Platform | ${lead.platform} |`,
    `| Stage | ${FREELANCE_STAGE_LABELS[lead.stage]} |`,
    `| Timeline | ${lead.timeline} |`,
    `| Budget | $${Math.max(0, lead.budgetUsd).toLocaleString()} USD |`,
    `| QA Progress | ${progress.passed}/${progress.total} passed (${progress.percent}%)${progress.failed > 0 ? ` · ${progress.failed} failing` : ''} |`,
    `| Prepared By | ${senderName.trim() || 'Founder & Engineer'} |`,
    '',
    '## Scope Summary',
    lead.scopeSummary,
    '',
    '## Milestones, Co-Testing QA & Handoff',
    ...(rows.length > 0
      ? ['| Type | Item | Status | Notes |', '| --- | --- | --- | --- |', ...rows]
      : ['_No checklist items recorded yet._']),
    ...(lead.deliveryNotes?.trim() ? ['', '## Delivery & Testing Notes', lead.deliveryNotes.trim()] : []),
    '',
    '---',
    progress.readyForHandoff
      ? '**Sign-off status:** Ready for final client delivery.'
      : '**Sign-off status:** In progress — complete remaining TODO / FAIL items before final handoff.',
  ].join('\n');
}
