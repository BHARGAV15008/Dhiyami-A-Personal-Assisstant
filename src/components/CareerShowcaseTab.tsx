import { Check, Copy, Download, Printer, Save } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  buildInterviewPrepMarkdown,
  buildOutreachMarkdown,
  buildResumeMarkdown,
  type InterviewFocusTrack,
  type OutreachChannel,
} from '../../shared/businessOps';
import type {
  AppStatePayload,
  CareerProfile,
  JobApplication,
  PortfolioProject,
} from '../../shared/types';
import { api } from '../api';

interface CareerShowcaseTabProps {
  profile: CareerProfile;
  projects: PortfolioProject[];
  jobs: JobApplication[];
  onStateUpdate: (next: AppStatePayload) => void;
  onToast: (text: string, tone?: 'ok' | 'error') => void;
}

function downloadMarkdown(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function CareerShowcaseTab({
  profile,
  projects,
  jobs,
  onStateUpdate,
  onToast,
}: CareerShowcaseTabProps) {
  const [subView, setSubView] = useState<'resume' | 'outreach' | 'interview'>('resume');
  const [fullName, setFullName] = useState(profile.fullName);
  const [headline, setHeadline] = useState(profile.headline);
  const [email, setEmail] = useState(profile.email);
  const [location, setLocation] = useState(profile.location);
  const [websiteUrl, setWebsiteUrl] = useState(profile.websiteUrl ?? '');
  const [githubUrl, setGithubUrl] = useState(profile.githubUrl ?? '');
  const [linkedinUrl, setLinkedinUrl] = useState(profile.linkedinUrl ?? '');
  const [summary, setSummary] = useState(profile.summary);
  const [skillsText, setSkillsText] = useState(profile.skills.join(', '));
  const [saving, setSaving] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Outreach & interview generator
  const [channel, setChannel] = useState<OutreachChannel>('cover_letter');
  const [selectedJobId, setSelectedJobId] = useState(jobs[0]?.id ?? '');
  const [selectedProjId, setSelectedProjId] = useState(projects[0]?.id ?? '');
  const [customAngle, setCustomAngle] = useState('');
  const [focusTrack, setFocusTrack] = useState<InterviewFocusTrack>('auto');

  const liveProfile: CareerProfile = useMemo(
    () => ({
      fullName: fullName.trim() || 'Founder & Engineer',
      headline: headline.trim(),
      email: email.trim(),
      location: location.trim(),
      websiteUrl: websiteUrl.trim() || undefined,
      githubUrl: githubUrl.trim() || undefined,
      linkedinUrl: linkedinUrl.trim() || undefined,
      summary: summary.trim(),
      skills: skillsText.split(',').map((s) => s.trim()).filter(Boolean),
      updatedAt: profile.updatedAt,
    }),
    [fullName, headline, email, location, websiteUrl, githubUrl, linkedinUrl, summary, skillsText, profile.updatedAt]
  );

  const orderedProjects = useMemo(
    () => [...projects].sort((a, b) => Number(b.featured) - Number(a.featured)),
    [projects]
  );

  const resumeMd = useMemo(
    () => buildResumeMarkdown(liveProfile, orderedProjects),
    [liveProfile, orderedProjects]
  );

  const selectedJob = jobs.find((j) => j.id === selectedJobId) ?? jobs[0];
  const selectedProj = orderedProjects.find((p) => p.id === selectedProjId) ?? orderedProjects[0];

  const outreachMd = useMemo(
    () =>
      buildOutreachMarkdown({
        channel,
        senderName: liveProfile.fullName,
        companyOrClient: selectedJob?.company ?? 'Hiring Team',
        roleOrProject: selectedJob?.role ?? 'Full-Stack AI Engineer',
        projectTitle: selectedProj?.title ?? 'Dhiyami Workspace',
        projectImpact: selectedProj?.impactMetrics ?? 'production AI & security software',
        customAngle,
      }),
    [channel, liveProfile.fullName, selectedJob, selectedProj, customAngle]
  );

  const interviewMd = useMemo(
    () =>
      buildInterviewPrepMarkdown({
        job: selectedJob ?? {
          company: 'Target Company',
          role: 'Full-Stack AI Engineer',
          location: 'Remote',
          notes: '',
        },
        project: selectedProj,
        focusTrack,
      }),
    [selectedJob, selectedProj, focusTrack]
  );

  const handleSaveProfile = async () => {
    setSaving(true);
    try {
      const res = await api.updateCareerProfile({
        fullName: liveProfile.fullName,
        headline: liveProfile.headline,
        email: liveProfile.email,
        location: liveProfile.location,
        websiteUrl: liveProfile.websiteUrl ?? '',
        githubUrl: liveProfile.githubUrl ?? '',
        linkedinUrl: liveProfile.linkedinUrl ?? '',
        summary: liveProfile.summary,
        skills: liveProfile.skills,
      });
      onStateUpdate(res.state);
      onToast('Resume & portfolio profile saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save profile.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const copy = async (id: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      onToast(`${label} copied.`);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      onToast('Could not copy to clipboard.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setSubView('resume')}
            className={`h-8 rounded-lg border px-3 text-xs font-medium transition-colors ${
              subView === 'resume'
                ? 'border-cyan-600 bg-cyan-50 text-cyan-800 dark:border-cyan-500 dark:bg-cyan-950/50 dark:text-cyan-300'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-400'
            }`}
          >
            Resume &amp; Portfolio Sheet
          </button>
          <button
            type="button"
            onClick={() => setSubView('outreach')}
            className={`h-8 rounded-lg border px-3 text-xs font-medium transition-colors ${
              subView === 'outreach'
                ? 'border-cyan-600 bg-cyan-50 text-cyan-800 dark:border-cyan-500 dark:bg-cyan-950/50 dark:text-cyan-300'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-400'
            }`}
          >
            Cover Letter &amp; Outreach
          </button>
          <button
            type="button"
            onClick={() => setSubView('interview')}
            className={`h-8 rounded-lg border px-3 text-xs font-medium transition-colors ${
              subView === 'interview'
                ? 'border-cyan-600 bg-cyan-50 text-cyan-800 dark:border-cyan-500 dark:bg-cyan-950/50 dark:text-cyan-300'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-400'
            }`}
          >
            Interview Prep
          </button>
        </div>

        {subView === 'resume' && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void copy('res', resumeMd, 'Resume Markdown')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-300"
            >
              {copiedId === 'res' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedId === 'res' ? 'Copied' : 'Copy .md'}
            </button>
            <button
              type="button"
              onClick={() => downloadMarkdown('resume-portfolio.md', resumeMd)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-300"
            >
              <Download className="h-3.5 w-3.5" />
              Export .md
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cyan-700 px-3 text-xs font-medium text-white hover:bg-cyan-800"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / Save PDF
            </button>
          </div>
        )}
      </div>

      {subView === 'resume' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Profile Editor */}
          <section className="no-print space-y-3 rounded-xl border border-slate-200 bg-white p-5 xl:col-span-5 dark:border-slate-800 dark:bg-[#10161d]">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Profile details
              </h3>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveProfile()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cyan-700 px-3 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-60"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? 'Saving...' : 'Save profile'}
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="cp-name" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">Full name</label>
                <input id="cp-name" value={fullName} onChange={(e) => setFullName(e.target.value)} className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
              </div>
              <div>
                <label htmlFor="cp-loc" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">Location</label>
                <input id="cp-loc" value={location} onChange={(e) => setLocation(e.target.value)} className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="cp-headline" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">Headline</label>
                <input id="cp-headline" value={headline} onChange={(e) => setHeadline(e.target.value)} className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="cp-email" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">Email</label>
                <input id="cp-email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
              </div>
              <div>
                <label htmlFor="cp-gh" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">GitHub URL</label>
                <input id="cp-gh" value={githubUrl} onChange={(e) => setGithubUrl(e.target.value)} placeholder="https://github.com/..." className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
              </div>
              <div>
                <label htmlFor="cp-li" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">LinkedIn URL</label>
                <input id="cp-li" value={linkedinUrl} onChange={(e) => setLinkedinUrl(e.target.value)} placeholder="https://linkedin.com/in/..." className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="cp-web" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">Portfolio / startup website</label>
                <input id="cp-web" value={websiteUrl} onChange={(e) => setWebsiteUrl(e.target.value)} placeholder="https://..." className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="cp-summary" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">Executive summary</label>
                <textarea id="cp-summary" rows={4} value={summary} onChange={(e) => setSummary(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs leading-relaxed dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="cp-skills" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">Skills (comma separated)</label>
                <textarea id="cp-skills" rows={3} value={skillsText} onChange={(e) => setSkillsText(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs leading-relaxed dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
              </div>
            </div>
          </section>

          {/* Printable Resume & Showcase Sheet */}
          <article className="print-sheet rounded-xl border border-slate-200 bg-white p-7 xl:col-span-7 dark:border-slate-800 dark:bg-[#10161d]">
            <div className="border-b border-slate-200 pb-4 dark:border-slate-800">
              <h3 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                {liveProfile.fullName}
              </h3>
              <p className="mt-0.5 text-sm font-medium text-cyan-800 dark:text-cyan-300">
                {liveProfile.headline}
              </p>
              <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
                {[liveProfile.email, liveProfile.location, liveProfile.websiteUrl, liveProfile.githubUrl, liveProfile.linkedinUrl]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>

            <section className="mt-5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Summary
              </h4>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                {liveProfile.summary}
              </p>
            </section>

            <section className="mt-5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Core Skills
              </h4>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                {liveProfile.skills.join(' · ')}
              </p>
            </section>

            <section className="mt-5 space-y-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Selected Projects &amp; Impact
              </h4>
              {orderedProjects.map((p) => (
                <div key={p.id} className="space-y-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {p.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{p.role}</p>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{p.tagline}</p>
                  <p className="text-xs font-medium text-cyan-800 dark:text-cyan-300">{p.impactMetrics}</p>
                  <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {p.techStack.join(' · ')}
                  </p>
                </div>
              ))}
            </section>
          </article>
        </div>
      )}

      {subView === 'outreach' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-[#10161d]">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Tailored outreach settings
            </h3>
            <div>
              <label htmlFor="ot-chan" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Message format</label>
              <select id="ot-chan" value={channel} onChange={(e) => setChannel(e.target.value as OutreachChannel)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
                <option value="cover_letter">Cover Letter</option>
                <option value="linkedin_dm">LinkedIn Recruiter DM</option>
                <option value="freelance_followup">Freelance Follow-Up</option>
              </select>
            </div>
            <div>
              <label htmlFor="ot-job" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Target job application</label>
              <select id="ot-job" value={selectedJobId} onChange={(e) => setSelectedJobId(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>{j.company} — {j.role}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ot-proj" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Closest portfolio proof project</label>
              <select id="ot-proj" value={selectedProjId} onChange={(e) => setSelectedProjId(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
                {orderedProjects.map((p) => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ot-angle" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Custom angle (optional)</label>
              <textarea id="ot-angle" rows={3} value={customAngle} onChange={(e) => setCustomAngle(e.target.value)} placeholder="e.g. Excited about your work on LLM evals and enterprise security." className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-[#10161d]">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
              <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Ready-to-send draft
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void copy('out', outreachMd, 'Outreach draft')}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                >
                  {copiedId === 'out' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedId === 'out' ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => downloadMarkdown(`${channel}-${(selectedJob?.company ?? 'draft').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`, outreachMd)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cyan-700 px-3 text-xs font-medium text-white hover:bg-cyan-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export .md
                </button>
              </div>
            </div>
            <pre className="whitespace-pre-wrap rounded-lg bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800 dark:bg-slate-900 dark:text-slate-200">
              {outreachMd}
            </pre>
          </section>
        </div>
      )}

      {subView === 'interview' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-4 dark:border-slate-800 dark:bg-[#10161d]">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Interview prep settings
            </h3>
            <div>
              <label htmlFor="ip-job" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Target job application</label>
              <select id="ip-job" value={selectedJobId} onChange={(e) => setSelectedJobId(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>{j.company} — {j.role}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ip-proj" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Anchor STAR proof project</label>
              <select id="ip-proj" value={selectedProjId} onChange={(e) => setSelectedProjId(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
                {orderedProjects.map((p) => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ip-track" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Question track</label>
              <select id="ip-track" value={focusTrack} onChange={(e) => setFocusTrack(e.target.value as InterviewFocusTrack)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
                <option value="auto">Auto-detect from role</option>
                <option value="ai_ml">AI / ML &amp; LLM Systems</option>
                <option value="security">Application &amp; Product Security</option>
                <option value="fullstack">Full-Stack Architecture &amp; Delivery</option>
              </select>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-8 dark:border-slate-800 dark:bg-[#10161d]">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
              <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Tailored interview briefing
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void copy('ip', interviewMd, 'Interview prep kit')}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                >
                  {copiedId === 'ip' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedId === 'ip' ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => downloadMarkdown(`interview-prep-${(selectedJob?.company ?? 'role').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`, interviewMd)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cyan-700 px-3 text-xs font-medium text-white hover:bg-cyan-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export .md
                </button>
              </div>
            </div>
            <pre className="max-h-[460px] overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800 dark:bg-slate-900 dark:text-slate-200">
              {interviewMd}
            </pre>
          </section>
        </div>
      )}
    </div>
  );
}
