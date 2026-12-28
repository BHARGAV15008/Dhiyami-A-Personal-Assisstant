import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Activity,
  AudioLines,
  BookOpen,
  BrainCircuit,
  Camera,
  CheckCircle2,
  Cpu,
  Database,
  FileScan,
  Folder,
  GitBranch,
  Globe,
  Hand,
  Layers,
  Lock,
  Monitor,
  Network,
  Play,
  Plus,
  RefreshCw,
  ScanLine,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Wrench,
  Zap,
} from 'lucide-react';
import { TaskScanner3D } from '../components/TaskScanner3D';
import { PcWorkspaceManager } from '../components/PcWorkspaceManager';
import { StartupLabPanel } from '../components/StartupLabPanel';
import { PentestBountyPanel } from '../components/PentestBountyPanel';

type UnifiedTab = 'diagrams' | 'pc' | 'startup' | 'pentest' | 'digitalisation' | 'memory' | 'security';

interface ArchLayer {
  id: string;
  name: string;
  tech: string;
  color: string;
  status: string;
}

interface FlowStep {
  id: string;
  name: string;
  detail: string;
}

interface ArchFlow {
  id: string;
  title: string;
  subtitle: string;
  color: string;
  route: string;
  steps: FlowStep[];
}

interface RunningServiceInfo {
  name: string;
  port: number;
  role: string;
  status: string;
}

interface ArchitectureSnapshot {
  counts: {
    digitalisedDocs: number;
    memoriesSaved: number;
    memoriesGlobal: number;
    kbDocs: number;
    kbChunks: number;
    roeScopes: number;
    securityAudits: number;
    recentActions: number;
    runningServices?: number;
  };
  runningServices?: RunningServiceInfo[];
  layers: ArchLayer[];
  flows: ArchFlow[];
}

interface DigitalisedEntity {
  type: string;
  value: string;
}

interface DigitalisedDoc {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  signature: string;
  entropy: number;
  histogram: number[];
  dimensions: { width: number; height: number } | null;
  engine: string;
  summary: string;
  text: string;
  entities: DigitalisedEntity[];
  indexedKbDocId: string | null;
  createdAt: string;
}

interface MemoryNode {
  id: string;
  content: string;
  category: 'preference' | 'person' | 'goal' | 'fact' | 'routine';
  scope: 'saved' | 'global';
  confidence: number;
  provenance: string;
  createdAt: string;
}

interface KbDoc {
  id: string;
  filename: string;
  charCount: number;
  chunksCount: number;
  createdAt: string;
}

interface KbHit {
  docId: string;
  filename: string;
  chunkIndex: number;
  score: number;
  snippet: string;
}

interface RecallResult {
  query: string;
  elapsedMs: number;
  steps: Array<{ stage: string; label: string; hits: number; status: 'hit' | 'miss' | 'skipped' }>;
  answer: string;
  model: string;
}

interface RoeScope {
  id: string;
  target: string;
  cidrOrHost: string;
  allowedPorts: number[];
  note: string;
  createdAt: string;
}

interface SecurityAudit {
  id: string;
  action: string;
  target: string;
  inScope: boolean;
  badge: string;
  prevHash: string;
  entryHash: string;
  createdAt: string;
}

const CAT_COLORS: Record<MemoryNode['category'], string> = {
  preference: '#6366f1',
  person: '#22d3ee',
  goal: '#10b981',
  fact: '#f59e0b',
  routine: '#ec4899',
};

function apiHeaders(json = false): Record<string, string> {
  const h: Record<string, string> = {};
  const tok = typeof window !== 'undefined' ? window.localStorage.getItem('dhiyami_token') : null;
  if (tok) h.Authorization = `Bearer ${tok}`;
  if (json) h['Content-Type'] = 'application/json';
  return h;
}

export function UnifiedStudioPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<UnifiedTab>('diagrams');

  // Architecture & diagrams
  const [arch, setArch] = useState<ArchitectureSnapshot | null>(null);
  const [selectedLayerId, setSelectedLayerId] = useState<string>('L3-Intelligence');
  const [selectedFlowId, setSelectedFlowId] = useState<string>('voice-neural-loop');
  const [selectedStepIdx, setSelectedStepIdx] = useState<number>(0);

  // Digitalisation state
  const [digiDocs, setDigiDocs] = useState<DigitalisedDoc[]>([]);
  const [selectedDigi, setSelectedDigi] = useState<DigitalisedDoc | null>(null);
  const [digiBusy, setDigiBusy] = useState(false);
  const [indexOnUpload, setIndexOnUpload] = useState(true);
  const [digiStatus, setDigiStatus] = useState<string | null>(null);
  const [rawFilename, setRawFilename] = useState('architecture-notes.md');
  const [rawText, setRawText] = useState('');
  const [captureMode, setCaptureMode] = useState<'camera' | 'screen' | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Memory & Knowledge state
  const [memories, setMemories] = useState<MemoryNode[]>([]);
  const [selectedMemId, setSelectedMemId] = useState<string | null>(null);
  const [memContent, setMemContent] = useState('');
  const [memCategory, setMemCategory] = useState<MemoryNode['category']>('fact');
  const [memScope, setMemScope] = useState<'saved' | 'global'>('saved');
  const [memError, setMemError] = useState<string | null>(null);
  const [memSearch, setMemSearch] = useState('');

  const [kbDocs, setKbDocs] = useState<KbDoc[]>([]);
  const [kbFilename, setKbFilename] = useState('system-notes.md');
  const [kbText, setKbText] = useState('');
  const [kbQuery, setKbQuery] = useState('');
  const [kbHits, setKbHits] = useState<KbHit[]>([]);
  const [kbStatus, setKbStatus] = useState<string | null>(null);

  const [recallQuery, setRecallQuery] = useState('');
  const [recallLoading, setRecallLoading] = useState(false);
  const [recallResult, setRecallResult] = useState<RecallResult | null>(null);

  // Security ROE & Hash Audit state
  const [roeScopes, setRoeScopes] = useState<RoeScope[]>([]);
  const [audits, setAudits] = useState<SecurityAudit[]>([]);
  const [roeTarget, setRoeTarget] = useState('');
  const [roeNote, setRoeNote] = useState('');
  const [probeTarget, setProbeTarget] = useState('127.0.0.1');
  const [probeAction, setProbeAction] = useState('port_scan_check');
  const [lastAudit, setLastAudit] = useState<SecurityAudit | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [archR, digiR, memR, kbR, roeR, audR] = await Promise.all([
        fetch('/v1/aura/architecture', { headers: apiHeaders() }),
        fetch('/v1/aura/digitalisation/scan', { headers: apiHeaders() }),
        fetch('/v1/aura/memories', { headers: apiHeaders() }),
        fetch('/v1/aura/kb', { headers: apiHeaders() }),
        fetch('/v1/aura/security/roe', { headers: apiHeaders() }),
        fetch('/v1/aura/security/audits', { headers: apiHeaders() }),
      ]);
      if (archR.ok) setArch(await archR.json());
      if (digiR.ok) {
        const d = await digiR.json();
        const docs: DigitalisedDoc[] = d.docs || [];
        setDigiDocs(docs);
        setSelectedDigi((prev) => prev || docs[0] || null);
      }
      if (memR.ok) {
        const m = await memR.json();
        setMemories(m.memories || []);
      }
      if (kbR.ok) {
        const k = await kbR.json();
        setKbDocs(k.documents || []);
      }
      if (roeR.ok) {
        const r = await roeR.json();
        setRoeScopes(r.scopes || []);
      }
      if (audR.ok) {
        const a = await audR.json();
        setAudits(a.audits || []);
      }
    } catch {
      // Keep current state when reconnecting
    }
  }, []);

  useEffect(() => {
    void loadAll();
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch('/v1/aura/architecture', { headers: apiHeaders() });
        if (res.ok) setArch(await res.json());
      } catch { }
    }, 4000);
    return () => {
      window.clearInterval(timer);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [loadAll]);

  // Digitalisation handlers
  const uploadScanFile = async (file: File) => {
    setDigiBusy(true);
    setDigiStatus(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('indexToKb', String(indexOnUpload));
      const res = await fetch('/v1/aura/digitalisation/scan', {
        method: 'POST',
        headers: apiHeaders(),
        body: fd,
      });
      const json = await res.json();
      if (res.ok && json.doc) {
        setSelectedDigi(json.doc);
        setDigiStatus(`Scanned ${json.doc.filename} via ${json.doc.engine} (${json.doc.entropy} bits/byte).`);
        await loadAll();
      } else {
        setDigiStatus(json.detail || 'Scan failed.');
      }
    } finally {
      setDigiBusy(false);
    }
  };

  const scanRawPayload = async () => {
    if (!rawText.trim()) return;
    setDigiBusy(true);
    setDigiStatus(null);
    try {
      const res = await fetch('/v1/aura/digitalisation/scan', {
        method: 'POST',
        headers: apiHeaders(true),
        body: JSON.stringify({
          filename: rawFilename || 'field-capture.md',
          mimeType: rawFilename.endsWith('.csv') ? 'text/csv' : 'text/markdown',
          text: rawText,
          indexToKb: indexOnUpload,
        }),
      });
      const json = await res.json();
      if (res.ok && json.doc) {
        setSelectedDigi(json.doc);
        setRawText('');
        setDigiStatus(`Digitalised ${json.doc.filename} (${json.doc.entities.length} entities).`);
        await loadAll();
      }
    } finally {
      setDigiBusy(false);
    }
  };

  const startCapture = async (kind: 'camera' | 'screen') => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    try {
      const stream =
        kind === 'camera'
          ? await navigator.mediaDevices.getUserMedia({ video: true })
          : await navigator.mediaDevices.getDisplayMedia({ video: true });
      streamRef.current = stream;
      setCaptureMode(kind);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);
    } catch {
      setDigiStatus(`Could not open ${kind} capture stream.`);
    }
  };

  const snapAndScan = async () => {
    const vid = videoRef.current;
    if (!vid) return;
    const canvas = document.createElement('canvas');
    canvas.width = vid.videoWidth || 1280;
    canvas.height = vid.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/png');
    streamRef.current?.getTracks().forEach((t) => t.stop());
    setCaptureMode(null);

    setDigiBusy(true);
    try {
      const res = await fetch('/v1/aura/digitalisation/scan', {
        method: 'POST',
        headers: apiHeaders(true),
        body: JSON.stringify({
          filename: `${captureMode || 'capture'}-${Date.now()}.png`,
          mimeType: 'image/png',
          imageDataUrl: dataUrl,
          indexToKb: indexOnUpload,
        }),
      });
      const json = await res.json();
      if (res.ok && json.doc) {
        setSelectedDigi(json.doc);
        setDigiStatus(`Captured & scanned ${json.doc.filename}.`);
        await loadAll();
      }
    } finally {
      setDigiBusy(false);
    }
  };

  const deleteDigiDoc = async (id: string) => {
    await fetch(`/v1/aura/digitalisation/scan?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: apiHeaders(),
    });
    if (selectedDigi?.id === id) setSelectedDigi(null);
    await loadAll();
  };

  // Memory & Knowledge handlers
  const addMem = async () => {
    if (!memContent.trim()) return;
    setMemError(null);
    const res = await fetch('/v1/aura/memories', {
      method: 'POST',
      headers: apiHeaders(true),
      body: JSON.stringify({ content: memContent, category: memCategory, scope: memScope }),
    });
    const json = await res.json();
    if (!res.ok) {
      setMemError(json.error || json.detail || 'Blocked by memory policy.');
      return;
    }
    setMemContent('');
    await loadAll();
  };

  const removeMem = async (id: string) => {
    await fetch(`/v1/aura/memories?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: apiHeaders(),
    });
    if (selectedMemId === id) setSelectedMemId(null);
    await loadAll();
  };

  const ingestKb = async () => {
    if (!kbText.trim()) return;
    const res = await fetch('/v1/aura/kb', {
      method: 'POST',
      headers: apiHeaders(true),
      body: JSON.stringify({ filename: kbFilename || 'notes.md', content: kbText }),
    });
    const json = await res.json();
    if (res.ok) {
      setKbText('');
      setKbStatus(`Indexed ${json.document?.filename} into ${json.chunks} chunk(s).`);
      await loadAll();
    }
  };

  const searchKbNow = async () => {
    if (!kbQuery.trim()) return;
    const res = await fetch('/v1/aura/kb/search', {
      method: 'POST',
      headers: apiHeaders(true),
      body: JSON.stringify({ query: kbQuery, topK: 5 }),
    });
    if (res.ok) {
      const json = await res.json();
      setKbHits(json.hits || []);
      setKbStatus(json.fallbackMessage || `Found ${(json.hits || []).length} chunk hit(s).`);
    }
  };

  const runHybridRecall = async () => {
    if (!recallQuery.trim()) return;
    setRecallLoading(true);
    try {
      const res = await fetch('/v1/aura/recall', {
        method: 'POST',
        headers: apiHeaders(true),
        body: JSON.stringify({ query: recallQuery }),
      });
      if (res.ok) setRecallResult(await res.json());
    } finally {
      setRecallLoading(false);
    }
  };

  // ROE Security handlers
  const addScope = async () => {
    if (!roeTarget.trim()) return;
    const res = await fetch('/v1/aura/security/roe', {
      method: 'POST',
      headers: apiHeaders(true),
      body: JSON.stringify({ target: roeTarget, note: roeNote }),
    });
    if (res.ok) {
      setRoeTarget('');
      setRoeNote('');
      await loadAll();
    }
  };

  const runAudit = async () => {
    if (!probeTarget.trim()) return;
    const res = await fetch('/v1/aura/security/audit', {
      method: 'POST',
      headers: apiHeaders(true),
      body: JSON.stringify({ action: probeAction, target: probeTarget }),
    });
    if (res.ok) {
      const json = await res.json();
      setLastAudit(json.audit);
      await loadAll();
    }
  };

  const activeFlow = useMemo(
    () => (arch?.flows || []).find((f) => f.id === selectedFlowId) || arch?.flows?.[0] || null,
    [arch, selectedFlowId],
  );

  const activeLayer = useMemo(
    () => (arch?.layers || []).find((l) => l.id === selectedLayerId) || arch?.layers?.[0] || null,
    [arch, selectedLayerId],
  );

  const filteredMems = useMemo(() => {
    const q = memSearch.trim().toLowerCase();
    if (!q) return memories;
    return memories.filter((m) => m.content.toLowerCase().includes(q) || m.category.toLowerCase().includes(q));
  }, [memories, memSearch]);

  const memGraphNodes = useMemo(() => {
    const cx = 310;
    const cy = 165;
    return filteredMems.slice(0, 14).map((m, idx) => {
      const total = Math.max(1, Math.min(14, filteredMems.length));
      const ang = (idx / total) * Math.PI * 2 - Math.PI / 2;
      const r = m.scope === 'global' ? 128 : 88;
      return { ...m, x: cx + Math.cos(ang) * r, y: cy + Math.sin(ang) * r };
    });
  }, [filteredMems]);

  const selectedMem = memories.find((m) => m.id === selectedMemId) || null;

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-6 text-slate-100 space-y-5">
      {/* Unified Header */}
      <div className="rounded-2xl border border-cyan-500/25 bg-slate-950/85 p-5 shadow-xl backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-widest text-cyan-300">
              <Sparkles className="h-3.5 w-3.5" />
              Dhiyami × AURA Unified Platform
            </div>
            <h1 className="mt-1 text-xl md:text-2xl font-bold text-white">
              Unified Studio — Architecture Diagrams, Digitalisation, Memory &amp; Security
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              Combined capabilities from Assistant &amp; Dhiyami: interactive system flowcharts, how each engine works,
              entropy file/camera scanner, dual-scope Memory + Web + AI recall, BM25 RAG, and SHA-256 ROE audit chains.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/dhiyami')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/25"
            >
              <AudioLines className="h-3.5 w-3.5" /> Dhiyami Voice &amp; 3D Orb
            </button>
            <button
              type="button"
              onClick={() => navigate('/gestures')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25"
            >
              <Hand className="h-3.5 w-3.5" /> All Gestures &amp; Setup
            </button>
            <button
              type="button"
              onClick={() => navigate('/dhiyami?gestures=1')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25"
            >
              <Hand className="h-3.5 w-3.5" /> Hand Gesture OS Control
            </button>
            <button
              type="button"
              onClick={() => navigate('/ops')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25"
            >
              <Wrench className="h-3.5 w-3.5" /> Ops Center
            </button>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-300 hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Sync Live State
            </button>
          </div>
        </div>

        {/* Unified live telemetry strip */}
        {arch?.counts && (
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs">
            {[
              ['Saved Memories', arch.counts.memoriesSaved ?? 0, 'text-indigo-300'],
              ['Global Memories', arch.counts.memoriesGlobal ?? 0, 'text-cyan-300'],
              ['KB Documents / Chunks', `${arch.counts.kbDocs ?? 0} / ${arch.counts.kbChunks ?? 0}`, 'text-emerald-300'],
              ['Digitalised Docs', arch.counts.digitalisedDocs ?? 0, 'text-amber-300'],
              ['ROE Allowed Scopes', arch.counts.roeScopes ?? 0, 'text-purple-300'],
              ['SHA-256 Audit Blocks', arch.counts.securityAudits ?? 0, 'text-rose-300'],
            ].map(([lbl, val, cls]) => (
              <div key={String(lbl)} className="rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">{lbl}</div>
                <div className={`mt-0.5 text-sm font-mono font-semibold ${cls}`}>{val}</div>
              </div>
            ))}
          </div>
        )}

        {/* Unified studio navigation tabs */}
        <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-800/80 pt-3">
          {(
            [
              ['diagrams', 'Visualization Diagrams & How It Works', GitBranch],
              ['pc', 'PC Files, Windows & System', Folder],
              ['startup', 'Startup Lab (AI/ML & Sec)', ShieldAlert],
              ['pentest', 'Pentest, Bug Bounty & Books', BookOpen],
              ['digitalisation', 'Digitalisation & Entropy Scanner', FileScan],
              ['memory', 'Living Memory + Web/AI + KB RAG', BrainCircuit],
              ['security', 'ROE Security & Hash Audit Chain', ShieldCheck],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition border ${tab === id
                  ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-100 shadow-lg'
                  : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: INTERACTIVE ARCHITECTURE DIAGRAMS & HOW THEY WORK */}
      {tab === 'diagrams' && arch && (
        <div className="space-y-5">
          {/* Live Running Services Strip (strictly active & running, not stopped) */}
          {(arch.runningServices || []).length > 0 && (
            <div className="rounded-2xl border border-emerald-500/30 bg-slate-950/85 p-4">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-200">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  Live Running Services &amp; Engines ({arch.runningServices!.length} active)
                </div>
                <span className="text-[10px] font-mono text-slate-400">
                  Only live running processes &amp; services shown (stopped filtered out)
                </span>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                {arch.runningServices!.map((svc) => (
                  <div
                    key={svc.port}
                    className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 flex flex-col gap-0.5"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-xs font-semibold text-white">{svc.name}</span>
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9px] text-emerald-300">
                        :{svc.port} RUNNING
                      </span>
                    </div>
                    <div className="truncate text-[10px] text-slate-400">{svc.role}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 5-Layer Unified Interactive Architecture Flowchart */}
          <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
            <div className="rounded-2xl border border-slate-800 bg-slate-950/85 p-5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                    <Layers className="h-4 w-4 text-cyan-400" />
                    Unified 5-Layer System Architecture Diagram
                  </h2>
                  <p className="text-xs text-slate-400">
                    Click any architectural layer to trace live data &amp; component execution flow.
                  </p>
                </div>
                <span className="rounded-full bg-emerald-500/15 border border-emerald-500/40 px-2.5 py-0.5 text-[10px] font-mono text-emerald-300">
                  LIVE SYNCED
                </span>
              </div>

              <div className="space-y-2.5">
                {(arch.layers || []).map((layer, idx) => {
                  const isSel = selectedLayerId === layer.id;
                  return (
                    <div key={layer.id} className="relative">
                      <button
                        type="button"
                        onClick={() => setSelectedLayerId(layer.id)}
                        className={`w-full text-left rounded-xl border p-3.5 transition ${isSel
                            ? 'bg-slate-900 border-cyan-400/60 shadow-lg'
                            : 'bg-slate-900/50 border-slate-800 hover:border-slate-700'
                          }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <span
                              className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[11px] font-mono font-bold text-slate-950"
                              style={{ backgroundColor: layer.color }}
                            >
                              L{idx + 1}
                            </span>
                            <div>
                              <div className="text-xs font-semibold text-white">{layer.name}</div>
                              <div className="text-[11px] text-slate-400">{layer.tech}</div>
                            </div>
                          </div>
                          <span className="text-[10px] font-mono uppercase text-emerald-400">
                            {layer.status}
                          </span>
                        </div>
                      </button>
                      {idx < (arch.layers || []).length - 1 && (
                        <div className="mx-auto my-0.5 h-3 w-0.5 bg-gradient-to-b from-cyan-400/70 to-indigo-400/20" />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Interactive "How Each Unified Pipeline Works" Diagram */}
            <div className="rounded-2xl border border-slate-800 bg-slate-950/85 p-5 flex flex-col gap-4">
              <div>
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Activity className="h-4 w-4 text-sky-400" />
                  How Each Unified Capability Works
                </h2>
                <p className="text-xs text-slate-400">
                  Select a subsystem below to inspect its interactive pipeline diagram &amp; execution logic.
                </p>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(arch.flows || []).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setSelectedFlowId(f.id);
                      setSelectedStepIdx(0);
                    }}
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${selectedFlowId === f.id
                        ? 'border-sky-400/60 bg-sky-500/20 text-white'
                        : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
                      }`}
                  >
                    {f.title}
                  </button>
                ))}
              </div>

              {activeFlow && (
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-white">{activeFlow.title}</div>
                      <div className="text-[11px] text-slate-400">{activeFlow.subtitle}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeFlow.route === '/unified') setTab('memory');
                        else navigate(activeFlow.route);
                      }}
                      className="shrink-0 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-[10px] font-medium text-cyan-200 hover:bg-cyan-500/25"
                    >
                      Open Live
                    </button>
                  </div>

                  {/* Interactive Horizontal / Step Flow Diagram */}
                  <div className="space-y-2">
                    {activeFlow.steps.map((st, idx) => {
                      const active = selectedStepIdx === idx;
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => setSelectedStepIdx(idx)}
                          className={`w-full text-left rounded-lg border p-2.5 transition ${active
                              ? 'border-cyan-400/60 bg-slate-950/90'
                              : 'border-slate-800/80 bg-slate-950/40 hover:border-slate-700'
                            }`}
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-mono font-bold text-slate-950"
                              style={{ backgroundColor: activeFlow.color }}
                            >
                              {idx + 1}
                            </span>
                            <span className="text-xs font-medium text-white">{st.name}</span>
                          </div>
                          {active && (
                            <p className="mt-1.5 pl-7 text-[11px] leading-relaxed text-slate-300">
                              {st.detail}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {activeLayer && (
                    <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 text-[11px] text-slate-300">
                      <span className="font-semibold text-cyan-300">Focused Layer ({activeLayer.id}): </span>
                      {activeLayer.tech}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Live 3D Big Bang System Universe embedded right inside Diagrams view */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/85 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Network className="h-4 w-4 text-cyan-400" />
                  Live 3D Big Bang System Universe &amp; Dependency Impact Map
                </h2>
                <p className="text-xs text-slate-400">
                  Real OS processes, running software icons, 360° camera views, peak zoom Needs/Pros/Cons, and Red/Yellow/Green impact links.
                </p>
              </div>
            </div>
            <TaskScanner3D mode="compute" topology="constellation" activeTask="unified-studio" />
          </div>
        </div>
      )}

      {/* TAB 2: DIGITALISATION & BINARY ENTROPY SCANNER */}
      {tab === 'digitalisation' && (
        <div className="grid gap-5 lg:grid-cols-[1.05fr_1fr]">
          <div className="rounded-2xl border border-slate-800 bg-slate-950/85 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <ScanLine className="h-4 w-4 text-amber-400" />
                  Multi-Format Digitalisation, OCR &amp; Forensics Scanner
                </h2>
                <p className="text-xs text-slate-400">
                  Drop PNG, JPEG, PDF, DOCX, Markdown, CSV, JSON, or binaries — or scan live Camera / Screen frames.
                </p>
              </div>
              <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={indexOnUpload}
                  onChange={(e) => setIndexOnUpload(e.target.checked)}
                />
                Auto-index to KB RAG
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-dashed border-amber-500/50 bg-amber-500/10 px-4 py-2.5 text-xs font-medium text-amber-200 hover:bg-amber-500/20">
                <Upload className="h-3.5 w-3.5" />
                {digiBusy ? 'Scanning...' : 'Upload Any File'}
                <input
                  type="file"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void uploadScanFile(f);
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => void startCapture('camera')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 hover:border-cyan-400"
              >
                <Camera className="h-3.5 w-3.5 text-cyan-400" /> Camera Scan
              </button>
              <button
                type="button"
                onClick={() => void startCapture('screen')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 hover:border-cyan-400"
              >
                <Monitor className="h-3.5 w-3.5 text-cyan-400" /> Screen Scan
              </button>
            </div>

            {captureMode && (
              <div className="rounded-xl border border-cyan-500/40 bg-slate-900 p-3 space-y-2">
                <video ref={videoRef} className="w-full max-h-56 rounded-lg bg-black object-contain" muted playsInline />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void snapAndScan()}
                    className="rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950"
                  >
                    Capture &amp; Scan Frame
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      streamRef.current?.getTracks().forEach((t) => t.stop());
                      setCaptureMode(null);
                    }}
                    className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-slate-300"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-2 pt-2 border-t border-slate-800/80">
              <div className="flex gap-2">
                <input
                  value={rawFilename}
                  onChange={(e) => setRawFilename(e.target.value)}
                  placeholder="Filename (e.g. proposal.md)"
                  className="flex-1 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => void scanRawPayload()}
                  disabled={digiBusy || !rawText.trim()}
                  className="rounded-xl bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-40"
                >
                  Digitalise Text
                </button>
              </div>
              <textarea
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                rows={4}
                placeholder="Paste raw markdown, logs, receipts, CSV, or technical notes to extract entities & entropy..."
                className="w-full rounded-xl border border-slate-800 bg-slate-900 p-3 text-xs text-white"
              />
            </div>

            {digiStatus && (
              <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-200">
                {digiStatus}
              </div>
            )}

            {/* Scanned documents list */}
            <div className="space-y-1.5 max-h-60 overflow-y-auto">
              <div className="text-[11px] font-semibold text-slate-400">
                Scanned Artifacts ({digiDocs.length})
              </div>
              {digiDocs.map((d) => (
                <div
                  key={d.id}
                  onClick={() => setSelectedDigi(d)}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 cursor-pointer transition ${selectedDigi?.id === d.id
                      ? 'border-amber-400/60 bg-slate-900'
                      : 'border-slate-800 bg-slate-900/40 hover:border-slate-700'
                    }`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-white">{d.filename}</div>
                    <div className="text-[10px] text-slate-400">
                      {d.signature} · {d.entropy} bits/B · {d.entities.length} entities
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void deleteDigiDoc(d.id);
                    }}
                    className="rounded p-1 text-slate-500 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Selected Artifact Entropy Histogram & Extracted Entities */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/85 p-5 space-y-4">
            {selectedDigi ? (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-white">{selectedDigi.filename}</div>
                    <div className="text-[11px] text-amber-300">{selectedDigi.signature}</div>
                  </div>
                  <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-mono text-emerald-300">
                    {selectedDigi.engine}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
                  <div className="rounded-lg border border-slate-800 bg-slate-900 p-2">
                    <div className="text-[10px] text-slate-400">SIZE</div>
                    <div className="text-white">{selectedDigi.sizeBytes} B</div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-900 p-2">
                    <div className="text-[10px] text-slate-400">SHANNON ENTROPY</div>
                    <div className="text-amber-300">{selectedDigi.entropy} / 8.0</div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-900 p-2">
                    <div className="text-[10px] text-slate-400">SHA-256</div>
                    <div className="truncate text-cyan-300">{selectedDigi.sha256.slice(0, 12)}...</div>
                  </div>
                </div>

                {/* 16-Bin Byte Histogram Visual */}
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                  <div className="mb-2 text-[11px] font-semibold text-slate-300">
                    16-Bin Byte Distribution Histogram (0x00 .. 0xFF)
                  </div>
                  <div className="flex h-20 items-end gap-1">
                    {selectedDigi.histogram.map((val, idx) => (
                      <div key={idx} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                        <div
                          className="w-full rounded-t bg-gradient-to-t from-amber-500 to-cyan-400 transition-all"
                          style={{ height: `${Math.max(4, Math.round(val * 100))}%` }}
                          title={`Bin ${idx.toString(16).toUpperCase()}: ${(val * 100).toFixed(0)}%`}
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Entities */}
                <div>
                  <div className="mb-1.5 text-[11px] font-semibold text-slate-300">
                    Extracted Entities ({selectedDigi.entities.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedDigi.entities.length === 0 && (
                      <span className="text-[11px] text-slate-500">No structured entities detected.</span>
                    )}
                    {selectedDigi.entities.map((ent, idx) => (
                      <span
                        key={idx}
                        className="rounded-full border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-0.5 text-[10px] text-cyan-200"
                      >
                        <b>{ent.type}:</b> {ent.value}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Text preview */}
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                  <div className="mb-1 text-[11px] font-semibold text-slate-300">Extracted Content</div>
                  <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap text-[11px] text-slate-300 font-mono">
                    {selectedDigi.text || '(Binary / non-textual artifact)'}
                  </pre>
                </div>
              </>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-slate-500">
                Upload a file, snapshot your camera/screen, or paste text to inspect binary signature, entropy &amp; entities.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: LIVING MEMORY NETWORK + HYBRID WEB/AI RECALL + BM25 KB RAG */}
      {tab === 'memory' && (
        <div className="space-y-5">
          {/* Hybrid Memory -> KB -> Web -> AI Recall Pipeline */}
          <div className="rounded-2xl border border-cyan-500/30 bg-slate-950/90 p-5 space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Globe className="h-4 w-4 text-emerald-400" />
                Hybrid Intelligence Recall (Saved Memory → Global Memory → BM25 KB → Web Search → Cloud AI)
              </h2>
              <p className="text-xs text-slate-400">
                Test how Dhiyami resolves any question across local memories first, then automatically searches the web and Cloud AI if absent.
              </p>
            </div>
            <div className="flex gap-2">
              <input
                value={recallQuery}
                onChange={(e) => setRecallQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void runHybridRecall()}
                placeholder="Ask anything (e.g. 'What architecture does Dhiyami use?' or 'Explain quantum computing')"
                className="flex-1 rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2 text-xs text-white"
              />
              <button
                type="button"
                onClick={() => void runHybridRecall()}
                disabled={recallLoading || !recallQuery.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 disabled:opacity-40"
              >
                <Zap className="h-3.5 w-3.5" />
                {recallLoading ? 'Resolving...' : 'Run 5-Tier Recall'}
              </button>
            </div>

            {recallResult && (
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  {recallResult.steps.map((st, idx) => (
                    <React.Fragment key={st.stage}>
                      <div
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${st.status === 'hit'
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                            : st.status === 'skipped'
                              ? 'border-slate-700 bg-slate-900 text-slate-500'
                              : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                          }`}
                      >
                        {st.label} ({st.status === 'hit' ? `${st.hits} hit` : st.status})
                      </div>
                      {idx < recallResult.steps.length - 1 && <span className="text-slate-600">→</span>}
                    </React.Fragment>
                  ))}
                  <span className="ml-auto font-mono text-[10px] text-cyan-300">
                    {recallResult.model} · {recallResult.elapsedMs}ms
                  </span>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3 text-xs leading-relaxed text-slate-200 whitespace-pre-wrap">
                  {recallResult.answer || 'No hits across tiers.'}
                </div>
              </div>
            )}
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            {/* Dual-Scope Living Memory Graph */}
            <div className="rounded-2xl border border-slate-800 bg-slate-950/85 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Dual-Scope Living Memory Graph (Saved &amp; Global)
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Outer ring = Global Memory, Inner ring = Saved Memory. Secrets &amp; card numbers are blocked in code.
                  </p>
                </div>
                <input
                  value={memSearch}
                  onChange={(e) => setMemSearch(e.target.value)}
                  placeholder="Filter..."
                  className="w-28 rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-xs text-white"
                />
              </div>

              {/* SVG Constellation Visualization */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-2 overflow-hidden">
                <svg viewBox="0 0 620 330" className="w-full h-56">
                  <circle cx="310" cy="165" r="88" fill="none" stroke="rgba(99,102,241,0.22)" strokeDasharray="4 4" />
                  <circle cx="310" cy="165" r="128" fill="none" stroke="rgba(34,211,238,0.22)" strokeDasharray="6 6" />
                  {memGraphNodes.map((n) => (
                    <g key={n.id} onClick={() => setSelectedMemId(n.id)} className="cursor-pointer">
                      <line
                        x1="310"
                        y1="165"
                        x2={n.x}
                        y2={n.y}
                        stroke={CAT_COLORS[n.category]}
                        strokeOpacity={selectedMemId === n.id ? 0.95 : 0.35}
                        strokeWidth={selectedMemId === n.id ? 2.2 : 1.2}
                      />
                      <circle
                        cx={n.x}
                        cy={n.y}
                        r={selectedMemId === n.id ? 11 : 8}
                        fill={CAT_COLORS[n.category]}
                        stroke={n.scope === 'global' ? '#22d3ee' : '#ffffff'}
                        strokeWidth={selectedMemId === n.id ? 2.5 : 1.2}
                      />
                      <text
                        x={n.x}
                        y={n.y + 18}
                        textAnchor="middle"
                        fill="#cbd5e1"
                        fontSize="9.5"
                      >
                        {n.content.slice(0, 18)}
                      </text>
                    </g>
                  ))}
                  <circle cx="310" cy="165" r="24" fill="#0ea5e9" fillOpacity="0.25" stroke="#38bdf8" strokeWidth="2" />
                  <text x="310" y="169" textAnchor="middle" fill="#e0f2fe" fontSize="10" fontWeight="bold">
                    CORE
                  </text>
                </svg>
              </div>

              {selectedMem && (
                <div className="rounded-xl border border-cyan-500/40 bg-slate-900 p-3 flex items-start justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold text-white">{selectedMem.content}</div>
                    <div className="mt-1 text-[10px] text-cyan-300">
                      Scope: {selectedMem.scope} · Category: {selectedMem.category} · Confidence: {selectedMem.confidence}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void removeMem(selectedMem.id)}
                    className="rounded p-1 text-rose-400 hover:bg-rose-500/15"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <div className="space-y-2 border-t border-slate-800/80 pt-3">
                <div className="flex gap-2">
                  <select
                    value={memScope}
                    onChange={(e) => setMemScope(e.target.value as 'saved' | 'global')}
                    className="rounded-lg border border-slate-800 bg-slate-900 px-2 py-1.5 text-xs text-white"
                  >
                    <option value="saved">Saved Memory</option>
                    <option value="global">Global Memory</option>
                  </select>
                  <select
                    value={memCategory}
                    onChange={(e) => setMemCategory(e.target.value as MemoryNode['category'])}
                    className="rounded-lg border border-slate-800 bg-slate-900 px-2 py-1.5 text-xs text-white"
                  >
                    <option value="fact">Fact</option>
                    <option value="preference">Preference</option>
                    <option value="goal">Goal</option>
                    <option value="person">Person</option>
                    <option value="routine">Routine</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void addMem()}
                    className="ml-auto inline-flex items-center gap-1 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <Plus className="h-3.5 w-3.5" /> Save Node
                  </button>
                </div>
                <input
                  value={memContent}
                  onChange={(e) => setMemContent(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void addMem()}
                  placeholder="Store a fact, preference, or global rule (raw secrets blocked automatically)..."
                  className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-white"
                />
                {memError && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-[11px] text-rose-200">
                    {memError}
                  </div>
                )}
              </div>
            </div>

            {/* BM25 Knowledge Base RAG */}
            <div className="rounded-2xl border border-slate-800 bg-slate-950/85 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-emerald-400" />
                    Personal Knowledge Base (BM25 + Phrase Boost RAG)
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    800-char overlapping chunks indexed locally and searched before Web/AI escalation.
                  </p>
                </div>
                <Database className="h-4 w-4 text-emerald-400" />
              </div>

              <div className="flex gap-2">
                <input
                  value={kbQuery}
                  onChange={(e) => setKbQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void searchKbNow()}
                  placeholder="Search indexed knowledge chunks..."
                  className="flex-1 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => void searchKbNow()}
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950"
                >
                  <Search className="h-3.5 w-3.5" /> Search KB
                </button>
              </div>

              {kbHits.length > 0 && (
                <div className="space-y-2 max-h-40 overflow-y-auto">
                  {kbHits.map((h, i) => (
                    <div key={i} className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-[11px]">
                      <div className="flex justify-between font-semibold text-emerald-200">
                        <span>{h.filename} (chunk #{h.chunkIndex + 1})</span>
                        <span>Score {h.score}</span>
                      </div>
                      <p className="mt-1 text-slate-300">{h.snippet}</p>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2 border-t border-slate-800/80 pt-3">
                <div className="flex gap-2">
                  <input
                    value={kbFilename}
                    onChange={(e) => setKbFilename(e.target.value)}
                    placeholder="Document name"
                    className="flex-1 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => void ingestKb()}
                    disabled={!kbText.trim()}
                    className="rounded-xl bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-40"
                  >
                    Ingest Note
                  </button>
                </div>
                <textarea
                  value={kbText}
                  onChange={(e) => setKbText(e.target.value)}
                  rows={4}
                  placeholder="Paste docs, runbooks, or specs to chunk and index..."
                  className="w-full rounded-xl border border-slate-800 bg-slate-900 p-3 text-xs text-white"
                />
                {kbStatus && <div className="text-[11px] text-cyan-300">{kbStatus}</div>}
              </div>

              <div className="text-[11px] text-slate-400">
                Indexed Documents ({kbDocs.length}): {kbDocs.slice(0, 6).map((d) => d.filename).join(', ') || 'None yet'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: ROE SECURITY COPILOT & SHA-256 HASH AUDIT CHAIN */}
      {tab === 'security' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-800 bg-slate-950/85 p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Lock className="h-4 w-4 text-purple-400" />
                Rules of Engagement (ROE) Scope Registry &amp; Probe Gate
              </h2>
              <p className="text-xs text-slate-400">
                Out-of-scope targets are blocked in code and permanently sealed in the SHA-256 audit ledger.
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 space-y-2.5">
              <div className="text-xs font-semibold text-cyan-200">Test Scope Gate &amp; Append Audit Block</div>
              <div className="flex flex-wrap gap-2">
                <input
                  value={probeAction}
                  onChange={(e) => setProbeAction(e.target.value)}
                  placeholder="Action (e.g. port_scan)"
                  className="w-36 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  value={probeTarget}
                  onChange={(e) => setProbeTarget(e.target.value)}
                  placeholder="Target host/IP (e.g. 127.0.0.1 or 8.8.8.8)"
                  className="flex-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => void runAudit()}
                  className="inline-flex items-center gap-1 rounded-lg bg-purple-500 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <Play className="h-3 w-3" /> Check Scope
                </button>
              </div>
              {lastAudit && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs flex items-center gap-2 ${lastAudit.inScope
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                      : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                    }`}
                >
                  {lastAudit.inScope ? <CheckCircle2 className="h-4 w-4" /> : <ShieldAlert className="h-4 w-4" />}
                  <span>
                    <b>{lastAudit.badge}</b> — {lastAudit.target} ({lastAudit.entryHash.slice(0, 16)}...)
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-2 border-t border-slate-800/80 pt-3">
              <div className="text-xs font-semibold text-slate-300">Authorized ROE Scopes ({roeScopes.length})</div>
              <div className="flex gap-2">
                <input
                  value={roeTarget}
                  onChange={(e) => setRoeTarget(e.target.value)}
                  placeholder="Add host or CIDR (e.g. 192.168.1.0/24)"
                  className="flex-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  value={roeNote}
                  onChange={(e) => setRoeNote(e.target.value)}
                  placeholder="Note"
                  className="w-36 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => void addScope()}
                  className="rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950"
                >
                  Add ROE
                </button>
              </div>
              <div className="space-y-1.5 max-h-52 overflow-y-auto">
                {roeScopes.map((sc) => (
                  <div key={sc.id} className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2 text-xs">
                    <div>
                      <span className="font-mono font-semibold text-emerald-300">{sc.cidrOrHost}</span>
                      <span className="ml-2 text-slate-400">{sc.note}</span>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await fetch(`/v1/aura/security/roe?id=${encodeURIComponent(sc.id)}`, {
                          method: 'DELETE',
                          headers: apiHeaders(),
                        });
                        await loadAll();
                      }}
                      className="text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Visual SHA-256 Hash Chain */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/85 p-5 space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Cpu className="h-4 w-4 text-emerald-400" />
                SHA-256 Tamper-Evident Security Audit Chain
              </h2>
              <p className="text-xs text-slate-400">
                Every security probe hashes prevHash + action + target + scope verdict into the next block.
              </p>
            </div>
            <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
              {audits.length === 0 && (
                <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 text-xs text-slate-400">
                  Run a scope probe on the left to mint your first SHA-256 chained audit block.
                </div>
              )}
              {audits.map((a, idx) => (
                <div key={a.id} className="relative rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-white">
                      Block #{audits.length - idx} · {a.action} → {a.target}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-mono ${a.inScope ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                        }`}
                    >
                      {a.badge}
                    </span>
                  </div>
                  <div className="font-mono text-[10px] text-slate-400">
                    Prev: {a.prevHash.slice(0, 24)}... → Hash: <span className="text-cyan-300">{a.entryHash.slice(0, 24)}...</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: PC FILES, FOLDERS, OPEN WINDOWS, SCREEN CAPTURE & SYSTEM MANAGER */}
      {tab === 'pc' && <PcWorkspaceManager onDigitalised={() => void loadAll()} />}

      {/* TAB 6: AI/ML & CYBERSECURITY STARTUP WORKBENCH */}
      {tab === 'startup' && <StartupLabPanel onAuditUpdated={() => void loadAll()} />}

      {/* TAB 7: PENTEST, BUG BOUNTY & OPEN SECURITY BOOK LIBRARY */}
      {tab === 'pentest' && <PentestBountyPanel onKbUpdated={() => void loadAll()} />}
    </div>
  );
}
