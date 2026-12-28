import fs from 'node:fs';
import path from 'node:path';
import type {
  AgentDefinition,
  AgentRunRecord,
  AppStatePayload,
  ApprovalRequest,
  AuditChainEntry,
  AutoLearnCycleRecord,
  CareerProfile,
  ChatMessage,
  ComplianceControl,
  DashboardSummary,
  DigitalisedArtifact,
  EvolutionProposal,
  ExecutionLog,
  FreelanceLead,
  InvoiceRecord,
  JobApplication,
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
  StartupClient,
  ToolDefinition,
  UserFeedbackRecord,
  VoiceProfile,
  WorkflowDefinition,
  WorkflowRunRecord,
} from '../shared/types';
import {
  BACKUP_SCHEMA_VERSION,
  computeBackupCounts,
  type BackupCounts,
  type BackupEnvelope,
} from '../shared/backup';
import { ALL_DEFAULT_VOICE_PROFILES, DHIYAMI_SIGNATURE_VOICE } from '../shared/voices';
import { buildAuditChainEntry } from './auditChain';
import {
  buildOpenSecurityKnowledgeEntries,
  buildOpenSecurityPlaybooks,
} from './securityStandards';
import { createSeedDatabase, type PersistedDatabase } from './seed';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'dhiyami-store.json');
const BACKUP_PATH = `${STORE_PATH}.bak`;

let db: PersistedDatabase | null = null;
let recoveredFromBackup = false;

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function saveToDisk(data: PersistedDatabase) {
  ensureDir();
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

/**
 * Copies the current store file to a rotating `.bak` snapshot before risky writes/imports.
 */
export function backupStoreFile(): boolean {
  ensureDir();
  if (!fs.existsSync(STORE_PATH)) return false;
  try {
    fs.copyFileSync(STORE_PATH, BACKUP_PATH);
    return true;
  } catch {
    return false;
  }
}

function hydrateAndMigrate(parsed: PersistedDatabase): PersistedDatabase {
  const seed = createSeedDatabase();
  let changed = false;
  for (const bt of seed.tools.filter((t) => t.isBuiltin)) {
    const existing = parsed.tools.find((t) => t.name === bt.name);
    if (!existing) {
      parsed.tools.push(bt);
      changed = true;
    } else {
      if (!existing.group && bt.group) {
        existing.group = bt.group;
        changed = true;
      }
      if (!existing.domain && bt.domain) {
        existing.domain = bt.domain;
        changed = true;
      }
      if (bt.category === 'security' || bt.category === 'ai_ml') {
        if (existing.category !== bt.category) {
          existing.category = bt.category;
          changed = true;
        }
      }
    }
  }
  for (const sw of seed.workflows) {
    const existing = parsed.workflows.find((w) => w.slug === sw.slug);
    if (!existing) {
      parsed.workflows.push(sw);
      changed = true;
    }
  }
  if (!Array.isArray(parsed.agents)) {
    parsed.agents = [];
    changed = true;
  }
  if (!Array.isArray(parsed.agentRuns)) {
    parsed.agentRuns = [];
    changed = true;
  }
  for (const sa of seed.agents) {
    const existing = parsed.agents.find((a) => a.id === sa.id);
    if (!existing) {
      parsed.agents.push(sa);
      changed = true;
    } else if (existing.isBuiltin) {
      if (!existing.toneMode && sa.toneMode) {
        existing.toneMode = sa.toneMode;
        changed = true;
      }
      if (!existing.group && sa.group) {
        existing.group = sa.group;
        changed = true;
      }
    }
  }
  if (!Array.isArray(parsed.knowledge)) {
    parsed.knowledge = seed.knowledge;
    changed = true;
  } else {
    const nowIso = new Date().toISOString();
    for (const entry of buildOpenSecurityKnowledgeEntries(nowIso)) {
      if (!parsed.knowledge.some((k) => k.id === entry.id)) {
        parsed.knowledge.push(entry);
        changed = true;
      }
    }
  }
  if (!Array.isArray(parsed.feedback)) {
    parsed.feedback = seed.feedback;
    changed = true;
  }
  if (!Array.isArray(parsed.evolutions)) {
    parsed.evolutions = seed.evolutions;
    changed = true;
  }
  if (!parsed.learningSettings || typeof parsed.learningSettings !== 'object') {
    parsed.learningSettings = seed.learningSettings;
    changed = true;
  } else {
    const merged: LearningSettings = {
      ...seed.learningSettings,
      ...parsed.learningSettings,
      autoLearnTopics: Array.isArray(parsed.learningSettings.autoLearnTopics)
        ? parsed.learningSettings.autoLearnTopics
        : [],
    };
    if (
      parsed.learningSettings.autoLearnWhenIdle === undefined ||
      parsed.learningSettings.idleMinutes === undefined ||
      parsed.learningSettings.intervalMinutes === undefined ||
      parsed.learningSettings.maxDailyCycles === undefined ||
      parsed.learningSettings.autoProposeUpgrades === undefined ||
      !Array.isArray(parsed.learningSettings.autoLearnTopics)
    ) {
      parsed.learningSettings = merged;
      changed = true;
    }
  }
  if (!Array.isArray(parsed.autoLearnHistory)) {
    parsed.autoLearnHistory = [];
    changed = true;
  }
  if (!Array.isArray(parsed.voiceProfiles)) {
    parsed.voiceProfiles = [...ALL_DEFAULT_VOICE_PROFILES];
    changed = true;
  } else {
    for (const bv of ALL_DEFAULT_VOICE_PROFILES) {
      const existingIdx = parsed.voiceProfiles.findIndex((v) => v.id === bv.id);
      if (existingIdx < 0) {
        if (bv.id === DHIYAMI_SIGNATURE_VOICE.id) {
          parsed.voiceProfiles.unshift(bv);
        } else {
          parsed.voiceProfiles.push(bv);
        }
        changed = true;
      } else if (
        (bv.id === DHIYAMI_SIGNATURE_VOICE.id || bv.id.startsWith('dhiyami-')) &&
        (parsed.voiceProfiles[existingIdx].language !== bv.language ||
          parsed.voiceProfiles[existingIdx].stylePrompt !== bv.stylePrompt ||
          parsed.voiceProfiles[existingIdx].name !== bv.name)
      ) {
        parsed.voiceProfiles[existingIdx] = { ...bv };
        changed = true;
      }
    }
  }
  if (!Array.isArray(parsed.kbDocs)) {
    parsed.kbDocs = [];
    changed = true;
  }
  if (!Array.isArray(parsed.digitalisedDocs)) {
    parsed.digitalisedDocs = [];
    changed = true;
  }
  if (!Array.isArray(parsed.playbooks) || parsed.playbooks.length === 0) {
    parsed.playbooks = seed.playbooks ?? [];
    changed = true;
  } else {
    const nowIso = new Date().toISOString();
    for (const pb of buildOpenSecurityPlaybooks(nowIso)) {
      if (!parsed.playbooks.some((p) => p.id === pb.id)) {
        parsed.playbooks.push(pb);
        changed = true;
      }
    }
  }
  if (!Array.isArray(parsed.playbookReports)) {
    parsed.playbookReports = [];
    changed = true;
  }
  if (!Array.isArray(parsed.workflowRuns)) {
    parsed.workflowRuns = [];
    changed = true;
  }
  if (!Array.isArray(parsed.auditChain) || parsed.auditChain.length === 0) {
    const rebuilt: AuditChainEntry[] = [];
    const chrono = [...(parsed.logs ?? [])].slice(0, 60).reverse();
    for (const l of chrono) {
      rebuilt.push(buildAuditChainEntry(rebuilt, l));
    }
    parsed.auditChain = rebuilt;
    changed = true;
  }
  if (!Array.isArray(parsed.startupClients)) {
    parsed.startupClients = seed.startupClients ?? [];
    changed = true;
  }
  if (!Array.isArray(parsed.complianceControls)) {
    parsed.complianceControls = seed.complianceControls ?? [];
    changed = true;
  }
  if (!Array.isArray(parsed.modelCards)) {
    parsed.modelCards = seed.modelCards ?? [];
    changed = true;
  }
  if (!Array.isArray(parsed.portfolioProjects)) {
    parsed.portfolioProjects = seed.portfolioProjects ?? [];
    changed = true;
  }
  if (!Array.isArray(parsed.jobApplications)) {
    parsed.jobApplications = seed.jobApplications ?? [];
    changed = true;
  }
  if (!Array.isArray(parsed.freelanceLeads)) {
    parsed.freelanceLeads = seed.freelanceLeads ?? [];
    changed = true;
  }
  if (!Array.isArray(parsed.invoices)) {
    parsed.invoices = seed.invoices ?? [];
    changed = true;
  }
  if (!parsed.careerProfile || typeof parsed.careerProfile !== 'object') {
    parsed.careerProfile = seed.careerProfile;
    changed = true;
  }
  if (changed) saveToDisk(parsed);
  return parsed;
}

export function getDb(): PersistedDatabase {
  if (db) return db;
  ensureDir();
  if (fs.existsSync(STORE_PATH)) {
    try {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as PersistedDatabase;
      if (parsed && Array.isArray(parsed.tools) && Array.isArray(parsed.workflows)) {
        db = hydrateAndMigrate(parsed);
        // Ensure a fresh rotating backup snapshot exists on boot.
        if (!fs.existsSync(BACKUP_PATH)) {
          backupStoreFile();
        }
        return db;
      }
    } catch {
      // Try recovering from `.bak` before falling back to seed data.
      if (fs.existsSync(BACKUP_PATH)) {
        try {
          const bakRaw = fs.readFileSync(BACKUP_PATH, 'utf8');
          const bakParsed = JSON.parse(bakRaw) as PersistedDatabase;
          if (bakParsed && Array.isArray(bakParsed.tools) && Array.isArray(bakParsed.workflows)) {
            recoveredFromBackup = true;
            db = hydrateAndMigrate(bakParsed);
            saveToDisk(db);
            return db;
          }
        } catch {
          // Backup file also unreadable; re-seed below.
        }
      }
    }
  }
  db = createSeedDatabase();
  saveToDisk(db);
  backupStoreFile();
  return db;
}

export function getStoreDiagnostics(): {
  storeBytes: number;
  backupBytes: number;
  hasBackup: boolean;
  recoveredFromBackup: boolean;
  counts: BackupCounts;
} {
  const store = getDb();
  let storeBytes = 0;
  let backupBytes = 0;
  let hasBackup = false;
  try {
    if (fs.existsSync(STORE_PATH)) storeBytes = fs.statSync(STORE_PATH).size;
  } catch {
    storeBytes = 0;
  }
  try {
    if (fs.existsSync(BACKUP_PATH)) {
      backupBytes = fs.statSync(BACKUP_PATH).size;
      hasBackup = true;
    }
  } catch {
    hasBackup = false;
  }
  return {
    storeBytes,
    backupBytes,
    hasBackup,
    recoveredFromBackup,
    counts: computeBackupCounts(store as unknown as Record<string, unknown>),
  };
}

export function exportFullBackup(): BackupEnvelope<PersistedDatabase> {
  const store = getDb();
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: 'Dhiyami',
    exportedAt: new Date().toISOString(),
    counts: computeBackupCounts(store as unknown as Record<string, unknown>),
    data: structuredClone(store),
  };
}

export function importFullBackup(data: Record<string, unknown>): BackupCounts {
  backupStoreFile();
  const next = hydrateAndMigrate(structuredClone(data) as unknown as PersistedDatabase);
  db = next;
  recoveredFromBackup = false;
  saveToDisk(db);
  return computeBackupCounts(db as unknown as Record<string, unknown>);
}

export function persist() {
  if (db) {
    saveToDisk(db);
  }
}

export function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function addExecutionLog(entry: Omit<ExecutionLog, 'id' | 'timestamp'>): ExecutionLog {
  const store = getDb();
  const log: ExecutionLog = {
    ...entry,
    id: makeId('log'),
    timestamp: new Date().toISOString(),
  };
  store.logs.unshift(log);
  if (store.logs.length > 250) {
    store.logs = store.logs.slice(0, 250);
  }
  if (!Array.isArray(store.auditChain)) store.auditChain = [];
  store.auditChain.push(buildAuditChainEntry(store.auditChain, log));
  if (store.auditChain.length > 400) {
    store.auditChain = store.auditChain.slice(-400);
  }
  persist();
  return log;
}

export function bumpToolUsage(toolId: string) {
  const store = getDb();
  const tool = store.tools.find((t) => t.id === toolId);
  if (tool) {
    tool.runCount += 1;
    tool.lastRunAt = new Date().toISOString();
    tool.updatedAt = tool.lastRunAt;
    persist();
  }
}

export function buildDashboardSummary(): DashboardSummary {
  const store = getDb();
  const activeTools = store.tools.filter((t) => t.enabled).length;
  const queuedTasks = store.tasks.filter((t) => t.status === 'queued' || t.status === 'in_progress').length;
  const completedTasks = store.tasks.filter((t) => t.status === 'completed').length;
  const pendingApprovalItems = store.approvals.filter((a) => a.status === 'pending');

  const totalRuns = store.logs.length;
  const okRuns = store.logs.filter((l) => l.status === 'ok' || l.status === 'awaiting_approval').length;
  const successRate = totalRuns > 0 ? Math.round((okRuns / totalRuns) * 100) : 100;
  const avgDurationMs =
    totalRuns > 0
      ? Math.round(store.logs.reduce((sum, l) => sum + (Number.isFinite(l.durationMs) ? l.durationMs : 0), 0) / totalRuns)
      : 0;

  const dailyBuckets = new Map<
    string,
    { date: string; label: string; ok: number; error: number; approval: number; totalMs: number; count: number }
  >();

  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86_400_000);
    const iso = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    dailyBuckets.set(iso, { date: iso, label, ok: 0, error: 0, approval: 0, totalMs: 0, count: 0 });
  }

  for (const log of store.logs) {
    const key = log.timestamp.slice(0, 10);
    const bucket = dailyBuckets.get(key);
    if (!bucket) continue;
    bucket.count += 1;
    bucket.totalMs += log.durationMs;
    if (log.status === 'ok') bucket.ok += 1;
    else if (log.status === 'awaiting_approval') bucket.approval += 1;
    else bucket.error += 1;
  }

  const dailyActivity = Array.from(dailyBuckets.values()).map((b) => ({
    date: b.date,
    label: b.label,
    ok: b.ok,
    error: b.error,
    approval: b.approval,
    avgLatencyMs: b.count > 0 ? Math.round(b.totalMs / b.count) : 0,
  }));

  return {
    activeTools,
    totalTools: store.tools.length,
    queuedTasks,
    completedTasks,
    pendingApprovals: pendingApprovalItems.length,
    totalWorkflows: store.workflows.length,
    totalRuns,
    successRate,
    avgDurationMs,
    dailyActivity,
    recentLogs: store.logs.slice(0, 8),
    pendingApprovalItems: pendingApprovalItems.slice(0, 5),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0),
    elevenlabsConfigured: Boolean(process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_API_KEY.trim().length > 0),
  };
}

export function getAppState(): AppStatePayload {
  const store = getDb();
  return {
    summary: buildDashboardSummary(),
    tools: store.tools,
    workflows: store.workflows,
    workflowRuns: store.workflowRuns,
    agents: store.agents,
    agentRuns: store.agentRuns,
    tasks: store.tasks,
    approvals: store.approvals,
    memories: store.memories,
    reminders: store.reminders,
    logs: store.logs,
    messages: store.messages,
    knowledge: store.knowledge,
    feedback: store.feedback,
    evolutions: store.evolutions,
    learningSettings: store.learningSettings,
    autoLearnHistory: store.autoLearnHistory,
    voiceProfiles: store.voiceProfiles,
    kbDocs: store.kbDocs ?? [],
    auditChain: store.auditChain ?? [],
    digitalisedDocs: store.digitalisedDocs ?? [],
    playbooks: store.playbooks ?? [],
    playbookReports: store.playbookReports ?? [],
    startupClients: store.startupClients ?? [],
    complianceControls: store.complianceControls ?? [],
    modelCards: store.modelCards ?? [],
    portfolioProjects: store.portfolioProjects ?? [],
    jobApplications: store.jobApplications ?? [],
    freelanceLeads: store.freelanceLeads ?? [],
    invoices: store.invoices ?? [],
    careerProfile: store.careerProfile,
  };
}

export function upsertTool(tool: ToolDefinition) {
  const store = getDb();
  const idx = store.tools.findIndex((t) => t.id === tool.id);
  if (idx >= 0) store.tools[idx] = tool;
  else store.tools.unshift(tool);
  persist();
}

export function deleteTool(id: string): boolean {
  const store = getDb();
  const target = store.tools.find((t) => t.id === id);
  if (!target || target.isBuiltin) return false;
  store.tools = store.tools.filter((t) => t.id !== id);
  persist();
  return true;
}

export function upsertWorkflow(workflow: WorkflowDefinition) {
  const store = getDb();
  const idx = store.workflows.findIndex((w) => w.id === workflow.id);
  if (idx >= 0) store.workflows[idx] = workflow;
  else store.workflows.unshift(workflow);
  persist();
}

export function deleteWorkflow(id: string): boolean {
  const store = getDb();
  const before = store.workflows.length;
  store.workflows = store.workflows.filter((w) => w.id !== id);
  if (store.workflows.length === before) return false;
  persist();
  return true;
}

export function recordWorkflowRun(run: WorkflowRunRecord) {
  const store = getDb();
  store.workflowRuns.unshift(run);
  if (store.workflowRuns.length > 60) {
    store.workflowRuns = store.workflowRuns.slice(0, 60);
  }
  const wf = store.workflows.find((w) => w.id === run.workflowId);
  if (wf) {
    wf.runCount += 1;
    wf.lastRunAt = run.startedAt;
    wf.updatedAt = run.startedAt;
  }
  persist();
}

export function upsertAgent(agent: AgentDefinition) {
  const store = getDb();
  const idx = store.agents.findIndex((a) => a.id === agent.id);
  if (idx >= 0) store.agents[idx] = agent;
  else store.agents.unshift(agent);
  persist();
}

export function deleteAgent(id: string): boolean {
  const store = getDb();
  const target = store.agents.find((a) => a.id === id);
  if (!target || target.isBuiltin) return false;
  store.agents = store.agents.filter((a) => a.id !== id);
  persist();
  return true;
}

export function recordAgentRun(run: AgentRunRecord) {
  const store = getDb();
  store.agentRuns.unshift(run);
  if (store.agentRuns.length > 60) {
    store.agentRuns = store.agentRuns.slice(0, 60);
  }
  const agent = store.agents.find((a) => a.id === run.agentId);
  if (agent) {
    agent.runCount += 1;
    agent.lastRunAt = run.completedAt;
    agent.updatedAt = run.completedAt;
  }
  persist();
}

export function addTask(task: OperationalTask) {
  const store = getDb();
  store.tasks.unshift(task);
  persist();
}

export function updateTask(id: string, patch: Partial<OperationalTask>): OperationalTask | null {
  const store = getDb();
  const task = store.tasks.find((t) => t.id === id);
  if (!task) return null;
  Object.assign(task, patch, { updatedAt: new Date().toISOString() });
  persist();
  return task;
}

export function deleteTask(id: string): boolean {
  const store = getDb();
  const before = store.tasks.length;
  store.tasks = store.tasks.filter((t) => t.id !== id);
  if (store.tasks.length === before) return false;
  persist();
  return true;
}

export function addApproval(approval: ApprovalRequest) {
  const store = getDb();
  store.approvals.unshift(approval);
  persist();
}

export function addMemory(memory: MemoryItem) {
  const store = getDb();
  store.memories.unshift(memory);
  persist();
}

export function updateMemory(
  id: string,
  patch: Partial<Pick<MemoryItem, 'content' | 'category' | 'pinned'>>
): MemoryItem | null {
  const store = getDb();
  const target = store.memories.find((m) => m.id === id);
  if (!target) return null;
  if (typeof patch.content === 'string' && patch.content.trim()) target.content = patch.content.trim();
  if (typeof patch.category === 'string' && patch.category.trim()) target.category = patch.category.trim();
  if (typeof patch.pinned === 'boolean') target.pinned = patch.pinned;
  persist();
  return target;
}

export function deleteMemory(id: string): boolean {
  const store = getDb();
  const before = store.memories.length;
  store.memories = store.memories.filter((m) => m.id !== id);
  if (store.memories.length === before) return false;
  persist();
  return true;
}

export function addKbDoc(doc: KbDocument) {
  const store = getDb();
  if (!Array.isArray(store.kbDocs)) store.kbDocs = [];
  store.kbDocs.unshift(doc);
  if (store.kbDocs.length > 100) store.kbDocs = store.kbDocs.slice(0, 100);
  persist();
}

export function deleteKbDoc(id: string): boolean {
  const store = getDb();
  if (!Array.isArray(store.kbDocs)) return false;
  const before = store.kbDocs.length;
  store.kbDocs = store.kbDocs.filter((d) => d.id !== id);
  if (store.kbDocs.length === before) return false;
  persist();
  return true;
}

export function addDigitalisedDoc(doc: DigitalisedArtifact) {
  const store = getDb();
  if (!Array.isArray(store.digitalisedDocs)) store.digitalisedDocs = [];
  store.digitalisedDocs.unshift(doc);
  if (store.digitalisedDocs.length > 40) store.digitalisedDocs = store.digitalisedDocs.slice(0, 40);
  persist();
}

export function deleteDigitalisedDoc(id: string): boolean {
  const store = getDb();
  if (!Array.isArray(store.digitalisedDocs)) return false;
  const before = store.digitalisedDocs.length;
  store.digitalisedDocs = store.digitalisedDocs.filter((d) => d.id !== id);
  if (store.digitalisedDocs.length === before) return false;
  persist();
  return true;
}

export function addReminder(reminder: ReminderItem) {
  const store = getDb();
  store.reminders.unshift(reminder);
  persist();
}

export function toggleReminder(id: string): ReminderItem | null {
  const store = getDb();
  const rem = store.reminders.find((r) => r.id === id);
  if (!rem) return null;
  rem.completed = !rem.completed;
  persist();
  return rem;
}

export function deleteReminder(id: string): boolean {
  const store = getDb();
  const before = store.reminders.length;
  store.reminders = store.reminders.filter((r) => r.id !== id);
  if (store.reminders.length === before) return false;
  persist();
  return true;
}

export function addChatMessage(msg: ChatMessage) {
  const store = getDb();
  store.messages.push(msg);
  if (store.messages.length > 100) {
    store.messages = store.messages.slice(-100);
  }
  persist();
}

export function clearChatMessages() {
  const store = getDb();
  store.messages = [
    {
      id: makeId('msg'),
      role: 'assistant',
      content: 'Conversation cleared. Ready for your next Dhiyami task or custom tool command.',
      timestamp: new Date().toISOString(),
      model: 'gemini-helium',
    },
  ];
  persist();
}

export function addKnowledgeEntry(entry: KnowledgeEntry) {
  const store = getDb();
  store.knowledge.unshift(entry);
  if (store.knowledge.length > 200) {
    store.knowledge = store.knowledge.slice(0, 200);
  }
  persist();
}

export function updateKnowledgeEntry(id: string, patch: Partial<KnowledgeEntry>): KnowledgeEntry | null {
  const store = getDb();
  const item = store.knowledge.find((k) => k.id === id);
  if (!item) return null;
  Object.assign(item, patch, { updatedAt: new Date().toISOString() });
  persist();
  return item;
}

export function bumpKnowledgeUsage(ids: string[]) {
  if (ids.length === 0) return;
  const store = getDb();
  const idSet = new Set(ids);
  let dirty = false;
  for (const item of store.knowledge) {
    if (idSet.has(item.id)) {
      item.usageCount += 1;
      dirty = true;
    }
  }
  if (dirty) persist();
}

export function deleteKnowledgeEntry(id: string): boolean {
  const store = getDb();
  const before = store.knowledge.length;
  store.knowledge = store.knowledge.filter((k) => k.id !== id);
  if (store.knowledge.length === before) return false;
  persist();
  return true;
}

export function addFeedbackRecord(record: UserFeedbackRecord) {
  const store = getDb();
  store.feedback.unshift(record);
  if (store.feedback.length > 150) {
    store.feedback = store.feedback.slice(0, 150);
  }
  if (record.messageId && (record.rating === 'up' || record.rating === 'down')) {
    const msg = store.messages.find((m) => m.id === record.messageId);
    if (msg) msg.feedbackRating = record.rating;
  }
  persist();
}

export function addEvolutionProposal(proposal: EvolutionProposal) {
  const store = getDb();
  store.evolutions.unshift(proposal);
  if (store.evolutions.length > 80) {
    store.evolutions = store.evolutions.slice(0, 80);
  }
  persist();
}

export function getActiveCoreDirectiveText(): string {
  const store = getDb();
  const applied = store.evolutions
    .filter((e) => e.status === 'applied' && e.targetType === 'core_directive')
    .sort((a, b) => (b.appliedAt ?? b.createdAt).localeCompare(a.appliedAt ?? a.createdAt));
  if (applied.length > 0) return applied[0].proposedContent;
  return 'Ground every factual claim strictly in actual tool outputs and keep answers concise.';
}

export function updateEvolutionStatus(
  id: string,
  action: 'apply' | 'reject' | 'revert'
): { proposal: EvolutionProposal | null; error?: string } {
  const store = getDb();
  const proposal = store.evolutions.find((e) => e.id === id);
  if (!proposal) return { proposal: null, error: 'Evolution proposal not found.' };

  const now = new Date().toISOString();

  if (action === 'reject') {
    if (proposal.status !== 'pending') {
      return { proposal: null, error: 'Only pending proposals can be rejected.' };
    }
    proposal.status = 'rejected';
    proposal.resolvedAt = now;
    persist();
    return { proposal };
  }

  if (action === 'apply') {
    if (proposal.status !== 'pending') {
      return { proposal: null, error: 'Only pending proposals can be applied.' };
    }
    if (proposal.targetType === 'agent_prompt' && proposal.targetAgentId) {
      const agent = store.agents.find((a) => a.id === proposal.targetAgentId);
      if (!agent) {
        return { proposal: null, error: 'Target AI agent no longer exists.' };
      }
      proposal.previousContent = agent.systemPrompt;
      agent.systemPrompt = proposal.proposedContent;
      agent.updatedAt = now;
    } else if (proposal.targetType === 'core_directive') {
      proposal.previousContent = getActiveCoreDirectiveText();
    }
    proposal.status = 'applied';
    proposal.appliedAt = now;
    proposal.resolvedAt = now;
    persist();
    return { proposal };
  }

  // revert
  if (proposal.status !== 'applied') {
    return { proposal: null, error: 'Only applied upgrades can be reverted.' };
  }
  if (proposal.targetType === 'agent_prompt' && proposal.targetAgentId) {
    const agent = store.agents.find((a) => a.id === proposal.targetAgentId);
    if (agent) {
      agent.systemPrompt = proposal.previousContent;
      agent.updatedAt = now;
    }
  }
  proposal.status = 'reverted';
  proposal.resolvedAt = now;
  persist();
  return { proposal };
}

export function addAutoLearnCycle(record: AutoLearnCycleRecord) {
  const store = getDb();
  store.autoLearnHistory.unshift(record);
  if (store.autoLearnHistory.length > 60) {
    store.autoLearnHistory = store.autoLearnHistory.slice(0, 60);
  }
  persist();
}

export function updateLearningSettings(patch: Partial<LearningSettings>): LearningSettings {
  const store = getDb();
  const nextTopics = Array.isArray(patch.autoLearnTopics)
    ? patch.autoLearnTopics.map((t) => String(t).trim()).filter(Boolean).slice(0, 25)
    : store.learningSettings.autoLearnTopics;

  store.learningSettings = {
    ...store.learningSettings,
    ...patch,
    maxInjectedEntries: Math.max(
      1,
      Math.min(10, Math.floor(patch.maxInjectedEntries ?? store.learningSettings.maxInjectedEntries))
    ),
    idleMinutes: Math.max(
      1,
      Math.min(120, Math.floor(patch.idleMinutes ?? store.learningSettings.idleMinutes))
    ),
    intervalMinutes: Math.max(
      5,
      Math.min(720, Math.floor(patch.intervalMinutes ?? store.learningSettings.intervalMinutes))
    ),
    maxDailyCycles: Math.max(
      1,
      Math.min(24, Math.floor(patch.maxDailyCycles ?? store.learningSettings.maxDailyCycles))
    ),
    autoLearnTopics: nextTopics,
  };
  persist();
  return store.learningSettings;
}

export function addVoiceProfile(profile: VoiceProfile) {
  const store = getDb();
  store.voiceProfiles.push(profile);
  persist();
}

export function deleteVoiceProfile(id: string): boolean {
  const store = getDb();
  const target = store.voiceProfiles.find((v) => v.id === id);
  if (!target || target.isBuiltin) return false;
  store.voiceProfiles = store.voiceProfiles.filter((v) => v.id !== id);
  persist();
  return true;
}

export function addPlaybook(playbook: LearnedPlaybook) {
  const store = getDb();
  if (!Array.isArray(store.playbooks)) store.playbooks = [];
  store.playbooks.unshift(playbook);
  if (store.playbooks.length > 80) {
    store.playbooks = store.playbooks.slice(0, 80);
  }
  persist();
}

export function updatePlaybook(id: string, patch: Partial<LearnedPlaybook>): LearnedPlaybook | null {
  const store = getDb();
  if (!Array.isArray(store.playbooks)) return null;
  const item = store.playbooks.find((p) => p.id === id);
  if (!item) return null;
  Object.assign(item, patch, { updatedAt: new Date().toISOString() });
  persist();
  return item;
}

export function bumpPlaybookRun(id: string) {
  const store = getDb();
  const item = (store.playbooks ?? []).find((p) => p.id === id);
  if (!item) return;
  item.runCount += 1;
  item.lastRunAt = new Date().toISOString();
  item.updatedAt = item.lastRunAt;
  persist();
}

export function deletePlaybook(id: string): boolean {
  const store = getDb();
  if (!Array.isArray(store.playbooks)) return false;
  const before = store.playbooks.length;
  store.playbooks = store.playbooks.filter((p) => p.id !== id);
  if (store.playbooks.length === before) return false;
  persist();
  return true;
}

export function addPlaybookReport(report: PlaybookReport) {
  const store = getDb();
  if (!Array.isArray(store.playbookReports)) store.playbookReports = [];
  store.playbookReports.unshift(report);
  if (store.playbookReports.length > 50) {
    store.playbookReports = store.playbookReports.slice(0, 50);
  }
  persist();
}

export function deletePlaybookReport(id: string): boolean {
  const store = getDb();
  if (!Array.isArray(store.playbookReports)) return false;
  const before = store.playbookReports.length;
  store.playbookReports = store.playbookReports.filter((r) => r.id !== id);
  if (store.playbookReports.length === before) return false;
  persist();
  return true;
}

export function upsertStartupClient(client: StartupClient) {
  const store = getDb();
  if (!Array.isArray(store.startupClients)) store.startupClients = [];
  const idx = store.startupClients.findIndex((c) => c.id === client.id);
  if (idx >= 0) store.startupClients[idx] = client;
  else store.startupClients.unshift(client);
  persist();
}

export function deleteStartupClient(id: string): boolean {
  const store = getDb();
  if (!Array.isArray(store.startupClients)) return false;
  const before = store.startupClients.length;
  store.startupClients = store.startupClients.filter((c) => c.id !== id);
  if (store.startupClients.length === before) return false;
  persist();
  return true;
}

export function updateComplianceControl(
  id: string,
  patch: Partial<Pick<ComplianceControl, 'status' | 'evidenceNote'>>
): ComplianceControl | null {
  const store = getDb();
  if (!Array.isArray(store.complianceControls)) return null;
  const target = store.complianceControls.find((c) => c.id === id);
  if (!target) return null;
  if (patch.status) target.status = patch.status;
  if (typeof patch.evidenceNote === 'string') target.evidenceNote = patch.evidenceNote.trim();
  target.updatedAt = new Date().toISOString();
  persist();
  return target;
}

export function addModelCard(card: ModelCardEntry) {
  const store = getDb();
  if (!Array.isArray(store.modelCards)) store.modelCards = [];
  store.modelCards.unshift(card);
  if (store.modelCards.length > 60) store.modelCards = store.modelCards.slice(0, 60);
  persist();
}

export function deleteModelCard(id: string): boolean {
  const store = getDb();
  if (!Array.isArray(store.modelCards)) return false;
  const before = store.modelCards.length;
  store.modelCards = store.modelCards.filter((m) => m.id !== id);
  if (store.modelCards.length === before) return false;
  persist();
  return true;
}

export function upsertPortfolioProject(project: PortfolioProject) {
  const store = getDb();
  if (!Array.isArray(store.portfolioProjects)) store.portfolioProjects = [];
  const idx = store.portfolioProjects.findIndex((p) => p.id === project.id);
  if (idx >= 0) store.portfolioProjects[idx] = project;
  else store.portfolioProjects.unshift(project);
  persist();
}

export function deletePortfolioProject(id: string): boolean {
  const store = getDb();
  if (!Array.isArray(store.portfolioProjects)) return false;
  const before = store.portfolioProjects.length;
  store.portfolioProjects = store.portfolioProjects.filter((p) => p.id !== id);
  if (store.portfolioProjects.length === before) return false;
  persist();
  return true;
}

export function upsertJobApplication(job: JobApplication) {
  const store = getDb();
  if (!Array.isArray(store.jobApplications)) store.jobApplications = [];
  const idx = store.jobApplications.findIndex((j) => j.id === job.id);
  if (idx >= 0) store.jobApplications[idx] = job;
  else store.jobApplications.unshift(job);
  persist();
}

export function deleteJobApplication(id: string): boolean {
  const store = getDb();
  if (!Array.isArray(store.jobApplications)) return false;
  const before = store.jobApplications.length;
  store.jobApplications = store.jobApplications.filter((j) => j.id !== id);
  if (store.jobApplications.length === before) return false;
  persist();
  return true;
}

export function upsertFreelanceLead(lead: FreelanceLead) {
  const store = getDb();
  if (!Array.isArray(store.freelanceLeads)) store.freelanceLeads = [];
  const idx = store.freelanceLeads.findIndex((l) => l.id === lead.id);
  if (idx >= 0) store.freelanceLeads[idx] = lead;
  else store.freelanceLeads.unshift(lead);
  persist();
}

export function deleteFreelanceLead(id: string): boolean {
  const store = getDb();
  if (!Array.isArray(store.freelanceLeads)) return false;
  const before = store.freelanceLeads.length;
  store.freelanceLeads = store.freelanceLeads.filter((l) => l.id !== id);
  if (store.freelanceLeads.length === before) return false;
  persist();
  return true;
}

export function upsertInvoice(invoice: InvoiceRecord) {
  const store = getDb();
  if (!Array.isArray(store.invoices)) store.invoices = [];
  const idx = store.invoices.findIndex((i) => i.id === invoice.id);
  if (idx >= 0) store.invoices[idx] = invoice;
  else store.invoices.unshift(invoice);
  persist();
}

export function deleteInvoice(id: string): boolean {
  const store = getDb();
  if (!Array.isArray(store.invoices)) return false;
  const before = store.invoices.length;
  store.invoices = store.invoices.filter((i) => i.id !== id);
  if (store.invoices.length === before) return false;
  persist();
  return true;
}

export function updateCareerProfile(patch: Partial<CareerProfile>): CareerProfile {
  const store = getDb();
  const seed = createSeedDatabase();
  const current = store.careerProfile ?? seed.careerProfile!;
  const updated: CareerProfile = {
    ...current,
    ...patch,
    skills: Array.isArray(patch.skills)
      ? patch.skills.map((s) => s.trim()).filter(Boolean).slice(0, 40)
      : current.skills,
    updatedAt: new Date().toISOString(),
  };
  store.careerProfile = updated;
  persist();
  return updated;
}


