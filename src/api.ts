import type {
  AgentDefinition,
  AgentRunRecord,
  AppStatePayload,
  ApprovalRequest,
  AuditChainVerification,
  AutoLearnCycleRecord,
  AutoLearnStatus,
  CareerProfile,
  ChatMessage,
  ChatToolTrace,
  ComplianceControl,
  ComplianceStatus,
  DigitalisedArtifact,
  EvolutionProposal,
  EvolutionTargetType,
  FreelanceChecklistItem,
  FreelanceLead,
  FreelanceStage,
  InvoiceDocKind,
  InvoiceLineItem,
  InvoiceRecord,
  InvoiceStatus,
  JobApplication,
  JobStage,
  KbDocument,
  KnowledgeEntry,
  LearnedPlaybook,
  LearningSettings,
  MemoryItem,
  ModelCardEntry,
  OperationalTask,
  PlaybookReport,
  PortfolioProject,
  ReminderItem,
  SpecialistMode,
  StartupClient,
  StartupStage,
  ToolDefinition,
  UserFeedbackRecord,
  VoiceProfile,
  VoiceProvider,
  WorkflowDefinition,
  WorkflowRunRecord,
} from '../shared/types';
import type { AgentBatchSummary } from '../shared/rules';
import type { LiveOsWindowsReport, PcDirectoryReport } from '../server/pcScanner';
import type { ToolRunOutcome } from '../server/toolExecutor';

import type {
  AnalyzeBidResult,
  DeliveryReviewResult,
  FreelanceCopilotMode,
  PolishPortfolioResult,
  QaPlanResult,
} from '../server/freelanceCopilot';

const LONG_REQUEST_RE =
  /^\/api\/(assistant\/|learning\/|agents\/|workflows\/[^/]+\/run|voices\/|vision\/|digitalise|backup\/import|career\/copilot)/;

async function request<T>(url: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const { timeoutMs: customTimeout, signal: callerSignal, ...fetchInit } = init ?? {};
  const timeoutMs = customTimeout ?? (LONG_REQUEST_RE.test(url) ? 95_000 : 35_000);
  const controller = new AbortController();
  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort();
    else callerSignal.addEventListener('abort', onCallerAbort, { once: true });
  }

  try {
    const res = await fetch(url, {
      ...fetchInit,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(fetchInit.headers ?? {}),
      },
    });
    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json() : await res.text();
    if (!res.ok) {
      const message =
        typeof data === 'object' && data && 'error' in data
          ? String((data as { error: unknown }).error)
          : `Request failed with HTTP ${res.status}`;
      throw new Error(message);
    }
    return data as T;
  } catch (err) {
    if (timedOut) {
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s. Please retry.`);
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
    if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);
  }
}

export const api = {
  getState: () => request<AppStatePayload>('/api/state'),

  createTool: (payload: Record<string, unknown>) =>
    request<ToolDefinition>('/api/tools', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateTool: (id: string, patch: Record<string, unknown>) =>
    request<ToolDefinition>(`/api/tools/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteTool: (id: string) =>
    request<{ deleted: boolean }>(`/api/tools/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  testTool: async (id: string, args: Record<string, unknown>): Promise<ToolRunOutcome> => {
    const res = await fetch(`/api/tools/${encodeURIComponent(id)}/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ args }),
    });
    const data = (await res.json()) as ToolRunOutcome;
    return data;
  },

  createWorkflow: (payload: Record<string, unknown>) =>
    request<WorkflowDefinition>('/api/workflows', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteWorkflow: (id: string) =>
    request<{ deleted: boolean }>(`/api/workflows/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getWorkflowToml: (id: string) =>
    request<string>(`/api/workflows/${encodeURIComponent(id)}/toml`, {
      headers: { Accept: 'text/plain' },
    }),

  runWorkflow: (id: string, inputs: Record<string, string>) =>
    request<WorkflowRunRecord>(`/api/workflows/${encodeURIComponent(id)}/run`, {
      method: 'POST',
      body: JSON.stringify({ inputs }),
    }),

  createTask: (payload: Record<string, unknown>) =>
    request<OperationalTask>('/api/tasks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateTask: (id: string, patch: Record<string, unknown>) =>
    request<OperationalTask>(`/api/tasks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteTask: (id: string) =>
    request<{ deleted: boolean }>(`/api/tasks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  decideApproval: (id: string, decision: 'approved' | 'denied', note?: string) =>
    request<ApprovalRequest>(`/api/approvals/${encodeURIComponent(id)}/decide`, {
      method: 'POST',
      body: JSON.stringify({ decision, note }),
    }),

  createMemory: async (content: string, category: string) => {
    const res = await request<{ memory: MemoryItem; state: AppStatePayload }>('/api/memories', {
      method: 'POST',
      body: JSON.stringify({ content, category }),
    });
    return res.memory;
  },

  createReminder: (text: string, dueAt: string) =>
    request<ReminderItem>('/api/reminders', {
      method: 'POST',
      body: JSON.stringify({ text, dueAt }),
    }),

  toggleReminder: (id: string) =>
    request<ReminderItem>(`/api/reminders/${encodeURIComponent(id)}/toggle`, {
      method: 'PATCH',
    }),

  deleteReminder: (id: string) =>
    request<{ deleted: boolean }>(`/api/reminders/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  runAssistant: (payload: {
    prompt: string;
    thinkingLevel: string;
    specialistMode: string;
    toneMode?: string;
    localHour?: number;
    localDay?: number;
    enabledToolNames: string[];
  }) =>
    request<{
      userMessage: ChatMessage;
      assistantMessage: ChatMessage;
      state: AppStatePayload;
      traces?: ChatToolTrace[];
    }>('/api/assistant/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  runAssistantStream: async (
    payload: {
      prompt: string;
      thinkingLevel: string;
      specialistMode: string;
      toneMode?: string;
      localHour?: number;
      localDay?: number;
      enabledToolNames: string[];
    },
    handlers: {
      onStart?: (info: { userMessage: ChatMessage; fastPath: boolean; tone: string }) => void;
      onDelta?: (text: string) => void;
    }
  ): Promise<{
    userMessage: ChatMessage;
    assistantMessage: ChatMessage;
    state: AppStatePayload;
  }> => {
    const res = await fetch('/api/assistant/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const text = await res.text();
      let msg = `Request failed with HTTP ${res.status}`;
      try {
        const parsed = JSON.parse(text) as { error?: string };
        if (parsed.error) msg = parsed.error;
      } catch {
        // Ignore parse error
      }
      throw new Error(msg);
    }

    const reader = res.body?.getReader();
    if (!reader) {
      throw new Error('Streaming is unavailable in this browser.');
    }
    const decoder = new TextDecoder();
    let buffer = '';
    let donePayload: {
      userMessage: ChatMessage;
      assistantMessage: ChatMessage;
      state: AppStatePayload;
    } | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';

      for (const chunk of parts) {
        const line = chunk.trim();
        if (!line.startsWith('data:')) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;
        const evt = JSON.parse(jsonStr) as {
          type: 'start' | 'delta' | 'done' | 'error';
          userMessage?: ChatMessage;
          assistantMessage?: ChatMessage;
          state?: AppStatePayload;
          fastPath?: boolean;
          tone?: string;
          text?: string;
          error?: string;
        };
        if (evt.type === 'start' && evt.userMessage) {
          handlers.onStart?.({
            userMessage: evt.userMessage,
            fastPath: Boolean(evt.fastPath),
            tone: evt.tone ?? 'casual',
          });
        } else if (evt.type === 'delta' && evt.text) {
          handlers.onDelta?.(evt.text);
        } else if (evt.type === 'error') {
          throw new Error(evt.error || 'Assistant streaming error.');
        } else if (evt.type === 'done' && evt.userMessage && evt.assistantMessage && evt.state) {
          donePayload = {
            userMessage: evt.userMessage,
            assistantMessage: evt.assistantMessage,
            state: evt.state,
          };
        }
      }
    }

    if (!donePayload) {
      throw new Error('Stream ended before a complete reply arrived.');
    }
    return donePayload;
  },

  speakReply: (payload: {
    text: string;
    voice: string;
    voiceProfileId?: string;
    specialistMode: string;
    tone?: string;
    language?: string;
  }) =>
    request<{ data: string; mimeType: string; spokenText: string; engine?: string; language?: string }>(
      '/api/assistant/speak',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  cloneVoice: (payload: {
    name: string;
    data: string;
    mimeType: 'audio/webm' | 'audio/mp4' | 'audio/wav' | 'audio/ogg' | 'audio/mpeg';
    sampleFileName?: string;
    styleHint?: string;
  }) =>
    request<{ profile: VoiceProfile; state: AppStatePayload }>('/api/voices/clone', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  importVoiceById: (payload: {
    provider: Exclude<VoiceProvider, 'builtin' | 'cloned_audio'>;
    voiceIdOrUrl: string;
    customName?: string;
  }) =>
    request<{ profile: VoiceProfile; state: AppStatePayload }>('/api/voices/import-by-id', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteVoice: (id: string) =>
    request<{ deleted: boolean; state: AppStatePayload }>(`/api/voices/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  transcribeAudio: (payload: { data: string; mimeType: string }) =>
    request<{ transcript: string }>('/api/assistant/transcribe', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  clearAssistant: () =>
    request<{ cleared: boolean }>('/api/assistant/clear', {
      method: 'POST',
    }),

  createAgent: (payload: Record<string, unknown>) =>
    request<AgentDefinition>('/api/agents', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAgent: (id: string, patch: Record<string, unknown>) =>
    request<AgentDefinition>(`/api/agents/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteAgent: (id: string) =>
    request<{ deleted: boolean }>(`/api/agents/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  runAgent: (
    id: string,
    payload: {
      prompt: string;
      batchId?: string;
      toneMode?: string;
      localHour?: number;
      localDay?: number;
    }
  ) =>
    request<{ run: AgentRunRecord; state: AppStatePayload }>(`/api/agents/${encodeURIComponent(id)}/run`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  dispatchAgents: (payload: {
    missionPrompt: string;
    agentIds: string[];
    perAgentPrompts?: Record<string, string>;
    toneMode?: string;
    localHour?: number;
    localDay?: number;
  }) =>
    request<{
      batchId: string;
      summary: AgentBatchSummary;
      runs: AgentRunRecord[];
      state: AppStatePayload;
    }>('/api/agents/dispatch', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  learnFromWeb: (payload: {
    query: string;
    domain: SpecialistMode | 'general';
    extractPlaybook?: boolean;
    indexToKb?: boolean;
  }) =>
    request<{ entry: KnowledgeEntry; playbook?: LearnedPlaybook; state: AppStatePayload }>(
      '/api/learning/ingest/web',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  deepResearch: (payload: {
    topic: string;
    domain: SpecialistMode | 'general';
    referenceUrls?: string[];
    otherAiNotes?: string;
    useGoogleSearch?: boolean;
    crossCheckExisting?: boolean;
    extractPlaybook?: boolean;
    draftEvolution?: boolean;
    targetAgentId?: string;
    indexToKb?: boolean;
  }) =>
    request<{
      entry: KnowledgeEntry;
      mastery: {
        title: string;
        summary: string;
        keyTakeaways: string[];
        implementationSteps: string[];
        verificationChecks: string[];
        codeOrCommandNotes: string[];
        crossSourceNotes: {
          agreements: string[];
          contradictionsOrGaps: string[];
        };
        tags: string[];
        confidence: number;
        masteryScore: number;
      };
      citations: Array<{ url: string; title?: string }>;
      rejectedUrls: string[];
      existingKnowledgeUsed: Array<{ id: string; title: string; sourceType: string }>;
      playbook?: LearnedPlaybook;
      evolutionProposal?: EvolutionProposal;
      state: AppStatePayload;
    }>('/api/learning/deep-research', {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: 120_000,
    }),

  learnFromDocument: (payload: {
    title: string;
    author?: string;
    sourceType: 'book' | 'paper' | 'article' | 'pdf';
    sourceRef?: string;
    domain: SpecialistMode | 'general';
    content: string;
    extractPlaybook?: boolean;
    indexToKb?: boolean;
  }) =>
    request<{ entry: KnowledgeEntry; playbook?: LearnedPlaybook; state: AppStatePayload }>(
      '/api/learning/ingest/document',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  learnFromUpload: (payload: {
    filename: string;
    mimeType?: string;
    dataBase64: string;
    title?: string;
    author?: string;
    sourceType?: 'book' | 'paper' | 'article' | 'pdf';
    domain: SpecialistMode | 'general';
    extractPlaybook?: boolean;
    indexToKb?: boolean;
  }) =>
    request<{ entry: KnowledgeEntry; playbook?: LearnedPlaybook; state: AppStatePayload }>(
      '/api/learning/ingest/upload',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  learnFromUrl: (payload: {
    url: string;
    domain: SpecialistMode | 'general';
    extractPlaybook?: boolean;
    indexToKb?: boolean;
  }) =>
    request<{ entry: KnowledgeEntry; playbook?: LearnedPlaybook; state: AppStatePayload }>(
      '/api/learning/ingest/url',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  extractPlaybookFromKnowledge: (knowledgeId: string) =>
    request<{ playbook: LearnedPlaybook; state: AppStatePayload }>(
      `/api/learning/playbooks/from-knowledge/${encodeURIComponent(knowledgeId)}`,
      { method: 'POST' }
    ),

  updatePlaybook: (id: string, patch: { enabled?: boolean; title?: string }) =>
    request<{ playbook: LearnedPlaybook; state: AppStatePayload }>(
      `/api/learning/playbooks/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    ),

  deletePlaybook: (id: string) =>
    request<{ deleted: boolean; state: AppStatePayload }>(
      `/api/learning/playbooks/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  runPlaybook: (
    id: string,
    payload: {
      targetName: string;
      scopeSummary?: string;
      evidenceText: string;
      selectedTools?: string[];
      saveToKb?: boolean;
      authorizedConfirmed?: boolean;
    }
  ) =>
    request<{ report: PlaybookReport; state: AppStatePayload }>(
      `/api/learning/playbooks/${encodeURIComponent(id)}/run`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  deletePlaybookReport: (id: string) =>
    request<{ deleted: boolean; state: AppStatePayload }>(
      `/api/learning/reports/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  learnFromAiSynthesis: (payload: { topic: string; domain: SpecialistMode | 'general' }) =>
    request<{ entry: KnowledgeEntry; state: AppStatePayload }>('/api/learning/ingest/synthesize', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateKnowledge: (id: string, patch: { enabled?: boolean; title?: string; tags?: string[] }) =>
    request<{ entry: KnowledgeEntry; state: AppStatePayload }>(`/api/learning/knowledge/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteKnowledge: (id: string) =>
    request<{ deleted: boolean; state: AppStatePayload }>(`/api/learning/knowledge/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  submitFeedback: (payload: {
    messageId?: string;
    rating: 'up' | 'down' | 'correction';
    userPrompt: string;
    assistantReply: string;
    correctionNote?: string;
    specialistMode?: SpecialistMode;
  }) =>
    request<{ feedback: UserFeedbackRecord; knowledgeEntry?: KnowledgeEntry; state: AppStatePayload }>(
      '/api/learning/feedback',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  proposeEvolution: (payload: { targetType: EvolutionTargetType; targetAgentId?: string; focusGoal?: string }) =>
    request<{ proposal: EvolutionProposal; state: AppStatePayload }>('/api/learning/evolutions/propose', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  decideEvolution: (id: string, action: 'apply' | 'reject' | 'revert') =>
    request<{ proposal: EvolutionProposal; state: AppStatePayload }>(
      `/api/learning/evolutions/${encodeURIComponent(id)}/decide`,
      {
        method: 'POST',
        body: JSON.stringify({ action }),
      }
    ),

  updateLearningSettings: (patch: Partial<LearningSettings>) =>
    request<{ learningSettings: LearningSettings; state: AppStatePayload }>('/api/learning/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  getAutoLearnStatus: () =>
    request<{ autoLearnStatus: AutoLearnStatus; autoLearnHistory: AutoLearnCycleRecord[] }>(
      '/api/learning/auto/status'
    ),

  runAutoLearnNow: () =>
    request<{ record: AutoLearnCycleRecord; state: AppStatePayload }>('/api/learning/auto/run-now', {
      method: 'POST',
    }),

  // Unified Suite: Knowledge Base (RAG), Memory, Audit Chain, Vision & Digitalisation
  addKbDoc: (payload: { title: string; filename?: string; content: string; tags?: string[] }) =>
    request<{ doc: KbDocument; state: AppStatePayload }>('/api/kb', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  searchKb: (query: string, topK = 6) =>
    request<{
      hits: Array<{
        chunkId: string;
        docId: string;
        filename: string;
        excerpt: string;
        score: number;
        matchedTerms: string[];
      }>;
    }>('/api/kb/search', {
      method: 'POST',
      body: JSON.stringify({ query, topK }),
    }),

  deleteKbDoc: (id: string) =>
    request<{ deleted: boolean; state: AppStatePayload }>(`/api/kb/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  addMemory: (payload: { content: string; category: string; pinned?: boolean }) =>
    request<{ memory: MemoryItem; state: AppStatePayload }>('/api/memories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateMemory: (id: string, patch: { content?: string; category?: string; pinned?: boolean }) =>
    request<{ memory: MemoryItem; state: AppStatePayload }>(`/api/memories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteMemory: (id: string) =>
    request<{ deleted: boolean; state: AppStatePayload }>(`/api/memories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  verifyAuditChain: () =>
    request<{ verification: AuditChainVerification }>('/api/audit/verify', {
      method: 'POST',
    }),

  analyzeVision: (payload: {
    data: string;
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
    prompt?: string;
  }) =>
    request<{ analysis: string; model: string; durationMs: number; state: AppStatePayload }>(
      '/api/vision/analyze',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  digitaliseFile: (payload: {
    filename: string;
    mimeType: string;
    data: string;
    extractWithAi?: boolean;
    saveToKb?: boolean;
  }) =>
    request<{ artifact: DigitalisedArtifact; state: AppStatePayload }>('/api/digitalise', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteDigitalisedDoc: (id: string) =>
    request<{ deleted: boolean; state: AppStatePayload }>(`/api/digitalise/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  pcScanWindows: () => request<LiveOsWindowsReport>('/api/pc/windows'),

  pcListFiles: (relPath = '') =>
    request<PcDirectoryReport>(`/api/pc/files?path=${encodeURIComponent(relPath)}`),

  pcPreviewFile: (relPath: string) =>
    request<{ name: string; relativePath: string; sizeBytes: number; content: string; truncated: boolean }>(
      `/api/pc/preview?path=${encodeURIComponent(relPath)}`
    ),

  pcMkdir: (parentPath: string, name: string) =>
    request<{ relativePath: string; report: PcDirectoryReport }>('/api/pc/mkdir', {
      method: 'POST',
      body: JSON.stringify({ parentPath, name }),
    }),

  pcRename: (path: string, newName: string) =>
    request<{ relativePath: string; report: PcDirectoryReport }>('/api/pc/rename', {
      method: 'POST',
      body: JSON.stringify({ path, newName }),
    }),

  pcDelete: (path: string) =>
    request<{ deleted: boolean; relativePath: string; report: PcDirectoryReport }>(
      `/api/pc/item?path=${encodeURIComponent(path)}`,
      { method: 'DELETE' }
    ),

  getHealth: () =>
    request<{
      ok: boolean;
      uptimeSeconds: number;
      timestamp: string;
      geminiConfigured: boolean;
      elevenlabsConfigured: boolean;
      storeBytes: number;
      backupBytes: number;
      hasBackup: boolean;
      recoveredFromBackup: boolean;
      counts: Record<string, number>;
    }>('/api/health'),

  getHealthz: () =>
    request<{ ok: boolean; status: string; uptimeSeconds: number }>('/api/healthz'),

  getReadyz: () =>
    request<{
      ok: boolean;
      status: string;
      checks: {
        store: { ok: boolean; bytes: number; hasBackup: boolean };
        cache: {
          backend: 'memory' | 'redis-configured';
          size: number;
          maxEntries: number;
          hits: number;
          misses: number;
          evictions: number;
          hitRate: number;
        };
        circuitBreaker: {
          name: string;
          state: 'closed' | 'open' | 'half_open';
          failures: number;
          failureThreshold: number;
          cooldownMs: number;
          lastFailureAt: string | null;
        };
      };
      timestamp: string;
    }>('/api/readyz'),

  getMetrics: () =>
    request<{
      uptimeSeconds: number;
      totalRequests: number;
      totalErrors: number;
      latency: {
        sampleCount: number;
        avgMs: number;
        p50Ms: number;
        p95Ms: number;
        p99Ms: number;
        maxMs: number;
      };
      cache: {
        backend: 'memory' | 'redis-configured';
        size: number;
        maxEntries: number;
        hits: number;
        misses: number;
        evictions: number;
        hitRate: number;
      };
      circuitBreaker: {
        name: string;
        state: 'closed' | 'open' | 'half_open';
        failures: number;
        failureThreshold: number;
        cooldownMs: number;
        lastFailureAt: string | null;
      };
      featureFlags: Array<{
        key: string;
        label: string;
        description: string;
        enabled: boolean;
        updatedAt: string;
      }>;
      store: { bytes: number; backupBytes: number; hasBackup: boolean };
      memoryMb: number;
      timestamp: string;
    }>('/api/metrics'),

  getOpsErrors: () =>
    request<{
      errors: Array<{
        id: string;
        timestamp: string;
        traceId: string;
        method: string;
        path: string;
        statusCode: number;
        message: string;
      }>;
    }>('/api/ops/errors'),

  getFeatureFlags: () =>
    request<{
      flags: Array<{
        key: string;
        label: string;
        description: string;
        enabled: boolean;
        updatedAt: string;
      }>;
    }>('/api/feature-flags'),

  setFeatureFlag: (key: string, enabled: boolean) =>
    request<{
      flag: {
        key: string;
        label: string;
        description: string;
        enabled: boolean;
        updatedAt: string;
      };
      flags: Array<{
        key: string;
        label: string;
        description: string;
        enabled: boolean;
        updatedAt: string;
      }>;
    }>(`/api/feature-flags/${encodeURIComponent(key)}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),

  getPcBridgeStatus: () =>
    request<{ connected: boolean; os?: string; screenWidth?: number; screenHeight?: number }>(
      '/api/pc/bridge-status'
    ),

  importBackup: (payload: unknown) =>
    request<{
      restored: boolean;
      schemaVersion: number;
      counts: Record<string, number>;
      state: AppStatePayload;
    }>('/api/backup/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createStartupClient: (payload: {
    name: string;
    industry: string;
    contactName?: string;
    stage: StartupStage;
    monthlyRetainerUsd: number;
    scopeSummary: string;
    targetDate?: string;
  }) =>
    request<{ client: StartupClient; state: AppStatePayload }>('/api/startup/clients', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateStartupClient: (
    id: string,
    patch: Partial<{
      name: string;
      industry: string;
      contactName: string;
      stage: StartupStage;
      monthlyRetainerUsd: number;
      scopeSummary: string;
      targetDate: string;
    }>
  ) =>
    request<{ client: StartupClient; state: AppStatePayload }>(
      `/api/startup/clients/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    ),

  deleteStartupClient: (id: string) =>
    request<{ deleted: boolean; state: AppStatePayload }>(
      `/api/startup/clients/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  updateComplianceControl: (
    id: string,
    patch: Partial<{ status: ComplianceStatus; evidenceNote: string }>
  ) =>
    request<{ control: ComplianceControl; state: AppStatePayload }>(
      `/api/startup/controls/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    ),

  createModelCard: (payload: {
    modelName: string;
    version: string;
    provider: string;
    owner: string;
    riskTier: 'minimal' | 'limited' | 'high';
    intendedUse: string;
    evalMetrics: string;
    guardrails: string;
    limitations: string;
    complianceTags?: string[];
  }) =>
    request<{ card: ModelCardEntry; state: AppStatePayload }>('/api/startup/model-cards', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteModelCard: (id: string) =>
    request<{ deleted: boolean; state: AppStatePayload }>(
      `/api/startup/model-cards/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  createPortfolioProject: (payload: {
    title: string;
    tagline: string;
    category: PortfolioProject['category'];
    role: string;
    techStack?: string[];
    impactMetrics: string;
    summary: string;
    liveUrl?: string;
    repoUrl?: string;
    featured?: boolean;
  }) =>
    request<{ project: PortfolioProject; state: AppStatePayload }>('/api/career/portfolio', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updatePortfolioProject: (
    id: string,
    patch: Partial<{
      title: string;
      tagline: string;
      category: PortfolioProject['category'];
      role: string;
      techStack: string[];
      impactMetrics: string;
      summary: string;
      liveUrl: string;
      repoUrl: string;
      featured: boolean;
    }>
  ) =>
    request<{ project: PortfolioProject; state: AppStatePayload }>(
      `/api/career/portfolio/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    ),

  deletePortfolioProject: (id: string) =>
    request<{ deleted: boolean; state: AppStatePayload }>(
      `/api/career/portfolio/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  createJobApplication: (payload: {
    company: string;
    role: string;
    location?: string;
    stage: JobStage;
    salaryRange?: string;
    jobUrl?: string;
    matchScore?: number;
    notes?: string;
    nextFollowUp?: string;
  }) =>
    request<{ job: JobApplication; state: AppStatePayload }>('/api/career/jobs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateJobApplication: (
    id: string,
    patch: Partial<{
      company: string;
      role: string;
      location: string;
      stage: JobStage;
      salaryRange: string;
      jobUrl: string;
      matchScore: number;
      notes: string;
      nextFollowUp: string;
    }>
  ) =>
    request<{ job: JobApplication; state: AppStatePayload }>(
      `/api/career/jobs/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    ),

  deleteJobApplication: (id: string) =>
    request<{ deleted: boolean; state: AppStatePayload }>(
      `/api/career/jobs/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  createFreelanceLead: (payload: {
    clientName: string;
    platform?: string;
    projectTitle: string;
    stage: FreelanceStage;
    budgetUsd: number;
    timeline?: string;
    scopeSummary: string;
    contactOrUrl?: string;
    bidDraft?: string;
    checklist?: FreelanceChecklistItem[];
    deliveryNotes?: string;
    portfolioProjectId?: string;
  }) =>
    request<{ lead: FreelanceLead; state: AppStatePayload }>('/api/career/leads', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateFreelanceLead: (
    id: string,
    patch: Partial<{
      clientName: string;
      platform: string;
      projectTitle: string;
      stage: FreelanceStage;
      budgetUsd: number;
      timeline: string;
      scopeSummary: string;
      contactOrUrl: string;
      bidDraft: string;
      checklist: FreelanceChecklistItem[];
      deliveryNotes: string;
      portfolioProjectId: string;
    }>
  ) =>
    request<{ lead: FreelanceLead; state: AppStatePayload }>(
      `/api/career/leads/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    ),

  deleteFreelanceLead: (id: string) =>
    request<{ deleted: boolean; state: AppStatePayload }>(
      `/api/career/leads/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  runFreelanceCopilot: <M extends FreelanceCopilotMode>(payload: {
    mode: M;
    leadId?: string;
    portfolioProjectId?: string;
    proofProjectId?: string;
    userNotes?: string;
    leadSnapshot?: Partial<FreelanceLead>;
    portfolioSnapshot?: Partial<PortfolioProject>;
  }) =>
    request<{
      mode: M;
      result: M extends 'analyze_bid'
        ? AnalyzeBidResult
        : M extends 'qa_plan'
          ? QaPlanResult
          : M extends 'delivery_review'
            ? DeliveryReviewResult
            : PolishPortfolioResult;
      durationMs: number;
    }>('/api/career/copilot', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createInvoice: (payload: {
    number: string;
    kind: InvoiceDocKind;
    status: InvoiceStatus;
    issuerName: string;
    issuerEmail?: string;
    clientName: string;
    clientEmail?: string;
    issueDate: string;
    dueDate: string;
    taxRatePct: number;
    items: InvoiceLineItem[];
    notes: string;
    linkedSource?: string;
  }) =>
    request<{ invoice: InvoiceRecord; state: AppStatePayload }>('/api/startup/invoices', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateInvoice: (
    id: string,
    patch: Partial<{ status: InvoiceStatus; dueDate: string; notes: string }>
  ) =>
    request<{ invoice: InvoiceRecord; state: AppStatePayload }>(
      `/api/startup/invoices/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    ),

  deleteInvoice: (id: string) =>
    request<{ deleted: boolean; state: AppStatePayload }>(
      `/api/startup/invoices/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  updateCareerProfile: (
    patch: Partial<Omit<CareerProfile, 'updatedAt'>>
  ) =>
    request<{ profile: CareerProfile; state: AppStatePayload }>('/api/career/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
};
