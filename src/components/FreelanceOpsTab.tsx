import {
  AlertCircle,
  BellPlus,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  ExternalLink,
  FolderPlus,
  Loader2,
  Pencil,
  Plus,
  ReceiptText,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  AnalyzeBidResult,
  DeliveryReviewResult,
  QaPlanResult,
} from '../../server/freelanceCopilot';
import {
  buildDefaultDeliveryChecklist,
  buildDeliveryReportMarkdown,
  buildInvoiceDraftFromLead,
  buildPortfolioDraftFromLead,
  computeDeliveryProgress,
  findBestPortfolioProof,
  FREELANCE_STAGE_LABELS,
  FREELANCE_WON_STAGES,
} from '../../shared/freelanceOps';
import type {
  AppStatePayload,
  CareerProfile,
  FreelanceChecklistItem,
  FreelanceLead,
  FreelanceStage,
  PortfolioProject,
} from '../../shared/types';
import { api } from '../api';

type WorkbenchTab = 'bid' | 'qa' | 'handoff';
type ListFilter = 'all' | 'bidding' | 'active' | 'delivered';

interface FreelanceOpsTabProps {
  appState: AppStatePayload;
  leads: FreelanceLead[];
  projects: PortfolioProject[];
  profile: CareerProfile;
  onStateUpdate: (next: AppStatePayload) => void;
  onOpenPortfolioProject: (projectId: string) => void;
  onToast: (text: string, tone?: 'ok' | 'error') => void;
}

const STAGE_ORDER: FreelanceStage[] = [
  'lead',
  'proposal_sent',
  'negotiation',
  'won',
  'in_progress',
  'qa_testing',
  'delivered',
  'lost',
];

const KIND_LABELS: Record<FreelanceChecklistItem['kind'], string> = {
  milestone: 'Milestone',
  qa_test: 'QA Test',
  handoff: 'Handoff',
};

const KIND_ORDER: FreelanceChecklistItem['kind'][] = ['milestone', 'qa_test', 'handoff'];

function downloadMarkdown(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function getStageTextTone(stage: FreelanceStage): string {
  switch (stage) {
    case 'delivered':
    case 'won':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'qa_testing':
      return 'text-amber-700 dark:text-amber-400';
    case 'in_progress':
    case 'negotiation':
      return 'text-cyan-700 dark:text-cyan-400';
    case 'lost':
      return 'text-rose-700 dark:text-rose-400';
    default:
      return 'text-slate-600 dark:text-slate-400';
  }
}

export function FreelanceOpsTab({
  appState,
  leads,
  projects,
  profile,
  onStateUpdate,
  onOpenPortfolioProject,
  onToast,
}: FreelanceOpsTabProps) {
  const [filter, setFilter] = useState<ListFilter>('all');
  const [selectedLeadId, setSelectedLeadId] = useState<string>(leads[0]?.id ?? '');
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchTab>('bid');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Add/Edit form state
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [fClient, setFClient] = useState('');
  const [fPlatform, setFPlatform] = useState('Upwork');
  const [fTitle, setFTitle] = useState('');
  const [fStage, setFStage] = useState<FreelanceStage>('lead');
  const [fBudget, setFBudget] = useState('3000');
  const [fTimeline, setFTimeline] = useState('2 weeks');
  const [fUrl, setFUrl] = useState('');
  const [fScope, setFScope] = useState('');
  const [savingForm, setSavingForm] = useState(false);

  // Selected project working drafts
  const [bidDraft, setBidDraft] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [proofOverrideId, setProofOverrideId] = useState('');
  const [copilotNotes, setCopilotNotes] = useState('');
  const [newItemTitle, setNewItemTitle] = useState('');
  const [newItemKind, setNewItemKind] = useState<FreelanceChecklistItem['kind']>('qa_test');

  // AI Copilot results cached per lead id for the session
  const [loadingMode, setLoadingMode] = useState<string | null>(null);
  const [bidAnalysisMap, setBidAnalysisMap] = useState<Record<string, AnalyzeBidResult>>({});
  const [qaGuideMap, setQaGuideMap] = useState<Record<string, QaPlanResult>>({});
  const [reviewMap, setReviewMap] = useState<Record<string, DeliveryReviewResult>>({});
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const filteredLeads = useMemo(() => {
    return leads.filter((lead) => {
      if (filter === 'all') return true;
      if (filter === 'bidding') {
        return lead.stage === 'lead' || lead.stage === 'proposal_sent' || lead.stage === 'negotiation';
      }
      if (filter === 'active') {
        return lead.stage === 'won' || lead.stage === 'in_progress' || lead.stage === 'qa_testing';
      }
      return lead.stage === 'delivered';
    });
  }, [leads, filter]);

  const selectedLead = useMemo(() => {
    return (
      leads.find((l) => l.id === selectedLeadId) ??
      filteredLeads[0] ??
      leads[0] ??
      null
    );
  }, [leads, filteredLeads, selectedLeadId]);

  useEffect(() => {
    if (!selectedLead) return;
    setBidDraft(selectedLead.bidDraft ?? '');
    setDeliveryNotes(selectedLead.deliveryNotes ?? '');
    setProofOverrideId('');
  }, [selectedLead?.id, selectedLead?.bidDraft, selectedLead?.deliveryNotes]);

  const summary = useMemo(() => {
    const bidding = leads.filter(
      (l) => l.stage === 'lead' || l.stage === 'proposal_sent' || l.stage === 'negotiation'
    );
    const building = leads.filter((l) => l.stage === 'won' || l.stage === 'in_progress');
    const qa = leads.filter((l) => l.stage === 'qa_testing');
    const delivered = leads.filter((l) => l.stage === 'delivered');
    const sum = (arr: FreelanceLead[]) => arr.reduce((acc, l) => acc + (l.budgetUsd || 0), 0);
    return {
      biddingCount: bidding.length,
      biddingUsd: sum(bidding),
      buildingCount: building.length,
      buildingUsd: sum(building),
      qaCount: qa.length,
      qaUsd: sum(qa),
      deliveredCount: delivered.length,
      deliveredUsd: sum(delivered),
      wonTotalUsd: sum(leads.filter((l) => FREELANCE_WON_STAGES.has(l.stage))),
    };
  }, [leads]);

  const autoMatchedProof = useMemo(
    () => (selectedLead ? findBestPortfolioProof(selectedLead, projects) : null),
    [selectedLead, projects]
  );

  const activeProof = useMemo(() => {
    if (proofOverrideId) {
      return projects.find((p) => p.id === proofOverrideId) ?? autoMatchedProof;
    }
    return autoMatchedProof;
  }, [proofOverrideId, projects, autoMatchedProof]);

  const checklist = selectedLead?.checklist ?? [];
  const progress = useMemo(() => computeDeliveryProgress(checklist), [checklist]);

  const reportMd = useMemo(
    () =>
      selectedLead
        ? buildDeliveryReportMarkdown(
            { ...selectedLead, deliveryNotes },
            profile.fullName
          )
        : '',
    [selectedLead, deliveryNotes, profile.fullName]
  );

  const copyText = async (key: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      onToast(`${label} copied.`);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      onToast('Could not copy to clipboard.', 'error');
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setFClient('');
    setFPlatform('Upwork');
    setFTitle('');
    setFStage('lead');
    setFBudget('3000');
    setFTimeline('2 weeks');
    setFUrl('');
    setFScope('');
    setShowForm(false);
  };

  const startEdit = (lead: FreelanceLead) => {
    setEditingId(lead.id);
    setFClient(lead.clientName);
    setFPlatform(lead.platform);
    setFTitle(lead.projectTitle);
    setFStage(lead.stage);
    setFBudget(String(lead.budgetUsd ?? 0));
    setFTimeline(lead.timeline);
    setFUrl(lead.contactOrUrl ?? '');
    setFScope(lead.scopeSummary);
    setShowForm(true);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingForm(true);
    try {
      const base = {
        clientName: fClient.trim(),
        platform: fPlatform.trim() || 'Direct',
        projectTitle: fTitle.trim(),
        stage: fStage,
        budgetUsd: Math.max(0, Number(fBudget) || 0),
        timeline: fTimeline.trim() || '2 weeks',
        scopeSummary: fScope.trim(),
        contactOrUrl: fUrl.trim() || undefined,
      };
      if (editingId) {
        const res = await api.updateFreelanceLead(editingId, base);
        onStateUpdate(res.state);
        setSelectedLeadId(res.lead.id);
        onToast(`Updated "${res.lead.projectTitle}".`);
      } else {
        const res = await api.createFreelanceLead({
          ...base,
          checklist: buildDefaultDeliveryChecklist(base.projectTitle),
        });
        onStateUpdate(res.state);
        setSelectedLeadId(res.lead.id);
        setWorkbenchTab('bid');
        onToast(`Added "${res.lead.projectTitle}" with a starter QA checklist.`);
      }
      resetForm();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save client project.', 'error');
    } finally {
      setSavingForm(false);
    }
  };

  const handleStageChange = async (lead: FreelanceLead, stage: FreelanceStage) => {
    try {
      const patch: Parameters<typeof api.updateFreelanceLead>[1] = { stage };
      if (
        (stage === 'won' || stage === 'in_progress' || stage === 'qa_testing') &&
        (!lead.checklist || lead.checklist.length === 0)
      ) {
        patch.checklist = buildDefaultDeliveryChecklist(lead.projectTitle);
      }
      const res = await api.updateFreelanceLead(lead.id, patch);
      onStateUpdate(res.state);
      onToast(`${lead.projectTitle} moved to ${FREELANCE_STAGE_LABELS[stage]}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update stage.', 'error');
    }
  };

  const handleDelete = async (lead: FreelanceLead) => {
    try {
      const res = await api.deleteFreelanceLead(lead.id);
      onStateUpdate(res.state);
      if (selectedLeadId === lead.id) {
        const next = (res.state.freelanceLeads ?? [])[0];
        setSelectedLeadId(next?.id ?? '');
      }
      onToast(`Removed "${lead.projectTitle}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to remove project.', 'error');
    }
  };

  const persistChecklist = async (lead: FreelanceLead, nextChecklist: FreelanceChecklistItem[]) => {
    try {
      const res = await api.updateFreelanceLead(lead.id, { checklist: nextChecklist });
      onStateUpdate(res.state);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update checklist.', 'error');
    }
  };

  const handleSaveBid = async () => {
    if (!selectedLead) return;
    setBusyAction('save_bid');
    try {
      const res = await api.updateFreelanceLead(selectedLead.id, { bidDraft });
      onStateUpdate(res.state);
      onToast('Bid draft saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save bid.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveNotes = async () => {
    if (!selectedLead) return;
    setBusyAction('save_notes');
    try {
      const res = await api.updateFreelanceLead(selectedLead.id, { deliveryNotes });
      onStateUpdate(res.state);
      onToast('Delivery & testing notes saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save notes.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleFollowUpReminder = async (lead: FreelanceLead) => {
    try {
      await api.createReminder(
        `Freelance follow-up: ${lead.clientName} — ${lead.projectTitle}`,
        'In 2 days'
      );
      const next = await api.getState();
      onStateUpdate(next);
      onToast(`Follow-up reminder added for ${lead.clientName}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to add reminder.', 'error');
    }
  };

  const handleAnalyzeBid = async () => {
    if (!selectedLead) return;
    setLoadingMode('analyze_bid');
    try {
      const res = await api.runFreelanceCopilot({
        mode: 'analyze_bid',
        leadId: selectedLead.id,
        proofProjectId: activeProof?.id,
        userNotes: copilotNotes.trim() || undefined,
      });
      setBidAnalysisMap((prev) => ({ ...prev, [selectedLead.id]: res.result }));
      if (res.result.bidDraft) {
        setBidDraft(res.result.bidDraft);
        const saved = await api.updateFreelanceLead(selectedLead.id, {
          bidDraft: res.result.bidDraft,
        });
        onStateUpdate(saved.state);
      }
      onToast(`Dhiyami drafted a tailored bid (Fit: ${res.result.fitScore}%).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Bid analysis failed.', 'error');
    } finally {
      setLoadingMode(null);
    }
  };

  const handleGenerateQaPlan = async () => {
    if (!selectedLead) return;
    setLoadingMode('qa_plan');
    try {
      const res = await api.runFreelanceCopilot({
        mode: 'qa_plan',
        leadId: selectedLead.id,
        leadSnapshot: { checklist, deliveryNotes },
        userNotes: copilotNotes.trim() || undefined,
      });
      setQaGuideMap((prev) => ({ ...prev, [selectedLead.id]: res.result }));
      const existingTitles = new Set(checklist.map((i) => i.title.toLowerCase()));
      const additions: FreelanceChecklistItem[] = res.result.checklist
        .filter((item) => !existingTitles.has(item.title.toLowerCase()))
        .map((item, idx) => ({
          id: `qa-${Date.now()}-${idx}`,
          title: item.title,
          kind: item.kind,
          status: 'todo',
        }));
      if (additions.length > 0) {
        const merged = [...checklist, ...additions];
        await persistChecklist(selectedLead, merged);
        onToast(`Added ${additions.length} tailored QA & milestone checks.`);
      } else {
        onToast('QA plan generated — all items already in your checklist.');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'QA plan generation failed.', 'error');
    } finally {
      setLoadingMode(null);
    }
  };

  const handleDeliveryReview = async () => {
    if (!selectedLead) return;
    setLoadingMode('delivery_review');
    try {
      const res = await api.runFreelanceCopilot({
        mode: 'delivery_review',
        leadId: selectedLead.id,
        leadSnapshot: { checklist, deliveryNotes },
        userNotes: copilotNotes.trim() || undefined,
      });
      setReviewMap((prev) => ({ ...prev, [selectedLead.id]: res.result }));
      onToast(
        res.result.verdict === 'GO'
          ? 'Dhiyami says GO — ready for client delivery.'
          : 'Dhiyami flagged items to fix before delivery.'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delivery review failed.', 'error');
    } finally {
      setLoadingMode(null);
    }
  };

  const handleAddChecklistItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLead || newItemTitle.trim().length < 2) return;
    const nextItem: FreelanceChecklistItem = {
      id: `chk-${Date.now()}`,
      title: newItemTitle.trim(),
      kind: newItemKind,
      status: 'todo',
    };
    setNewItemTitle('');
    await persistChecklist(selectedLead, [...checklist, nextItem]);
    onToast('Checklist item added.');
  };

  const handleToggleItemStatus = async (itemId: string, status: FreelanceChecklistItem['status']) => {
    if (!selectedLead) return;
    const next = checklist.map((i) => (i.id === itemId ? { ...i, status } : i));
    await persistChecklist(selectedLead, next);
  };

  const handleUpdateItemNote = async (itemId: string, note: string) => {
    if (!selectedLead) return;
    const current = checklist.find((i) => i.id === itemId);
    if ((current?.notes ?? '') === note) return;
    const next = checklist.map((i) => (i.id === itemId ? { ...i, notes: note.trim() || undefined } : i));
    await persistChecklist(selectedLead, next);
  };

  const handleRemoveChecklistItem = async (itemId: string) => {
    if (!selectedLead) return;
    const next = checklist.filter((i) => i.id !== itemId);
    await persistChecklist(selectedLead, next);
  };

  const handlePublishToPortfolio = async () => {
    if (!selectedLead) return;
    setBusyAction('publish_portfolio');
    try {
      const draft = buildPortfolioDraftFromLead(
        { ...selectedLead, deliveryNotes, checklist },
        profile.headline ? 'Freelance Engineer & Consultant' : 'Lead Engineer'
      );
      const created = await api.createPortfolioProject(draft);
      const linked = await api.updateFreelanceLead(selectedLead.id, {
        portfolioProjectId: created.project.id,
      });
      onStateUpdate(linked.state);
      onToast(`Published "${created.project.title}" to your Portfolio.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not publish to portfolio.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateInvoice = async () => {
    if (!selectedLead) return;
    setBusyAction('create_invoice');
    try {
      const nextNum = (appState.invoices?.length ?? 0) + 1;
      const draft = buildInvoiceDraftFromLead(
        { ...selectedLead, deliveryNotes },
        nextNum,
        { name: profile.fullName, email: profile.email }
      );
      const created = await api.createInvoice(draft);
      onStateUpdate(created.state);
      onToast(`Created draft invoice ${created.invoice.number} in Startup Hub.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not create invoice draft.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const activeBidAnalysis = selectedLead ? bidAnalysisMap[selectedLead.id] : undefined;
  const activeQaGuide = selectedLead ? qaGuideMap[selectedLead.id] : undefined;
  const activeReview = selectedLead ? reviewMap[selectedLead.id] : undefined;
  const existingInvoice = selectedLead
    ? (appState.invoices ?? []).find((inv) => inv.linkedSource === `freelance:${selectedLead.id}`)
    : undefined;

  return (
    <div className="space-y-5">
      {/* Compact lifecycle summary bar */}
      <div className="grid grid-cols-2 divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x dark:divide-slate-800 dark:border-slate-800 dark:bg-[#10161d]">
        <div className="px-4 py-2.5">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Intake &amp; bidding</p>
          <p className="mt-0.5 flex items-baseline gap-2 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {summary.biddingCount}
            <span className="text-xs font-normal text-slate-500">
              ${summary.biddingUsd.toLocaleString()}
            </span>
          </p>
        </div>
        <div className="px-4 py-2.5">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Active builds</p>
          <p className="mt-0.5 flex items-baseline gap-2 font-mono text-sm font-semibold tabular-nums text-cyan-800 dark:text-cyan-300">
            {summary.buildingCount}
            <span className="text-xs font-normal text-slate-500">
              ${summary.buildingUsd.toLocaleString()}
            </span>
          </p>
        </div>
        <div className="px-4 py-2.5">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Co-testing QA</p>
          <p className="mt-0.5 flex items-baseline gap-2 font-mono text-sm font-semibold tabular-nums text-amber-700 dark:text-amber-400">
            {summary.qaCount}
            <span className="text-xs font-normal text-slate-500">
              ${summary.qaUsd.toLocaleString()}
            </span>
          </p>
        </div>
        <div className="px-4 py-2.5">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Delivered &amp; won</p>
          <p className="mt-0.5 flex items-baseline gap-2 font-mono text-sm font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
            {summary.deliveredCount}
            <span className="text-xs font-normal text-slate-500">
              ${summary.wonTotalUsd.toLocaleString()} total
            </span>
          </p>
        </div>
      </div>

      {/* Action bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Intake client briefs, draft winning bids with portfolio proof, co-test builds, invoice clients, and publish case studies.
        </p>
        <button
          type="button"
          onClick={() => {
            if (showForm) resetForm();
            else setShowForm(true);
          }}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-cyan-700 px-3 text-xs font-medium text-white hover:bg-cyan-800"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          {showForm ? 'Close form' : 'Add client project'}
        </button>
      </div>

      {/* Add / Edit Client Project form */}
      {showForm && (
        <form
          onSubmit={handleSaveForm}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="fo-client" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Client name
              </label>
              <input
                id="fo-client"
                required
                value={fClient}
                onChange={(e) => setFClient(e.target.value)}
                placeholder="e.g. FinLayer Labs"
                className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="lg:col-span-2">
              <label htmlFor="fo-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Project title
              </label>
              <input
                id="fo-title"
                required
                value={fTitle}
                onChange={(e) => setFTitle(e.target.value)}
                placeholder="e.g. FastAPI Security Audit & LLM Guardrails"
                className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="fo-platform" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Account / platform
              </label>
              <input
                id="fo-platform"
                value={fPlatform}
                onChange={(e) => setFPlatform(e.target.value)}
                placeholder="Upwork, Fiverr, LinkedIn, Direct"
                className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="fo-stage" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Stage
              </label>
              <select
                id="fo-stage"
                value={fStage}
                onChange={(e) => setFStage(e.target.value as FreelanceStage)}
                className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {STAGE_ORDER.map((st) => (
                  <option key={st} value={st}>
                    {FREELANCE_STAGE_LABELS[st]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="fo-budget" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Budget (USD)
              </label>
              <input
                id="fo-budget"
                type="number"
                min={0}
                value={fBudget}
                onChange={(e) => setFBudget(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="fo-timeline" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Timeline
              </label>
              <input
                id="fo-timeline"
                value={fTimeline}
                onChange={(e) => setFTimeline(e.target.value)}
                placeholder="2 weeks"
                className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="fo-url" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Listing / client URL (optional)
              </label>
              <input
                id="fo-url"
                value={fUrl}
                onChange={(e) => setFUrl(e.target.value)}
                placeholder="https://..."
                className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
          <div>
            <label htmlFor="fo-scope" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Client brief &amp; scope summary
            </label>
            <textarea
              id="fo-scope"
              required
              rows={3}
              value={fScope}
              onChange={(e) => setFScope(e.target.value)}
              placeholder="Paste the client's job post or requirements so Dhiyami can analyze fit, draft your bid, and generate QA tests."
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={resetForm}
              className="h-8 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingForm}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cyan-700 px-4 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-60"
            >
              {savingForm && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {editingId ? 'Update project' : 'Save project'}
            </button>
          </div>
        </form>
      )}

      {/* Main 2-column workbench */}
      {leads.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-[#10161d]">
          <p className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            No freelance client projects yet
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Add your first Upwork, Fiverr, LinkedIn, or direct client brief to start bidding, building, and co-testing with Dhiyami.
          </p>
          <button
            type="button"
            onClick={() => setShowForm(true)}
            className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-cyan-700 px-4 text-xs font-medium text-white hover:bg-cyan-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Add client project
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left project list */}
          <div className="space-y-3 lg:col-span-4">
            <div className="flex flex-wrap gap-1 border-b border-slate-200 pb-2 dark:border-slate-800">
              {(
                [
                  { id: 'all', label: `All (${leads.length})` },
                  { id: 'bidding', label: `Bidding (${summary.biddingCount})` },
                  { id: 'active', label: `Active (${summary.buildingCount + summary.qaCount})` },
                  { id: 'delivered', label: `Delivered (${summary.deliveredCount})` },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    filter === item.id
                      ? 'bg-cyan-700 text-white'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="space-y-2.5">
              {filteredLeads.map((lead) => {
                const active = selectedLead?.id === lead.id;
                const leadProgress = computeDeliveryProgress(lead.checklist);
                return (
                  <div
                    key={lead.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedLeadId(lead.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedLeadId(lead.id);
                      }
                    }}
                    className={`cursor-pointer rounded-xl border p-3.5 transition-colors ${
                      active
                        ? 'border-cyan-600 bg-cyan-50/45 dark:border-cyan-500 dark:bg-cyan-950/25'
                        : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-[#10161d] dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {lead.projectTitle}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                          {lead.clientName} · {lead.platform}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            startEdit(lead);
                          }}
                          aria-label={`Edit project ${lead.projectTitle}`}
                          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-cyan-700 dark:hover:bg-slate-800"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDelete(lead);
                          }}
                          aria-label={`Delete project ${lead.projectTitle}`}
                          className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
                      <span className={`font-medium ${getStageTextTone(lead.stage)}`}>
                        {FREELANCE_STAGE_LABELS[lead.stage]}
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        ${lead.budgetUsd.toLocaleString()}
                        <span className="ml-1.5 font-sans font-normal text-slate-500">
                          {lead.timeline}
                        </span>
                      </span>
                    </div>

                    {leadProgress.total > 0 && (
                      <div className="mt-2.5 space-y-1">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                          <div
                            className={`h-full transition-all ${
                              leadProgress.failed > 0 ? 'bg-rose-500' : 'bg-cyan-600 dark:bg-cyan-400'
                            }`}
                            style={{ width: `${leadProgress.percent}%` }}
                          />
                        </div>
                        <p className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                          {leadProgress.passed}/{leadProgress.total} checks passed
                          {leadProgress.failed > 0 ? ` · ${leadProgress.failed} failing` : ''}
                        </p>
                      </div>
                    )}

                    {lead.portfolioProjectId && (
                      <p className="mt-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                        Published to Portfolio
                      </p>
                    )}
                  </div>
                );
              })}
              {filteredLeads.length === 0 && (
                <p className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500 dark:border-slate-800">
                  No projects in this filter yet.
                </p>
              )}
            </div>
          </div>

          {/* Right active workbench */}
          {selectedLead && (
            <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-8 dark:border-slate-800 dark:bg-[#10161d]">
              {/* Project header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                      {selectedLead.projectTitle}
                    </h3>
                    {selectedLead.contactOrUrl?.startsWith('http') && (
                      <a
                        href={selectedLead.contactOrUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-cyan-700 hover:underline dark:text-cyan-400"
                      >
                        Listing
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {selectedLead.clientName} · {selectedLead.platform} ·{' '}
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                      ${selectedLead.budgetUsd.toLocaleString()}
                    </span>{' '}
                    · {selectedLead.timeline}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <select
                    aria-label={`Stage for ${selectedLead.projectTitle}`}
                    value={selectedLead.stage}
                    onChange={(e) => void handleStageChange(selectedLead, e.target.value as FreelanceStage)}
                    className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    {STAGE_ORDER.map((st) => (
                      <option key={st} value={st}>
                        {FREELANCE_STAGE_LABELS[st]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleFollowUpReminder(selectedLead)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <BellPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    Follow-up
                  </button>
                </div>
              </div>

              {/* Workbench tabs */}
              <div
                role="tablist"
                aria-label="Freelance project lifecycle"
                className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800"
              >
                {(
                  [
                    { id: 'bid', label: 'Bid & Intake', icon: Send },
                    {
                      id: 'qa',
                      label: `Build & Co-Test${progress.total > 0 ? ` (${progress.passed}/${progress.total})` : ''}`,
                      icon: ClipboardCheck,
                    },
                    { id: 'handoff', label: 'Complete & Hand Off', icon: ShieldCheck },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = workbenchTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setWorkbenchTab(item.id)}
                      className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'border-cyan-700 text-cyan-800 dark:border-cyan-400 dark:text-cyan-300'
                          : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      {item.label}
                    </button>
                  );
                })}
              </div>

              {/* TAB 1: BID & INTAKE */}
              {workbenchTab === 'bid' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 md:col-span-7 dark:border-slate-800 dark:bg-slate-900/60">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        Client brief
                      </p>
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                        {selectedLead.scopeSummary}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 md:col-span-5 dark:border-slate-800 dark:bg-slate-900/60">
                      <label
                        htmlFor="fo-proof"
                        className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
                      >
                        Matched portfolio proof
                      </label>
                      {projects.length > 0 ? (
                        <>
                          <select
                            id="fo-proof"
                            value={activeProof?.id ?? ''}
                            onChange={(e) => setProofOverrideId(e.target.value)}
                            className="mt-1.5 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            {projects.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.title}
                              </option>
                            ))}
                          </select>
                          {activeProof && (
                            <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                              <strong className="text-slate-800 dark:text-slate-200">Impact:</strong>{' '}
                              {activeProof.impactMetrics}
                            </p>
                          )}
                        </>
                      ) : (
                        <p className="mt-1.5 text-xs text-slate-500">
                          Add a project in Portfolio to auto-match proof inside bids.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Copilot instruction bar */}
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      value={copilotNotes}
                      onChange={(e) => setCopilotNotes(e.target.value)}
                      placeholder="Optional note for Dhiyami (e.g., propose 2 milestones, emphasize security testing)"
                      className="h-9 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={loadingMode !== null}
                      onClick={() => void handleAnalyzeBid()}
                      className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-cyan-700 px-3.5 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-60"
                    >
                      {loadingMode === 'analyze_bid' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      Ask Dhiyami: Analyze &amp; Draft Bid
                    </button>
                  </div>

                  {activeBidAnalysis && (
                    <div className="space-y-3 rounded-lg border border-cyan-200 bg-cyan-50/40 p-4 dark:border-cyan-900/70 dark:bg-cyan-950/20">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-cyan-900 dark:text-cyan-200">
                            Dhiyami Bid Strategy
                          </p>
                          <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300">
                            {activeBidAnalysis.recommendation}
                          </p>
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <p className="text-xl font-semibold text-cyan-800 dark:text-cyan-300">
                            {activeBidAnalysis.fitScore}% fit
                          </p>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400">
                            Est. ${activeBidAnalysis.estimatedBudgetUsd.toLocaleString()} · {activeBidAnalysis.estimatedTimeline}
                          </p>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                        {activeBidAnalysis.risks.length > 0 && (
                          <div>
                            <p className="font-semibold text-amber-800 dark:text-amber-400">
                              Scope &amp; delivery risks
                            </p>
                            <ul className="mt-1 space-y-1 text-slate-700 dark:text-slate-300">
                              {activeBidAnalysis.risks.map((r) => (
                                <li key={r}>• {r}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {activeBidAnalysis.clarifyingQuestions.length > 0 && (
                          <div>
                            <p className="font-semibold text-slate-800 dark:text-slate-200">
                              Questions to ask the client
                            </p>
                            <ul className="mt-1 space-y-1 text-slate-700 dark:text-slate-300">
                              {activeBidAnalysis.clarifyingQuestions.map((q) => (
                                <li key={q}>• {q}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Editable bid draft */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label htmlFor="fo-bid" className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        Copy-ready bid / proposal draft
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleSaveBid()}
                          disabled={busyAction === 'save_bid'}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <Save className="h-3 w-3" />
                          Save
                        </button>
                        <button
                          type="button"
                          disabled={!bidDraft.trim()}
                          onClick={() => void copyText('bid', bidDraft, 'Bid draft')}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          {copiedKey === 'bid' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          {copiedKey === 'bid' ? 'Copied' : 'Copy bid'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleStageChange(selectedLead, 'proposal_sent')}
                          className="inline-flex h-7 items-center gap-1 rounded-md bg-slate-900 px-2.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-cyan-700 dark:hover:bg-cyan-600"
                        >
                          <Send className="h-3 w-3" />
                          Mark Bid Sent
                        </button>
                      </div>
                    </div>
                    <textarea
                      id="fo-bid"
                      rows={9}
                      value={bidDraft}
                      onChange={(e) => setBidDraft(e.target.value)}
                      placeholder="Click 'Ask Dhiyami: Analyze & Draft Bid' to generate a tailored proposal referencing your portfolio proof, or write your own draft here."
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm leading-relaxed text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    />
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Review and paste into your Upwork, Fiverr, LinkedIn, or email reply — Dhiyami never auto-submits bids on external accounts without you.
                    </p>
                  </div>
                </div>
              )}

              {/* TAB 2: BUILD & CO-TEST */}
              {workbenchTab === 'qa' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
                    <div className="min-w-[180px] flex-1">
                      <p className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {progress.passed}/{progress.total} checks passed ({progress.percent}%)
                        {progress.failed > 0 && (
                          <span className="ml-2 text-rose-600 dark:text-rose-400">
                            · {progress.failed} failing
                          </span>
                        )}
                      </p>
                      <div className="mt-1.5 h-2 w-full max-w-sm overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                        <div
                          className={`h-full transition-all ${
                            progress.failed > 0
                              ? 'bg-rose-500'
                              : progress.readyForHandoff
                                ? 'bg-emerald-600'
                                : 'bg-cyan-600 dark:bg-cyan-400'
                          }`}
                          style={{ width: `${progress.percent}%` }}
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {checklist.length === 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            void persistChecklist(
                              selectedLead,
                              buildDefaultDeliveryChecklist(selectedLead.projectTitle)
                            )
                          }
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          Load starter checklist
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={loadingMode !== null}
                        onClick={() => void handleGenerateQaPlan()}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cyan-700 px-3 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-60"
                      >
                        {loadingMode === 'qa_plan' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        Generate QA Plan
                      </button>
                      <button
                        type="button"
                        disabled={loadingMode !== null}
                        onClick={() => void handleDeliveryReview()}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-cyan-700/40 bg-cyan-50 px-3 text-xs font-medium text-cyan-800 hover:bg-cyan-100 disabled:opacity-60 dark:border-cyan-700 dark:bg-cyan-950/40 dark:text-cyan-300"
                      >
                        {loadingMode === 'delivery_review' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ShieldCheck className="h-3.5 w-3.5" />
                        )}
                        Review Readiness
                      </button>
                    </div>
                  </div>

                  {activeQaGuide && (
                    <div className="rounded-lg border border-cyan-200 bg-cyan-50/40 p-3.5 text-xs dark:border-cyan-900/70 dark:bg-cyan-950/20">
                      <p className="font-semibold text-cyan-900 dark:text-cyan-200">
                        Dhiyami QA Testing Guide
                      </p>
                      <p className="mt-1 text-slate-700 dark:text-slate-300">{activeQaGuide.summary}</p>
                      {activeQaGuide.testingGuide && (
                        <p className="mt-2 whitespace-pre-line text-slate-600 dark:text-slate-400">
                          {activeQaGuide.testingGuide}
                        </p>
                      )}
                    </div>
                  )}

                  {activeReview && (
                    <div
                      className={`space-y-2 rounded-lg border p-3.5 text-xs ${
                        activeReview.verdict === 'GO'
                          ? 'border-emerald-300 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/25'
                          : 'border-amber-300 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          Readiness verdict:{' '}
                          <span
                            className={
                              activeReview.verdict === 'GO'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }
                          >
                            {activeReview.verdict === 'GO' ? 'GO — Ready to deliver' : 'FIX FIRST'}
                          </span>
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            void copyText('client-update', activeReview.clientUpdateMessage, 'Client update')
                          }
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          {copiedKey === 'client-update' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          Copy client update
                        </button>
                      </div>
                      <p className="text-slate-700 dark:text-slate-300">{activeReview.summary}</p>
                      {activeReview.blockers.length > 0 && (
                        <ul className="space-y-1 text-rose-700 dark:text-rose-400">
                          {activeReview.blockers.map((b) => (
                            <li key={b}>• {b}</li>
                          ))}
                        </ul>
                      )}
                      {activeReview.clientUpdateMessage && (
                        <pre className="whitespace-pre-wrap rounded-md bg-white/80 p-2.5 font-sans text-xs text-slate-800 dark:bg-slate-900/80 dark:text-slate-200">
                          {activeReview.clientUpdateMessage}
                        </pre>
                      )}
                    </div>
                  )}

                  {/* Grouped checklist */}
                  {checklist.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-5 py-6 text-center dark:border-slate-700 dark:bg-slate-900/40">
                      <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                        No milestones or QA checks yet
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Click <strong>Load starter checklist</strong> for standard delivery checks or <strong>Generate QA Plan</strong> so Dhiyami builds tailored test cases from this brief.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {KIND_ORDER.map((kind) => {
                        const items = checklist.filter((i) => i.kind === kind);
                        if (items.length === 0) return null;
                        return (
                          <div key={kind} className="space-y-2">
                            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                              {KIND_LABELS[kind]}s ({items.filter((i) => i.status === 'pass').length}/{items.length})
                            </h4>
                            <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                              {items.map((item) => (
                                <div key={item.id} className="space-y-2 p-3">
                                  <div className="flex flex-wrap items-start justify-between gap-2">
                                    <p
                                      className={`flex-1 text-sm ${
                                        item.status === 'pass'
                                          ? 'text-slate-500 line-through dark:text-slate-400'
                                          : item.status === 'fail'
                                            ? 'font-medium text-rose-700 dark:text-rose-400'
                                            : 'text-slate-800 dark:text-slate-200'
                                      }`}
                                    >
                                      {item.title}
                                    </p>
                                    <div className="flex shrink-0 items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => void handleToggleItemStatus(item.id, 'pass')}
                                        aria-label={`Mark pass: ${item.title}`}
                                        className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors ${
                                          item.status === 'pass'
                                            ? 'border-emerald-600 bg-emerald-600 text-white'
                                            : 'border-slate-200 text-slate-600 hover:border-emerald-400 hover:text-emerald-700 dark:border-slate-700 dark:text-slate-400'
                                        }`}
                                      >
                                        <CheckCircle2 className="h-3 w-3" />
                                        Pass
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleToggleItemStatus(item.id, 'fail')}
                                        aria-label={`Mark fail: ${item.title}`}
                                        className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors ${
                                          item.status === 'fail'
                                            ? 'border-rose-600 bg-rose-600 text-white'
                                            : 'border-slate-200 text-slate-600 hover:border-rose-400 hover:text-rose-700 dark:border-slate-700 dark:text-slate-400'
                                        }`}
                                      >
                                        <XCircle className="h-3 w-3" />
                                        Fail
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleToggleItemStatus(item.id, 'todo')}
                                        aria-label={`Mark todo: ${item.title}`}
                                        className={`inline-flex h-7 items-center rounded-md border px-2 text-[11px] font-medium transition-colors ${
                                          item.status === 'todo'
                                            ? 'border-slate-700 bg-slate-800 text-white dark:border-slate-400 dark:bg-slate-200 dark:text-slate-900'
                                            : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400'
                                        }`}
                                      >
                                        Todo
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleRemoveChecklistItem(item.id)}
                                        aria-label={`Remove item: ${item.title}`}
                                        className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                  <input
                                    defaultValue={item.notes ?? ''}
                                    key={`${item.id}-${item.notes ?? ''}`}
                                    onBlur={(e) => void handleUpdateItemNote(item.id, e.target.value)}
                                    placeholder="Test result / bug note (saves on blur)"
                                    className="h-7 w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-700 placeholder:text-slate-400 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                                  />
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Add custom checklist item */}
                  <form onSubmit={handleAddChecklistItem} className="flex flex-col gap-2 sm:flex-row">
                    <select
                      aria-label="Checklist item type"
                      value={newItemKind}
                      onChange={(e) => setNewItemKind(e.target.value as FreelanceChecklistItem['kind'])}
                      className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <option value="milestone">Milestone</option>
                      <option value="qa_test">QA Test</option>
                      <option value="handoff">Handoff</option>
                    </select>
                    <input
                      value={newItemTitle}
                      onChange={(e) => setNewItemTitle(e.target.value)}
                      placeholder="Add a custom test case or milestone..."
                      className="h-8 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="submit"
                      className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add item
                    </button>
                  </form>

                  {/* Delivery & testing notes */}
                  <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="fo-notes" className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        Delivery &amp; testing notes
                      </label>
                      <button
                        type="button"
                        onClick={() => void handleSaveNotes()}
                        disabled={busyAction === 'save_notes'}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <Save className="h-3 w-3" />
                        Save notes
                      </button>
                    </div>
                    <textarea
                      id="fo-notes"
                      rows={3}
                      value={deliveryNotes}
                      onChange={(e) => setDeliveryNotes(e.target.value)}
                      placeholder="Record staging links, bugs fixed during co-testing, credentials handoff reminder, or client feedback..."
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs leading-relaxed text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    />
                  </div>
                </div>
              )}

              {/* TAB 3: COMPLETE & HAND OFF */}
              {workbenchTab === 'handoff' && (
                <div className="space-y-4">
                  <div
                    className={`flex items-start gap-2.5 rounded-lg border p-3.5 text-xs ${
                      progress.readyForHandoff
                        ? 'border-emerald-300 bg-emerald-50/60 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/25 dark:text-emerald-200'
                        : 'border-amber-300 bg-amber-50/60 text-amber-900 dark:border-amber-800 dark:bg-amber-950/25 dark:text-amber-200'
                    }`}
                  >
                    {progress.readyForHandoff ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    ) : (
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    )}
                    <div>
                      <p className="font-semibold">
                        {progress.total === 0
                          ? 'No QA checklist yet — add checks in Build & Co-Test before final handoff.'
                          : progress.readyForHandoff
                            ? 'All milestones & QA tests passed — ready for client handoff.'
                            : `${progress.todo} pending and ${progress.failed} failing items remaining in Build & Co-Test.`}
                      </p>
                      <p className="mt-0.5 opacity-90">
                        You can still export a progress sign-off report or create a draft invoice at any stage.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/60">
                      <div>
                        <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          1. Mark Project Delivered
                        </p>
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                          Updates pipeline stage to Delivered so revenue and completion metrics reflect the closed engagement.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={selectedLead.stage === 'delivered'}
                        onClick={() => void handleStageChange(selectedLead, 'delivered')}
                        className="inline-flex h-8 w-fit items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {selectedLead.stage === 'delivered' ? 'Already delivered' : 'Mark Delivered'}
                      </button>
                    </div>

                    <div className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/60">
                      <div>
                        <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          2. Publish to Portfolio
                        </p>
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                          Turns this finished client project, tech stack, and QA stats into a case study inside your Portfolio tab.
                        </p>
                      </div>
                      {selectedLead.portfolioProjectId ? (
                        <button
                          type="button"
                          onClick={() => onOpenPortfolioProject(selectedLead.portfolioProjectId!)}
                          className="inline-flex h-8 w-fit items-center gap-1.5 rounded-lg border border-emerald-600/50 bg-emerald-50 px-3 text-xs font-medium text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          Open in Portfolio
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyAction === 'publish_portfolio'}
                          onClick={() => void handlePublishToPortfolio()}
                          className="inline-flex h-8 w-fit items-center gap-1.5 rounded-lg bg-cyan-700 px-3 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-60"
                        >
                          <FolderPlus className="h-3.5 w-3.5" />
                          Publish Case Study
                        </button>
                      )}
                    </div>

                    <div className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/60">
                      <div>
                        <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          3. Create Invoice Draft
                        </p>
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                          Creates a linked draft invoice in Startup Hub for ${selectedLead.budgetUsd.toLocaleString()} USD due in 14 days.
                        </p>
                      </div>
                      {existingInvoice ? (
                        <p className="font-mono text-xs font-medium text-emerald-700 dark:text-emerald-400">
                          Invoice {existingInvoice.number} ({existingInvoice.status}) created
                        </p>
                      ) : (
                        <button
                          type="button"
                          disabled={busyAction === 'create_invoice'}
                          onClick={() => void handleCreateInvoice()}
                          className="inline-flex h-8 w-fit items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                          <ReceiptText className="h-3.5 w-3.5" />
                          Create Invoice Draft
                        </button>
                      )}
                    </div>

                    <div className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/60">
                      <div>
                        <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          4. Export Sign-Off Report
                        </p>
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                          Share a crisp Markdown Delivery &amp; QA Sign-Off report with the client alongside your final build.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void copyText('report', reportMd, 'QA Sign-Off Report')}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          {copiedKey === 'report' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                          Copy
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadMarkdown(
                              `qa-report-${selectedLead.projectTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`,
                              reportMd
                            )
                          }
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 dark:bg-cyan-700 dark:hover:bg-cyan-600"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download .md
                        </button>
                      </div>
                    </div>
                  </div>

                  <div>
                    <p className="mb-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Delivery &amp; QA Sign-Off Report preview
                    </p>
                    <pre className="max-h-[280px] overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3.5 font-mono text-xs leading-relaxed text-slate-800 dark:bg-slate-900 dark:text-slate-200">
                      {reportMd}
                    </pre>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
