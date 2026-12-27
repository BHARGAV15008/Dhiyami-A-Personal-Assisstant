import {
  BellPlus,
  Bot,
  Briefcase,
  Check,
  Copy,
  Download,
  FileSearch,
  FileText,
  FolderGit2,
  Handshake,
  Loader2,
  Pencil,
  Plus,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { PolishPortfolioResult } from '../../server/freelanceCopilot';
import {
  analyzeJobMatch,
  buildFreelanceProposalMarkdown,
  buildPortfolioCaseStudyMarkdown,
  computeCareerMetrics,
} from '../../shared/careerSuite';
import type {
  AppStatePayload,
  CareerProfile,
  JobApplication,
  JobStage,
  PortfolioProject,
} from '../../shared/types';
import { api } from '../api';
import { CareerShowcaseTab } from './CareerShowcaseTab';
import { FreelanceOpsTab } from './FreelanceOpsTab';

type CareerTab = 'portfolio' | 'showcase' | 'jobs' | 'freelance' | 'tools';

const FALLBACK_PROFILE: CareerProfile = {
  fullName: 'Founder & Full-Stack AI Engineer',
  headline: 'AI/ML Systems, AppSec Audits & Full-Stack SaaS Engineering',
  email: 'technogenius1500@gmail.com',
  location: 'Remote',
  summary:
    'Building Dhiyami and advising AI/security startups on secure API architecture, SOC 2 / EU AI Act readiness, and production LLM workflows.',
  skills: ['TypeScript', 'React', 'Node.js', 'Express', 'REST APIs', 'Docker', 'LLM Guardrails', 'RAG', 'OWASP', 'SOC 2'],
  updatedAt: '',
};

interface CareerHubViewProps {
  appState: AppStatePayload;
  onStateUpdate: (next: AppStatePayload) => void;
  onOpenAgent: (agentId: string) => void;
  onToast: (text: string, tone?: 'ok' | 'error') => void;
}

const JOB_STAGE_LABELS: Record<JobStage, string> = {
  saved: 'Saved',
  applied: 'Applied',
  interview: 'Interview',
  offer: 'Offer',
  rejected: 'Rejected',
};

const CATEGORY_LABELS: Record<PortfolioProject['category'], string> = {
  ai_ml: 'AI / ML',
  security: 'Security',
  fullstack: 'Full-Stack',
  saas: 'SaaS',
  research: 'Research',
};

const DEFAULT_RESUME_BIO = `Founder & Full-Stack AI Engineer shipping Dhiyami — a production TypeScript, React 19, Node.js, Express, and Tailwind workspace featuring 35 built-in tools, 21 specialist AI agents, RAG knowledge base, OpenAPI/SBOM/Docker/K8s security audits, SOC 2 / EU AI Act compliance tracking, and 100+ automated unit tests.`;

const DEFAULT_JOB_DESC = `We are hiring a Full-Stack AI Engineer to build reliable LLM workflows and customer-facing SaaS tools.
Required: TypeScript, React, Node.js, REST API, Docker, PostgreSQL, LLM evaluation, RAG, CI/CD, and security best practices (OWASP).`;

function downloadMarkdown(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function CareerHubView({
  appState,
  onStateUpdate,
  onOpenAgent,
  onToast,
}: CareerHubViewProps) {
  const [tab, setTab] = useState<CareerTab>('freelance');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const projects = appState.portfolioProjects ?? [];
  const jobs = appState.jobApplications ?? [];
  const leads = appState.freelanceLeads ?? [];

  const metrics = useMemo(
    () => computeCareerMetrics({ projects, jobs, leads }),
    [projects, jobs, leads]
  );

  // Portfolio state
  const [selectedProjId, setSelectedProjId] = useState<string>(projects[0]?.id ?? '');
  const [showAddProj, setShowAddProj] = useState(false);
  const [editingProjId, setEditingProjId] = useState<string | null>(null);
  const [pTitle, setPTitle] = useState('');
  const [pTagline, setPTagline] = useState('');
  const [pCategory, setPCategory] = useState<PortfolioProject['category']>('ai_ml');
  const [pRole, setPRole] = useState('Founder & Lead Engineer');
  const [pStack, setPStack] = useState('TypeScript, React, Node.js');
  const [pMetrics, setPMetrics] = useState('');
  const [pSummary, setPSummary] = useState('');
  const [pLive, setPLive] = useState('');
  const [pRepo, setPRepo] = useState('');
  const [pFeatured, setPFeatured] = useState(true);

  const selectedProject = projects.find((p) => p.id === selectedProjId) ?? projects[0] ?? null;
  const caseStudyMd = useMemo(
    () => (selectedProject ? buildPortfolioCaseStudyMarkdown(selectedProject) : ''),
    [selectedProject]
  );

  // Jobs state
  const [showAddJob, setShowAddJob] = useState(false);
  const [editingJobId, setEditingJobId] = useState<string | null>(null);
  const [jCompany, setJCompany] = useState('');
  const [jRole, setJRole] = useState('');
  const [jLocation, setJLocation] = useState('Remote');
  const [jStage, setJStage] = useState<JobStage>('applied');
  const [jSalary, setJSalary] = useState('');
  const [jScore, setJScore] = useState('');
  const [jFollowUp, setJFollowUp] = useState('');
  const [jNotes, setJNotes] = useState('');

  // Polish with Dhiyami state for portfolio case studies
  const [polishingProjId, setPolishingProjId] = useState<string | null>(null);
  const [polishPreview, setPolishPreview] = useState<{
    projectId: string;
    data: PolishPortfolioResult;
  } | null>(null);

  // ATS & Proposal tools state
  const [resumeBio, setResumeBio] = useState(DEFAULT_RESUME_BIO);
  const [jobDesc, setJobDesc] = useState(DEFAULT_JOB_DESC);

  const [propSender, setPropSender] = useState('Founder & Engineer');
  const [propClient, setPropClient] = useState('Seed-Stage AI SaaS');
  const [propTitle, setPropTitle] = useState('SOC 2 Gap Prep & LLM Prompt Guardrails');
  const [propBudget, setPropBudget] = useState(3500);
  const [propTimeline, setPropTimeline] = useState('2 weeks');
  const [propProblem, setPropProblem] = useState(
    'Review API authentication, harden production LLM system prompts against injection, and scan RAG datasets for PII before enterprise onboarding.'
  );
  const [propApproach, setPropApproach] = useState(
    '- Baseline audit of OpenAPI, container config, and system prompts\n- Remediation checklist mapped to SOC 2 & OWASP LLM Top 10\n- Verified retest and executive sign-off report'
  );
  const [propProofId, setPropProofId] = useState<string>(projects[0]?.id ?? '');

  const atsResult = useMemo(() => {
    try {
      return { data: analyzeJobMatch(resumeBio, jobDesc), error: null as string | null };
    } catch (err) {
      return { data: null, error: err instanceof Error ? err.message : 'Unable to analyze match.' };
    }
  }, [resumeBio, jobDesc]);

  const proofProject = projects.find((p) => p.id === propProofId) ?? projects[0];
  const proposalMd = useMemo(
    () =>
      buildFreelanceProposalMarkdown({
        senderName: propSender,
        clientName: propClient,
        projectTitle: propTitle,
        budgetUsd: propBudget,
        timeline: propTimeline,
        problemSummary: propProblem,
        proposedApproach: propApproach,
        proofProjectTitle: proofProject?.title,
        proofMetrics: proofProject?.impactMetrics,
      }),
    [propSender, propClient, propTitle, propBudget, propTimeline, propProblem, propApproach, proofProject]
  );

  const copyText = async (id: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      onToast(`${label} copied.`);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      onToast('Could not copy to clipboard.', 'error');
    }
  };

  const resetProjectForm = () => {
    setEditingProjId(null);
    setPTitle('');
    setPTagline('');
    setPCategory('ai_ml');
    setPRole('Founder & Lead Engineer');
    setPStack('TypeScript, React, Node.js');
    setPMetrics('');
    setPSummary('');
    setPLive('');
    setPRepo('');
    setPFeatured(true);
    setShowAddProj(false);
  };

  const startEditProject = (proj: PortfolioProject) => {
    setEditingProjId(proj.id);
    setPTitle(proj.title);
    setPTagline(proj.tagline);
    setPCategory(proj.category);
    setPRole(proj.role);
    setPStack(proj.techStack.join(', '));
    setPMetrics(proj.impactMetrics);
    setPSummary(proj.summary);
    setPLive(proj.liveUrl ?? '');
    setPRepo(proj.repoUrl ?? '');
    setPFeatured(proj.featured);
    setShowAddProj(true);
  };

  const handleAddProject = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        title: pTitle.trim(),
        tagline: pTagline.trim(),
        category: pCategory,
        role: pRole.trim(),
        techStack: pStack.split(',').map((t) => t.trim()).filter(Boolean),
        impactMetrics: pMetrics.trim(),
        summary: pSummary.trim(),
        liveUrl: pLive.trim() || undefined,
        repoUrl: pRepo.trim() || undefined,
        featured: pFeatured,
      };
      if (editingProjId) {
        const res = await api.updatePortfolioProject(editingProjId, payload);
        onStateUpdate(res.state);
        setSelectedProjId(res.project.id);
        onToast(`Updated "${res.project.title}".`);
      } else {
        const res = await api.createPortfolioProject(payload);
        onStateUpdate(res.state);
        setSelectedProjId(res.project.id);
        onToast(`Added portfolio project "${res.project.title}".`);
      }
      resetProjectForm();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save project.', 'error');
    }
  };

  const handleToggleFeatured = async (proj: PortfolioProject) => {
    try {
      const res = await api.updatePortfolioProject(proj.id, { featured: !proj.featured });
      onStateUpdate(res.state);
      onToast(res.project.featured ? 'Marked as featured.' : 'Removed from featured.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update project.', 'error');
    }
  };

  const handleDeleteProject = async (proj: PortfolioProject) => {
    try {
      const res = await api.deletePortfolioProject(proj.id);
      onStateUpdate(res.state);
      if (selectedProjId === proj.id) setSelectedProjId('');
      onToast(`Removed "${proj.title}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete project.', 'error');
    }
  };

  const resetJobForm = () => {
    setEditingJobId(null);
    setJCompany('');
    setJRole('');
    setJLocation('Remote');
    setJStage('applied');
    setJSalary('');
    setJScore('');
    setJFollowUp('');
    setJNotes('');
    setShowAddJob(false);
  };

  const startEditJob = (job: JobApplication) => {
    setEditingJobId(job.id);
    setJCompany(job.company);
    setJRole(job.role);
    setJLocation(job.location);
    setJStage(job.stage);
    setJSalary(job.salaryRange ?? '');
    setJScore(job.matchScore !== undefined ? String(job.matchScore) : '');
    setJFollowUp(job.nextFollowUp ?? '');
    setJNotes(job.notes ?? '');
    setShowAddJob(true);
  };

  const handleAddJob = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        company: jCompany.trim(),
        role: jRole.trim(),
        location: jLocation.trim() || 'Remote',
        stage: jStage,
        salaryRange: jSalary.trim() || undefined,
        matchScore: jScore.trim() ? Number(jScore) : undefined,
        nextFollowUp: jFollowUp.trim() || undefined,
        notes: jNotes.trim(),
      };
      if (editingJobId) {
        const res = await api.updateJobApplication(editingJobId, payload);
        onStateUpdate(res.state);
        onToast(`Updated "${res.job.role}" at ${res.job.company}.`);
      } else {
        const res = await api.createJobApplication(payload);
        onStateUpdate(res.state);
        onToast(`Tracked "${res.job.role}" at ${res.job.company}.`);
      }
      resetJobForm();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save job.', 'error');
    }
  };

  const handleJobStage = async (job: JobApplication, stage: JobStage) => {
    try {
      const res = await api.updateJobApplication(job.id, { stage });
      onStateUpdate(res.state);
      onToast(`${job.company} moved to ${JOB_STAGE_LABELS[stage]}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update job.', 'error');
    }
  };

  const handleRemindJob = async (job: JobApplication) => {
    try {
      await api.createReminder(
        `Follow up: ${job.company} — ${job.role}`,
        job.nextFollowUp || 'This week'
      );
      const next = await api.getState();
      onStateUpdate(next);
      onToast(`Reminder added for ${job.company}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create reminder.', 'error');
    }
  };

  const handleDeleteJob = async (job: JobApplication) => {
    try {
      const res = await api.deleteJobApplication(job.id);
      onStateUpdate(res.state);
      onToast(`Removed "${job.company}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete job.', 'error');
    }
  };

  const handlePolishProject = async (proj: PortfolioProject) => {
    setPolishingProjId(proj.id);
    try {
      const res = await api.runFreelanceCopilot({
        mode: 'polish_portfolio',
        portfolioProjectId: proj.id,
      });
      setPolishPreview({ projectId: proj.id, data: res.result });
      onToast('Dhiyami drafted a polished case study — review and apply below.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not polish case study.', 'error');
    } finally {
      setPolishingProjId(null);
    }
  };

  const handleApplyPolish = async () => {
    if (!polishPreview) return;
    try {
      const res = await api.updatePortfolioProject(polishPreview.projectId, {
        tagline: polishPreview.data.tagline,
        impactMetrics: polishPreview.data.impactMetrics,
        summary: polishPreview.data.summary,
        techStack: polishPreview.data.techStack,
      });
      onStateUpdate(res.state);
      setPolishPreview(null);
      onToast(`Applied polished copy to "${res.project.title}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to apply polish.', 'error');
    }
  };

  const tabs: Array<{ id: CareerTab; label: string; icon: typeof Briefcase }> = [
    { id: 'freelance', label: 'Freelance Ops', icon: Handshake },
    { id: 'portfolio', label: 'Portfolio', icon: FolderGit2 },
    { id: 'showcase', label: 'Resume & Showcase', icon: FileText },
    { id: 'jobs', label: 'Job Applications', icon: Briefcase },
    { id: 'tools', label: 'ATS Match & Proposal', icon: FileSearch },
  ];

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-start justify-between gap-4 md:flex-nowrap">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Freelance Ops &amp; Portfolio
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-slate-600 dark:text-slate-400">
            Manage client briefs, draft winning bids, co-test builds, invoice clients, and polish portfolio case studies with Dhiyami.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onOpenAgent('agent-career-advisor')}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <Bot className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
          Career Advisor Agent
        </button>
      </div>

      {/* KPI row */}
      <div className="no-print grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Portfolio projects</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {metrics.totalPortfolio}
            <span className="ml-2 text-xs font-normal text-slate-500">
              ({metrics.featuredPortfolio} featured)
            </span>
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Active job apps</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {metrics.activeJobs}
            <span className="ml-2 text-xs font-normal text-cyan-700 dark:text-cyan-400">
              {metrics.interviews} interview{metrics.interviews === 1 ? '' : 's'}
            </span>
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Freelance pipeline</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-cyan-800 dark:text-cyan-300">
            ${metrics.pipelineValueUsd.toLocaleString()}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Won &amp; active value</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
            ${metrics.wonRevenueUsd.toLocaleString()}
            {metrics.activeDeliveries > 0 && (
              <span className="ml-2 text-xs font-normal text-slate-500">
                ({metrics.activeDeliveries} active)
              </span>
            )}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Career and Portfolio sections"
        className="no-print flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800"
      >
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
                active
                  ? 'border-cyan-700 text-cyan-800 dark:border-cyan-400 dark:text-cyan-300'
                  : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* PORTFOLIO TAB */}
      {tab === 'portfolio' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Turn every project you build into a crisp Markdown case study for your portfolio site, GitHub, or LinkedIn.
            </p>
            <button
              type="button"
              onClick={() => {
                if (showAddProj) resetProjectForm();
                else setShowAddProj(true);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cyan-700 px-3 text-xs font-medium text-white hover:bg-cyan-800"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {showAddProj ? 'Close form' : 'Add project'}
            </button>
          </div>

          {showAddProj && (
            <form
              onSubmit={handleAddProject}
              className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-[#10161d]"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="sm:col-span-2">
                  <label htmlFor="pf-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Project title
                  </label>
                  <input id="pf-title" required value={pTitle} onChange={(e) => setPTitle(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
                </div>
                <div>
                  <label htmlFor="pf-cat" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Category
                  </label>
                  <select id="pf-cat" value={pCategory} onChange={(e) => setPCategory(e.target.value as PortfolioProject['category'])} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
                    {Object.entries(CATEGORY_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>{lbl}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="pf-role" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Your role
                  </label>
                  <input id="pf-role" required value={pRole} onChange={(e) => setPRole(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="pf-tagline" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    One-line tagline
                  </label>
                  <input id="pf-tagline" required value={pTagline} onChange={(e) => setPTagline(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="pf-stack" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Tech stack (comma separated)
                  </label>
                  <input id="pf-stack" value={pStack} onChange={(e) => setPStack(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="pf-live" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Live demo URL (optional)
                  </label>
                  <input id="pf-live" value={pLive} onChange={(e) => setPLive(e.target.value)} placeholder="https://..." className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="pf-repo" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    GitHub repo URL (optional)
                  </label>
                  <input id="pf-repo" value={pRepo} onChange={(e) => setPRepo(e.target.value)} placeholder="https://github.com/..." className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="pf-metrics" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Impact &amp; metrics
                  </label>
                  <textarea id="pf-metrics" required rows={2} value={pMetrics} onChange={(e) => setPMetrics(e.target.value)} placeholder="e.g. Reduced audit time by 60%, 104 tests passing" className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
                </div>
                <div>
                  <label htmlFor="pf-summary" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Architecture &amp; summary
                  </label>
                  <textarea id="pf-summary" required rows={2} value={pSummary} onChange={(e) => setPSummary(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input type="checkbox" checked={pFeatured} onChange={(e) => setPFeatured(e.target.checked)} className="rounded border-slate-300 text-cyan-700" />
                  Feature at top of portfolio
                </label>
                <div className="flex gap-2">
                  <button type="button" onClick={resetProjectForm} className="h-8 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300">Cancel</button>
                  <button type="submit" className="h-8 rounded-lg bg-cyan-700 px-4 text-xs font-medium text-white hover:bg-cyan-800">{editingProjId ? 'Update project' : 'Save project'}</button>
                </div>
              </div>
            </form>
          )}

          {projects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-[#10161d]">
              No portfolio projects yet. Add your first build above.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="space-y-3 lg:col-span-5">
                {projects.map((proj) => {
                  const active = selectedProject?.id === proj.id;
                  return (
                    <div
                      key={proj.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedProjId(proj.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedProjId(proj.id);
                        }
                      }}
                      className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                        active
                          ? 'border-cyan-600 bg-cyan-50/40 dark:border-cyan-500 dark:bg-cyan-950/25'
                          : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-[#10161d]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {proj.title}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {CATEGORY_LABELS[proj.category]} · {proj.role}
                          </p>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              startEditProject(proj);
                            }}
                            aria-label={`Edit project ${proj.title}`}
                            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-cyan-700 dark:hover:bg-slate-800"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleToggleFeatured(proj);
                            }}
                            aria-label={`Toggle featured for ${proj.title}`}
                            className={`rounded-md p-1 ${
                              proj.featured ? 'text-amber-500' : 'text-slate-300 hover:text-amber-500'
                            }`}
                          >
                            <Star className="h-3.5 w-3.5" fill={proj.featured ? 'currentColor' : 'none'} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteProject(proj);
                            }}
                            aria-label={`Delete project ${proj.title}`}
                            className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="mt-2 line-clamp-2 text-xs text-slate-600 dark:text-slate-400">
                        {proj.tagline}
                      </p>
                    </div>
                  );
                })}
              </div>

              {selectedProject && (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-[#10161d]">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
                    <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Case Study Markdown
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={polishingProjId !== null}
                        onClick={() => void handlePolishProject(selectedProject)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-cyan-700/40 bg-cyan-50 px-2.5 text-xs font-medium text-cyan-800 hover:bg-cyan-100 disabled:opacity-60 dark:border-cyan-700 dark:bg-cyan-950/40 dark:text-cyan-300"
                      >
                        {polishingProjId === selectedProject.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        Polish with Dhiyami
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyText('case', caseStudyMd, 'Case study')}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        {copiedId === 'case' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        {copiedId === 'case' ? 'Copied' : 'Copy'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          downloadMarkdown(
                            `${selectedProject.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`,
                            caseStudyMd
                          )
                        }
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cyan-700 px-3 text-xs font-medium text-white hover:bg-cyan-800"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Export .md
                      </button>
                    </div>
                  </div>
                  {polishPreview && polishPreview.projectId === selectedProject.id && (
                    <div className="space-y-2 rounded-lg border border-cyan-200 bg-cyan-50/50 p-3.5 text-xs dark:border-cyan-900 dark:bg-cyan-950/25">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold text-cyan-900 dark:text-cyan-200">
                          Suggested polish from Dhiyami
                        </p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setPolishPreview(null)}
                            className="h-7 rounded-md border border-slate-300 bg-white px-2.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                          >
                            Discard
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleApplyPolish()}
                            className="h-7 rounded-md bg-cyan-700 px-2.5 font-medium text-white hover:bg-cyan-800"
                          >
                            Apply &amp; Save
                          </button>
                        </div>
                      </div>
                      <p className="text-slate-700 dark:text-slate-300">
                        <strong>Tagline:</strong> {polishPreview.data.tagline}
                      </p>
                      <p className="text-slate-700 dark:text-slate-300">
                        <strong>Impact:</strong> {polishPreview.data.impactMetrics}
                      </p>
                      <p className="text-slate-700 dark:text-slate-300">
                        <strong>Stack:</strong> {polishPreview.data.techStack.join(', ')}
                      </p>
                      <p className="whitespace-pre-line text-slate-700 dark:text-slate-300">
                        {polishPreview.data.summary}
                      </p>
                    </div>
                  )}
                  <pre className="max-h-[380px] overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3.5 font-mono text-xs leading-relaxed text-slate-800 dark:bg-slate-900 dark:text-slate-200">
                    {caseStudyMd}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* RESUME & SHOWCASE TAB */}
      {tab === 'showcase' && (
        <CareerShowcaseTab
          profile={appState.careerProfile ?? FALLBACK_PROFILE}
          projects={projects}
          jobs={jobs}
          onStateUpdate={onStateUpdate}
          onToast={onToast}
        />
      )}

      {/* JOB APPLICATIONS TAB */}
      {tab === 'jobs' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Track every application, match score, salary range, and follow-up date.
            </p>
            <button
              type="button"
              onClick={() => {
                if (showAddJob) resetJobForm();
                else setShowAddJob(true);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cyan-700 px-3 text-xs font-medium text-white hover:bg-cyan-800"
            >
              <Plus className="h-3.5 w-3.5" />
              {showAddJob ? 'Close form' : 'Add application'}
            </button>
          </div>

          {showAddJob && (
            <form onSubmit={handleAddJob} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-[#10161d]">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label htmlFor="jb-company" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Company</label>
                  <input id="jb-company" required value={jCompany} onChange={(e) => setJCompany(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
                </div>
                <div>
                  <label htmlFor="jb-role" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Role</label>
                  <input id="jb-role" required value={jRole} onChange={(e) => setJRole(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
                </div>
                <div>
                  <label htmlFor="jb-loc" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Location</label>
                  <input id="jb-loc" value={jLocation} onChange={(e) => setJLocation(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
                </div>
                <div>
                  <label htmlFor="jb-stage" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Stage</label>
                  <select id="jb-stage" value={jStage} onChange={(e) => setJStage(e.target.value as JobStage)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
                    {Object.entries(JOB_STAGE_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>{lbl}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="jb-salary" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Salary range</label>
                  <input id="jb-salary" value={jSalary} onChange={(e) => setJSalary(e.target.value)} placeholder="$90k–$120k" className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
                </div>
                <div>
                  <label htmlFor="jb-score" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Match score (%)</label>
                  <input id="jb-score" type="number" min={0} max={100} value={jScore} onChange={(e) => setJScore(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
                </div>
                <div>
                  <label htmlFor="jb-followup" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Follow-up date</label>
                  <input id="jb-followup" type="date" value={jFollowUp} onChange={(e) => setJFollowUp(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
                </div>
              </div>
              <div>
                <label htmlFor="jb-notes" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Notes</label>
                <textarea id="jb-notes" rows={2} value={jNotes} onChange={(e) => setJNotes(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={resetJobForm} className="h-8 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300">Cancel</button>
                <button type="submit" className="h-8 rounded-lg bg-cyan-700 px-4 text-xs font-medium text-white hover:bg-cyan-800">{editingJobId ? 'Update application' : 'Save application'}</button>
              </div>
            </form>
          )}

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Company &amp; Role</th>
                    <th className="px-4 py-3">Stage</th>
                    <th className="px-4 py-3">Match</th>
                    <th className="px-4 py-3">Salary</th>
                    <th className="px-4 py-3">Follow-up</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {jobs.map((job) => (
                    <tr key={job.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                      <td className="px-4 py-3.5 align-top">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{job.company}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{job.role} · {job.location}</p>
                        {job.notes && <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{job.notes}</p>}
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <select
                          aria-label={`Stage for ${job.company}`}
                          value={job.stage}
                          onChange={(e) => void handleJobStage(job, e.target.value as JobStage)}
                          className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          {Object.entries(JOB_STAGE_LABELS).map(([k, lbl]) => (
                            <option key={k} value={k}>{lbl}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3.5 align-top whitespace-nowrap font-mono text-xs tabular-nums text-cyan-800 dark:text-cyan-300">
                        {job.matchScore !== undefined ? `${job.matchScore}%` : '—'}
                      </td>
                      <td className="px-4 py-3.5 align-top whitespace-nowrap font-mono text-xs text-slate-700 dark:text-slate-300">
                        {job.salaryRange || '—'}
                      </td>
                      <td className="px-4 py-3.5 align-top whitespace-nowrap font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                        {job.nextFollowUp || '—'}
                      </td>
                      <td className="px-4 py-3.5 text-right align-top">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEditJob(job)}
                            aria-label={`Edit application ${job.company}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-cyan-700 dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRemindJob(job)}
                            aria-label={`Set follow-up reminder for ${job.company}`}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            <BellPlus className="h-3.5 w-3.5" aria-hidden="true" />
                            Remind
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteJob(job)}
                            aria-label={`Delete application ${job.company}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {jobs.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">
                        No job applications tracked yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* FREELANCE OPS TAB */}
      {tab === 'freelance' && (
        <FreelanceOpsTab
          appState={appState}
          leads={leads}
          projects={projects}
          profile={appState.careerProfile ?? FALLBACK_PROFILE}
          onStateUpdate={onStateUpdate}
          onOpenPortfolioProject={(projectId) => {
            setSelectedProjId(projectId);
            setTab('portfolio');
          }}
          onToast={onToast}
        />
      )}

      {/* ATS MATCH & PROPOSAL TAB */}
      {tab === 'tools' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          {/* ATS Match */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-[#10161d]">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Resume / ATS Match Analyzer
            </h3>
            <div>
              <label htmlFor="ats-resume" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Your resume summary / skills
              </label>
              <textarea id="ats-resume" rows={4} value={resumeBio} onChange={(e) => setResumeBio(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200" />
            </div>
            <div>
              <label htmlFor="ats-jd" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Target job description / freelance brief
              </label>
              <textarea id="ats-jd" rows={4} value={jobDesc} onChange={(e) => setJobDesc(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200" />
            </div>
            {atsResult.error && (
              <p className="text-xs text-rose-700 dark:text-rose-400">{atsResult.error}</p>
            )}
            {atsResult.data && (
              <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/70">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Keyword match
                  </p>
                  <p className="font-mono text-xl font-semibold tabular-nums text-cyan-800 dark:text-cyan-300">
                    {atsResult.data.matchScore}% · {atsResult.data.grade}
                  </p>
                </div>
                <div className="text-xs space-y-1.5">
                  <p className="text-emerald-800 dark:text-emerald-400">
                    <strong>Matched:</strong>{' '}
                    {atsResult.data.matchedSkills.length > 0 ? atsResult.data.matchedSkills.join(', ') : 'None yet'}
                  </p>
                  <p className="text-amber-800 dark:text-amber-400">
                    <strong>Missing:</strong>{' '}
                    {atsResult.data.missingSkills.length > 0 ? atsResult.data.missingSkills.join(', ') : 'None detected'}
                  </p>
                  <ul className="mt-2 space-y-1 text-slate-600 dark:text-slate-400">
                    {atsResult.data.suggestions.map((s) => (
                      <li key={s}>• {s}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </section>

          {/* Proposal Builder */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-[#10161d]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Freelance Proposal Generator
              </h3>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void copyText('prop', proposalMd, 'Proposal')}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  {copiedId === 'prop' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedId === 'prop' ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadMarkdown(
                      `proposal-${propClient.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`,
                      proposalMd
                    )
                  }
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cyan-700 px-3 text-xs font-medium text-white hover:bg-cyan-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  .md
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="pr-sender" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">Your name</label>
                <input id="pr-sender" value={propSender} onChange={(e) => setPropSender(e.target.value)} className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
              </div>
              <div>
                <label htmlFor="pr-client" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">Client</label>
                <input id="pr-client" value={propClient} onChange={(e) => setPropClient(e.target.value)} className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
              </div>
              <div>
                <label htmlFor="pr-budget" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">Budget ($)</label>
                <input id="pr-budget" type="number" min={0} value={propBudget} onChange={(e) => setPropBudget(Number(e.target.value) || 0)} className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
              </div>
              <div className="col-span-2">
                <label htmlFor="pr-title" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">Project title</label>
                <input id="pr-title" value={propTitle} onChange={(e) => setPropTitle(e.target.value)} className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
              </div>
              <div>
                <label htmlFor="pr-timeline" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">Timeline</label>
                <input id="pr-timeline" value={propTimeline} onChange={(e) => setPropTimeline(e.target.value)} className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
              </div>
            </div>
            <div>
              <label htmlFor="pr-proof" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">Proof project from your portfolio</label>
              <select id="pr-proof" value={propProofId} onChange={(e) => setPropProofId(e.target.value)} className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="pr-problem" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">Client goal / brief</label>
              <textarea id="pr-problem" rows={2} value={propProblem} onChange={(e) => setPropProblem(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200" />
            </div>
            <div>
              <label htmlFor="pr-approach" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">Proposed approach</label>
              <textarea id="pr-approach" rows={3} value={propApproach} onChange={(e) => setPropApproach(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200" />
            </div>
            <pre className="max-h-[260px] overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-800 dark:bg-slate-900 dark:text-slate-200">
              {proposalMd}
            </pre>
          </section>
        </div>
      )}
    </div>
  );
}
