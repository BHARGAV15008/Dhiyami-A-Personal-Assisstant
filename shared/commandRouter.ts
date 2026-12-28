import type { AgentDefinition, SpecialistMode, ToolDefinition } from './types';

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'your',
  'you',
  'are',
  'was',
  'were',
  'have',
  'has',
  'had',
  'can',
  'could',
  'will',
  'would',
  'should',
  'into',
  'about',
  'what',
  'how',
  'why',
  'when',
  'where',
  'which',
  'who',
  'please',
  'help',
  'need',
  'want',
  'make',
  'use',
  'using',
  'run',
  'all',
  'karo',
  'kardo',
  'mera',
  'meri',
  'mere',
  'mujhe',
  'batao',
  'banao',
  'banado',
  'dikhao',
  'hai',
  'kya',
  'aur',
  'par',
  'liye',
  'ek',
  'ko',
  'ka',
  'ki',
  'ke',
  'se',
  'me',
  'mein',
]);

const SYNONYM_MAP: Record<string, string[]> = {
  sql: ['sqli', 'query', 'parameterization', 'injection', 'database'],
  sqli: ['sql', 'query', 'parameterization', 'injection'],
  xss: ['dom', 'script', 'sanitize', 'csp', 'html'],
  csrf: ['token', 'samesite', 'cookie', 'origin'],
  ssrf: ['fetch', 'url', 'egress', 'metadata'],
  k8s: ['kubernetes', 'container', 'pod', 'rbac', 'helm', 'docker'],
  kubernetes: ['k8s', 'container', 'pod', 'rbac', 'helm'],
  docker: ['container', 'dockerfile', 'image', 'k8s', 'kubernetes'],
  cloud: ['aws', 'gcp', 'azure', 'terraform', 's3', 'bucket', 'iam'],
  aws: ['cloud', 's3', 'iam', 'terraform', 'bucket'],
  s3: ['storage', 'bucket', 'public', 'cloud', 'aws'],
  iam: ['rbac', 'zero', 'trust', 'identity', 'oauth', 'jwt', 'sso', 'mfa', 'policy'],
  auth: ['authentication', 'iam', 'jwt', 'oauth', 'session', 'mfa', 'login', 'password'],
  header: ['headers', 'csp', 'cors', 'hsts', 'http', 'security'],
  headers: ['header', 'csp', 'cors', 'hsts', 'http'],
  cors: ['header', 'origin', 'http'],
  csp: ['header', 'xss', 'policy'],
  tls: ['ssl', 'https', 'certificate', 'pki', 'cipher', 'crypto'],
  ssl: ['tls', 'https', 'certificate', 'pki', 'cipher'],
  secret: ['secrets', 'credential', 'token', 'apikey', 'dlp', 'leak', 'key'],
  secrets: ['secret', 'credential', 'token', 'dlp', 'leak'],
  log: ['logs', 'siem', 'soc', 'anomaly', 'siem', 'forensics', 'incident'],
  logs: ['log', 'siem', 'soc', 'anomaly', 'forensics'],
  sbom: ['dependency', 'dependencies', 'supply', 'package', 'lockfile', 'cve', 'vulnerability'],
  deps: ['dependency', 'dependencies', 'sbom', 'package', 'cve'],
  email: ['phishing', 'spf', 'dkim', 'dmarc', 'smtp', 'mail'],
  phishing: ['email', 'spf', 'dkim', 'dmarc', 'social'],
  compliance: ['grc', 'soc2', 'gdpr', 'hipaa', 'iso', 'nist', 'policy'],
  soc2: ['compliance', 'grc', 'audit', 'control'],
  gdpr: ['privacy', 'pii', 'compliance', 'grc'],
  vram: ['gpu', 'memory', 'int4', 'fp16', 'bf16', 'quantization', 'serving', 'kv', 'compute'],
  gpu: ['vram', 'memory', 'serving', 'cuda', 'quantization', 'compute', 'inference'],
  quantization: ['int4', 'int8', 'fp16', 'bf16', 'awq', 'gptq', 'vram', 'serving'],
  int4: ['quantization', 'vram', 'serving', 'gpu', 'memory'],
  rag: ['retrieval', 'vector', 'embedding', 'chunk', 'bm25', 'hybrid', 'citation', 'grounding'],
  llm: ['prompt', 'rag', 'eval', 'agent', 'token', 'guardrail', 'inference'],
  eval: ['evaluation', 'benchmark', 'metrics', 'f1', 'accuracy', 'rag', 'rubric'],
  lora: ['qlora', 'finetune', 'training', 'adapter', 'gpu'],
  dataset: ['data', 'pii', 'quality', 'label', 'leakage', 'split'],
  audio: ['speech', 'voice', 'tts', 'asr', 'whisper', 'nlp'],
  vision: ['image', 'multimodal', 'cv', 'ocr', 'video'],
  report: ['scan', 'audit', 'assessment', 'summary', 'markdown', 'threat'],
  jaanch: ['audit', 'scan', 'check', 'review'],
  security: ['cybersecurity', 'audit', 'scan', 'hardening', 'defense', 'defensive'],
  firewall: ['network', 'acl', 'ingress', 'cidr', 'port', 'perimeter'],
  cvss: ['risk', 'severity', 'score', 'vulnerability'],
  password: ['credential', 'entropy', 'auth', 'mfa', 'brute'],
};

/** Always keep these everyday operational tools directly available on task turns. */
export const CORE_UTILITY_TOOL_NAMES = [
  'memory_search',
  'memory_store',
  'reminder_create',
  'reminder_list',
  'task_create',
  'calculator',
  'web_search',
  'extract_action_items',
  'code_static_audit',
  'http_header_audit',
  'log_anomaly_monitor',
  'ml_compute_estimator',
  'ai_prompt_safety_audit',
];

export interface CommandRouteResult {
  directTools: ToolDefinition[];
  suggestedAgents: AgentDefinition[];
  expandedTerms: string[];
  totalToolsAvailable: number;
  totalAgentsAvailable: number;
}

export interface CapabilitySearchResult {
  tools: Array<{
    name: string;
    group: string;
    category: string;
    domain: string;
    safetyTier: string;
    description: string;
  }>;
  agents: Array<{
    id: string;
    name: string;
    role: string;
    group: string;
    specialistMode: SpecialistMode;
    description: string;
  }>;
  totalToolMatches: number;
  totalAgentMatches: number;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !STOP_WORDS.has(tok));
}

function expandTokens(tokens: string[]): string[] {
  const expanded = new Set<string>(tokens);
  for (const tok of tokens) {
    const syns = SYNONYM_MAP[tok];
    if (syns) {
      for (const s of syns) expanded.add(s);
    }
  }
  return Array.from(expanded);
}

function scoreTool(
  tool: ToolDefinition,
  rawTerms: string[],
  expandedTerms: string[],
  specialistMode: SpecialistMode
): number {
  const nameText = `${tool.name} ${tool.displayName || ''}`.toLowerCase();
  const groupText = (tool.group || '').toLowerCase();
  const descText = tool.description.toLowerCase();
  const domainText = (tool.domain || 'general').toLowerCase();

  let score = 0;

  for (const term of rawTerms) {
    if (nameText === term) score += 20;
    else if (nameText.includes(term)) score += 7;
    if (groupText.includes(term)) score += 5;
    if (descText.includes(term)) score += 3;
    if (domainText.includes(term)) score += 2;
  }

  for (const term of expandedTerms) {
    if (rawTerms.includes(term)) continue;
    if (nameText.includes(term)) score += 3.5;
    if (groupText.includes(term)) score += 2.5;
    if (descText.includes(term)) score += 1.2;
  }

  if (specialistMode === 'cybersecurity' && tool.domain === 'cybersecurity') score += 1.5;
  if (specialistMode === 'ai_ml' && tool.domain === 'ai_ml') score += 1.5;

  // Prefer tools with lower blast radius when scores tie
  if (tool.safetyTier === 'auto') score += 0.2;

  return score;
}

function scoreAgent(
  agent: AgentDefinition,
  rawTerms: string[],
  expandedTerms: string[],
  specialistMode: SpecialistMode
): number {
  const nameText = agent.name.toLowerCase();
  const roleText = agent.role.toLowerCase();
  const groupText = (agent.group || '').toLowerCase();
  const descText = agent.description.toLowerCase();

  let score = 0;

  for (const term of rawTerms) {
    if (nameText.includes(term)) score += 7;
    if (roleText.includes(term)) score += 6;
    if (groupText.includes(term)) score += 5;
    if (descText.includes(term)) score += 3;
  }

  for (const term of expandedTerms) {
    if (rawTerms.includes(term)) continue;
    if (nameText.includes(term)) score += 3;
    if (roleText.includes(term)) score += 2.5;
    if (groupText.includes(term)) score += 2.5;
    if (descText.includes(term)) score += 1;
  }

  if (agent.specialistMode === specialistMode) score += 1.2;
  return score;
}

/**
 * Selects a focused, high-precision subset of direct tool declarations (keeping latency low
 * and Gemini function-calling accuracy high) while surfacing the best specialized agents for delegation.
 * Every other tool and agent remains reachable via discover_tools_and_agents / run_workspace_tool / delegate_to_agents.
 */
export function routeCommandToCapabilities(params: {
  prompt: string;
  specialistMode: SpecialistMode;
  tools: ToolDefinition[];
  agents: AgentDefinition[];
  maxDirectTools?: number;
  maxSuggestedAgents?: number;
  maxCoreTools?: number;
}): CommandRouteResult {
  const {
    prompt,
    specialistMode,
    tools,
    agents,
    maxDirectTools = 18,
    maxSuggestedAgents = 8,
    maxCoreTools = 6,
  } = params;

  const usableTools = tools.filter((t) => t.enabled && t.safetyTier !== 'blocked');
  const usableAgents = agents.filter((a) => a.enabled);

  const rawTerms = tokenize(prompt);
  const expandedTerms = expandTokens(rawTerms);

  const scoredTools = usableTools
    .map((tool) => ({
      tool,
      score: scoreTool(tool, rawTerms, expandedTerms, specialistMode),
    }))
    .sort((a, b) => b.score - a.score || a.tool.name.localeCompare(b.tool.name));

  const picked = new Map<string, ToolDefinition>();

  // 1) Add top matched specialized tools first
  for (const item of scoredTools) {
    if (picked.size >= maxDirectTools) break;
    if (item.score >= 2) {
      picked.set(item.tool.name, item.tool);
    }
  }

  // 2) Ensure core utility tools relevant to everyday commands are readily callable
  let coreAdded = 0;
  for (const coreName of CORE_UTILITY_TOOL_NAMES) {
    if (picked.size >= maxDirectTools + maxCoreTools) break;
    if (coreAdded >= maxCoreTools) break;
    if (picked.has(coreName)) continue;
    const found = usableTools.find((t) => t.name === coreName);
    if (found) {
      picked.set(found.name, found);
      coreAdded++;
    }
  }

  // 3) If prompt was very broad (few keyword hits), backfill with top specialist-mode tools
  if (picked.size < 10) {
    for (const item of scoredTools) {
      if (picked.size >= 12) break;
      if (!picked.has(item.tool.name)) {
        picked.set(item.tool.name, item.tool);
      }
    }
  }

  const scoredAgents = usableAgents
    .map((agent) => ({
      agent,
      score: scoreAgent(agent, rawTerms, expandedTerms, specialistMode),
    }))
    .sort((a, b) => b.score - a.score || a.agent.name.localeCompare(b.agent.name));

  const suggestedAgents = scoredAgents
    .slice(0, maxSuggestedAgents)
    .filter((entry, idx) => entry.score >= 1.5 || idx < 4)
    .map((entry) => entry.agent);

  return {
    directTools: Array.from(picked.values()),
    suggestedAgents,
    expandedTerms,
    totalToolsAvailable: usableTools.length,
    totalAgentsAvailable: usableAgents.length,
  };
}

/**
 * Searches the full tool and agent registry for Dhiyami's on-demand discovery meta-tool.
 */
export function searchCapabilities(params: {
  query?: string;
  domain?: 'cybersecurity' | 'ai_ml' | 'general' | 'all';
  group?: string;
  tools: ToolDefinition[];
  agents: AgentDefinition[];
  limit?: number;
}): CapabilitySearchResult {
  const { query = '', domain = 'all', group = '', tools, agents, limit = 15 } = params;
  const cappedLimit = Math.max(1, Math.min(30, limit));
  const rawTerms = tokenize(query);
  const expandedTerms = expandTokens(rawTerms);
  const groupNeedle = group.trim().toLowerCase();

  const usableTools = tools.filter((t) => {
    if (!t.enabled || t.safetyTier === 'blocked') return false;
    if (domain !== 'all' && (t.domain || 'general') !== domain) return false;
    if (groupNeedle && !(t.group || '').toLowerCase().includes(groupNeedle)) return false;
    return true;
  });

  const matchedTools = usableTools
    .map((tool) => ({
      tool,
      score: rawTerms.length === 0 ? 1 : scoreTool(tool, rawTerms, expandedTerms, 'operations'),
    }))
    .filter((x) => (rawTerms.length === 0 ? true : x.score >= 1.5))
    .sort((a, b) => b.score - a.score || a.tool.name.localeCompare(b.tool.name));

  const usableAgents = agents.filter((a) => {
    if (!a.enabled) return false;
    if (domain === 'cybersecurity' && a.specialistMode !== 'cybersecurity') return false;
    if (domain === 'ai_ml' && a.specialistMode !== 'ai_ml') return false;
    if (domain === 'general' && (a.specialistMode === 'cybersecurity' || a.specialistMode === 'ai_ml')) {
      return false;
    }
    if (groupNeedle && !(a.group || '').toLowerCase().includes(groupNeedle)) return false;
    return true;
  });

  const matchedAgents = usableAgents
    .map((agent) => ({
      agent,
      score: rawTerms.length === 0 ? 1 : scoreAgent(agent, rawTerms, expandedTerms, 'operations'),
    }))
    .filter((x) => (rawTerms.length === 0 ? true : x.score >= 1.5))
    .sort((a, b) => b.score - a.score || a.agent.name.localeCompare(b.agent.name));

  return {
    tools: matchedTools.slice(0, cappedLimit).map(({ tool }) => ({
      name: tool.name,
      group: tool.group || 'Core',
      category: tool.category,
      domain: tool.domain || 'general',
      safetyTier: tool.safetyTier,
      description: tool.description,
    })),
    agents: matchedAgents.slice(0, cappedLimit).map(({ agent }) => ({
      id: agent.id,
      name: agent.name,
      role: agent.role,
      group: agent.group || 'Core',
      specialistMode: agent.specialistMode,
      description: agent.description,
    })),
    totalToolMatches: matchedTools.length,
    totalAgentMatches: matchedAgents.length,
  };
}
