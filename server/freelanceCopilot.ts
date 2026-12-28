import type { CareerProfile, FreelanceLead, PortfolioProject } from '../shared/types';
import { getGeminiClient } from './gemini';

export type FreelanceCopilotMode =
  | 'analyze_bid'
  | 'qa_plan'
  | 'delivery_review'
  | 'polish_portfolio';

export interface AnalyzeBidResult {
  fitScore: number;
  recommendation: string;
  estimatedBudgetUsd: number;
  estimatedTimeline: string;
  risks: string[];
  clarifyingQuestions: string[];
  bidDraft: string;
}

export interface QaPlanResult {
  summary: string;
  checklist: Array<{
    title: string;
    kind: 'milestone' | 'qa_test' | 'handoff';
  }>;
  testingGuide: string;
}

export interface DeliveryReviewResult {
  verdict: 'GO' | 'FIX_FIRST';
  summary: string;
  blockers: string[];
  clientUpdateMessage: string;
}

export interface PolishPortfolioResult {
  tagline: string;
  impactMetrics: string;
  summary: string;
  techStack: string[];
}

export type FreelanceCopilotResult =
  | AnalyzeBidResult
  | QaPlanResult
  | DeliveryReviewResult
  | PolishPortfolioResult;

export interface FreelanceCopilotInput {
  mode: FreelanceCopilotMode;
  lead?: Partial<FreelanceLead>;
  portfolioProject?: Partial<PortfolioProject>;
  proofProject?: Partial<PortfolioProject> | null;
  profile?: Partial<CareerProfile> | null;
  userNotes?: string;
}

const ANALYZE_BID_SCHEMA = {
  type: 'object',
  properties: {
    fitScore: { type: 'integer', minimum: 0, maximum: 100 },
    recommendation: { type: 'string' },
    estimatedBudgetUsd: { type: 'number', minimum: 0 },
    estimatedTimeline: { type: 'string' },
    risks: { type: 'array', items: { type: 'string' } },
    clarifyingQuestions: { type: 'array', items: { type: 'string' } },
    bidDraft: { type: 'string' },
  },
  required: [
    'fitScore',
    'recommendation',
    'estimatedBudgetUsd',
    'estimatedTimeline',
    'risks',
    'clarifyingQuestions',
    'bidDraft',
  ],
};

const QA_PLAN_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    checklist: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          kind: { type: 'string', enum: ['milestone', 'qa_test', 'handoff'] },
        },
        required: ['title', 'kind'],
      },
    },
    testingGuide: { type: 'string' },
  },
  required: ['summary', 'checklist', 'testingGuide'],
};

const DELIVERY_REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['GO', 'FIX_FIRST'] },
    summary: { type: 'string' },
    blockers: { type: 'array', items: { type: 'string' } },
    clientUpdateMessage: { type: 'string' },
  },
  required: ['verdict', 'summary', 'blockers', 'clientUpdateMessage'],
};

const POLISH_PORTFOLIO_SCHEMA = {
  type: 'object',
  properties: {
    tagline: { type: 'string' },
    impactMetrics: { type: 'string' },
    summary: { type: 'string' },
    techStack: { type: 'array', items: { type: 'string' } },
  },
  required: ['tagline', 'impactMetrics', 'summary', 'techStack'],
};

function safeJsonParse<T>(raw: string | undefined, mode: string): T {
  const text = (raw ?? '').trim();
  if (!text) {
    throw new Error(`Dhiyami returned an empty response for ${mode}.`);
  }
  const stripped = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  return JSON.parse(stripped) as T;
}

function formatProfileBlock(profile?: Partial<CareerProfile> | null): string {
  if (!profile) return 'Engineer profile: Full-Stack AI & Security Engineer.';
  return [
    `Name: ${profile.fullName || 'Founder & Engineer'}`,
    `Headline: ${profile.headline || 'Full-Stack AI & Security Engineer'}`,
    `Skills: ${(profile.skills ?? []).join(', ') || 'TypeScript, React, Node.js, LLM, Security'}`,
    profile.summary ? `Summary: ${profile.summary}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function formatLeadBlock(lead?: Partial<FreelanceLead>): string {
  if (!lead) return 'No client project details provided.';
  const checklistText = (lead.checklist ?? [])
    .map((c) => `- [${c.status.toUpperCase()}] (${c.kind}) ${c.title}${c.notes ? ` — Note: ${c.notes}` : ''}`)
    .join('\n');
  return [
    `Client: ${lead.clientName || 'Unknown client'}`,
    `Platform: ${lead.platform || 'Direct'}`,
    `Project Title: ${lead.projectTitle || 'Untitled project'}`,
    `Stage: ${lead.stage || 'lead'}`,
    `Client Budget (USD): $${lead.budgetUsd ?? 0}`,
    `Timeline: ${lead.timeline || '2 weeks'}`,
    `Scope Summary: ${lead.scopeSummary || 'Not specified'}`,
    lead.deliveryNotes ? `Delivery / Testing Notes: ${lead.deliveryNotes}` : '',
    checklistText ? `Current Checklist:\n${checklistText}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function runFreelanceCopilot(
  input: FreelanceCopilotInput
): Promise<FreelanceCopilotResult> {
  const ai = getGeminiClient();
  const profileBlock = formatProfileBlock(input.profile);
  const extraNotes = input.userNotes?.trim() ? `\nExtra user instructions:\n${input.userNotes.trim().slice(0, 2000)}` : '';

  if (input.mode === 'analyze_bid') {
    const proof = input.proofProject
      ? `Best Portfolio Proof:\nTitle: ${input.proofProject.title}\nTagline: ${input.proofProject.tagline}\nImpact: ${input.proofProject.impactMetrics}\nStack: ${(input.proofProject.techStack ?? []).join(', ')}\nSummary: ${input.proofProject.summary}`
      : 'No matching portfolio project available.';

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are Dhiyami, an experienced freelance operations partner and technical bid strategist. Write direct, human, high-converting, zero-fluff proposals ready to copy and send on Upwork, Fiverr, LinkedIn, or email. Never claim to have logged into the user’s external freelance accounts. Base proof points strictly on the provided portfolio project and profile.',
      input: `Evaluate this client project and draft a tailored winning bid/proposal.\n\n${profileBlock}\n\n${formatLeadBlock(input.lead)}\n\n${proof}${extraNotes}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: ANALYZE_BID_SCHEMA,
      },
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const parsed = safeJsonParse<AnalyzeBidResult>(interaction.output_text, 'analyze_bid');
    return {
      fitScore: Math.max(0, Math.min(100, Math.round(Number(parsed.fitScore) || 70))),
      recommendation: String(parsed.recommendation || '').trim(),
      estimatedBudgetUsd: Math.max(0, Math.round(Number(parsed.estimatedBudgetUsd) || input.lead?.budgetUsd || 0)),
      estimatedTimeline: String(parsed.estimatedTimeline || input.lead?.timeline || '2 weeks').trim(),
      risks: Array.isArray(parsed.risks) ? parsed.risks.map(String).slice(0, 6) : [],
      clarifyingQuestions: Array.isArray(parsed.clarifyingQuestions)
        ? parsed.clarifyingQuestions.map(String).slice(0, 5)
        : [],
      bidDraft: String(parsed.bidDraft || '').trim(),
    };
  }

  if (input.mode === 'qa_plan') {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are Dhiyami, a senior QA engineer & delivery lead co-testing freelance software projects alongside the user. Generate specific, concrete, project-tailored milestones, QA test cases (functional, edge cases, UI/responsive, security), and handoff checks.',
      input: `Generate a co-testing QA plan and milestone checklist for this client project. Return 6 to 10 crisp actionable items.\n\n${formatLeadBlock(input.lead)}${extraNotes}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: QA_PLAN_SCHEMA,
      },
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const parsed = safeJsonParse<QaPlanResult>(interaction.output_text, 'qa_plan');
    const cleanChecklist = Array.isArray(parsed.checklist)
      ? parsed.checklist
          .slice(0, 12)
          .map((item) => ({
            title: String(item?.title || '').trim().slice(0, 220),
            kind:
              item?.kind === 'milestone' || item?.kind === 'qa_test' || item?.kind === 'handoff'
                ? item.kind
                : 'qa_test',
          }))
          .filter((item) => item.title.length >= 4)
      : [];

    return {
      summary: String(parsed.summary || '').trim(),
      checklist: cleanChecklist,
      testingGuide: String(parsed.testingGuide || '').trim(),
    };
  }

  if (input.mode === 'delivery_review') {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are Dhiyami, a rigorous freelance delivery reviewer. Judge honestly whether the project is GO (ready for client delivery) or FIX_FIRST (has failing or incomplete critical items). Draft a clear, confident client update or handoff message.',
      input: `Review this project's completion status, QA checklist results, and delivery notes.\n\n${formatLeadBlock(input.lead)}${extraNotes}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: DELIVERY_REVIEW_SCHEMA,
      },
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const parsed = safeJsonParse<DeliveryReviewResult>(interaction.output_text, 'delivery_review');
    return {
      verdict: parsed.verdict === 'GO' ? 'GO' : 'FIX_FIRST',
      summary: String(parsed.summary || '').trim(),
      blockers: Array.isArray(parsed.blockers) ? parsed.blockers.map(String).slice(0, 8) : [],
      clientUpdateMessage: String(parsed.clientUpdateMessage || '').trim(),
    };
  }

  // polish_portfolio
  const proj = input.portfolioProject;
  if (!proj) {
    throw new Error('Portfolio project details are required for polish_portfolio.');
  }
  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are Dhiyami, a senior technical portfolio editor. Polish case studies so they win high-paying freelance clients and technical reviewers. Keep claims grounded strictly in the provided facts — never fabricate fake revenue or user numbers.',
    input: `Polish this portfolio case study for maximum clarity and client trust.\n\n${profileBlock}\n\nProject Title: ${proj.title || 'Untitled'}\nCategory: ${proj.category || 'fullstack'}\nRole: ${proj.role || 'Lead Engineer'}\nCurrent Tagline: ${proj.tagline || ''}\nCurrent Impact Metrics: ${proj.impactMetrics || ''}\nCurrent Tech Stack: ${(proj.techStack ?? []).join(', ')}\nCurrent Summary:\n${proj.summary || ''}${extraNotes}`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: POLISH_PORTFOLIO_SCHEMA,
    },
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const parsed = safeJsonParse<PolishPortfolioResult>(interaction.output_text, 'polish_portfolio');
  return {
    tagline: String(parsed.tagline || proj.tagline || '').trim().slice(0, 200),
    impactMetrics: String(parsed.impactMetrics || proj.impactMetrics || '').trim().slice(0, 400),
    summary: String(parsed.summary || proj.summary || '').trim().slice(0, 4000),
    techStack: Array.isArray(parsed.techStack)
      ? parsed.techStack.map((s) => String(s).trim()).filter(Boolean).slice(0, 12)
      : proj.techStack ?? [],
  };
}
