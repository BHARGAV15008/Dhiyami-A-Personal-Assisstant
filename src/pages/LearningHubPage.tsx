import { useCallback, useEffect, useState } from 'react';
import type React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { toast } from 'sonner';
import {
  BookOpen,
  Brain,
  CheckCircle2,
  Code2,
  ExternalLink,
  FileText,
  Globe,
  Layers,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';

type SourceType = 'google' | 'url' | 'book' | 'document' | 'cross-ai';

interface Citation {
  url: string;
  title?: string;
}

interface QuizItem {
  question: string;
  expectedAnswer: string;
}

interface Blueprint {
  objective: string;
  principles: string[];
  pitfalls: string[];
  steps: string[];
  codeOrConfig: string;
  verificationChecklist: string[];
}

interface KnowledgeSource {
  id: string;
  type: SourceType;
  title: string;
  domain: string;
  origin: string;
  summary: string;
  concepts: string[];
  tags: string[];
  citations: Citation[];
  blueprint: Blueprint;
  quiz: QuizItem[];
  wordCount: number;
  chunkCount: number;
  masteryScore: number;
  verifiedCount: number;
  implementedCount: number;
  createdAt: string;
}

interface DomainMastery {
  domain: string;
  sources: number;
  concepts: number;
  verifiedCount: number;
  implementedCount: number;
  masteryScore: number;
}

interface OverviewPayload {
  autoInject: boolean;
  stats: {
    sources: number;
    chunks: number;
    domains: number;
    totalWords: number;
    avgMastery: number;
    totalVerified: number;
    totalImplemented: number;
  };
  domains: DomainMastery[];
  sources: KnowledgeSource[];
  implementationLog: Array<{ id: string; goal: string; domain: string; sourceIds: string[]; createdAt: string }>;
}

interface SearchHit {
  chunkId: string;
  sourceId: string;
  title: string;
  domain: string;
  sourceType: SourceType;
  heading: string;
  snippet: string;
  score: number;
  matchedTerms: string[];
  masteryScore: number;
}

type TabId = 'google' | 'url' | 'books' | 'cross-ai' | 'library';

const SOURCE_META: Record<SourceType, { label: string; color: string }> = {
  google: { label: 'Google Search', color: '#38bdf8' },
  url: { label: 'Web Browser', color: '#2dd4bf' },
  book: { label: 'Book Study', color: '#fbbf24' },
  document: { label: 'Document', color: '#a78bfa' },
  'cross-ai': { label: 'Cross-AI', color: '#fb7185' },
};

export function LearningHubPage() {
  const [tab, setTab] = useState<TabId>('google');
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [selectedSource, setSelectedSource] = useState<KnowledgeSource | null>(null);
  const [busy, setBusy] = useState(false);

  // Google Search learning form
  const [webTopic, setWebTopic] = useState('');
  const [webDomain, setWebDomain] = useState('');
  const [webDepth, setWebDepth] = useState<'quick' | 'deep' | 'blueprint'>('deep');

  // URL browser reader form
  const [urlInput, setUrlInput] = useState('');
  const [urlTitle, setUrlTitle] = useState('');
  const [urlDomain, setUrlDomain] = useState('');

  // Book & Document form
  const [docType, setDocType] = useState<'book' | 'document'>('book');
  const [docTitle, setDocTitle] = useState('');
  const [docAuthor, setDocAuthor] = useState('');
  const [docDomain, setDocDomain] = useState('');
  const [docText, setDocText] = useState('');
  const [pdfBase64, setPdfBase64] = useState('');
  const [pdfName, setPdfName] = useState('');

  // Cross-AI synthesis form
  const [aiTopic, setAiTopic] = useState('');
  const [aiDomain, setAiDomain] = useState('');
  const [verifyWeb, setVerifyWeb] = useState(true);
  const [perspectives, setPerspectives] = useState([
    { model: 'ChatGPT / GPT', notes: '' },
    { model: 'Claude / DeepSeek', notes: '' },
  ]);

  // Library search & implementation studio
  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [implGoal, setImplGoal] = useState('');
  const [implStack, setImplStack] = useState('');
  const [implPlan, setImplPlan] = useState('');
  const [implUsedSources, setImplUsedSources] = useState<Array<{ id: string; title: string; type: SourceType; domain: string; masteryScore: number }>>([]);
  const [quizAnswer, setQuizAnswer] = useState('');
  const [quizFeedback, setQuizFeedback] = useState<{ passed: boolean; score: number; feedback: string } | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const r = await fetch('/api/learning/overview');
      if (!r.ok) return;
      const data = (await r.json()) as OverviewPayload;
      setOverview(data);
      setSelectedSource((prev) => {
        if (!prev) return data.sources[0] || null;
        return data.sources.find((s) => s.id === prev.id) || data.sources[0] || null;
      });
    } catch {
      /* ignore transient fetch failure */
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const toggleAutoInject = async () => {
    if (!overview) return;
    const next = !overview.autoInject;
    try {
      const r = await fetch('/api/learning/auto-inject', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: next }),
      });
      if (r.ok) {
        setOverview((prev) => (prev ? { ...prev, autoInject: next } : prev));
        toast.success(next ? 'Learned knowledge will auto-guide Chat & Voice' : 'Auto-injection paused');
      }
    } catch {
      toast.error('Could not update brain setting');
    }
  };

  const handleLearnWeb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!webTopic.trim() || busy) return;
    setBusy(true);
    try {
      const r = await fetch('/api/learning/learn-web', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: webTopic.trim(), domain: webDomain.trim(), depth: webDepth }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Failed to learn from Google Search');
      toast.success(`Learned "${d.source.title}" (${d.source.masteryScore}% mastery)`);
      setWebTopic('');
      await loadOverview();
      setSelectedSource(d.source);
      setTab('library');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Google learning failed');
    } finally {
      setBusy(false);
    }
  };

  const handleLearnUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim() || busy) return;
    setBusy(true);
    try {
      const r = await fetch('/api/learning/learn-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: urlInput.trim(), title: urlTitle.trim(), domain: urlDomain.trim() }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not read URL');
      toast.success(`Read & learned "${d.source.title}"`);
      setUrlInput('');
      setUrlTitle('');
      await loadOverview();
      setSelectedSource(d.source);
      setTab('library');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'URL learning failed');
    } finally {
      setBusy(false);
    }
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!docTitle.trim()) setDocTitle(file.name.replace(/\.[^.]+$/, ''));
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      if (file.size > 6 * 1024 * 1024) {
        toast.error('PDF must be 6 MB or smaller.');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        setPdfBase64(String(reader.result || ''));
        setPdfName(file.name);
        setDocText('');
      };
      reader.readAsDataURL(file);
    } else {
      const text = await file.text();
      setDocText(text.slice(0, 240_000));
      setPdfBase64('');
      setPdfName('');
      toast.success(`Loaded ${file.name}`);
    }
  };

  const handleLearnDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docTitle.trim() || (!docText.trim() && !pdfBase64) || busy) return;
    setBusy(true);
    try {
      const r = await fetch('/api/learning/learn-document', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceType: docType,
          title: docTitle.trim(),
          author: docAuthor.trim(),
          domain: docDomain.trim(),
          text: docText.trim(),
          pdfBase64,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not ingest document');
      toast.success(`Mastered "${d.source.title}" (${d.source.chunkCount} chunks indexed)`);
      setDocTitle('');
      setDocAuthor('');
      setDocText('');
      setPdfBase64('');
      setPdfName('');
      await loadOverview();
      setSelectedSource(d.source);
      setTab('library');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Document learning failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCrossAi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiTopic.trim() || busy) return;
    setBusy(true);
    try {
      const r = await fetch('/api/learning/learn-cross-ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: aiTopic.trim(),
          domain: aiDomain.trim(),
          verifyWithWeb: verifyWeb,
          perspectives: perspectives.filter((p) => p.notes.trim().length >= 10),
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Cross-AI synthesis failed');
      toast.success(`Unified synthesis saved (${d.source.masteryScore}% mastery)`);
      setAiTopic('');
      setPerspectives([
        { model: 'ChatGPT / GPT', notes: '' },
        { model: 'Claude / DeepSeek', notes: '' },
      ]);
      await loadOverview();
      setSelectedSource(d.source);
      setTab('library');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Cross-AI synthesis failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) {
      setSearchHits([]);
      return;
    }
    try {
      const r = await fetch(`/api/learning/search?q=${encodeURIComponent(searchQuery.trim())}&topK=8`);
      const d = await r.json();
      setSearchHits(Array.isArray(d.results) ? d.results : []);
    } catch {
      toast.error('Search failed');
    }
  };

  const handleImplement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!implGoal.trim() || busy) return;
    setBusy(true);
    try {
      const r = await fetch('/api/learning/implement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          goal: implGoal.trim(),
          stack: implStack.trim(),
          sourceIds: selectedSource ? [selectedSource.id] : undefined,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not generate implementation plan');
      setImplPlan(d.plan || '');
      setImplUsedSources(d.usedSources || []);
      toast.success('Implementation blueprint generated from learned knowledge');
      await loadOverview();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Implementation failed');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyQuiz = async (src: KnowledgeSource, item?: QuizItem) => {
    setBusy(true);
    try {
      const r = await fetch('/api/learning/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceId: src.id,
          question: item?.question || '',
          expectedAnswer: item?.expectedAnswer || '',
          userAnswer: quizAnswer.trim(),
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Verification failed');
      setQuizFeedback({ passed: d.passed, score: d.score, feedback: d.feedback });
      if (d.passed) toast.success(`Verified (${d.score}/100) — mastery boosted`);
      await loadOverview();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const r = await fetch(`/api/learning/sources/${id}`, { method: 'DELETE' });
      if (r.ok) {
        toast.success('Source removed');
        setQuizFeedback(null);
        await loadOverview();
      }
    } catch {
      toast.error('Delete failed');
    }
  };

  const stats = overview?.stats || {
    sources: 0,
    chunks: 0,
    domains: 0,
    totalWords: 0,
    avgMastery: 0,
    totalVerified: 0,
    totalImplemented: 0,
  };

  const tabs: Array<{ id: TabId; label: string; icon: typeof Globe }> = [
    { id: 'google', label: 'Google & Web', icon: Globe },
    { id: 'url', label: 'Browse URL', icon: ExternalLink },
    { id: 'books', label: 'Books & Docs', icon: BookOpen },
    { id: 'cross-ai', label: 'Cross-AI', icon: Layers },
    { id: 'library', label: 'Library & Build', icon: Code2 },
  ];

  return (
    <div className="min-h-full w-full overflow-y-auto bg-[#070b11] text-slate-100 px-5 py-6 md:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Header */}
        <header className="flex flex-col gap-4 border-b border-white/10 pb-5 md:flex-row md:items-end md:justify-between">
          <div>
            <div className="mb-1.5 flex items-center gap-2 text-xs font-mono uppercase tracking-[0.22em] text-cyan-300/90">
              <Brain className="h-4 w-4" />
              Self-Learning &amp; Expertise Engine
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-white md:text-3xl">
              Learning Lab
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-400">
              Learn continuously from Google Search, web pages, books, PDFs, notes, and cross-AI syntheses.
              Every learned blueprint is indexed via BM25 retrieval and auto-applied in Dhiyami Chat &amp; Voice.
            </p>
          </div>
          <button
            onClick={() => void toggleAutoInject()}
            className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition ${
              overview?.autoInject
                ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                : 'border-white/15 bg-white/5 text-slate-300'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Brain Auto-Use: {overview?.autoInject ? 'ON' : 'OFF'}
          </button>
        </header>

        {/* Metrics Strip */}
        <section className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {[
            { label: 'Sources Learned', value: stats.sources },
            { label: 'Indexed Chunks', value: stats.chunks },
            { label: 'Domains', value: stats.domains },
            { label: 'Avg Mastery', value: `${stats.avgMastery}%` },
            { label: 'Implementations', value: stats.totalImplemented },
          ].map((m) => (
            <div key={m.label} className="rounded-xl border border-white/10 bg-[#0d1420] px-4 py-3">
              <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">{m.label}</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-white">{m.value}</div>
            </div>
          ))}
        </section>

        {/* Tabs */}
        <nav className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium transition ${
                  active
                    ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                }`}
              >
                <Icon className="h-4 w-4" />
                {t.label}
              </button>
            );
          })}
        </nav>

        {/* Tab 1: Google Search & Web Grounding */}
        {tab === 'google' && (
          <form onSubmit={(e) => void handleLearnWeb(e)} className="rounded-xl border border-white/10 bg-[#0c131f] p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-white">Learn from Google Search &amp; Live Web</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Dhiyami searches Google in real time, cross-checks official docs and citations, then distills principles, pitfalls, code patterns, and a self-check quiz.
              </p>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <label className="md:col-span-2 block">
                <span className="mb-1 block text-xs text-slate-400">Topic or Skill to Master</span>
                <input
                  value={webTopic}
                  onChange={(e) => setWebTopic(e.target.value)}
                  placeholder="e.g. Zero-trust JWT rotation with PostgreSQL RLS, or Transformer FlashAttention internals"
                  className="w-full rounded-lg border border-white/15 bg-[#070c14] px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-slate-400">Domain (optional)</span>
                <input
                  value={webDomain}
                  onChange={(e) => setWebDomain(e.target.value)}
                  placeholder="Security, AI/ML, Systems…"
                  className="w-full rounded-lg border border-white/15 bg-[#070c14] px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-2">
                {(['quick', 'deep', 'blueprint'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setWebDepth(d)}
                    className={`rounded-md border px-3 py-1.5 text-xs font-medium capitalize ${
                      webDepth === d ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200' : 'border-white/10 text-slate-400'
                    }`}
                  >
                    {d === 'blueprint' ? 'Expert Blueprint' : d === 'deep' ? 'Deep Study' : 'Quick Brief'}
                  </button>
                ))}
              </div>
              <button
                type="submit"
                disabled={busy || !webTopic.trim()}
                className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />}
                {busy ? 'Researching & Learning…' : 'Search & Learn'}
              </button>
            </div>
          </form>
        )}

        {/* Tab 2: Browse URL */}
        {tab === 'url' && (
          <form onSubmit={(e) => void handleLearnUrl(e)} className="rounded-xl border border-white/10 bg-[#0c131f] p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-white">Browse &amp; Learn Any Public Webpage</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Reads documentation, research articles, RFCs, or technical blogs using an SSRF-hardened reader, strips clutter, chunks headings, and builds an actionable blueprint.
              </p>
            </div>
            <label className="block">
              <span className="mb-1 block text-xs text-slate-400">Public HTTP(S) URL</span>
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://example.com/docs/architecture"
                className="w-full rounded-lg border border-white/15 bg-[#070c14] px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </label>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs text-slate-400">Custom Title (optional)</span>
                <input
                  value={urlTitle}
                  onChange={(e) => setUrlTitle(e.target.value)}
                  placeholder="Auto-detected from page title"
                  className="w-full rounded-lg border border-white/15 bg-[#070c14] px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-slate-400">Domain (optional)</span>
                <input
                  value={urlDomain}
                  onChange={(e) => setUrlDomain(e.target.value)}
                  placeholder="Web, Cloud, Crypto, Math…"
                  className="w-full rounded-lg border border-white/15 bg-[#070c14] px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </label>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy || !urlInput.trim()}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-400 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-teal-300 disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />}
                {busy ? 'Reading & Distilling…' : 'Fetch & Learn Page'}
              </button>
            </div>
          </form>
        )}

        {/* Tab 3: Books & Documents */}
        {tab === 'books' && (
          <form onSubmit={(e) => void handleLearnDoc(e)} className="rounded-xl border border-white/10 bg-[#0c131f] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-white">Study Books, PDFs &amp; Documents</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Upload a PDF (up to 6 MB), Markdown, text, CSV, HTML, or JSON file — or paste book chapters and notes to extract lasting expertise.
                </p>
              </div>
              <div className="flex gap-2">
                {(['book', 'document'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setDocType(t)}
                    className={`rounded-md border px-3 py-1.5 text-xs font-medium capitalize ${
                      docType === t ? 'border-amber-400 bg-amber-500/20 text-amber-200' : 'border-white/10 text-slate-400'
                    }`}
                  >
                    {t === 'book' ? 'Book' : 'Document'}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <label className="block">
                <span className="mb-1 block text-xs text-slate-400">Title</span>
                <input
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder="Designing Data-Intensive Applications"
                  className="w-full rounded-lg border border-white/15 bg-[#070c14] px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-slate-400">Author / Source (optional)</span>
                <input
                  value={docAuthor}
                  onChange={(e) => setDocAuthor(e.target.value)}
                  placeholder="Martin Kleppmann"
                  className="w-full rounded-lg border border-white/15 bg-[#070c14] px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-slate-400">Domain (optional)</span>
                <input
                  value={docDomain}
                  onChange={(e) => setDocDomain(e.target.value)}
                  placeholder="Distributed Systems"
                  className="w-full rounded-lg border border-white/15 bg-[#070c14] px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-amber-400/50 bg-amber-500/10 px-3.5 py-2 text-xs font-medium text-amber-200 hover:bg-amber-500/15">
                <Upload className="h-3.5 w-3.5" />
                Upload PDF / MD / TXT / HTML / JSON
                <input type="file" accept=".pdf,.txt,.md,.markdown,.csv,.json,.html,.htm" onChange={(e) => void handleFilePick(e)} className="hidden" />
              </label>
              {pdfName && (
                <span className="inline-flex items-center gap-1.5 rounded-md bg-white/10 px-2.5 py-1 text-xs text-slate-200">
                  <FileText className="h-3.5 w-3.5 text-amber-300" />
                  {pdfName} (ready for multimodal study)
                </span>
              )}
            </div>
            <textarea
              rows={8}
              value={docText}
              onChange={(e) => {
                setDocText(e.target.value);
                if (e.target.value) {
                  setPdfBase64('');
                  setPdfName('');
                }
              }}
              placeholder="Paste book chapter, specification, documentation, or research notes here…"
              className="w-full rounded-lg border border-white/15 bg-[#070c14] p-3 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy || !docTitle.trim() || (!docText.trim() && !pdfBase64)}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-amber-300 disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <BookOpen className="h-4 w-4" />}
                {busy ? 'Reading & Indexing…' : 'Learn Book / Document'}
              </button>
            </div>
          </form>
        )}

        {/* Tab 4: Cross-AI Synthesis */}
        {tab === 'cross-ai' && (
          <form onSubmit={(e) => void handleCrossAi(e)} className="rounded-xl border border-white/10 bg-[#0c131f] p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-white">Cross-AI Synthesis &amp; Self-Critique</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Paste answers from other AI models (ChatGPT, Claude, DeepSeek, Llama, etc.) to reconcile contradictions—or leave notes blank for an automated 3-role Architect / Critic / Implementer peer review.
              </p>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs text-slate-400">Topic to Compare &amp; Master</span>
                <input
                  value={aiTopic}
                  onChange={(e) => setAiTopic(e.target.value)}
                  placeholder="e.g. Best multi-tenant RAG architecture with citation verification"
                  className="w-full rounded-lg border border-white/15 bg-[#070c14] px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-rose-400 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-slate-400">Domain (optional)</span>
                <input
                  value={aiDomain}
                  onChange={(e) => setAiDomain(e.target.value)}
                  placeholder="Architecture, AI/ML, Security…"
                  className="w-full rounded-lg border border-white/15 bg-[#070c14] px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-rose-400 focus:outline-none"
                />
              </label>
            </div>
            <div className="space-y-3">
              {perspectives.map((p, idx) => (
                <div key={idx} className="rounded-lg border border-white/10 bg-[#070c14] p-3 space-y-2">
                  <input
                    value={p.model}
                    onChange={(e) =>
                      setPerspectives((arr) => arr.map((x, i) => (i === idx ? { ...x, model: e.target.value } : x)))
                    }
                    className="w-56 rounded border border-white/10 bg-white/5 px-2 py-1 text-xs font-medium text-rose-200 focus:outline-none"
                  />
                  <textarea
                    rows={3}
                    value={p.notes}
                    onChange={(e) =>
                      setPerspectives((arr) => arr.map((x, i) => (i === idx ? { ...x, notes: e.target.value } : x)))
                    }
                    placeholder="Optional: paste response or notes from this AI model…"
                    className="w-full rounded border border-white/10 bg-transparent p-2 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none"
                  />
                </div>
              ))}
              {perspectives.length < 4 && (
                <button
                  type="button"
                  onClick={() => setPerspectives((arr) => [...arr, { model: `AI Model ${arr.length + 1}`, notes: '' }])}
                  className="inline-flex items-center gap-1.5 text-xs text-rose-300 hover:text-rose-200"
                >
                  <Plus className="h-3.5 w-3.5" /> Add another AI perspective
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300">
                <input type="checkbox" checked={verifyWeb} onChange={(e) => setVerifyWeb(e.target.checked)} className="accent-rose-400" />
                Fact-check synthesis against live Google Search
              </label>
              <button
                type="submit"
                disabled={busy || !aiTopic.trim()}
                className="inline-flex items-center gap-2 rounded-lg bg-rose-400 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-rose-300 disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Layers className="h-4 w-4" />}
                {busy ? 'Synthesizing…' : 'Compare & Synthesize'}
              </button>
            </div>
          </form>
        )}

        {/* Tab 5: Knowledge Library, Mastery Matrix & Implementation Studio */}
        {tab === 'library' && (
          <div className="space-y-6">
            {/* Search */}
            <form onSubmit={(e) => void handleSearch(e)} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search everything Dhiyami has learned (BM25 ranked retrieval)…"
                  className="w-full rounded-lg border border-white/15 bg-[#0c131f] py-2.5 pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-4 text-sm font-medium text-cyan-200 hover:bg-cyan-500/25"
              >
                Search
              </button>
            </form>

            {searchHits.length > 0 && (
              <div className="rounded-xl border border-cyan-500/25 bg-[#0a1320] p-4 space-y-2.5">
                <div className="text-xs font-mono uppercase tracking-wider text-cyan-300">
                  {searchHits.length} Ranked Match{searchHits.length === 1 ? '' : 'es'}
                </div>
                {searchHits.map((hit) => (
                  <button
                    key={hit.chunkId}
                    type="button"
                    onClick={() => {
                      const found = overview?.sources.find((s) => s.id === hit.sourceId);
                      if (found) setSelectedSource(found);
                    }}
                    className="block w-full rounded-lg border border-white/10 bg-black/25 p-3 text-left hover:border-cyan-400/40"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-white">{hit.title}{hit.heading ? ` · ${hit.heading}` : ''}</span>
                      <span className="font-mono text-cyan-300">score {hit.score}</span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-400">{hit.snippet}</p>
                  </button>
                ))}
              </div>
            )}

            {/* Domains */}
            {overview && overview.domains.length > 0 && (
              <div className="grid gap-3 md:grid-cols-3">
                {overview.domains.map((d) => (
                  <div key={d.domain} className="rounded-xl border border-white/10 bg-[#0c131f] p-3.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-white">{d.domain}</span>
                      <span className="font-mono text-cyan-300">{d.masteryScore}%</span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div className="h-full bg-cyan-400" style={{ width: `${d.masteryScore}%` }} />
                    </div>
                    <div className="mt-2 text-[11px] text-slate-400">
                      {d.sources} source{d.sources === 1 ? '' : 's'} · {d.concepts} concepts · {d.implementedCount} built
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Sources + Blueprint Detail */}
            <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
              <div className="space-y-2">
                <div className="text-xs font-mono uppercase tracking-wider text-slate-400">
                  Knowledge Sources ({overview?.sources.length || 0})
                </div>
                {!overview?.sources.length && (
                  <div className="rounded-xl border border-dashed border-white/15 p-5 text-center text-xs text-slate-400">
                    No learned sources yet. Use Google Search, Browse URL, Books &amp; Docs, or Cross-AI to teach Dhiyami.
                  </div>
                )}
                {overview?.sources.map((s) => {
                  const meta = SOURCE_META[s.type];
                  const active = selectedSource?.id === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setSelectedSource(s);
                        setQuizFeedback(null);
                        setQuizAnswer('');
                      }}
                      className={`block w-full rounded-xl border p-3 text-left transition ${
                        active ? 'border-cyan-400/50 bg-cyan-500/10' : 'border-white/10 bg-[#0c131f] hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase">
                        <span style={{ color: meta.color }}>{meta.label}</span>
                        <span className="text-slate-300">{s.masteryScore}%</span>
                      </div>
                      <div className="mt-1 line-clamp-2 text-sm font-medium text-white">{s.title}</div>
                      <div className="mt-1 text-[11px] text-slate-400">{s.domain} · {s.wordCount} words</div>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-4">
                {selectedSource && (
                  <article className="rounded-xl border border-white/10 bg-[#0c131f] p-5 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-[11px] font-mono uppercase tracking-wider" style={{ color: SOURCE_META[selectedSource.type].color }}>
                          {SOURCE_META[selectedSource.type].label} · {selectedSource.domain}
                        </div>
                        <h3 className="mt-1 text-lg font-semibold text-white">{selectedSource.title}</h3>
                        <p className="text-xs text-slate-400">{selectedSource.origin}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDelete(selectedSource.id)}
                        className="rounded-lg border border-white/10 p-2 text-slate-400 hover:border-rose-400/40 hover:text-rose-300"
                        title="Remove source"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <p className="text-sm leading-relaxed text-slate-300">{selectedSource.summary}</p>

                    {selectedSource.concepts.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {selectedSource.concepts.map((c) => (
                          <span key={c} className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-cyan-200">
                            {c}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="grid gap-3 md:grid-cols-2">
                      {selectedSource.blueprint.principles.length > 0 && (
                        <div className="rounded-lg border border-white/10 bg-black/25 p-3">
                          <div className="mb-1.5 text-[11px] font-mono uppercase text-emerald-300">Core Principles</div>
                          <ul className="list-disc space-y-1 pl-4 text-xs text-slate-300">
                            {selectedSource.blueprint.principles.map((p, i) => <li key={i}>{p}</li>)}
                          </ul>
                        </div>
                      )}
                      {selectedSource.blueprint.pitfalls.length > 0 && (
                        <div className="rounded-lg border border-white/10 bg-black/25 p-3">
                          <div className="mb-1.5 text-[11px] font-mono uppercase text-amber-300">Pitfalls to Avoid</div>
                          <ul className="list-disc space-y-1 pl-4 text-xs text-slate-300">
                            {selectedSource.blueprint.pitfalls.map((p, i) => <li key={i}>{p}</li>)}
                          </ul>
                        </div>
                      )}
                    </div>

                    {selectedSource.blueprint.steps.length > 0 && (
                      <div className="rounded-lg border border-white/10 bg-black/25 p-3">
                        <div className="mb-1.5 text-[11px] font-mono uppercase text-cyan-300">Implementation Steps</div>
                        <ol className="list-decimal space-y-1 pl-4 text-xs text-slate-300">
                          {selectedSource.blueprint.steps.map((s, i) => <li key={i}>{s}</li>)}
                        </ol>
                      </div>
                    )}

                    {selectedSource.blueprint.codeOrConfig && (
                      <pre className="max-h-60 overflow-auto rounded-lg border border-white/10 bg-[#05080f] p-3 text-xs text-cyan-100">
                        <code>{selectedSource.blueprint.codeOrConfig}</code>
                      </pre>
                    )}

                    {selectedSource.citations.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[11px] font-mono uppercase text-slate-400">Cited Web Sources</div>
                        <div className="flex flex-wrap gap-2">
                          {selectedSource.citations.map((c) => (
                            <a
                              key={c.url}
                              href={c.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-cyan-300 hover:border-cyan-400/50"
                            >
                              <ExternalLink className="h-3 w-3" />
                              {c.title || new URL(c.url).hostname}
                            </a>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Self-Check & Mastery Verification */}
                    <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/[0.04] p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono uppercase text-emerald-300">Comprehension Check</span>
                        <span className="text-[11px] text-slate-400">Verified {selectedSource.verifiedCount}×</span>
                      </div>
                      {selectedSource.quiz[0] ? (
                        <>
                          <p className="text-xs font-medium text-white">{selectedSource.quiz[0].question}</p>
                          <div className="flex gap-2">
                            <input
                              value={quizAnswer}
                              onChange={(e) => setQuizAnswer(e.target.value)}
                              placeholder="Type your explanation to test understanding…"
                              className="flex-1 rounded-md border border-white/15 bg-[#070c14] px-3 py-1.5 text-xs text-white focus:border-emerald-400 focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleVerifyQuiz(selectedSource, selectedSource.quiz[0])}
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-400 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-300"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" /> Verify
                            </button>
                          </div>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleVerifyQuiz(selectedSource)}
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-400 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-300"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Mark Understood
                        </button>
                      )}
                      {quizFeedback && (
                        <div className={`text-xs ${quizFeedback.passed ? 'text-emerald-300' : 'text-amber-300'}`}>
                          Score {quizFeedback.score}/100: {quizFeedback.feedback}
                        </div>
                      )}
                    </div>
                  </article>
                )}

                {/* Implementation Studio */}
                <form onSubmit={(e) => void handleImplement(e)} className="rounded-xl border border-cyan-500/25 bg-[#0b1320] p-5 space-y-3">
                  <div>
                    <h3 className="text-base font-semibold text-white">Implementation Studio</h3>
                    <p className="text-xs text-slate-400">
                      Turn Dhiyami&apos;s learned books, docs, web research, and cross-AI syntheses into concrete, ready-to-build code and architecture.
                    </p>
                  </div>
                  <div className="grid gap-3 md:grid-cols-3">
                    <input
                      value={implGoal}
                      onChange={(e) => setImplGoal(e.target.value)}
                      placeholder="What should Dhiyami architect & implement?"
                      className="md:col-span-2 rounded-lg border border-white/15 bg-[#070c14] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                    />
                    <input
                      value={implStack}
                      onChange={(e) => setImplStack(e.target.value)}
                      placeholder="Stack (e.g. Node + TS + Postgres)"
                      className="rounded-lg border border-white/15 bg-[#070c14] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={busy || !implGoal.trim()}
                      className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                    >
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Code2 className="h-4 w-4" />}
                      Generate Implementation Plan
                    </button>
                  </div>

                  {implPlan && (
                    <div className="mt-3 rounded-lg border border-white/10 bg-[#05080f] p-4 space-y-2">
                      {implUsedSources.length > 0 && (
                        <div className="text-[11px] text-cyan-300">
                          Grounded in: {implUsedSources.map((s) => s.title).join(' · ')}
                        </div>
                      )}
                      <div className="prose prose-invert prose-sm max-w-none">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{implPlan}</ReactMarkdown>
                      </div>
                    </div>
                  )}
                </form>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
