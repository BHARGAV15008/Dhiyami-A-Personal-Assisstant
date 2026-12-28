import type { FreelanceLead, JobApplication, PortfolioProject } from './types';

const KNOWN_SKILLS = [
  'typescript',
  'javascript',
  'react',
  'next.js',
  'nextjs',
  'node.js',
  'nodejs',
  'express',
  'python',
  'fastapi',
  'django',
  'go',
  'golang',
  'rust',
  'java',
  'sql',
  'postgresql',
  'postgres',
  'mongodb',
  'redis',
  'graphql',
  'rest api',
  'openapi',
  'docker',
  'kubernetes',
  'k8s',
  'terraform',
  'aws',
  'gcp',
  'azure',
  'ci/cd',
  'github actions',
  'tailwind',
  'tailwindcss',
  'vite',
  'pytorch',
  'tensorflow',
  'scikit-learn',
  'llm',
  'rag',
  'langchain',
  'prompt engineering',
  'fine-tuning',
  'machine learning',
  'deep learning',
  'mlops',
  'evals',
  'ai agents',
  'embeddings',
  'vector db',
  'cybersecurity',
  'appsec',
  'owasp',
  'soc 2',
  'soc2',
  'iso 27001',
  'gdpr',
  'eu ai act',
  'sbom',
  'cvss',
  'oauth',
  'jwt',
  'rbac',
  'threat modeling',
  'penetration testing',
  'security audit',
  'unit testing',
  'playwright',
  'system design',
  'microservices',
  'full-stack',
  'fullstack',
  'product engineering',
];

const STOP_WORDS = new Set([
  'about', 'above', 'after', 'again', 'along', 'also', 'among', 'apply', 'around', 'being', 'below',
  'best', 'between', 'both', 'build', 'building', 'built', 'business', 'candidate', 'company',
  'create', 'customer-facing', 'degree', 'design', 'develop', 'developer', 'development', 'each',
  'engineer', 'engineering', 'ensure', 'experience', 'experienced', 'facing', 'familiar', 'feature',
  'features', 'following', 'from', 'give', 'good', 'great', 'hands', 'have', 'having', 'help',
  'highly', 'hire', 'hiring', 'ideal', 'including', 'industry', 'into', 'just', 'know', 'knowledge',
  'large', 'launch', 'lead', 'leading', 'like', 'looking', 'maintain', 'make', 'manage', 'management',
  'minimum', 'modern', 'more', 'most', 'much', 'must', 'need', 'nice', 'opportunities', 'opportunity',
  'other', 'over', 'people', 'platform', 'plus', 'position', 'practices', 'preferred', 'problem',
  'problems', 'product', 'products', 'proficient', 'project', 'projects', 'proven', 'qualifications',
  'quality', 'related', 'reliable', 'remote', 'required', 'requirements', 'responsibilities', 'responsible', 'role', 'scale', 'seek', 'seeking', 'senior',
  'shipping', 'should', 'skills', 'software', 'solutions', 'solving', 'some', 'stack', 'startup',
  'strong', 'such', 'support', 'systems', 'take', 'team', 'teams', 'technical', 'technologies',
  'technology', 'testing', 'that', 'their', 'them', 'there', 'these', 'they', 'things', 'think',
  'this', 'those', 'through', 'tools', 'understand', 'understanding', 'using', 'various', 'very',
  'want', 'well', 'what', 'when', 'where', 'which', 'while', 'will', 'with', 'within', 'without',
  'work', 'working', 'world', 'write', 'years', 'youll', 'your', 'yours',
]);

export interface JobMatchResult {
  matchScore: number;
  grade: 'Strong Fit' | 'Good Fit' | 'Partial Fit' | 'Low Fit';
  matchedSkills: string[];
  missingSkills: string[];
  resumeWordCount: number;
  jobWordCount: number;
  suggestions: string[];
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsSkill(haystackLower: string, skill: string): boolean {
  const escaped = escapeRegExp(skill);
  const pattern = /^[a-z0-9]/.test(skill) && /[a-z0-9]$/.test(skill)
    ? new RegExp(`\\b${escaped}\\b`, 'i')
    : new RegExp(escaped, 'i');
  return pattern.test(haystackLower);
}

/**
 * Deterministic keyword & skill-gap analyzer comparing a resume/portfolio bio
 * against any pasted job description or freelance brief.
 */
export function analyzeJobMatch(resumeText: string, jobDescription: string): JobMatchResult {
  const cleanResume = resumeText.trim();
  const cleanJob = jobDescription.trim();
  if (!cleanResume || !cleanJob) {
    throw new Error('Both your resume/bio summary and the job description are required.');
  }

  const resumeLower = cleanResume.toLowerCase();
  const jobLower = cleanJob.toLowerCase();

  const targetTerms = new Set<string>();
  for (const skill of KNOWN_SKILLS) {
    if (containsSkill(jobLower, skill)) {
      targetTerms.add(skill);
    }
  }

  // Fallback / supplement with frequent non-stopword tokens from the job description
  const tokenFreq = new Map<string, number>();
  for (const raw of jobLower.split(/[^a-z0-9+#.-]+/)) {
    const token = raw.replace(/^[.-]+|[.-]+$/g, '');
    if (token.length < 4 || STOP_WORDS.has(token) || /^\d+$/.test(token)) continue;
    tokenFreq.set(token, (tokenFreq.get(token) ?? 0) + 1);
  }
  const extraTokens = Array.from(tokenFreq.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .filter(([tok]) => !targetTerms.has(tok))
    .slice(0, Math.max(0, 14 - targetTerms.size))
    .map(([tok]) => tok);

  for (const tok of extraTokens) {
    targetTerms.add(tok);
  }

  const matchedSkills: string[] = [];
  const missingSkills: string[] = [];
  for (const term of targetTerms) {
    if (containsSkill(resumeLower, term)) matchedSkills.push(term);
    else missingSkills.push(term);
  }

  const total = matchedSkills.length + missingSkills.length;
  const matchScore = total > 0 ? Math.round((matchedSkills.length / total) * 100) : 0;
  const grade: JobMatchResult['grade'] =
    matchScore >= 75
      ? 'Strong Fit'
      : matchScore >= 55
        ? 'Good Fit'
        : matchScore >= 35
          ? 'Partial Fit'
          : 'Low Fit';

  const resumeWordCount = cleanResume.split(/\s+/).filter(Boolean).length;
  const jobWordCount = cleanJob.split(/\s+/).filter(Boolean).length;

  const suggestions: string[] = [];
  if (missingSkills.length > 0) {
    suggestions.push(
      `Highlight concrete experience with top missing keywords: ${missingSkills.slice(0, 6).join(', ')}.`
    );
  } else {
    suggestions.push('All detected priority skills are already represented in your resume summary.');
  }
  if (!/\d+%|\d+x|\$\d+|\d+\+?\s*(ms|users|customers|tests|tools|agents|reqs)/i.test(cleanResume)) {
    suggestions.push('Add measurable outcomes (e.g., latency cut, tests passing, users, revenue, or cost savings).');
  }
  if (resumeWordCount < 80) {
    suggestions.push('Expand your summary with 2-3 bulleted project achievements linking stack choices to business impact.');
  }
  if (matchScore >= 65) {
    suggestions.push('Lead your cover note with your closest portfolio project and quantify its delivery impact.');
  }

  return {
    matchScore,
    grade,
    matchedSkills,
    missingSkills,
    resumeWordCount,
    jobWordCount,
    suggestions,
  };
}

export function buildPortfolioCaseStudyMarkdown(project: PortfolioProject): string {
  const categoryLabel: Record<PortfolioProject['category'], string> = {
    ai_ml: 'AI / ML Engineering',
    security: 'Cybersecurity & AppSec',
    fullstack: 'Full-Stack Engineering',
    saas: 'SaaS Product',
    research: 'Applied Research',
  };

  const links: string[] = [];
  if (project.liveUrl) links.push(`- Live Demo: ${project.liveUrl}`);
  if (project.repoUrl) links.push(`- Repository: ${project.repoUrl}`);

  return [
    `# ${project.title}`,
    '',
    `> ${project.tagline}`,
    '',
    `| Field | Details |`,
    `| --- | --- |`,
    `| Category | ${categoryLabel[project.category]} |`,
    `| Role | ${project.role} |`,
    `| Featured | ${project.featured ? 'Yes' : 'No'} |`,
    `| Last Updated | ${project.updatedAt.slice(0, 10)} |`,
    '',
    '## Overview & Architecture',
    project.summary,
    '',
    '## Key Outcomes & Metrics',
    project.impactMetrics,
    '',
    '## Tech Stack',
    project.techStack.length > 0 ? project.techStack.map((t) => `\`${t}\``).join(' · ') : '_Not listed_',
    ...(links.length > 0 ? ['', '## Links', ...links] : []),
  ].join('\n');
}

export interface FreelanceProposalInput {
  senderName: string;
  clientName: string;
  projectTitle: string;
  budgetUsd: number;
  timeline: string;
  problemSummary: string;
  proposedApproach: string;
  proofProjectTitle?: string;
  proofMetrics?: string;
}

export function buildFreelanceProposalMarkdown(input: FreelanceProposalInput): string {
  const sender = input.senderName.trim() || 'Founder & Engineer';
  const client = input.clientName.trim() || 'Team';
  const title = input.projectTitle.trim() || 'Project Engagement';
  const budget = Math.max(0, Math.round(Number(input.budgetUsd) || 0));
  const timeline = input.timeline.trim() || '2-3 weeks';

  return [
    `Subject: Proposal — ${title}`,
    '',
    `Hi ${client},`,
    '',
    `Thanks for sharing the brief for **${title}**. Here is a clear plan for how I can deliver this cleanly and quickly.`,
    '',
    '## 1. Understanding & Goal',
    input.problemSummary.trim() || 'Deliver a reliable, well-tested solution aligned to your business goals.',
    '',
    '## 2. Proposed Approach',
    input.proposedApproach.trim() ||
      '- Discovery & technical spec confirmation\n- Iterative build with weekly demo checkpoints\n- Automated tests, security hardening, and handoff documentation',
    '',
    '## 3. Relevant Proof of Work',
    input.proofProjectTitle?.trim()
      ? `- **${input.proofProjectTitle.trim()}**${input.proofMetrics?.trim() ? ` — ${input.proofMetrics.trim()}` : ''}`
      : '- Production AI/ML, full-stack TypeScript, and defensive security tooling built end-to-end.',
    '',
    '## 4. Timeline & Investment',
    `- **Estimated Timeline:** ${timeline}`,
    `- **Estimated Budget:** ${budget > 0 ? `$${budget.toLocaleString()} USD` : 'To be confirmed after quick scoping call'}`,
    '',
    '## Next Step',
    'Happy to jump on a short 15-minute call to align on scope, milestones, and kickoff date.',
    '',
    'Best,',
    sender,
  ].join('\n');
}

export interface CareerMetricsSummary {
  totalPortfolio: number;
  featuredPortfolio: number;
  activeJobs: number;
  interviews: number;
  offers: number;
  openLeads: number;
  activeDeliveries: number;
  pipelineValueUsd: number;
  wonRevenueUsd: number;
}

export function computeCareerMetrics(params: {
  projects: PortfolioProject[];
  jobs: JobApplication[];
  leads: FreelanceLead[];
}): CareerMetricsSummary {
  const activeJobs = params.jobs.filter((j) => j.stage !== 'rejected').length;
  const interviews = params.jobs.filter((j) => j.stage === 'interview').length;
  const offers = params.jobs.filter((j) => j.stage === 'offer').length;

  const openLeadsList = params.leads.filter(
    (l) => l.stage === 'lead' || l.stage === 'proposal_sent' || l.stage === 'negotiation'
  );
  const wonList = params.leads.filter(
    (l) => l.stage === 'won' || l.stage === 'in_progress' || l.stage === 'qa_testing' || l.stage === 'delivered'
  );
  const activeDeliveries = params.leads.filter(
    (l) => l.stage === 'won' || l.stage === 'in_progress' || l.stage === 'qa_testing'
  ).length;

  return {
    totalPortfolio: params.projects.length,
    featuredPortfolio: params.projects.filter((p) => p.featured).length,
    activeJobs,
    interviews,
    offers,
    openLeads: openLeadsList.length,
    activeDeliveries,
    pipelineValueUsd: openLeadsList.reduce((sum, l) => sum + (l.budgetUsd || 0), 0),
    wonRevenueUsd: wonList.reduce((sum, l) => sum + (l.budgetUsd || 0), 0),
  };
}
