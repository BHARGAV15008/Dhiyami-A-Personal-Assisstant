import {
  BookOpen,
  FileText,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { AppStatePayload, KbDocument, MemoryItem } from '../../shared/types';
import { api } from '../api';
import { formatShortTimestamp } from './StatusText';

interface KnowledgeMemoryViewProps {
  kbDocs: KbDocument[];
  memories: MemoryItem[];
  onStateUpdate: (next: AppStatePayload) => void;
  onToast: (text: string, tone?: 'ok' | 'error') => void;
}

interface SearchHit {
  chunkId: string;
  docId: string;
  filename: string;
  excerpt: string;
  score: number;
  matchedTerms: string[];
}

const MEMORY_CATEGORIES = ['preference', 'fact', 'goal', 'routine', 'person'] as const;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function KnowledgeMemoryView({
  kbDocs,
  memories,
  onStateUpdate,
  onToast,
}: KnowledgeMemoryViewProps) {
  const [tab, setTab] = useState<'kb' | 'memory'>('kb');

  // Knowledge Base state
  const [kbTitle, setKbTitle] = useState('');
  const [kbFilename, setKbFilename] = useState('');
  const [kbTags, setKbTags] = useState('');
  const [kbContent, setKbContent] = useState('');
  const [kbBusy, setKbBusy] = useState(false);
  const [kbError, setKbError] = useState<string | null>(null);
  const [kbSearchQuery, setKbSearchQuery] = useState('');
  const [kbSearching, setKbSearching] = useState(false);
  const [kbHits, setKbHits] = useState<SearchHit[] | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Memory state
  const [memContent, setMemContent] = useState('');
  const [memCategory, setMemCategory] = useState<string>('preference');
  const [memPinned, setMemPinned] = useState(false);
  const [memBusy, setMemBusy] = useState(false);
  const [memError, setMemError] = useState<string | null>(null);
  const [memSearch, setMemSearch] = useState('');
  const [memCatFilter, setMemCatFilter] = useState<string>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [editingCat, setEditingCat] = useState('preference');

  const totalChunks = useMemo(
    () => kbDocs.reduce((sum, doc) => sum + (doc.chunkCount || doc.chunks?.length || 0), 0),
    [kbDocs]
  );

  const filteredMemories = useMemo(() => {
    const q = memSearch.trim().toLowerCase();
    return [...memories]
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return b.createdAt.localeCompare(a.createdAt);
      })
      .filter((m) => {
        if (memCatFilter !== 'all' && m.category !== memCatFilter) return false;
        if (!q) return true;
        return (
          m.content.toLowerCase().includes(q) ||
          m.category.toLowerCase().includes(q) ||
          m.source.toLowerCase().includes(q)
        );
      });
  }, [memories, memCatFilter, memSearch]);

  const handleFilePick = async (file: File | undefined) => {
    if (!file) return;
    setKbError(null);
    if (file.size > 512 * 1024) {
      setKbError('Text files must be under 512 KB.');
      return;
    }
    try {
      const text = await file.text();
      setKbFilename(file.name);
      if (!kbTitle.trim()) {
        setKbTitle(file.name.replace(/\.[^.]+$/, ''));
      }
      setKbContent(text);
    } catch {
      setKbError('Could not read the selected file.');
    }
  };

  const handleAddKbDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    setKbError(null);
    const trimmed = kbContent.trim();
    if (!trimmed) {
      setKbError('Paste document text or choose a text file to index.');
      return;
    }
    setKbBusy(true);
    try {
      const title = kbTitle.trim() || kbFilename.trim() || 'Untitled note';
      const tags = kbTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await api.addKbDoc({
        title,
        filename: kbFilename.trim() || `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`,
        content: trimmed,
        tags,
      });
      onStateUpdate(res.state);
      setKbTitle('');
      setKbFilename('');
      setKbTags('');
      setKbContent('');
      onToast(`Indexed ${res.doc.chunkCount} chunk${res.doc.chunkCount === 1 ? '' : 's'} into Knowledge Base.`);
    } catch (err) {
      setKbError(err instanceof Error ? err.message : 'Failed to index document.');
    } finally {
      setKbBusy(false);
    }
  };

  const handleSearchKb = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = kbSearchQuery.trim();
    if (!q) {
      setKbHits(null);
      return;
    }
    setKbSearching(true);
    setKbError(null);
    try {
      const res = await api.searchKb(q, 6);
      setKbHits(res.hits);
    } catch (err) {
      setKbError(err instanceof Error ? err.message : 'Knowledge Base search failed.');
    } finally {
      setKbSearching(false);
    }
  };

  const handleDeleteKbDoc = async (id: string) => {
    try {
      const res = await api.deleteKbDoc(id);
      onStateUpdate(res.state);
      if (kbHits) {
        setKbHits(kbHits.filter((h) => h.docId !== id));
      }
      onToast('Document removed from Knowledge Base.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not delete document.', 'error');
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    setMemError(null);
    const trimmed = memContent.trim();
    if (!trimmed) {
      setMemError('Enter a fact, preference, or goal to remember.');
      return;
    }
    setMemBusy(true);
    try {
      const res = await api.addMemory({
        content: trimmed,
        category: memCategory,
        pinned: memPinned,
      });
      onStateUpdate(res.state);
      setMemContent('');
      setMemPinned(false);
      onToast('Memory saved securely.');
    } catch (err) {
      setMemError(err instanceof Error ? err.message : 'Could not save memory.');
    } finally {
      setMemBusy(false);
    }
  };

  const handleTogglePin = async (item: MemoryItem) => {
    try {
      const res = await api.updateMemory(item.id, { pinned: !item.pinned });
      onStateUpdate(res.state);
      onToast(item.pinned ? 'Memory unpinned.' : 'Memory pinned for every chat.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update memory.', 'error');
    }
  };

  const handleSaveEdit = async (id: string) => {
    setMemError(null);
    try {
      const res = await api.updateMemory(id, {
        content: editingText.trim(),
        category: editingCat,
      });
      onStateUpdate(res.state);
      setEditingId(null);
      onToast('Memory updated.');
    } catch (err) {
      setMemError(err instanceof Error ? err.message : 'Could not update memory.');
    }
  };

  const handleDeleteMemory = async (id: string) => {
    try {
      const res = await api.deleteMemory(id);
      onStateUpdate(res.state);
      onToast('Memory removed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not delete memory.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Knowledge &amp; memory
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Index local reference documents for grounded search and curate pinned facts Dhiyami remembers across chats.
          </p>
        </div>

        <div className="flex w-fit items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/70">
          <button
            type="button"
            onClick={() => setTab('kb')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'kb'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-[#10161d] dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            Knowledge Base
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">{kbDocs.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('memory')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'memory'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-[#10161d] dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Pin className="h-3.5 w-3.5" aria-hidden="true" />
            Long-Term Memory
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">{memories.length}</span>
          </button>
        </div>
      </div>

      {tab === 'kb' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Index form */}
          <form
            onSubmit={handleAddKbDoc}
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-[#10161d]"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Add reference document
              </h3>
              <input
                ref={fileInputRef}
                type="file"
                accept=".md,.txt,.json,.csv,.log,.yml,.yaml"
                className="hidden"
                onChange={(e) => {
                  void handleFilePick(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Load file
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label htmlFor="kb-title" className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Title
                </label>
                <input
                  id="kb-title"
                  type="text"
                  value={kbTitle}
                  onChange={(e) => setKbTitle(e.target.value)}
                  placeholder="e.g., Incident Runbook"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label htmlFor="kb-tags" className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Tags (comma-separated)
                </label>
                <input
                  id="kb-tags"
                  type="text"
                  value={kbTags}
                  onChange={(e) => setKbTags(e.target.value)}
                  placeholder="ops, security, onboarding"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label htmlFor="kb-content" className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Document text
                </label>
                <textarea
                  id="kb-content"
                  rows={7}
                  value={kbContent}
                  onChange={(e) => setKbContent(e.target.value)}
                  placeholder="Paste notes, markdown, policies, or load a .md/.txt/.json/.csv/.log file…"
                  className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            {kbError && (
              <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                {kbError}
              </p>
            )}

            <button
              type="submit"
              disabled={kbBusy}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-cyan-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-cyan-800 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {kbBusy ? 'Indexing…' : 'Index into Knowledge Base'}
            </button>
          </form>

          {/* Search & indexed docs */}
          <div className="space-y-5 lg:col-span-7">
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]">
              <form onSubmit={handleSearchKb} className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <label htmlFor="kb-search" className="sr-only">
                    Search indexed documents
                  </label>
                  <input
                    id="kb-search"
                    type="search"
                    value={kbSearchQuery}
                    onChange={(e) => setKbSearchQuery(e.target.value)}
                    placeholder="Test RAG retrieval across indexed documents…"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  disabled={kbSearching}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                >
                  {kbSearching ? 'Searching…' : 'Search'}
                </button>
              </form>

              {kbHits !== null && (
                <div className="mt-4 space-y-2.5 border-t border-slate-200 pt-4 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {kbHits.length === 0 ? 'No matching excerpts found' : `${kbHits.length} ranked excerpt${kbHits.length === 1 ? '' : 's'}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setKbHits(null);
                        setKbSearchQuery('');
                      }}
                      className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                    >
                      Clear
                    </button>
                  </div>
                  {kbHits.map((hit) => (
                    <div
                      key={hit.chunkId}
                      className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-mono font-medium text-cyan-800 dark:text-cyan-300">
                          {hit.filename}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">
                          score {hit.score.toFixed(2)}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                        {hit.excerpt}
                      </p>
                      {hit.matchedTerms.length > 0 && (
                        <p className="mt-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          Matched: {hit.matchedTerms.join(', ')}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Indexed documents
                </h3>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {kbDocs.length} {kbDocs.length === 1 ? 'doc' : 'docs'} · {totalChunks} {totalChunks === 1 ? 'chunk' : 'chunks'}
                </span>
              </div>
              {kbDocs.length === 0 ? (
                <div className="px-6 py-10 text-center">
                  <FileText className="mx-auto h-6 w-6 text-slate-400" aria-hidden="true" />
                  <p className="mt-2 text-sm font-medium text-slate-800 dark:text-slate-200">
                    No documents indexed yet
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Add notes or files on the left so Dhiyami can ground answers in them automatically.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {kbDocs.map((doc) => (
                    <li key={doc.id} className="flex items-start justify-between gap-4 px-5 py-3.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                          {doc.title}
                        </p>
                        <p className="mt-0.5 truncate font-mono text-xs text-slate-500 dark:text-slate-400">
                          {doc.filename} · {doc.chunkCount} {doc.chunkCount === 1 ? 'chunk' : 'chunks'} · {formatBytes(doc.byteLength)} · {formatShortTimestamp(doc.createdAt)}
                        </p>
                        {doc.tags.length > 0 && (
                          <p className="mt-1 text-xs text-cyan-700 dark:text-cyan-400">
                            {doc.tags.join(' · ')}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteKbDoc(doc.id)}
                        aria-label={`Delete ${doc.title}`}
                        className="shrink-0 rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'memory' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleAddMemory}
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-[#10161d]"
          >
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Save long-term memory
            </h3>

            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
              <span>
                Safety guard active: passwords, API keys, card numbers, and medical records are automatically blocked.
              </span>
            </div>

            <div>
              <label htmlFor="mem-cat" className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                Category
              </label>
              <select
                id="mem-cat"
                value={memCategory}
                onChange={(e) => setMemCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {MEMORY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c.charAt(0).toUpperCase() + c.slice(1)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="mem-text" className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                Fact or preference
              </label>
              <textarea
                id="mem-text"
                rows={4}
                value={memContent}
                onChange={(e) => setMemContent(e.target.value)}
                placeholder="e.g., Prefer concise TypeScript examples with strict typing."
                className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={memPinned}
                onChange={(e) => setMemPinned(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-cyan-700 focus:ring-cyan-600"
              />
              Pin so it is always injected into Assistant context
            </label>

            {memError && (
              <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                {memError}
              </p>
            )}

            <button
              type="submit"
              disabled={memBusy}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-cyan-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-cyan-800 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {memBusy ? 'Saving…' : 'Save memory'}
            </button>
          </form>

          <div className="space-y-4 lg:col-span-7">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <label htmlFor="mem-search" className="sr-only">
                  Filter memories
                </label>
                <input
                  id="mem-search"
                  type="search"
                  value={memSearch}
                  onChange={(e) => setMemSearch(e.target.value)}
                  placeholder="Search memories…"
                  className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-100"
                />
              </div>
              <select
                aria-label="Filter by category"
                value={memCatFilter}
                onChange={(e) => setMemCatFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-100"
              >
                <option value="all">All categories</option>
                {MEMORY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c.charAt(0).toUpperCase() + c.slice(1)}
                  </option>
                ))}
              </select>
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
              {filteredMemories.length === 0 ? (
                <div className="px-6 py-12 text-center">
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    No matching memories
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Say “Remember that…” in Assistant chat or add one on the left.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredMemories.map((item) => {
                    const isEditing = editingId === item.id;
                    return (
                      <li key={item.id} className="px-5 py-3.5">
                        {isEditing ? (
                          <div className="space-y-2.5">
                            <textarea
                              rows={2}
                              value={editingText}
                              onChange={(e) => setEditingText(e.target.value)}
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100"
                            />
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <select
                                value={editingCat}
                                onChange={(e) => setEditingCat(e.target.value)}
                                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                              >
                                {MEMORY_CATEGORIES.map((c) => (
                                  <option key={c} value={c}>
                                    {c.charAt(0).toUpperCase() + c.slice(1)}
                                  </option>
                                ))}
                              </select>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingId(null)}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                                >
                                  <X className="h-3 w-3" />
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleSaveEdit(item.id)}
                                  className="rounded-md bg-cyan-700 px-3 py-1 text-xs font-medium text-white hover:bg-cyan-800"
                                >
                                  Save
                                </button>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm text-slate-900 dark:text-slate-100">
                                {item.content}
                              </p>
                              <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                {item.pinned ? 'Pinned · ' : ''}
                                {item.category} · {item.source} · {formatShortTimestamp(item.createdAt)}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleTogglePin(item)}
                                aria-label={item.pinned ? 'Unpin memory' : 'Pin memory'}
                                className={`rounded-md p-1.5 transition-colors ${
                                  item.pinned
                                    ? 'text-cyan-700 hover:bg-cyan-50 dark:text-cyan-400 dark:hover:bg-cyan-950/40'
                                    : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                                }`}
                              >
                                {item.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingId(item.id);
                                  setEditingText(item.content);
                                  setEditingCat(item.category);
                                }}
                                aria-label="Edit memory"
                                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteMemory(item.id)}
                                aria-label="Delete memory"
                                className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
