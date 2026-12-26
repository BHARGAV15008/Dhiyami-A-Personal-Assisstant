import { authHeaders, getBase } from './api';

export type AssistantModeId = 'default' | 'coder' | 'aiml' | 'cyber' | 'research' | 'friend' | 'girlfriend' | 'romantic';
export type VoiceProfileId =
  | 'aria'
  | 'maya'
  | 'ana'
  | 'kavya'
  | 'dhiyami'
  | 'clean'
  | 'andrew'
  | 'arjun'
  | 'Urvashi'
  | 'custom'
  | `clone:${string}`;

export interface InternetVoiceItem {
  voiceId: string;
  provider: string;
  label: string;
  gender: string;
  locale: string;
  style: string;
  requiresKey?: boolean;
}

export interface ClonedVoiceMeta {
  id: string;
  name: string;
  backend: string;
  remoteVoiceId?: string;
  baseVoiceId: string;
  gender: string;
  f0Hz: number;
  pitchRatio: number;
  durationSec: number;
  createdAt: number;
}

export interface ModeMeta {
  id: AssistantModeId;
  label: string;
  short: string;
  accent: string;
  description: string;
}

export interface VoiceProfileMeta {
  id: VoiceProfileId;
  label: string;
  description: string;
  voice: string;
  pitch: string;
  rate: string;
  fx: number;
}

export interface OpsPrefs {
  mode: AssistantModeId;
  voice_profile: VoiceProfileId;
  sound_cues: boolean;
}

export interface ActionEntry {
  ts?: number;
  kind?: string;
  action?: string;
  target?: string;
  detail?: string;
  [k: string]: unknown;
}

export interface OpsOverview {
  status: string;
  platform: string;
  python: string;
  uptime_s: number;
  brain: { model: string; ms: number };
  prefs: OpsPrefs;
  modes: ModeMeta[];
  voice_profiles: VoiceProfileMeta[];
  counts: {
    builtin_tools: number;
    specialist_tools: number;
    custom_tools: number;
    custom_tools_enabled: number;
    reminders_pending: number;
    memory_facts: number;
    recent_actions: number;
  };
  recent_actions: ActionEntry[];
  bugbounty: Record<string, unknown> | null;
}

export interface ToolParamSpec {
  type: string;
  description?: string;
  required?: boolean;
  default?: unknown;
}

export interface CustomToolDef {
  name: string;
  display_name?: string;
  description: string;
  category: 'custom' | 'coder' | 'aiml' | 'cyber' | 'research' | 'automation';
  type: 'http' | 'transform' | 'shell';
  enabled: boolean;
  needs_confirm?: boolean;
  parameters: Record<string, ToolParamSpec>;
  config: Record<string, unknown>;
  created_at?: number;
  updated_at?: number;
}

export interface CatalogTool {
  name: string;
  display_name?: string;
  description: string;
  source: string;
  category: string;
  group?: string;
  type?: string;
  risk: string;
  enabled: boolean;
  needs_confirm?: boolean;
  parameters?: Record<string, unknown>;
  config?: Record<string, unknown>;
}

export interface ReminderItem {
  id: number;
  due: number;
  due_iso: string;
  text: string;
  done: boolean;
}

export interface MemoryFact {
  id: number;
  fact: string;
  ts: number;
  ts_iso: string;
}

export interface CustomToolTemplate extends CustomToolDef {
  installed?: boolean;
}

export type VaultKind = 'paper' | 'cve' | 'repo' | 'snippet' | 'note' | 'bookmark';

export interface VaultItem {
  id: string;
  title: string;
  kind: VaultKind;
  content: string;
  url: string;
  tags: string[];
  meta?: Record<string, unknown>;
  created_at: number;
  created_iso: string;
}

export type AutomationKind = 'arxiv_digest' | 'cve_watch' | 'hf_watch' | 'custom_tool';

export interface AutomationHistoryEntry {
  ts: number;
  iso: string;
  ok: boolean;
  elapsed_ms: number;
  summary: string;
}

export interface AutomationJob {
  id: string;
  name: string;
  kind: AutomationKind;
  interval_minutes: number;
  config: Record<string, unknown>;
  save_to_vault: boolean;
  enabled: boolean;
  created_at: number;
  last_run_at: number | null;
  last_run_iso: string | null;
  last_ok: boolean | null;
  last_summary: string;
  history: AutomationHistoryEntry[];
}

export interface AutomationPreset {
  preset_id: string;
  name: string;
  kind: AutomationKind;
  interval_minutes: number;
  save_to_vault: boolean;
  config: Record<string, unknown>;
}

export interface SwarmAgent {
  id: string;
  name: string;
  role: string;
  category?: 'cyber' | 'aiml' | 'core';
  group?: string;
  accent: string;
  topology: 'globe' | 'shield' | 'neural' | 'torus' | 'constellation';
  builtin: boolean;
  preferred_model?: string;
  system_prompt?: string;
  tools: string[];
}

export interface SwarmGroup {
  id: string;
  label: string;
  category: 'cyber' | 'aiml' | 'core';
  accent: string;
  description: string;
  count: number;
  agent_ids: string[];
}

export interface SwarmReportAgentEntry {
  task_id: string;
  agent_id: string;
  agent_name: string;
  role: string;
  category: string;
  group: string;
  status: string;
  ok: boolean | null;
  elapsed_ms: number | null;
  model_used: string;
  tool: string | null;
  findings_count: number;
  severity: string;
  highlights: string[];
  response: string;
}

export interface SwarmReportGroup {
  category: string;
  category_label: string;
  group: string;
  agent_count: number;
  tool_runs: number;
  findings_count: number;
  agents: SwarmReportAgentEntry[];
}

export interface SwarmReport {
  ok: boolean;
  mission_id: string;
  mission_name: string;
  created_iso: string;
  target: string;
  summary: {
    total_tasks: number;
    completed: number;
    running: number;
    failed: number;
    tools_executed: number;
    total_findings: number;
    severity_breakdown: Record<string, number>;
    groups_count: number;
  };
  coordinator_summary: string;
  groups: SwarmReportGroup[];
  markdown: string;
}

export interface SwarmTask {
  id: string;
  mission_id: string;
  agent_id: string;
  category?: string;
  group?: string;
  tool: string;
  label: string;
  topology: 'idle' | 'globe' | 'shield' | 'neural' | 'torus' | 'constellation' | 'alert';
  status: 'queued' | 'running' | 'completed' | 'failed';
  ok: boolean | null;
  elapsed_ms: number | null;
  model_used?: string;
  findings_count?: number;
  severity?: string;
  highlights?: string[];
  result: Record<string, unknown> | null;
}

export interface SwarmMissionPreset {
  id: string;
  name: string;
  description: string;
  tasks: Array<{ agent_id: string; tool: string; label: string; args: Record<string, unknown> }>;
}

export interface ProdTelemetry {
  ok: boolean;
  latency: {
    global_p50_ms: number;
    global_p95_ms: number;
    global_p99_ms: number;
    routes: Array<{ route: string; count: number; errors: number; p50_ms: number; p95_ms: number; p99_ms: number }>;
    recent_errors: Array<{ trace_id: string; route: string; error: string; ts: string }>;
  };
  cache: { backend: string; entries: number; hits: number; misses: number; hit_rate: number };
  db_pool: { pool_size: number; idle_connections: number; total_checkouts: number; wal_enabled: boolean };
  circuits: Record<string, { state: string; failures: number; retry_in_s: number }>;
  feature_flags: Record<string, boolean>;
  backups: Array<{ file: string; bytes: number; mtime: number }>;
  jobs: Array<{ id: string; kind: string; status: string; attempts: number }>;
}

export interface SwarmState {
  agents: SwarmAgent[];
  groups?: SwarmGroup[];
  tools_summary?: {
    cyber_tools: number;
    aiml_tools: number;
    total_specialized: number;
  };
  presets: SwarmMissionPreset[];
  active_count: number;
  tasks: SwarmTask[];
  missions: Array<{ id: string; name: string; created_iso: string; target?: string; groups?: string[]; task_ids: string[] }>;
}

async function reqJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${getBase()}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body?.detail) msg = String(body.detail);
    } catch {
      /* keep status text */
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const opsApi = {
  overview: () => reqJson<OpsOverview>('/v1/ops/overview'),
  getMode: () =>
    reqJson<{ prefs: OpsPrefs; modes: ModeMeta[]; voice_profiles: VoiceProfileMeta[] }>('/v1/ops/mode'),
  setMode: (updates: Partial<OpsPrefs>) =>
    reqJson<{ ok: boolean; prefs: OpsPrefs }>('/v1/ops/mode', {
      method: 'POST',
      body: JSON.stringify(updates),
    }),
  listAllTools: () => reqJson<{ count: number; tools: CatalogTool[] }>('/v1/ops/tools'),
  listCustomTools: () => reqJson<{ count: number; tools: CustomToolDef[] }>('/v1/ops/custom-tools'),
  listCustomTemplates: () =>
    reqJson<{ count: number; templates: CustomToolTemplate[] }>('/v1/ops/custom-tools/templates'),
  installCustomTemplate: (name: string) =>
    reqJson<{ ok: boolean; tool: CustomToolDef }>(
      `/v1/ops/custom-tools/install-template/${encodeURIComponent(name)}`,
      { method: 'POST' },
    ),
  listVault: (params?: { q?: string; kind?: string; tag?: string }) => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.kind && params.kind !== 'all') sp.set('kind', params.kind);
    if (params?.tag) sp.set('tag', params.tag);
    const qs = sp.toString();
    return reqJson<{ count: number; stats: { total: number; by_kind: Record<string, number> }; items: VaultItem[] }>(
      `/v1/ops/vault${qs ? `?${qs}` : ''}`,
    );
  },
  saveVault: (payload: {
    title: string;
    kind: VaultKind;
    content?: string;
    url?: string;
    tags?: string[] | string;
    meta?: Record<string, unknown>;
  }) =>
    reqJson<{ ok: boolean; item: VaultItem }>('/v1/ops/vault', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteVault: (id: string) =>
    reqJson<{ ok: boolean; deleted: string }>(`/v1/ops/vault/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  listAutomations: () =>
    reqJson<{ count: number; jobs: AutomationJob[]; presets: AutomationPreset[] }>('/v1/ops/automations'),
  createAutomation: (payload: {
    name: string;
    kind: AutomationKind;
    interval_minutes: number;
    config: Record<string, unknown>;
    save_to_vault?: boolean;
    enabled?: boolean;
  }) =>
    reqJson<{ ok: boolean; job: AutomationJob }>('/v1/ops/automations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  installAutomationPreset: (presetId: string) =>
    reqJson<{ ok: boolean; job: AutomationJob }>(
      `/v1/ops/automations/preset/${encodeURIComponent(presetId)}`,
      { method: 'POST' },
    ),
  updateAutomation: (jobId: string, updates: Partial<Pick<AutomationJob, 'name' | 'interval_minutes' | 'enabled' | 'save_to_vault' | 'config'>>) =>
    reqJson<{ ok: boolean; job: AutomationJob }>(`/v1/ops/automations/${encodeURIComponent(jobId)}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    }),
  deleteAutomation: (jobId: string) =>
    reqJson<{ ok: boolean; deleted: string }>(`/v1/ops/automations/${encodeURIComponent(jobId)}`, {
      method: 'DELETE',
    }),
  runAutomation: (jobId: string) =>
    reqJson<{ ok: boolean; job_id: string; summary: string; elapsed_ms: number }>(
      `/v1/ops/automations/${encodeURIComponent(jobId)}/run`,
      { method: 'POST' },
    ),
  getSwarm: () => reqJson<SwarmState>('/v1/ops/agents'),
  runSwarmMission: (presetId: string) =>
    reqJson<{ ok: boolean; mission: { id: string; name: string }; task_ids: string[] }>(
      `/v1/ops/agents/mission/${encodeURIComponent(presetId)}`,
      { method: 'POST' },
    ),
  launchAiSwarm: (payload: {
    goal: string;
    agent_ids: string[];
    target?: string;
    include_synthesis?: boolean;
    run_tools?: boolean;
  }) =>
    reqJson<{ ok: boolean; mission: { id: string; name: string }; task_ids: string[] }>(
      '/v1/ops/agents/swarm',
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  launchGroupSwarm: (payload: {
    goal: string;
    groups?: string[];
    category?: string;
    target?: string;
    include_synthesis?: boolean;
    run_tools?: boolean;
  }) =>
    reqJson<{ ok: boolean; mission: { id: string; name: string }; task_ids: string[] }>(
      '/v1/ops/agents/group-run',
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  getSwarmReport: (missionId = 'latest') =>
    reqJson<SwarmReport>(`/v1/ops/agents/report/${encodeURIComponent(missionId)}`),
  listSwarmReports: () =>
    reqJson<{ count: number; reports: Array<{ mission_id: string; mission_name: string; created_iso: string; target: string; summary: SwarmReport['summary'] }> }>(
      '/v1/ops/agents/reports',
    ),
  dispatchSwarm: (missionName: string, tasks: Array<{ agent_id: string; tool: string; label?: string; args?: Record<string, unknown> }>) =>
    reqJson<{ ok: boolean; mission: { id: string; name: string }; task_ids: string[] }>(
      '/v1/ops/agents/dispatch',
      { method: 'POST', body: JSON.stringify({ mission_name: missionName, tasks }) },
    ),
  createSwarmAgent: (payload: { id: string; name: string; role: string; tools: string[]; accent?: string; topology?: string }) =>
    reqJson<{ ok: boolean; agent: SwarmAgent }>('/v1/ops/agents/create', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteSwarmAgent: (agentId: string) =>
    reqJson<{ ok: boolean; deleted: string }>(`/v1/ops/agents/${encodeURIComponent(agentId)}`, {
      method: 'DELETE',
    }),
  clearSwarmTasks: () =>
    reqJson<{ ok: boolean; removed: number }>('/v1/ops/agents/clear', { method: 'POST' }),
  saveCustomTool: (tool: CustomToolDef) =>
    reqJson<{ ok: boolean; tool: CustomToolDef }>('/v1/ops/custom-tools', {
      method: 'POST',
      body: JSON.stringify(tool),
    }),
  updateCustomTool: (name: string, tool: CustomToolDef) =>
    reqJson<{ ok: boolean; tool: CustomToolDef }>(`/v1/ops/custom-tools/${encodeURIComponent(name)}`, {
      method: 'PUT',
      body: JSON.stringify(tool),
    }),
  deleteCustomTool: (name: string) =>
    reqJson<{ ok: boolean; deleted: string }>(`/v1/ops/custom-tools/${encodeURIComponent(name)}`, {
      method: 'DELETE',
    }),
  testCustomTool: (name: string, args: Record<string, unknown>) =>
    reqJson<Record<string, unknown>>(`/v1/ops/custom-tools/${encodeURIComponent(name)}/test`, {
      method: 'POST',
      body: JSON.stringify({ args }),
    }),
  runSpecialist: (name: string, args: Record<string, unknown>) =>
    reqJson<{ name: string; elapsed_ms: number; result: Record<string, unknown> }>(
      '/v1/ops/specialist/run',
      {
        method: 'POST',
        body: JSON.stringify({ name, args }),
      },
    ),
  listReminders: () => reqJson<{ count: number; reminders: ReminderItem[] }>('/v1/ops/reminders'),
  addReminder: (payload: { text: string; in_minutes?: number; at?: string }) =>
    reqJson<{ ok: boolean; id: number; due_iso: string; text: string }>('/v1/ops/reminders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteReminder: (id: number) =>
    reqJson<{ ok: boolean }>(`/v1/ops/reminders/${id}`, { method: 'DELETE' }),
  listMemory: () => reqJson<{ count: number; facts: MemoryFact[] }>('/v1/ops/memory'),
  addMemory: (fact: string) =>
    reqJson<{ ok: boolean; fact: string }>('/v1/ops/memory', {
      method: 'POST',
      body: JSON.stringify({ fact }),
    }),
  deleteMemory: (payload: { id?: number; fact?: string }) =>
    reqJson<{ ok: boolean }>('/v1/ops/memory', {
      method: 'DELETE',
      body: JSON.stringify(payload),
    }),
  actions: (limit = 50) => reqJson<{ actions: ActionEntry[] }>(`/v1/ops/actions?limit=${limit}`),
  getTelemetry: () => reqJson<ProdTelemetry>('/v1/ops/telemetry'),
  setFeatureFlag: (flag: string, enabled: boolean) =>
    reqJson<{ ok: boolean; flags: Record<string, boolean> }>('/v1/ops/feature-flags', {
      method: 'POST',
      body: JSON.stringify({ flag, enabled }),
    }),
  createBackup: () =>
    reqJson<{ ok: boolean; backup_file: string; compressed_bytes: number; sha256: string }>(
      '/v1/ops/backups/create',
      { method: 'POST', body: '{}' },
    ),
  enqueueJob: (kind: string, payload?: Record<string, unknown>) =>
    reqJson<{ ok: boolean; job: { id: string; kind: string; status: string } }>('/v1/ops/jobs/enqueue', {
      method: 'POST',
      body: JSON.stringify({ kind, payload: payload || {} }),
    }),
};
