import type {
  AgentDefinition,
  FreelanceLead,
  JobApplication,
  PortfolioProject,
  ToolDefinition,
} from '../shared/types';

export function buildCareerTools(timestamp: string): ToolDefinition[] {
  return [
    {
      id: 'tool-job-match-ats',
      name: 'job_match_ats_audit',
      displayName: 'Job Description & ATS Match Analyzer',
      description:
        'Compares a resume or portfolio summary against any job description or freelance brief to calculate match %, list matched and missing keywords, and suggest tailored edits.',
      category: 'research',
      kind: 'builtin',
      safetyTier: 'auto',
      enabled: true,
      isBuiltin: true,
      parameters: {
        type: 'object',
        properties: {
          resumeText: {
            type: 'string',
            description: 'Your resume summary, skills, or portfolio bio.',
          },
          jobDescription: {
            type: 'string',
            description: 'Target job description or freelance project brief.',
          },
        },
        required: ['resumeText', 'jobDescription'],
      },
      sampleArgs: {
        resumeText:
          'Founder and Full-Stack AI Engineer shipping TypeScript, React, Node.js, Express, Tailwind, LLM agents, RAG pipelines, and OWASP AppSec audits with 104 automated tests.',
        jobDescription:
          'Seeking a Full-Stack AI Engineer proficient in TypeScript, React, Node.js, Python, Docker, LLM evaluation, RAG, and SOC 2 security readiness.',
      },
      runCount: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  ];
}

export function buildCareerAgents(timestamp: string): AgentDefinition[] {
  return [
    {
      id: 'agent-career-advisor',
      name: 'Career, Portfolio & Freelance Advisor',
      role: 'Jobs, Case Studies & Client Proposals',
      description:
        'Helps founders and builders tailor resumes to job descriptions, polish portfolio case studies, prepare interview stories, and write winning freelance proposals.',
      specialistMode: 'operations',
      systemPrompt:
        'You are the Career, Portfolio & Freelance Advisor inside Dhiyami. Help the user launch their startup while simultaneously landing strong engineering jobs and high-value freelance projects. Use job_match_ats_audit to identify real skill gaps, turn shipped features (like Dhiyami) into sharp quantified portfolio case studies, draft honest tailored cover notes and freelance proposals, and suggest clear pricing and scope boundaries. Never fabricate credentials, metrics, or work history.',
      allowedTools: [
        'job_match_ats_audit',
        'ai_unit_economics_calc',
        'notes_to_todos',
        'memory_search',
        'memory_store',
        'calculator',
      ],
      thinkingLevel: 'medium',
      toneMode: 'professional',
      enabled: true,
      isBuiltin: true,
      runCount: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  ];
}

export function buildSeedPortfolioProjects(timestamp: string): PortfolioProject[] {
  return [
    {
      id: 'proj-dhiyami',
      title: 'Dhiyami — AI/ML & Security Operations Workspace',
      tagline: 'Full-stack multi-agent platform with defensive AppSec audits, compliance tracking, and startup tooling.',
      category: 'ai_ml',
      role: 'Founder & Full-Stack Engineer',
      techStack: ['TypeScript', 'React 19', 'Node.js', 'Express', 'Vite', 'Tailwind CSS', 'Playwright'],
      impactMetrics: '35 built-in tools · 21 specialist AI agents · 8 multi-step workflows · 100+ automated unit tests',
      summary:
        'Designed and shipped an end-to-end workspace combining streaming multi-agent chat, self-learning RAG knowledge base, deterministic AppSec scanners (OpenAPI, GraphQL, SBOM, Dockerfile/K8s, CVSS v3.1), Startup Hub (SOC 2 / ISO 27001 / GDPR / EU AI Act + Model Cards + Unit Economics), and Career & Freelance management.',
      featured: true,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    {
      id: 'proj-release-gate',
      title: 'Automated Pre-Release Security Gate & PII Scanner',
      tagline: 'Zero-dependency deterministic scanner blocking leaked secrets, PII, and misconfigured containers before deploy.',
      category: 'security',
      role: 'Security & Product Engineer',
      techStack: ['TypeScript', 'OpenAPI v3', 'CycloneDX SBOM', 'Docker', 'Kubernetes', 'OWASP LLM'],
      impactMetrics: '< 5ms local audit latency · GO/CONDITIONAL/HOLD sign-off Markdown exports · Zero external data leakage',
      summary:
        'Built a unified release-gate engine that validates REST specs, package manifests, container YAML, and production AI system prompts in one pass, plus a local CSV/JSON PII and quality scanner tailored for GDPR and EU AI Act readiness.',
      featured: true,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  ];
}

export function buildSeedJobApplications(timestamp: string): JobApplication[] {
  return [
    {
      id: 'job-sample-1',
      company: 'Example AI Labs',
      role: 'Full-Stack AI Engineer',
      location: 'Remote',
      stage: 'interview',
      salaryRange: '$110k–$145k',
      matchScore: 78,
      notes: 'Lead with Dhiyami architecture, multi-agent tool orchestration, and deterministic evals.',
      nextFollowUp: '2027-01-06',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    {
      id: 'job-sample-2',
      company: 'Example Cloud Security',
      role: 'AppSec / Product Security Engineer',
      location: 'Hybrid / Remote',
      stage: 'applied',
      salaryRange: '$105k–$135k',
      matchScore: 72,
      notes: 'Highlight OpenAPI/SBOM/K8s audit suite, CVSS triage workflow, and SOC 2 control mapping.',
      nextFollowUp: '2027-01-10',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  ];
}

export function buildSeedFreelanceLeads(timestamp: string): FreelanceLead[] {
  return [
    {
      id: 'lead-sample-1',
      clientName: 'Seed-Stage AI SaaS',
      platform: 'LinkedIn / Direct',
      projectTitle: 'SOC 2 Gap Prep & LLM Prompt Guardrails',
      stage: 'proposal_sent',
      budgetUsd: 3500,
      timeline: '2 weeks',
      scopeSummary: 'Review API auth, harden system prompts against injection, scrub RAG CSVs for PII, and deliver executive readiness report.',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    {
      id: 'lead-sample-2',
      clientName: 'FinTech MVP Founder',
      platform: 'Upwork',
      projectTitle: 'Full-Stack Internal AI Dashboard',
      stage: 'lead',
      budgetUsd: 4800,
      timeline: '3–4 weeks',
      scopeSummary: 'Build React + TypeScript + Express operations dashboard with streaming AI workflow execution and role-safe approvals.',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  ];
}
