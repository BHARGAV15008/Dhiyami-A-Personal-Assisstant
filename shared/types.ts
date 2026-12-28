export type SafetyTier = 'auto' | 'confirm' | 'blocked';

export type ToolKind = 'builtin' | 'http' | 'template' | 'transform';

export type ToolCategory =
  | 'assistant'
  | 'integration'
  | 'productivity'
  | 'research'
  | 'developer'
  | 'automation';

export interface ToolParamProperty {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object';
  description: string;
  enum?: string[];
}

export interface ToolParameterSchema {
  type: 'object';
  properties: Record<string, ToolParamProperty>;
  required?: string[];
}

export interface HttpToolConfig {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  headers?: Record<string, string>;
  bodyTemplate?: string;
}

export interface TemplateToolConfig {
  template: string;
  outputFormat: 'text' | 'json';
}

export type TransformOperation =
  | 'text_stats'
  | 'json_prettify'
  | 'extract_action_items'
  | 'timestamp_format'
  | 'base64_encode';

export interface TransformToolConfig {
  operation: TransformOperation;
}

export interface ToolDefinition {
  id: string;
  name: string;
  displayName: string;
  description: string;
  category: ToolCategory;
  group?: string;
  kind: ToolKind;
  safetyTier: SafetyTier;
  enabled: boolean;
  isBuiltin: boolean;
  parameters: ToolParameterSchema;
  httpConfig?: HttpToolConfig;
  templateConfig?: TemplateToolConfig;
  transformConfig?: TransformToolConfig;
  sampleArgs?: Record<string, unknown>;
  runCount: number;
  lastRunAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowStep {
  id: string;
  toolName: string;
  label: string;
  argumentsTemplate: string;
  outputKey: string;
}

export interface WorkflowDefinition {
  id: string;
  slug: string;
  name: string;
  description: string;
  version: string;
  author: string;
  source: 'dhiyami' | 'custom';
  inputVariables: Array<{
    name: string;
    label: string;
    defaultValue: string;
  }>;
  steps: WorkflowStep[];
  runCount: number;
  lastRunAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowStepResult {
  stepId: string;
  label: string;
  toolName: string;
  outputKey: string;
  status: 'ok' | 'error' | 'awaiting_approval';
  output: string;
  durationMs: number;
}

export interface WorkflowRunRecord {
  id: string;
  workflowId: string;
  workflowName: string;
  inputs: Record<string, string>;
  status: 'completed' | 'failed' | 'awaiting_approval';
  stepResults: WorkflowStepResult[];
  finalOutput: string;
  totalDurationMs: number;
  startedAt: string;
}

export type TaskStatus = 'queued' | 'in_progress' | 'completed' | 'failed';
export type TaskPriority = 'low' | 'medium' | 'high';

export interface OperationalTask {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assignedTool?: string;
  scheduleLabel?: string;
  dueDate?: string;
  lastResult?: string;
  createdAt: string;
  updatedAt: string;
}

export type ApprovalStatus = 'pending' | 'approved' | 'denied';

export interface ApprovalRequest {
  id: string;
  actionType: string;
  toolName: string;
  description: string;
  payload: Record<string, unknown>;
  tier: 'confirm' | 'blocked';
  status: ApprovalStatus;
  requestedBy: 'assistant' | 'workflow' | 'user' | 'system';
  resolutionNote?: string;
  executionResult?: string;
  createdAt: string;
  resolvedAt?: string;
}

export interface MemoryItem {
  id: string;
  content: string;
  category: string;
  source: string;
  pinned?: boolean;
  confidence?: number;
  provenance?: string;
  createdAt: string;
}

export interface KbChunk {
  id: string;
  docId: string;
  filename: string;
  text: string;
  terms: string[];
}

export interface KbDocument {
  id: string;
  title: string;
  filename: string;
  content: string;
  tags: string[];
  chunkCount: number;
  byteLength: number;
  chunks: KbChunk[];
  createdAt: string;
}

export interface AuditChainEntry {
  id: string;
  index: number;
  prevHash: string;
  hash: string;
  timestamp: string;
  action: string;
  toolName: string;
  status: ExecutionStatus;
  summary: string;
}

export interface AuditChainVerification {
  valid: boolean;
  totalEntries: number;
  brokenAtIndex?: number;
  headHash: string;
  message: string;
}

export interface DigitalisedArtifact {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  magicSignature: string;
  entropy: number;
  histogram: number[];
  dimensions?: { width: number; height: number } | null;
  sha256: string;
  summary?: string;
  extractedText?: string;
  entities?: Array<{ label: string; value: string }>;
  createdAt: string;
}

export interface ReminderItem {
  id: string;
  text: string;
  dueAt: string;
  completed: boolean;
  createdAt: string;
}

export type ExecutionSource = 'assistant' | 'workflow' | 'tool_test' | 'approval' | 'node_controller';
export type ExecutionStatus = 'ok' | 'error' | 'awaiting_approval' | 'blocked';

export interface ExecutionLog {
  id: string;
  timestamp: string;
  source: ExecutionSource;
  toolName: string;
  status: ExecutionStatus;
  durationMs: number;
  summary: string;
  args: Record<string, unknown>;
  result?: unknown;
  error?: string;
}

export interface ChatToolTrace {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  status: ExecutionStatus;
  durationMs: number;
  output: string;
  approvalId?: string;
}

export type SpecialistMode = 'operations' | 'coder' | 'ai_ml' | 'cybersecurity' | 'companion';

export type ToneMode = 'auto' | 'professional' | 'casual' | 'incident' | 'friend' | 'girlfriend' | 'romantic';

export type ResolvedTone = 'professional' | 'casual' | 'incident' | 'friend' | 'girlfriend' | 'romantic';

export type AssistantVoice = 'Charon' | 'Fenrir' | 'Kore' | 'Puck' | 'Zephyr';

export type VoiceProvider =
  | 'builtin'
  | 'cloned_audio'
  | 'elevenlabs'
  | 'fish_audio'
  | 'huggingface'
  | 'audio_url';

export interface VoiceProfile {
  id: string;
  name: string;
  provider: VoiceProvider;
  externalId?: string;
  sourceUrl?: string;
  baseVoice: AssistantVoice;
  stylePrompt: string;
  description?: string;
  language?: string;
  sampleFileName?: string;
  tags?: string[];
  isBuiltin: boolean;
  directProviderPlayback?: boolean;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  model?: string;
  thinkingLevel?: string;
  specialistMode?: SpecialistMode;
  tone?: ResolvedTone;
  toneReason?: string;
  learnedUsedCount?: number;
  feedbackRating?: 'up' | 'down';
  traces?: ChatToolTrace[];
  citations?: Array<{ url: string; title?: string }>;
  error?: string;
}

export interface DashboardSummary {
  activeTools: number;
  totalTools: number;
  queuedTasks: number;
  completedTasks: number;
  pendingApprovals: number;
  totalWorkflows: number;
  totalRuns: number;
  successRate: number;
  avgDurationMs: number;
  dailyActivity: Array<{
    date: string;
    label: string;
    ok: number;
    error: number;
    approval: number;
    avgLatencyMs: number;
  }>;
  recentLogs: ExecutionLog[];
  pendingApprovalItems: ApprovalRequest[];
  geminiConfigured: boolean;
  elevenlabsConfigured?: boolean;
}

export type ManagedSecretName = 'GEMINI_API_KEY' | 'ELEVENLABS_API_KEY';

export interface SecretStatus {
  name: ManagedSecretName;
  label: string;
  description: string;
  required: boolean;
  configured: boolean;
  source: 'environment' | 'settings' | 'none';
  maskedValue?: string;
  updatedAt?: string;
}

export interface SecretsStatusResponse {
  secrets: SecretStatus[];
  features: {
    assistantReplies: boolean;
    voiceSynthesis: boolean;
    micTranscription: boolean;
    elevenLabsVoice: boolean;
  };
}

export interface PcBridgeStatus {
  connected: boolean;
  managed: boolean;
  backend?: string;
  os?: string;
  screenWidth?: number;
  screenHeight?: number;
  error?: string | null;
  pid?: number;
}

export interface AgentDefinition {
  id: string;
  name: string;
  role: string;
  group?: string;
  description: string;
  specialistMode: SpecialistMode;
  systemPrompt: string;
  allowedTools: string[];
  thinkingLevel: 'minimal' | 'low' | 'medium' | 'high';
  toneMode?: ToneMode;
  enabled: boolean;
  isBuiltin: boolean;
  runCount: number;
  lastRunAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type AgentRunStatus = 'completed' | 'failed' | 'awaiting_approval';

export interface AgentRunRecord {
  id: string;
  batchId?: string;
  agentId: string;
  agentName: string;
  agentRole: string;
  taskPrompt: string;
  status: AgentRunStatus;
  output: string;
  tone?: ResolvedTone;
  toneReason?: string;
  traces: ChatToolTrace[];
  citations?: Array<{ url: string; title?: string }>;
  durationMs: number;
  error?: string;
  startedAt: string;
  completedAt: string;
}

export type KnowledgeSourceType =
  | 'web'
  | 'book'
  | 'pdf'
  | 'paper'
  | 'article'
  | 'url'
  | 'user_feedback'
  | 'ai_synthesis';

export interface KnowledgeEntry {
  id: string;
  title: string;
  sourceType: KnowledgeSourceType;
  sourceRef?: string;
  author?: string;
  domain: SpecialistMode | 'general';
  summary: string;
  keyTakeaways: string[];
  tags: string[];
  confidence: number;
  enabled: boolean;
  usageCount: number;
  citations?: Array<{ url: string; title?: string }>;
  createdAt: string;
  updatedAt: string;
}

export interface UserFeedbackRecord {
  id: string;
  messageId?: string;
  rating: 'up' | 'down' | 'correction';
  userPrompt: string;
  assistantReply: string;
  correctionNote?: string;
  specialistMode?: SpecialistMode;
  distilledLesson?: string;
  knowledgeId?: string;
  createdAt: string;
}

export type EvolutionTargetType = 'core_directive' | 'agent_prompt';
export type EvolutionStatus = 'pending' | 'applied' | 'rejected' | 'reverted';

export interface EvolutionProposal {
  id: string;
  title: string;
  targetType: EvolutionTargetType;
  targetAgentId?: string;
  targetName: string;
  rationale: string;
  previousContent: string;
  proposedContent: string;
  confidence: number;
  basedOnKnowledgeIds: string[];
  basedOnFeedbackIds: string[];
  status: EvolutionStatus;
  versionTag: string;
  createdAt: string;
  appliedAt?: string;
  resolvedAt?: string;
}

export interface LearningSettings {
  autoInjectKnowledge: boolean;
  autoLearnFromFeedback: boolean;
  maxInjectedEntries: number;
  autoLearnWhenIdle: boolean;
  idleMinutes: number;
  intervalMinutes: number;
  maxDailyCycles: number;
  autoProposeUpgrades: boolean;
  autoLearnTopics: string[];
}

export interface AutoLearnCycleRecord {
  id: string;
  topic: string;
  domain: SpecialistMode | 'general';
  mode: 'web' | 'ai_synthesis';
  status: 'completed' | 'failed';
  fromQueue: boolean;
  knowledgeId?: string;
  knowledgeTitle?: string;
  evolutionId?: string;
  durationMs: number;
  error?: string;
  completedAt: string;
}

export interface AutoLearnStatus {
  isRunning: boolean;
  enabled: boolean;
  cyclesToday: number;
  maxDailyCycles: number;
  remainingToday: number;
  idleSeconds: number;
  idleThresholdSeconds: number;
  lastActivityAt: string;
  lastCycleAt?: string;
  nextEligibleAt?: string;
  nextPlannedTopic: string;
  nextPlannedDomain: SpecialistMode | 'general';
  nextPlannedMode: 'web' | 'ai_synthesis';
  nextFromQueue: boolean;
  cooldownUntil?: string;
  cooldownReason?: string;
}

export interface SystemProcessItem {
  pid: number;
  name: string;
  cpuPct: number;
  memPct: number;
}

export interface SystemSnapshot {
  capturedAt: string;
  monitorPaused?: boolean;
  hostname: string;
  platform: string;
  arch: string;
  release: string;
  uptimeSeconds: number;
  nodeVersion: string;
  serverPid: number;
  serverUptimeSeconds: number;
  cpu: {
    cores: number;
    model: string;
    usagePct: number;
    load1m: number;
    load5m: number;
    load15m: number;
  };
  memory: {
    totalBytes: number;
    usedBytes: number;
    freeBytes: number;
    usagePct: number;
    processRssBytes: number;
    processHeapUsedBytes: number;
    processHeapTotalBytes: number;
  };
  disk: {
    path: string;
    totalBytes: number;
    usedBytes: number;
    freeBytes: number;
    usagePct: number;
  } | null;
  network: {
    interfaceCount: number;
    externalIpv4Count: number;
    externalIpv6Count: number;
    loopbackCount: number;
    interfaceNames: string[];
  };
  processes: SystemProcessItem[];
}

export type PlaybookCategory =
  | 'security'
  | 'pentest_defense'
  | 'ai_ml'
  | 'research'
  | 'engineering'
  | 'operations'
  | 'general';

export interface PlaybookStep {
  phase: string;
  title: string;
  commandOrAction: string;
  expectedEvidence: string;
  safetyNote?: string;
}

export interface LearnedPlaybook {
  id: string;
  title: string;
  toolName: string;
  sourceTitle: string;
  sourceType: KnowledgeSourceType;
  sourceRef?: string;
  knowledgeId?: string;
  domain: SpecialistMode | 'general';
  category: PlaybookCategory;
  purpose: string;
  prerequisites: string[];
  steps: PlaybookStep[];
  checklists: string[];
  mappedDhiyamiTools: string[];
  reportTemplate: string[];
  safetyRules: string[];
  tags: string[];
  enabled: boolean;
  runCount: number;
  lastRunAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlaybookToolTrace {
  toolName: string;
  displayName: string;
  status: ExecutionStatus;
  durationMs: number;
  summary: string;
  output: unknown;
}

export interface PlaybookSeverityCounts {
  critical: number;
  high: number;
  medium: number;
  low: number;
  info: number;
}

export type PlaybookRiskRating = 'Critical' | 'High' | 'Medium' | 'Low' | 'Informational';

export interface PlaybookReport {
  id: string;
  playbookId: string;
  playbookTitle: string;
  toolName: string;
  targetName: string;
  scopeSummary: string;
  evidencePreview: string;
  overallRisk: PlaybookRiskRating;
  score?: number;
  grade?: string;
  severityCounts: PlaybookSeverityCounts;
  toolTraces: PlaybookToolTrace[];
  reportMarkdown: string;
  recommendations: string[];
  sourceCitations: Array<{ title: string; ref?: string }>;
  durationMs: number;
  createdAt: string;
}

export type StartupStage = 'lead' | 'scoping' | 'active' | 'retest' | 'retainer' | 'completed';

export interface StartupClient {
  id: string;
  name: string;
  industry: string;
  contactName: string;
  stage: StartupStage;
  monthlyRetainerUsd: number;
  scopeSummary: string;
  targetDate?: string;
  createdAt: string;
  updatedAt: string;
}

export type ComplianceFramework = 'SOC 2' | 'ISO 27001' | 'GDPR' | 'EU AI Act';
export type ComplianceStatus = 'passing' | 'in_progress' | 'gap';

export interface ComplianceControl {
  id: string;
  framework: ComplianceFramework;
  code: string;
  title: string;
  status: ComplianceStatus;
  evidenceNote: string;
  mappedTool?: string;
  updatedAt: string;
}

export interface ModelCardEntry {
  id: string;
  modelName: string;
  version: string;
  provider: string;
  owner: string;
  riskTier: 'minimal' | 'limited' | 'high';
  intendedUse: string;
  evalMetrics: string;
  guardrails: string;
  limitations: string;
  complianceTags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PortfolioProject {
  id: string;
  title: string;
  tagline: string;
  category: 'ai_ml' | 'security' | 'fullstack' | 'saas' | 'research';
  role: string;
  techStack: string[];
  impactMetrics: string;
  summary: string;
  liveUrl?: string;
  repoUrl?: string;
  featured: boolean;
  createdAt: string;
  updatedAt: string;
}

export type JobStage = 'saved' | 'applied' | 'interview' | 'offer' | 'rejected';

export interface JobApplication {
  id: string;
  company: string;
  role: string;
  location: string;
  stage: JobStage;
  salaryRange?: string;
  jobUrl?: string;
  matchScore?: number;
  notes: string;
  nextFollowUp?: string;
  createdAt: string;
  updatedAt: string;
}

export type FreelanceStage =
  | 'lead'
  | 'proposal_sent'
  | 'negotiation'
  | 'won'
  | 'in_progress'
  | 'qa_testing'
  | 'delivered'
  | 'lost';

export interface FreelanceChecklistItem {
  id: string;
  title: string;
  kind: 'milestone' | 'qa_test' | 'handoff';
  status: 'todo' | 'pass' | 'fail';
  notes?: string;
}

export interface FreelanceLead {
  id: string;
  clientName: string;
  platform: string;
  projectTitle: string;
  stage: FreelanceStage;
  budgetUsd: number;
  timeline: string;
  scopeSummary: string;
  contactOrUrl?: string;
  bidDraft?: string;
  checklist?: FreelanceChecklistItem[];
  deliveryNotes?: string;
  portfolioProjectId?: string;
  createdAt: string;
  updatedAt: string;
}

export type InvoiceDocKind = 'invoice' | 'quote';
export type InvoiceStatus = 'draft' | 'sent' | 'paid' | 'overdue';

export interface InvoiceLineItem {
  description: string;
  quantity: number;
  unitPriceUsd: number;
}

export interface InvoiceRecord {
  id: string;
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
  createdAt: string;
  updatedAt: string;
}

export interface CareerProfile {
  fullName: string;
  headline: string;
  email: string;
  location: string;
  websiteUrl?: string;
  githubUrl?: string;
  linkedinUrl?: string;
  summary: string;
  skills: string[];
  updatedAt: string;
}

export interface AppStatePayload {
  summary: DashboardSummary;
  tools: ToolDefinition[];
  workflows: WorkflowDefinition[];
  workflowRuns: WorkflowRunRecord[];
  agents: AgentDefinition[];
  agentRuns: AgentRunRecord[];
  tasks: OperationalTask[];
  approvals: ApprovalRequest[];
  memories: MemoryItem[];
  reminders: ReminderItem[];
  logs: ExecutionLog[];
  messages: ChatMessage[];
  knowledge: KnowledgeEntry[];
  feedback: UserFeedbackRecord[];
  evolutions: EvolutionProposal[];
  learningSettings: LearningSettings;
  autoLearnHistory: AutoLearnCycleRecord[];
  autoLearnStatus?: AutoLearnStatus;
  voiceProfiles: VoiceProfile[];
  kbDocs?: KbDocument[];
  auditChain?: AuditChainEntry[];
  digitalisedDocs?: DigitalisedArtifact[];
  playbooks?: LearnedPlaybook[];
  playbookReports?: PlaybookReport[];
  startupClients?: StartupClient[];
  complianceControls?: ComplianceControl[];
  modelCards?: ModelCardEntry[];
  portfolioProjects?: PortfolioProject[];
  jobApplications?: JobApplication[];
  freelanceLeads?: FreelanceLead[];
  invoices?: InvoiceRecord[];
  careerProfile?: CareerProfile;
  systemSnapshot?: SystemSnapshot;
}

export type NodeControlAction = 'start' | 'pause' | 'stop' | 'restart';

export interface NodeControlResult {
  ok: boolean;
  nodeId: string;
  action: NodeControlAction;
  message: string;
  warning?: string;
  state: AppStatePayload;
}
