import {
  BookOpen,
  Check,
  Clock,
  ExternalLink,
  FileText,
  Globe,
  Link2,
  Loader2,
  MessageSquareHeart,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { computeEvolutionStats, computeLineDiff, SOURCE_TYPE_META } from '../../shared/learning';
import type {
  AgentDefinition,
  AppStatePayload,
  AutoLearnCycleRecord,
  AutoLearnStatus,
  EvolutionTargetType,
  KnowledgeEntry,
  LearnedPlaybook,
  LearningSettings,
  PlaybookReport,
  SpecialistMode,
  UserFeedbackRecord,
} from '../../shared/types';
import { api } from '../api';
import { PlaybooksReportsPanel } from './PlaybooksReportsPanel';
import { formatShortTimestamp } from './StatusText';

interface SelfLearningViewProps {
  knowledge: KnowledgeEntry[];
  playbooks: LearnedPlaybook[];
  playbookReports: PlaybookReport[];
  feedback: UserFeedbackRecord[];
  evolutions: AppStatePayload['evolutions'];
  learningSettings: LearningSettings;
  autoLearnHistory: AutoLearnCycleRecord[];
  autoLearnStatus?: AutoLearnStatus;
  agents: AgentDefinition[];
  geminiConfigured: boolean;
  onStateUpdate: (next: AppStatePayload) => void;
  onToast: (text: string, tone?: 'ok' | 'error') => void;
}

type LearningTab = 'knowledge' | 'playbooks' | 'ingest' | 'auto' | 'evolution' | 'feedback';
type SourceFilter = 'all' | 'internet' | 'books' | 'feedback' | 'ai';

const DOMAIN_OPTIONS: Array<{ value: SpecialistMode | 'general'; label: string }> = [
  { value: 'general', label: 'All domains' },
  { value: 'operations', label: 'Operations' },
  { value: 'coder', label: 'Engineering' },
  { value: 'ai_ml', label: 'AI / ML' },
  { value: 'cybersecurity', label: 'Security' },
];

function formatDomainLabel(domain: SpecialistMode | 'general'): string {
  if (domain === 'coder') return 'Engineering';
  if (domain === 'ai_ml') return 'AI / ML';
  if (domain === 'cybersecurity') return 'Security';
  if (domain === 'operations') return 'Operations';
  return 'General';
}

function formatDurationLabel(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  if (safe < 60) return `${safe}s`;
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  if (mins < 60) return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

export function SelfLearningView({
  knowledge,
  playbooks,
  playbookReports,
  feedback,
  evolutions,
  learningSettings,
  autoLearnHistory,
  autoLearnStatus,
  agents,
  geminiConfigured,
  onStateUpdate,
  onToast,
}: SelfLearningViewProps) {
  const [tab, setTab] = useState<LearningTab>('knowledge');
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [domainFilter, setDomainFilter] = useState<SpecialistMode | 'general' | 'all'>('all');
  const [focusPlaybookId, setFocusPlaybookId] = useState<string | null>(null);
  const [extractingKnowledgeId, setExtractingKnowledgeId] = useState<string | null>(null);

  // Internet research form
  const [webQuery, setWebQuery] = useState('');
  const [webDomain, setWebDomain] = useState<SpecialistMode | 'general'>('ai_ml');
  const [webExtractPlaybook, setWebExtractPlaybook] = useState(true);
  const [webBusy, setWebBusy] = useState(false);

  // Deep Research & Implementation Mastery form
  const [deepTopic, setDeepTopic] = useState('');
  const [deepDomain, setDeepDomain] = useState<SpecialistMode | 'general'>('cybersecurity');
  const [deepUrls, setDeepUrls] = useState('');
  const [deepOtherAiNotes, setDeepOtherAiNotes] = useState('');
  const [deepUseSearch, setDeepUseSearch] = useState(true);
  const [deepCrossCheck, setDeepCrossCheck] = useState(true);
  const [deepExtractPlaybook, setDeepExtractPlaybook] = useState(true);
  const [deepDraftEvolution, setDeepDraftEvolution] = useState(false);
  const [deepBusy, setDeepBusy] = useState(false);
  const [lastMastery, setLastMastery] = useState<Awaited<ReturnType<typeof api.deepResearch>> | null>(null);

  // Book / PDF / paper / doc form
  const [docTitle, setDocTitle] = useState('');
  const [docAuthor, setDocAuthor] = useState('');
  const [docType, setDocType] = useState<'book' | 'paper' | 'article' | 'pdf'>('book');
  const [docDomain, setDocDomain] = useState<SpecialistMode | 'general'>('cybersecurity');
  const [docContent, setDocContent] = useState('');
  const [docExtractPlaybook, setDocExtractPlaybook] = useState(true);
  const [docBusy, setDocBusy] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [selectedPdfInfo, setSelectedPdfInfo] = useState<{ name: string; sizeKb: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // URL reader form (supports HTML articles & direct PDF book URLs)
  const [urlInput, setUrlInput] = useState('');
  const [urlDomain, setUrlDomain] = useState<SpecialistMode | 'general'>('cybersecurity');
  const [urlExtractPlaybook, setUrlExtractPlaybook] = useState(true);
  const [urlBusy, setUrlBusy] = useState(false);

  // AI synthesis form
  const [synthTopic, setSynthTopic] = useState('');
  const [synthDomain, setSynthDomain] = useState<SpecialistMode | 'general'>('ai_ml');
  const [synthBusy, setSynthBusy] = useState(false);

  // Self-evolution form
  const [evoTargetType, setEvoTargetType] = useState<EvolutionTargetType>('core_directive');
  const [evoAgentId, setEvoAgentId] = useState<string>(agents[0]?.id ?? '');
  const [evoGoal, setEvoGoal] = useState('');
  const [evoBusy, setEvoBusy] = useState(false);
  const [decidingEvoId, setDecidingEvoId] = useState<string | null>(null);

  // Teach direct rule form
  const [teachNote, setTeachNote] = useState('');
  const [teachDomain, setTeachDomain] = useState<SpecialistMode>('operations');
  const [teachBusy, setTeachBusy] = useState(false);

  // Auto-learn state
  const [liveStatus, setLiveStatus] = useState<AutoLearnStatus | undefined>(autoLearnStatus);
  const [liveHistory, setLiveHistory] = useState<AutoLearnCycleRecord[]>(autoLearnHistory);
  const [studyNowBusy, setStudyNowBusy] = useState(false);
  const [queueTopicInput, setQueueTopicInput] = useState('');
  const [queueSaving, setQueueSaving] = useState(false);

  const [lastLearned, setLastLearned] = useState<KnowledgeEntry | null>(null);
  const [lastLearnedPlaybook, setLastLearnedPlaybook] = useState<LearnedPlaybook | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setLiveStatus(autoLearnStatus);
  }, [autoLearnStatus]);

  useEffect(() => {
    setLiveHistory(autoLearnHistory);
  }, [autoLearnHistory]);

  useEffect(() => {
    if (tab !== 'auto') return;
    let active = true;
    const refreshStatus = async () => {
      try {
        const res = await api.getAutoLearnStatus();
        if (!active) return;
        setLiveStatus(res.autoLearnStatus);
        setLiveHistory(res.autoLearnHistory);
      } catch {
        // Ignore transient poll errors
      }
    };
    void refreshStatus();
    const timer = window.setInterval(() => {
      void refreshStatus();
    }, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [tab]);

  const stats = useMemo(
    () => computeEvolutionStats(knowledge, feedback, evolutions),
    [knowledge, feedback, evolutions]
  );

  const filteredKnowledge = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return knowledge.filter((entry) => {
      if (sourceFilter !== 'all') {
        const grp = SOURCE_TYPE_META[entry.sourceType]?.group ?? 'ai';
        if (grp !== sourceFilter) return false;
      }
      if (domainFilter !== 'all' && entry.domain !== domainFilter) return false;
      if (!q) return true;
      const haystack = [
        entry.title,
        entry.author ?? '',
        entry.summary,
        ...entry.keyTakeaways,
        ...entry.tags,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [knowledge, searchQuery, sourceFilter, domainFilter]);

  const handleToggleSetting = async (
    key: 'autoInjectKnowledge' | 'autoLearnFromFeedback' | 'autoLearnWhenIdle' | 'autoProposeUpgrades'
  ) => {
    try {
      const { state } = await api.updateLearningSettings({
        [key]: !learningSettings[key],
      });
      onStateUpdate(state);
      if (state.autoLearnStatus) setLiveStatus(state.autoLearnStatus);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update setting.', 'error');
    }
  };

  const handleUpdateAutoSetting = async (patch: Partial<LearningSettings>) => {
    try {
      const { state } = await api.updateLearningSettings(patch);
      onStateUpdate(state);
      if (state.autoLearnStatus) setLiveStatus(state.autoLearnStatus);
      onToast('Auto-learn schedule updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update auto-learn schedule.', 'error');
    }
  };

  const handleRunAutoLearnNow = async () => {
    if (studyNowBusy || liveStatus?.isRunning) return;
    setStudyNowBusy(true);
    setActionError(null);
    try {
      const { record, state } = await api.runAutoLearnNow();
      onStateUpdate(state);
      if (state.autoLearnStatus) setLiveStatus(state.autoLearnStatus);
      setLiveHistory(state.autoLearnHistory ?? []);
      if (record.status === 'completed') {
        onToast(`Self-study completed: ${record.knowledgeTitle ?? record.topic}`);
      } else {
        setActionError(record.error ?? 'Autonomous study cycle failed.');
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not run autonomous study cycle.');
    } finally {
      setStudyNowBusy(false);
    }
  };

  const handleAddQueueTopic = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = queueTopicInput.trim();
    if (!trimmed || queueSaving) return;
    const current = learningSettings.autoLearnTopics ?? [];
    if (current.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
      onToast('Topic is already in the study queue.', 'error');
      return;
    }
    if (current.length >= 20) {
      onToast('Study queue is limited to 20 topics.', 'error');
      return;
    }
    setQueueSaving(true);
    try {
      const { state } = await api.updateLearningSettings({
        autoLearnTopics: [...current, trimmed],
      });
      onStateUpdate(state);
      if (state.autoLearnStatus) setLiveStatus(state.autoLearnStatus);
      setQueueTopicInput('');
      onToast('Added topic to free-time study queue.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not add topic.', 'error');
    } finally {
      setQueueSaving(false);
    }
  };

  const handleRemoveQueueTopic = async (topicToRemove: string) => {
    setQueueSaving(true);
    try {
      const current = learningSettings.autoLearnTopics ?? [];
      const { state } = await api.updateLearningSettings({
        autoLearnTopics: current.filter((t) => t !== topicToRemove),
      });
      onStateUpdate(state);
      if (state.autoLearnStatus) setLiveStatus(state.autoLearnStatus);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not remove topic.', 'error');
    } finally {
      setQueueSaving(false);
    }
  };

  const handleLearnWeb = async (e: FormEvent) => {
    e.preventDefault();
    if (!webQuery.trim() || webBusy) return;
    setWebBusy(true);
    setActionError(null);
    try {
      const { entry, playbook, state } = await api.learnFromWeb({
        query: webQuery.trim(),
        domain: webDomain,
        extractPlaybook: webExtractPlaybook,
        indexToKb: true,
      });
      onStateUpdate(state);
      setLastLearned(entry);
      setLastLearnedPlaybook(playbook ?? null);
      setWebQuery('');
      onToast(
        playbook
          ? `Learned from internet: ${entry.title} (+ playbook "${playbook.title}")`
          : `Learned from internet: ${entry.title}`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Internet learning failed.');
    } finally {
      setWebBusy(false);
    }
  };

  const handleDeepResearch = async (e: FormEvent) => {
    e.preventDefault();
    if (!deepTopic.trim() || deepBusy) return;
    setDeepBusy(true);
    setActionError(null);
    try {
      const referenceUrls = deepUrls
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 5);
      const outcome = await api.deepResearch({
        topic: deepTopic.trim(),
        domain: deepDomain,
        referenceUrls: referenceUrls.length > 0 ? referenceUrls : undefined,
        otherAiNotes: deepOtherAiNotes.trim() || undefined,
        useGoogleSearch: deepUseSearch,
        crossCheckExisting: deepCrossCheck,
        extractPlaybook: deepExtractPlaybook,
        draftEvolution: deepDraftEvolution,
        indexToKb: true,
      });
      onStateUpdate(outcome.state);
      setLastLearned(outcome.entry);
      setLastLearnedPlaybook(outcome.playbook ?? null);
      setLastMastery(outcome);
      setDeepTopic('');
      setDeepUrls('');
      setDeepOtherAiNotes('');
      onToast(
        `Deep mastery saved (${outcome.mastery.masteryScore}/100): ${outcome.entry.title}${
          outcome.playbook ? ' + Playbook ready' : ''
        }`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Deep research learning failed.');
    } finally {
      setDeepBusy(false);
    }
  };

  const readFileAsBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const raw = typeof reader.result === 'string' ? reader.result : '';
        const commaIdx = raw.indexOf(',');
        resolve(commaIdx >= 0 ? raw.slice(commaIdx + 1) : raw);
      };
      reader.onerror = () => reject(new Error('Could not read file.'));
      reader.readAsDataURL(file);
    });

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setActionError(null);
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    const maxBytes = isPdf ? 8 * 1024 * 1024 : 512 * 1024;
    if (file.size > maxBytes) {
      setActionError(isPdf ? 'PDF files must be 8 MB or smaller.' : 'Text files must be 512 KB or smaller.');
      e.target.value = '';
      return;
    }

    try {
      if (isPdf) {
        setSelectedPdfInfo({ name: file.name, sizeKb: Math.max(1, Math.round(file.size / 1024)) });
        setUploadBusy(true);
        const dataBase64 = await readFileAsBase64(file);
        const { entry, playbook, state } = await api.learnFromUpload({
          filename: file.name,
          mimeType: file.type || 'application/pdf',
          dataBase64,
          title: docTitle.trim() || file.name.replace(/\.pdf$/i, ''),
          author: docAuthor.trim() || undefined,
          sourceType: 'pdf',
          domain: docDomain,
          extractPlaybook: docExtractPlaybook,
          indexToKb: true,
        });
        onStateUpdate(state);
        setLastLearned(entry);
        setLastLearnedPlaybook(playbook ?? null);
        if (playbook) setFocusPlaybookId(playbook.id);
        setDocTitle('');
        setDocAuthor('');
        onToast(
          playbook
            ? `Learned PDF & created playbook: ${playbook.title}`
            : `Learned PDF: ${entry.title}`
        );
      } else {
        setSelectedPdfInfo(null);
        const text = await file.text();
        setDocContent(text.slice(0, 32000));
        if (!docTitle.trim()) {
          setDocTitle(file.name.replace(/\.(txt|md|json|csv|log|html|htm|yaml|yml|xml)$/i, ''));
        }
        onToast(`Loaded ${file.name} into editor`);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not process the selected file.');
    } finally {
      setUploadBusy(false);
      e.target.value = '';
    }
  };

  const handleExtractPlaybook = async (entry: KnowledgeEntry) => {
    if (extractingKnowledgeId) return;
    setExtractingKnowledgeId(entry.id);
    setActionError(null);
    try {
      const { playbook, state } = await api.extractPlaybookFromKnowledge(entry.id);
      onStateUpdate(state);
      setFocusPlaybookId(playbook.id);
      setTab('playbooks');
      onToast(`Extracted playbook: ${playbook.title}`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not extract playbook.');
    } finally {
      setExtractingKnowledgeId(null);
    }
  };

  const handleLearnDocument = async (e: FormEvent) => {
    e.preventDefault();
    if (!docTitle.trim() || docContent.trim().length < 20 || docBusy) return;
    setDocBusy(true);
    setActionError(null);
    try {
      const { entry, playbook, state } = await api.learnFromDocument({
        title: docTitle.trim(),
        author: docAuthor.trim() || undefined,
        sourceType: docType,
        domain: docDomain,
        content: docContent.trim(),
        extractPlaybook: docExtractPlaybook,
        indexToKb: true,
      });
      onStateUpdate(state);
      setLastLearned(entry);
      setLastLearnedPlaybook(playbook ?? null);
      if (playbook) setFocusPlaybookId(playbook.id);
      setDocTitle('');
      setDocAuthor('');
      setDocContent('');
      onToast(
        playbook
          ? `Learned ${docType} & extracted playbook: ${playbook.title}`
          : `Distilled ${docType}: ${entry.title}`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Document learning failed.');
    } finally {
      setDocBusy(false);
    }
  };

  const handleLearnUrl = async (e: FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim() || urlBusy) return;
    setUrlBusy(true);
    setActionError(null);
    try {
      const { entry, playbook, state } = await api.learnFromUrl({
        url: urlInput.trim(),
        domain: urlDomain,
        extractPlaybook: urlExtractPlaybook,
        indexToKb: true,
      });
      onStateUpdate(state);
      setLastLearned(entry);
      setLastLearnedPlaybook(playbook ?? null);
      if (playbook) setFocusPlaybookId(playbook.id);
      setUrlInput('');
      onToast(
        playbook
          ? `Learned URL & extracted playbook: ${playbook.title}`
          : `Learned from URL: ${entry.title}`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'URL learning failed.');
    } finally {
      setUrlBusy(false);
    }
  };

  const handleLearnSynth = async (e: FormEvent) => {
    e.preventDefault();
    if (!synthTopic.trim() || synthBusy) return;
    setSynthBusy(true);
    setActionError(null);
    try {
      const { entry, state } = await api.learnFromAiSynthesis({
        topic: synthTopic.trim(),
        domain: synthDomain,
      });
      onStateUpdate(state);
      setLastLearned(entry);
      setSynthTopic('');
      onToast(`AI self-study complete: ${entry.title}`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'AI synthesis failed.');
    } finally {
      setSynthBusy(false);
    }
  };

  const handleToggleKnowledge = async (entry: KnowledgeEntry) => {
    try {
      const { state } = await api.updateKnowledge(entry.id, { enabled: !entry.enabled });
      onStateUpdate(state);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update knowledge item.', 'error');
    }
  };

  const handleDeleteKnowledge = async (id: string) => {
    try {
      const { state } = await api.deleteKnowledge(id);
      onStateUpdate(state);
      onToast('Knowledge entry removed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not delete entry.', 'error');
    }
  };

  const handleProposeEvolution = async (e: FormEvent) => {
    e.preventDefault();
    if (evoBusy) return;
    setEvoBusy(true);
    setActionError(null);
    try {
      const { proposal, state } = await api.proposeEvolution({
        targetType: evoTargetType,
        targetAgentId: evoTargetType === 'agent_prompt' ? evoAgentId : undefined,
        focusGoal: evoGoal.trim() || undefined,
      });
      onStateUpdate(state);
      setEvoGoal('');
      onToast(`New upgrade proposal ready: ${proposal.versionTag}`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not generate upgrade proposal.');
    } finally {
      setEvoBusy(false);
    }
  };

  const handleDecideEvolution = async (id: string, action: 'apply' | 'reject' | 'revert') => {
    setDecidingEvoId(id);
    try {
      const { proposal, state } = await api.decideEvolution(id, action);
      onStateUpdate(state);
      onToast(
        action === 'apply'
          ? `Applied upgrade ${proposal.versionTag} to ${proposal.targetName}`
          : action === 'revert'
            ? `Reverted ${proposal.versionTag}`
            : 'Upgrade proposal rejected.'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update evolution.', 'error');
    } finally {
      setDecidingEvoId(null);
    }
  };

  const handleTeachRule = async (e: FormEvent) => {
    e.preventDefault();
    if (teachNote.trim().length < 6 || teachBusy) return;
    setTeachBusy(true);
    setActionError(null);
    try {
      const { state } = await api.submitFeedback({
        rating: 'correction',
        userPrompt: 'Direct operator guidance',
        assistantReply: 'Added directly via Self-Learning hub',
        correctionNote: teachNote.trim(),
        specialistMode: teachDomain,
      });
      onStateUpdate(state);
      setTeachNote('');
      onToast('Rule learned and added to Dhiyami knowledge.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not save teaching rule.');
    } finally {
      setTeachBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header summary */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Self-learning & evolution
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Continuously upgrade Dhiyami using internet research, books, papers, web articles, AI synthesis, and your feedback.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 dark:border-slate-800 dark:bg-[#10161d] dark:text-slate-300">
            <input
              type="checkbox"
              checked={learningSettings.autoLearnWhenIdle}
              onChange={() => void handleToggleSetting('autoLearnWhenIdle')}
              className="h-3.5 w-3.5 accent-cyan-700"
            />
            Free-time auto-learn
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 dark:border-slate-800 dark:bg-[#10161d] dark:text-slate-300">
            <input
              type="checkbox"
              checked={learningSettings.autoInjectKnowledge}
              onChange={() => void handleToggleSetting('autoInjectKnowledge')}
              className="h-3.5 w-3.5 accent-cyan-700"
            />
            Auto-apply knowledge
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 dark:border-slate-800 dark:bg-[#10161d] dark:text-slate-300">
            <input
              type="checkbox"
              checked={learningSettings.autoLearnFromFeedback}
              onChange={() => void handleToggleSetting('autoLearnFromFeedback')}
              className="h-3.5 w-3.5 accent-cyan-700"
            />
            Learn from chat feedback
          </label>
        </div>
      </div>

      {/* KPI strip */}
      <section aria-label="Learning metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Evolution version</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-cyan-800 dark:text-cyan-300 tabular-nums">
            {stats.versionTag}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {stats.appliedEvolutions} applied · {stats.pendingProposals} pending review
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Knowledge entries</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {stats.activeKnowledge}/{stats.totalKnowledge}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {stats.byGroup.internet} web · {stats.byGroup.books} books/papers · {stats.byGroup.ai} AI
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Feedback alignment</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {stats.satisfactionPct}%
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {stats.positiveFeedback} helpful · {stats.corrections} taught rules
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Knowledge applied</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {knowledge.reduce((acc, k) => acc + k.usageCount, 0)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Times injected into assistant & agents
          </p>
        </div>
      </section>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-[#10161d]">
        {(
          [
            { id: 'knowledge', label: `Knowledge Base (${knowledge.length})` },
            { id: 'playbooks', label: `Tool Playbooks (${playbooks.length})` },
            { id: 'ingest', label: 'Learn & Ingest' },
            {
              id: 'auto',
              label: `Auto-Learn (${liveStatus?.cyclesToday ?? 0}/${liveStatus?.maxDailyCycles ?? learningSettings.maxDailyCycles})`,
            },
            { id: 'evolution', label: `Self-Evolution (${stats.pendingProposals})` },
            { id: 'feedback', label: `User Feedback (${feedback.length})` },
          ] as Array<{ id: LearningTab; label: string }>
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setTab(item.id);
              setActionError(null);
            }}
            className={`rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === item.id
                ? 'bg-cyan-50 text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {actionError && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          {actionError}
        </div>
      )}

      {/* TAB 1: Knowledge Base */}
      {tab === 'knowledge' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search learned knowledge, books, tags…"
                className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-100"
              />
            </div>

            <select
              aria-label="Filter by source"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as SourceFilter)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-300"
            >
              <option value="all">All sources</option>
              <option value="internet">Internet & URLs</option>
              <option value="books">Books & Papers</option>
              <option value="feedback">User Feedback</option>
              <option value="ai">AI Synthesis</option>
            </select>

            <select
              aria-label="Filter by domain"
              value={domainFilter}
              onChange={(e) => setDomainFilter(e.target.value as SpecialistMode | 'general' | 'all')}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-300"
            >
              <option value="all">Every domain</option>
              {DOMAIN_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {filteredKnowledge.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-400">
              No matching knowledge entries yet. Switch to <strong>Learn & Ingest</strong> to study a topic from the internet, a book, or an article.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {filteredKnowledge.map((entry) => {
                const meta = SOURCE_TYPE_META[entry.sourceType];
                return (
                  <article
                    key={entry.id}
                    className={`flex flex-col rounded-xl border bg-white p-5 transition-opacity dark:bg-[#10161d] ${
                      entry.enabled
                        ? 'border-slate-200 dark:border-slate-800'
                        : 'border-slate-200/70 opacity-65 dark:border-slate-800/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-medium text-cyan-700 dark:text-cyan-400">
                            {meta?.label ?? entry.sourceType}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatDomainLabel(entry.domain)}</span>
                          {entry.author && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{entry.author}</span>
                            </>
                          )}
                        </div>
                        <h3 className="mt-1 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {entry.title}
                        </h3>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleToggleKnowledge(entry)}
                          className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          {entry.enabled ? 'Active' : 'Paused'}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${entry.title}`}
                          onClick={() => void handleDeleteKnowledge(entry.id)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="mt-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {entry.summary}
                    </p>

                    {entry.keyTakeaways.length > 0 && (
                      <ul className="mt-3 space-y-1 text-xs text-slate-700 dark:text-slate-300">
                        {entry.keyTakeaways.map((point, idx) => (
                          <li key={idx} className="flex gap-2">
                            <span className="text-cyan-700 dark:text-cyan-400">•</span>
                            <span>{point}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-[11px] text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
                      <span className="font-mono tabular-nums">
                        {Math.round(entry.confidence * 100)}% confidence · used {entry.usageCount}×
                      </span>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          disabled={extractingKnowledgeId === entry.id}
                          onClick={() => void handleExtractPlaybook(entry)}
                          className="inline-flex items-center gap-1 font-medium text-cyan-700 hover:underline disabled:opacity-50 dark:text-cyan-400"
                        >
                          {extractingKnowledgeId === entry.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Wrench className="h-3 w-3" />
                          )}
                          Extract Playbook
                        </button>
                        {entry.citations && entry.citations[0] && (
                          <a
                            href={entry.citations[0].url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-cyan-700 hover:underline dark:text-cyan-400"
                          >
                            Source
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                        <span className="tabular-nums">{formatShortTimestamp(entry.updatedAt)}</span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 1B: Learned Tool Playbooks & Detailed Reports */}
      {tab === 'playbooks' && (
        <PlaybooksReportsPanel
          playbooks={playbooks}
          reports={playbookReports}
          geminiConfigured={geminiConfigured}
          initialPlaybookId={focusPlaybookId}
          onStateUpdate={onStateUpdate}
          onToast={onToast}
        />
      )}

      {/* TAB 2: Learn & Ingest */}
      {tab === 'ingest' && (
        <div className="space-y-5">
          {!geminiConfigured && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              AI-powered distillation requires an active API key in <strong>Settings &gt; Secrets</strong>.
            </div>
          )}

          {lastLearned && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs dark:border-emerald-900/60 dark:bg-emerald-950/30">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                    Newly learned: {lastLearned.title}
                  </p>
                  <p className="mt-1 text-emerald-800 dark:text-emerald-300">{lastLearned.summary}</p>
                  {lastLearnedPlaybook && (
                    <p className="mt-1.5 font-medium text-cyan-800 dark:text-cyan-300">
                      Tool playbook extracted: {lastLearnedPlaybook.title} ({lastLearnedPlaybook.mappedDhiyamiTools.length} built-in tools mapped)
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  {lastLearnedPlaybook && (
                    <button
                      type="button"
                      onClick={() => {
                        setFocusPlaybookId(lastLearnedPlaybook.id);
                        setTab('playbooks');
                      }}
                      className="rounded-lg bg-cyan-700 px-3 py-1.5 font-medium text-white whitespace-nowrap hover:bg-cyan-800"
                    >
                      Open Playbook & Run
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setTab('knowledge')}
                    className="font-medium text-emerald-800 underline whitespace-nowrap dark:text-emerald-300"
                  >
                    View in library
                  </button>
                </div>
              </div>
            </div>
          )}

          {lastMastery && (
            <div className="rounded-xl border border-cyan-200 bg-cyan-50/60 p-5 text-xs dark:border-cyan-900/60 dark:bg-cyan-950/25">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-cyan-700 px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
                      Mastery {lastMastery.mastery.masteryScore}/100
                    </span>
                    <span className="text-[11px] text-slate-600 dark:text-slate-300">
                      {Math.round(lastMastery.mastery.confidence * 100)}% confidence · {lastMastery.citations.length} web citations · {lastMastery.existingKnowledgeUsed.length} books/docs checked
                    </span>
                  </div>
                  <h4 className="mt-2 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {lastMastery.mastery.title}
                  </h4>
                  <p className="mt-1 leading-relaxed text-slate-700 dark:text-slate-300">
                    {lastMastery.mastery.summary}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {lastMastery.playbook && (
                    <button
                      type="button"
                      onClick={() => {
                        setFocusPlaybookId(lastMastery.playbook!.id);
                        setTab('playbooks');
                      }}
                      className="rounded-lg bg-cyan-700 px-3 py-1.5 font-medium text-white whitespace-nowrap hover:bg-cyan-800"
                    >
                      Open Playbook &amp; Run
                    </button>
                  )}
                  {lastMastery.evolutionProposal && (
                    <button
                      type="button"
                      onClick={() => setTab('evolution')}
                      className="rounded-lg border border-cyan-300 bg-white px-3 py-1.5 font-medium text-cyan-800 whitespace-nowrap hover:bg-cyan-50 dark:border-cyan-800 dark:bg-slate-900 dark:text-cyan-300"
                    >
                      Review Upgrade
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Dismiss mastery summary"
                    onClick={() => setLastMastery(null)}
                    className="rounded-lg p-1 text-slate-500 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                {lastMastery.mastery.implementationSteps.length > 0 && (
                  <div className="rounded-lg border border-slate-200/80 bg-white/80 p-3 dark:border-slate-800 dark:bg-slate-900/60">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      Implementation Blueprint
                    </p>
                    <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-slate-700 dark:text-slate-300">
                      {lastMastery.mastery.implementationSteps.map((step, idx) => (
                        <li key={idx}>{step}</li>
                      ))}
                    </ol>
                  </div>
                )}

                {lastMastery.mastery.verificationChecks.length > 0 && (
                  <div className="rounded-lg border border-slate-200/80 bg-white/80 p-3 dark:border-slate-800 dark:bg-slate-900/60">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      Verification Checklist
                    </p>
                    <ul className="mt-1.5 space-y-1 text-slate-700 dark:text-slate-300">
                      {lastMastery.mastery.verificationChecks.map((chk, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <Check className="mt-0.5 h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          <span>{chk}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {(lastMastery.mastery.crossSourceNotes.agreements.length > 0 ||
                lastMastery.mastery.crossSourceNotes.contradictionsOrGaps.length > 0) && (
                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                  {lastMastery.mastery.crossSourceNotes.agreements.length > 0 && (
                    <div className="rounded-lg border border-emerald-200/70 bg-emerald-50/50 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                      <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                        Verified Agreements
                      </p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-emerald-800 dark:text-emerald-300">
                        {lastMastery.mastery.crossSourceNotes.agreements.map((a, idx) => (
                          <li key={idx}>{a}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {lastMastery.mastery.crossSourceNotes.contradictionsOrGaps.length > 0 && (
                    <div className="rounded-lg border border-amber-200/70 bg-amber-50/60 p-3 dark:border-amber-900/50 dark:bg-amber-950/20">
                      <p className="font-semibold text-amber-900 dark:text-amber-200">
                        Caveats &amp; Divergences
                      </p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-amber-800 dark:text-amber-300">
                        {lastMastery.mastery.crossSourceNotes.contradictionsOrGaps.map((g, idx) => (
                          <li key={idx}>{g}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {lastMastery.citations.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {lastMastery.citations.slice(0, 6).map((c) => (
                    <a
                      key={c.url}
                      href={c.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-cyan-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-cyan-300"
                    >
                      <ExternalLink className="h-3 w-3" />
                      <span className="max-w-[200px] truncate">{c.title || c.url}</span>
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Deep Research & Implementation Mastery */}
          <form
            onSubmit={(e) => void handleDeepResearch(e)}
            className="rounded-xl border border-cyan-200/90 bg-white p-5 shadow-sm dark:border-cyan-900/60 dark:bg-[#10161d]"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4.5 w-4.5 text-cyan-700 dark:text-cyan-400" />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Deep Research &amp; Implementation Mastery
                </h3>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Google Search + Browser URLs + Books + Other AI Notes
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Combines live Google Search, browser reading of up to 5 reference URLs, your uploaded books/docs, and pasted notes from other AIs (ChatGPT, Claude, Perplexity, DeepSeek) to verify truth, extract an executable Playbook, and index a step-by-step Implementation Blueprint.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
              <div className="space-y-3 lg:col-span-2">
                <input
                  type="text"
                  required
                  value={deepTopic}
                  onChange={(e) => setDeepTopic(e.target.value)}
                  placeholder="e.g. Zero-Trust mTLS rotation for Kubernetes microservices with automated verification"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Reference URLs to read deeply (optional, 1 per line, max 5)
                </label>
                <textarea
                  rows={3}
                  value={deepUrls}
                  onChange={(e) => setDeepUrls(e.target.value)}
                  placeholder={'https://owasp.org/Top10/\nhttps://docs.example.com/guide'}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Other AI notes to cross-check &amp; merge (optional)
                </label>
                <textarea
                  rows={3}
                  value={deepOtherAiNotes}
                  onChange={(e) => setDeepOtherAiNotes(e.target.value)}
                  placeholder="Paste answers from ChatGPT, Claude, Perplexity, DeepSeek, or local models to verify agreements and catch gaps..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-600 dark:text-slate-300">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={deepUseSearch}
                  onChange={(e) => setDeepUseSearch(e.target.checked)}
                  className="h-3.5 w-3.5 accent-cyan-700"
                />
                <span>Live Google Search grounding</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={deepCrossCheck}
                  onChange={(e) => setDeepCrossCheck(e.target.checked)}
                  className="h-3.5 w-3.5 accent-cyan-700"
                />
                <span>Cross-check existing Books &amp; Docs</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={deepExtractPlaybook}
                  onChange={(e) => setDeepExtractPlaybook(e.target.checked)}
                  className="h-3.5 w-3.5 accent-cyan-700"
                />
                <span>Extract Tool Playbook &amp; checks</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={deepDraftEvolution}
                  onChange={(e) => setDeepDraftEvolution(e.target.checked)}
                  className="h-3.5 w-3.5 accent-cyan-700"
                />
                <span>Draft self-upgrade proposal</span>
              </label>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <select
                aria-label="Deep research domain"
                value={deepDomain}
                onChange={(e) => setDeepDomain(e.target.value as SpecialistMode | 'general')}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                {DOMAIN_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={deepBusy || !deepTopic.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-4 py-2 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-50"
              >
                {deepBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Run Deep Mastery
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Internet research */}
            <form
              onSubmit={(e) => void handleLearnWeb(e)}
              className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]"
            >
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-cyan-700 dark:text-cyan-400" />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Internet research
                </h3>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Search live web sources with citations, index into RAG KB, and distill up-to-date practices.
              </p>

              <div className="mt-4 space-y-3">
                <input
                  type="text"
                  required
                  value={webQuery}
                  onChange={(e) => setWebQuery(e.target.value)}
                  placeholder="e.g. Latest defense patterns against indirect prompt injection"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={webExtractPlaybook}
                    onChange={(e) => setWebExtractPlaybook(e.target.checked)}
                    className="h-3.5 w-3.5 accent-cyan-700"
                  />
                  <span>Auto-extract Tool Playbook &amp; index to KB</span>
                </label>
                <div className="flex items-center justify-between gap-2">
                  <select
                    aria-label="Internet learning domain"
                    value={webDomain}
                    onChange={(e) => setWebDomain(e.target.value as SpecialistMode | 'general')}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  >
                    {DOMAIN_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={webBusy || !webQuery.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-50"
                  >
                    {webBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Research &amp; Learn
                  </button>
                </div>
              </div>
            </form>

            {/* Web URL reader */}
            <form
              onSubmit={(e) => void handleLearnUrl(e)}
              className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]"
            >
              <div className="flex items-center gap-2">
                <Link2 className="h-4 w-4 text-cyan-700 dark:text-cyan-400" />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Web or PDF book URL
                </h3>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Fetch a public docs page, guide, or direct <code className="font-mono">.pdf</code> link to absorb its takeaways and tool steps.
              </p>

              <div className="mt-4 space-y-3">
                <input
                  type="url"
                  required
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://example.com/pentest-handbook.pdf"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={urlExtractPlaybook}
                    onChange={(e) => setUrlExtractPlaybook(e.target.checked)}
                    className="h-3.5 w-3.5 accent-cyan-700"
                  />
                  <span>Auto-extract Tool Playbook & report steps</span>
                </label>
                <div className="flex items-center justify-between gap-2">
                  <select
                    aria-label="URL learning domain"
                    value={urlDomain}
                    onChange={(e) => setUrlDomain(e.target.value as SpecialistMode | 'general')}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  >
                    {DOMAIN_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={urlBusy || !urlInput.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-50"
                  >
                    {urlBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Read & Learn
                  </button>
                </div>
              </div>
            </form>

            {/* Book / paper / document upload */}
            <form
              onSubmit={(e) => void handleLearnDocument(e)}
              className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2 dark:border-slate-800 dark:bg-[#10161d]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-cyan-700 dark:text-cyan-400" />
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      PDFs, books, research papers & notes
                    </h3>
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Upload a real <code className="font-mono">.pdf</code> book (up to 8 MB) or <code className="font-mono">.txt/.md/.json/.log</code> notes, or paste chapters below. Dhiyami learns it and can build an executable tool playbook.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.txt,.md,.json,.csv,.log,.html,.htm,.yaml,.yml,.xml"
                    onChange={(e) => void handleFileUpload(e)}
                    className="sr-only"
                  />
                  <button
                    type="button"
                    disabled={uploadBusy}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-600/40 bg-cyan-50/70 px-3 py-1.5 text-xs font-medium text-cyan-900 whitespace-nowrap hover:bg-cyan-100 disabled:opacity-50 dark:border-cyan-500/40 dark:bg-cyan-950/40 dark:text-cyan-200 dark:hover:bg-cyan-950/70"
                  >
                    {uploadBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    {uploadBusy ? 'Studying PDF…' : 'Upload PDF / file'}
                  </button>
                </div>
              </div>

              {selectedPdfInfo && (
                <div className="mt-3 flex items-center gap-2 rounded-lg border border-cyan-200/80 bg-cyan-50/50 px-3 py-2 text-xs text-cyan-900 dark:border-cyan-900/60 dark:bg-cyan-950/25 dark:text-cyan-200">
                  <FileText className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate font-medium">{selectedPdfInfo.name}</span>
                  <span className="font-mono text-[11px] tabular-nums opacity-80">
                    ({selectedPdfInfo.sizeKb} KB PDF)
                  </span>
                </div>
              )}

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
                <input
                  type="text"
                  required
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder="Book, PDF, or tool guide title"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm sm:col-span-2 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <input
                  type="text"
                  value={docAuthor}
                  onChange={(e) => setDocAuthor(e.target.value)}
                  placeholder="Author (optional)"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <select
                  aria-label="Source type"
                  value={docType}
                  onChange={(e) => setDocType(e.target.value as 'book' | 'paper' | 'article' | 'pdf')}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="book">Book / Manual</option>
                  <option value="pdf">PDF guide</option>
                  <option value="paper">Research paper</option>
                  <option value="article">Technical notes</option>
                </select>
              </div>

              <textarea
                required
                rows={4}
                value={docContent}
                onChange={(e) => setDocContent(e.target.value)}
                placeholder="Paste key passages, pentesting tool commands, chapter summaries, formulas, or research notes…"
                className="mt-3 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4">
                  <select
                    aria-label="Document domain"
                    value={docDomain}
                    onChange={(e) => setDocDomain(e.target.value as SpecialistMode | 'general')}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  >
                    {DOMAIN_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={docExtractPlaybook}
                      onChange={(e) => setDocExtractPlaybook(e.target.checked)}
                      className="h-3.5 w-3.5 accent-cyan-700"
                    />
                    <span>Auto-extract Tool Playbook & report steps</span>
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={docBusy || uploadBusy || !docTitle.trim() || docContent.trim().length < 20}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-4 py-2 text-xs font-medium text-white whitespace-nowrap hover:bg-cyan-800 disabled:opacity-50"
                >
                  {docBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Distill & Learn
                </button>
              </div>
            </form>

            {/* AI Self-Study Synthesis */}
            <form
              onSubmit={(e) => void handleLearnSynth(e)}
              className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2 dark:border-slate-800 dark:bg-[#10161d]"
            >
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-cyan-700 dark:text-cyan-400" />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  AI self-study synthesis
                </h3>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Direct Dhiyami to synthesize deeper domain frameworks beyond what is already in its Knowledge Base.
              </p>

              <div className="mt-4 flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  required
                  value={synthTopic}
                  onChange={(e) => setSynthTopic(e.target.value)}
                  placeholder="e.g. Zero-Trust service mesh patterns for multi-region Kubernetes"
                  className="min-w-[240px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <select
                  aria-label="Synthesis domain"
                  value={synthDomain}
                  onChange={(e) => setSynthDomain(e.target.value as SpecialistMode | 'general')}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  {DOMAIN_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={synthBusy || !synthTopic.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-cyan-700 dark:hover:bg-cyan-600"
                >
                  {synthBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Synthesize
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TAB 3: Free-Time Auto-Learn */}
      {tab === 'auto' && (() => {
        const effectiveEnabled = liveStatus?.enabled ?? learningSettings.autoLearnWhenIdle;
        const cyclesToday = liveStatus?.cyclesToday ?? 0;
        const maxDaily = liveStatus?.maxDailyCycles ?? learningSettings.maxDailyCycles;
        const isStudying = studyNowBusy || Boolean(liveStatus?.isRunning);
        const dailyCapReached = cyclesToday >= maxDaily;
        const statusLabel = isStudying
          ? 'Studying now'
          : !effectiveEnabled
            ? 'Paused'
            : dailyCapReached
              ? 'Daily limit reached'
              : 'Ready when idle';
        const statusTone = isStudying
          ? 'text-cyan-700 dark:text-cyan-400'
          : !effectiveEnabled || dailyCapReached
            ? 'text-slate-500 dark:text-slate-400'
            : 'text-emerald-700 dark:text-emerald-400';
        const idleElapsed = liveStatus?.idleSeconds ?? 0;
        const idleTarget = liveStatus?.idleThresholdSeconds ?? learningSettings.idleMinutes * 60;
        const queuedTopics = learningSettings.autoLearnTopics ?? [];

        return (
          <div className="space-y-5">
            {!geminiConfigured && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                Free-time self-learning requires an active API key in <strong>Settings &gt; Secrets</strong>.
              </div>
            )}

            {/* Live schedule summary */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-cyan-700 dark:text-cyan-400" />
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Background self-study scheduler
                    </h3>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                    <span className={`text-xs font-medium ${statusTone}`}>{statusLabel}</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    When Dhiyami is idle past your threshold, it studies one topic automatically using live web search or AI synthesis, then pauses until the next cooldown.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={isStudying || !geminiConfigured}
                  onClick={() => void handleRunAutoLearnNow()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-50"
                >
                  {isStudying ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  {isStudying ? 'Studying…' : 'Study now'}
                </button>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3 dark:border-slate-800">
                <div>
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Daily progress</p>
                  <p className="mt-1 font-mono text-lg font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {cyclesToday} / {maxDaily}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {Math.max(0, maxDaily - cyclesToday)} remaining today
                  </p>
                </div>

                <div>
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Idle timer</p>
                  <p className="mt-1 font-mono text-lg font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatDurationLabel(idleElapsed)} / {formatDurationLabel(idleTarget)}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {liveStatus?.lastCycleAt
                      ? `Last cycle ${formatShortTimestamp(liveStatus.lastCycleAt)}`
                      : 'No cycles run yet'}
                  </p>
                </div>

                <div>
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Next planned study</p>
                  <p className="mt-1 line-clamp-2 text-xs font-medium text-slate-900 dark:text-slate-100">
                    {liveStatus?.nextPlannedTopic ?? 'Selecting next uncovered topic…'}
                  </p>
                  {liveStatus && (
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {liveStatus.nextPlannedMode === 'web' ? 'Internet research' : 'AI synthesis'} ·{' '}
                      {formatDomainLabel(liveStatus.nextPlannedDomain)} ·{' '}
                      {liveStatus.nextFromQueue ? 'From queue' : 'Curriculum'}
                    </p>
                  )}
                </div>
              </div>

              {liveStatus?.cooldownReason && (
                <div
                  role="status"
                  className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
                >
                  <span className="font-semibold">Paused safely:</span> {liveStatus.cooldownReason}
                  {liveStatus.cooldownUntil
                    ? ` Next automatic retry around ${formatShortTimestamp(liveStatus.cooldownUntil)}.`
                    : ''}
                </div>
              )}
            </section>

            {/* Controls + Queue */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Schedule & guardrails
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Control when Dhiyami studies autonomously and how often it runs.
                </p>

                <div className="mt-4 space-y-3 text-xs">
                  <label className="flex cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={learningSettings.autoLearnWhenIdle}
                      onChange={() => void handleToggleSetting('autoLearnWhenIdle')}
                      className="mt-0.5 h-3.5 w-3.5 accent-cyan-700"
                    />
                    <span>
                      <span className="block font-medium text-slate-900 dark:text-slate-100">
                        Auto-learn in free time
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        Automatically study while you are away from the workspace.
                      </span>
                    </span>
                  </label>

                  <label className="flex cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={learningSettings.autoProposeUpgrades}
                      onChange={() => void handleToggleSetting('autoProposeUpgrades')}
                      className="mt-0.5 h-3.5 w-3.5 accent-cyan-700"
                    />
                    <span>
                      <span className="block font-medium text-slate-900 dark:text-slate-100">
                        Auto-draft evolution proposals
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        Every 3 completed study cycles, draft a reviewable core-directive upgrade (never applied without approval).
                      </span>
                    </span>
                  </label>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="space-y-1 text-xs">
                    <span className="block font-medium text-slate-700 dark:text-slate-300">Idle wait</span>
                    <select
                      aria-label="Idle wait minutes"
                      value={learningSettings.idleMinutes}
                      onChange={(e) => void handleUpdateAutoSetting({ idleMinutes: Number(e.target.value) })}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value={2}>2 minutes</option>
                      <option value={5}>5 minutes</option>
                      <option value={10}>10 minutes</option>
                      <option value={15}>15 minutes</option>
                      <option value={30}>30 minutes</option>
                    </select>
                  </label>

                  <label className="space-y-1 text-xs">
                    <span className="block font-medium text-slate-700 dark:text-slate-300">Cooldown interval</span>
                    <select
                      aria-label="Cooldown interval minutes"
                      value={learningSettings.intervalMinutes}
                      onChange={(e) => void handleUpdateAutoSetting({ intervalMinutes: Number(e.target.value) })}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value={15}>15 minutes</option>
                      <option value={30}>30 minutes</option>
                      <option value={60}>60 minutes</option>
                      <option value={120}>120 minutes</option>
                    </select>
                  </label>

                  <label className="space-y-1 text-xs">
                    <span className="block font-medium text-slate-700 dark:text-slate-300">Daily limit</span>
                    <select
                      aria-label="Daily study limit"
                      value={learningSettings.maxDailyCycles}
                      onChange={(e) => void handleUpdateAutoSetting({ maxDailyCycles: Number(e.target.value) })}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value={2}>2 cycles / day</option>
                      <option value={4}>4 cycles / day</option>
                      <option value={6}>6 cycles / day</option>
                      <option value={12}>12 cycles / day</option>
                    </select>
                  </label>
                </div>
              </section>

              {/* Custom study queue */}
              <section className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Custom study queue ({queuedTopics.length})
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Queue specific topics for Dhiyami to study first. When the queue is empty, it rotates through its built-in curriculum.
                </p>

                <form onSubmit={(e) => void handleAddQueueTopic(e)} className="mt-4 flex items-center gap-2">
                  <input
                    type="text"
                    value={queueTopicInput}
                    onChange={(e) => setQueueTopicInput(e.target.value)}
                    placeholder="e.g. Modern Postgres indexing strategies for analytics"
                    className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={queueSaving || !queueTopicInput.trim()}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-cyan-700 dark:hover:bg-cyan-600"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add
                  </button>
                </form>

                {queuedTopics.length === 0 ? (
                  <p className="mt-4 rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    Queue is empty — Dhiyami will draw from its built-in curriculum next.
                  </p>
                ) : (
                  <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                    {queuedTopics.map((topic, idx) => (
                      <li key={topic} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                            #{idx + 1}
                          </span>
                          <span className="truncate text-slate-800 dark:text-slate-200">{topic}</span>
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove ${topic}`}
                          disabled={queueSaving}
                          onClick={() => void handleRemoveQueueTopic(topic)}
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            {/* Autonomous study history */}
            <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
              <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Recent autonomous study cycles ({liveHistory.length})
                </h3>
              </div>

              {liveHistory.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No autonomous study cycles yet. Click <strong>Study now</strong> above or leave Dhiyami idle to run the first one.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {liveHistory.map((cycle) => (
                    <div key={cycle.id} className="space-y-1 px-5 py-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`font-medium ${
                              cycle.status === 'completed'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-700 dark:text-rose-400'
                            }`}
                          >
                            {cycle.status === 'completed' ? 'Completed' : 'Failed'}
                          </span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="font-medium text-cyan-700 dark:text-cyan-400">
                            {cycle.mode === 'web' ? 'Internet research' : 'AI synthesis'}
                          </span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="text-slate-600 dark:text-slate-400">
                            {formatDomainLabel(cycle.domain)}
                          </span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {cycle.fromQueue ? 'Queue' : 'Curriculum'}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                          {(cycle.durationMs / 1000).toFixed(1)}s · {formatShortTimestamp(cycle.completedAt)}
                        </span>
                      </div>

                      <p className="font-medium text-slate-900 dark:text-slate-100">{cycle.topic}</p>

                      {cycle.knowledgeTitle && (
                        <button
                          type="button"
                          onClick={() => setTab('knowledge')}
                          className="text-left text-cyan-700 hover:underline dark:text-cyan-400"
                        >
                          Saved to Knowledge Base: {cycle.knowledgeTitle}
                        </button>
                      )}

                      {cycle.error && (
                        <p className="text-rose-700 dark:text-rose-400">{cycle.error}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        );
      })()}

      {/* TAB 4: Self-Evolution */}
      {tab === 'evolution' && (
        <div className="space-y-5">
          <form
            onSubmit={(e) => void handleProposeEvolution(e)}
            className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]"
          >
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Propose a self-modification
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Dhiyami reflects on its accumulated knowledge and your feedback to draft a concrete upgrade with a line-by-line diff before applying.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-4">
              <select
                aria-label="Upgrade target type"
                value={evoTargetType}
                onChange={(e) => setEvoTargetType(e.target.value as EvolutionTargetType)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="core_directive">Dhiyami Core Directives</option>
                <option value="agent_prompt">Specific AI Agent Prompt</option>
              </select>

              {evoTargetType === 'agent_prompt' && (
                <select
                  aria-label="Target AI agent"
                  value={evoAgentId}
                  onChange={(e) => setEvoAgentId(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              )}

              <input
                type="text"
                value={evoGoal}
                onChange={(e) => setEvoGoal(e.target.value)}
                placeholder="Optional goal (e.g. sharper security checklists)"
                className={`rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 ${
                  evoTargetType === 'agent_prompt' ? 'md:col-span-1' : 'md:col-span-2'
                }`}
              />

              <button
                type="submit"
                disabled={evoBusy}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-cyan-700 px-4 py-2 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-50"
              >
                {evoBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                Propose Upgrade
              </button>
            </div>
          </form>

          {evolutions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-[#10161d]">
              No self-upgrade proposals yet.
            </div>
          ) : (
            <div className="space-y-4">
              {evolutions.map((evo) => {
                const diff = computeLineDiff(evo.previousContent, evo.proposedContent);
                const isBusy = decidingEvoId === evo.id;
                return (
                  <article
                    key={evo.id}
                    className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-semibold text-cyan-700 dark:text-cyan-400">
                            {evo.versionTag}
                          </span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="text-slate-600 dark:text-slate-400">{evo.targetName}</span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                          <span
                            className={`font-medium capitalize ${
                              evo.status === 'applied'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : evo.status === 'pending'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {evo.status}
                          </span>
                        </div>
                        <h3 className="mt-1 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {evo.title}
                        </h3>
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{evo.rationale}</p>
                      </div>

                      <div className="flex items-center gap-2">
                        {evo.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDecideEvolution(evo.id, 'apply')}
                              className="inline-flex items-center gap-1 rounded-lg bg-cyan-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-50"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Approve & Apply
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDecideEvolution(evo.id, 'reject')}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              <X className="h-3.5 w-3.5" />
                              Reject
                            </button>
                          </>
                        )}
                        {evo.status === 'applied' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDecideEvolution(evo.id, 'revert')}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Revert
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Line diff preview */}
                    <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] leading-relaxed dark:border-slate-800 dark:bg-slate-950">
                      {diff.map((line, i) => (
                        <div
                          key={i}
                          className={
                            line.type === 'added'
                              ? 'bg-emerald-100/70 px-2 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : line.type === 'removed'
                                ? 'bg-rose-100/70 px-2 text-rose-900 line-through dark:bg-rose-950/50 dark:text-rose-300'
                                : 'px-2 text-slate-600 dark:text-slate-400'
                          }
                        >
                          <span className="mr-2 select-none opacity-60">
                            {line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}
                          </span>
                          {line.text || ' '}
                        </div>
                      ))}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>
                        Based on {evo.basedOnKnowledgeIds.length} knowledge item(s) · {evo.basedOnFeedbackIds.length} feedback signal(s)
                      </span>
                      <span className="font-mono tabular-nums">
                        {Math.round(evo.confidence * 100)}% confidence · {formatShortTimestamp(evo.createdAt)}
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: User Feedback */}
      {tab === 'feedback' && (
        <div className="space-y-5">
          <form
            onSubmit={(e) => void handleTeachRule(e)}
            className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]"
          >
            <div className="flex items-center gap-2">
              <MessageSquareHeart className="h-4 w-4 text-cyan-700 dark:text-cyan-400" />
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Teach Dhiyami a rule
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Share a preference, correction, or domain rule directly—Dhiyami distills and applies it across future conversations.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <input
                type="text"
                required
                value={teachNote}
                onChange={(e) => setTeachNote(e.target.value)}
                placeholder="e.g. When auditing APIs, always check rate-limiting and pagination bounds first."
                className="min-w-[240px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <select
                aria-label="Teaching domain"
                value={teachDomain}
                onChange={(e) => setTeachDomain(e.target.value as SpecialistMode)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value="operations">Operations</option>
                <option value="coder">Engineering</option>
                <option value="ai_ml">AI / ML</option>
                <option value="cybersecurity">Security</option>
              </select>
              <button
                type="submit"
                disabled={teachBusy || teachNote.trim().length < 6}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-4 py-2 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-50"
              >
                {teachBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Teach Rule
              </button>
            </div>
          </form>

          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-[#10161d]">
            {feedback.length === 0 ? (
              <p className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
                Rate or teach Dhiyami replies in Assistant view to build feedback history.
              </p>
            ) : (
              feedback.map((fb) => (
                <div key={fb.id} className="space-y-1.5 p-4 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {fb.rating === 'up' ? (
                        <ThumbsUp className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      ) : fb.rating === 'down' ? (
                        <ThumbsDown className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-400" />
                      )}
                      <span className="font-medium capitalize text-slate-900 dark:text-slate-100">
                        {fb.rating === 'up' ? 'Helpful reply' : fb.rating === 'down' ? 'Needs improvement' : 'Correction rule'}
                      </span>
                      {fb.specialistMode && (
                        <span className="text-slate-500 dark:text-slate-400">
                          · {formatDomainLabel(fb.specialistMode)}
                        </span>
                      )}
                    </div>
                    <span className="text-slate-500 tabular-nums dark:text-slate-400">
                      {formatShortTimestamp(fb.createdAt)}
                    </span>
                  </div>
                  {fb.correctionNote && (
                    <p className="text-slate-800 dark:text-slate-200">{fb.correctionNote}</p>
                  )}
                  {fb.distilledLesson && fb.distilledLesson !== fb.correctionNote && (
                    <p className="text-cyan-800 dark:text-cyan-300">
                      Distilled lesson: {fb.distilledLesson}
                    </p>
                  )}
                  {!fb.correctionNote && fb.userPrompt && (
                    <p className="text-slate-500 dark:text-slate-400">Prompt: {fb.userPrompt}</p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
