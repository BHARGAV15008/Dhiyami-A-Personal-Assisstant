import { buildUnifiedSecurityScanReport } from '../shared/catalogEngines';
import { routeCommandToCapabilities, searchCapabilities } from '../shared/commandRouter';
import { SECURITY_TOOL_SPECS } from '../shared/securityCatalog';
import type {
  AgentDefinition,
  ChatToolTrace,
  SpecialistMode,
  ToneMode,
  ToolDefinition,
} from '../shared/types';
import { runSingleAgentTask } from './agentRunner';
import { deepResearchAndLearn } from './learningEngine';
import { addExecutionLog, getDb, makeId } from './store';
import { executeToolByName } from './toolExecutor';
import { runPassiveWebsiteAudit } from './webAuditor';

export const ORCHESTRATOR_META_TOOL_NAMES = new Set([
  'discover_tools_and_agents',
  'run_workspace_tool',
  'delegate_to_agents',
  'run_security_scan_report',
  'audit_website_posture',
  'deep_research_and_learn',
]);

export const ORCHESTRATOR_META_TOOLS = [
  {
    type: 'function' as const,
    name: 'discover_tools_and_agents',
    description:
      'Search Dhiyami’s full registry of 340+ tools and 246+ specialized cybersecurity, AI/ML, engineering, and operations agents by keyword, domain, or group. Use this whenever a task needs a specialized tool or expert agent not already directly declared.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Keywords describing the capability, standard, or problem (e.g. "k8s rbac", "int4 vram", "dmarc", "rag citation").',
        },
        domain: {
          type: 'string',
          enum: ['all', 'cybersecurity', 'ai_ml', 'general'],
          description: 'Optional domain filter.',
        },
        group: {
          type: 'string',
          description: 'Optional group name substring (e.g. "AppSec", "Cloud", "RAG", "MLOps").',
        },
        limit: {
          type: 'number',
          description: 'Max results per category (default 12, max 25).',
        },
      },
      required: [],
    },
  },
  {
    type: 'function' as const,
    name: 'run_workspace_tool',
    description:
      'Execute any enabled, non-blocked tool from Dhiyami’s 340+ tool registry by exact toolName and JSON args. All safety tiers and approval gates remain strictly enforced.',
    parameters: {
      type: 'object',
      properties: {
        toolName: {
          type: 'string',
          description: 'Exact tool name (for example "sec_appsec_sqli_pattern_check" or "ml_ops_int4_serving_calc").',
        },
        args: {
          type: 'object',
          description: 'JSON argument object matching the tool schema.',
        },
      },
      required: ['toolName'],
    },
  },
  {
    type: 'function' as const,
    name: 'delegate_to_agents',
    description:
      'Summon 1 to 5 specialized expert agents to work in parallel on a real task brief, just like a senior lead dispatching specialists. Returns each agent’s real deliverable, status, and tool traces, and logs runs in AI Agents.',
    parameters: {
      type: 'object',
      properties: {
        taskBrief: {
          type: 'string',
          description: 'Clear mission brief including any code, configs, headers, logs, specs, or constraints the specialist agents should inspect.',
        },
        agentIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Exact agent IDs to invoke.',
        },
        agentNames: {
          type: 'array',
          items: { type: 'string' },
          description: 'Agent names (exact or substring match) to invoke if IDs are not specified.',
        },
        group: {
          type: 'string',
          description: 'Optional specialist group name (e.g. "Application Security", "MLOps") to pick top enabled agents from.',
        },
        maxAgents: {
          type: 'number',
          description: 'Maximum parallel agents to run (default 3, hard max 5).',
        },
      },
      required: ['taskBrief'],
    },
  },
  {
    type: 'function' as const,
    name: 'run_security_scan_report',
    description:
      'Run Dhiyami’s strictly defensive multi-scanner security sweep over user-supplied source code, cloud/K8s/Docker/SSH config, HTTP headers, auth/SIEM logs, dependency manifests, and policy notes. Produces a scored, graded Markdown Security Scan Report with redacted findings and remediation roadmap.',
    parameters: {
      type: 'object',
      properties: {
        targetName: {
          type: 'string',
          description: 'Short name for the audited system or artifact bundle.',
        },
        group: {
          type: 'string',
          description: 'Optional single defensive security group to scope the scan.',
        },
        code: { type: 'string', description: 'Source code snippet to audit statically.' },
        config: { type: 'string', description: 'Cloud, Terraform, Kubernetes, Dockerfile, or SSH config.' },
        headers: { type: 'string', description: 'HTTP response headers.' },
        logs: { type: 'string', description: 'Auth, access, or SIEM logs.' },
        dependencies: { type: 'string', description: 'package.json, requirements.txt, or SBOM text.' },
        policy: { type: 'string', description: 'Security policy or architecture notes.' },
      },
      required: [],
    },
  },
  {
    type: 'function' as const,
    name: 'audit_website_posture',
    description:
      'Perform a strictly passive, authorized defensive website security posture review for a single public URL (inspects HTTP headers, CSP, CORS, cookies, HTTPS/mixed-content, SRI, insecure forms, HTML hygiene, redacted accidental secrets, security.txt, and robots.txt). NEVER sends exploit payloads, fuzzes routes, or brute-forces endpoints. Always confirm the user owns or has authorization to review the site.',
    parameters: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'Public http/https URL of the authorized website to audit passively.',
        },
        confirmAuthorized: {
          type: 'boolean',
          description: 'Set true ONLY when the user explicitly confirms they own or have permission to inspect this URL.',
        },
        checkWellKnown: {
          type: 'boolean',
          description: 'Whether to passively check /.well-known/security.txt and /robots.txt (default true).',
        },
      },
      required: ['url', 'confirmAuthorized'],
    },
  },
  {
    type: 'function' as const,
    name: 'deep_research_and_learn',
    description:
      'Run Dhiyami’s multi-source Deep Research & Implementation Mastery pipeline: live Google Search grounding, browser reading of up to 5 public reference URLs, cross-checking existing learned books/PDFs/docs and optional notes from other AIs, storing durable RAG knowledge, and optionally extracting an executable Tool Playbook.',
    parameters: {
      type: 'object',
      properties: {
        topic: {
          type: 'string',
          description: 'Topic, framework, standard, or implementation goal to research and master.',
        },
        domain: {
          type: 'string',
          enum: ['general', 'operations', 'coder', 'ai_ml', 'cybersecurity'],
          description: 'Target specialist domain.',
        },
        referenceUrls: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional public HTTP(S) URLs (up to 5) to read deeply.',
        },
        otherAiNotes: {
          type: 'string',
          description: 'Optional response notes pasted from another AI to cross-check and verify.',
        },
        extractPlaybook: {
          type: 'boolean',
          description: 'Whether to extract an executable Tool Playbook with steps and checklists (default true).',
        },
      },
      required: ['topic'],
    },
  },
];

export interface OrchestratorContext {
  toolDeclarations: Array<{
    type: 'function';
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  }>;
  orchestratorGuidance: string;
  routedSummary: {
    directToolNames: string[];
    suggestedAgentNames: string[];
    totalToolsAvailable: number;
    totalAgentsAvailable: number;
  };
}

export function buildOrchestratorContext(params: {
  prompt: string;
  specialistMode: SpecialistMode;
  tools: ToolDefinition[];
  agents: AgentDefinition[];
  selectedToolSet: Set<string> | null;
}): OrchestratorContext {
  const { prompt, specialistMode, tools, agents, selectedToolSet } = params;
  const candidateTools = selectedToolSet
    ? tools.filter((t) => selectedToolSet.has(t.name))
    : tools;

  const routed = routeCommandToCapabilities({
    prompt,
    specialistMode,
    tools: candidateTools,
    agents,
    maxDirectTools: 18,
    maxSuggestedAgents: 8,
    maxCoreTools: 6,
  });

  const directDecls = routed.directTools.map((tool) => ({
    type: 'function' as const,
    name: tool.name,
    description: `${tool.description}${tool.safetyTier === 'confirm' ? ' (Note: execution pauses for operator approval.)' : ''}`,
    parameters: tool.parameters as unknown as Record<string, unknown>,
  }));

  const toolDeclarations = [...ORCHESTRATOR_META_TOOLS, ...directDecls];

  const agentSummaryLines = routed.suggestedAgents.map(
    (a) => `- ${a.name} (id: "${a.id}", group: "${a.group || 'Core'}", role: ${a.role})`
  );

  const orchestratorGuidance = [
    `Workspace capability registry: ${routed.totalToolsAvailable} enabled tools & ${routed.totalAgentsAvailable} enabled specialist agents.`,
    `Directly attached tools for this turn (${routed.directTools.length}): ${routed.directTools.map((t) => `${t.name} [${t.safetyTier}]`).join(', ') || 'none'}.`,
    agentSummaryLines.length > 0
      ? `Top matched specialist agents for delegation:\n${agentSummaryLines.join('\n')}`
      : '',
    'How to act like a real senior expert using Dhiyami’s team and tools:',
    '1. When a directly attached tool fits the user’s request, call it immediately with clean, accurate arguments.',
    '2. When a request needs a specialized tool beyond the attached subset, call discover_tools_and_agents and then execute it via run_workspace_tool.',
    '3. When the user asks for an expert team review, multi-domain audit, parallel analysis, or explicitly names a specialist agent, call delegate_to_agents (1–5 agents in parallel) and synthesize their verified outputs.',
    '4. When the user supplies code, cloud/K8s/Docker configs, HTTP headers, logs, dependencies, or policy notes for a security audit or asks for a security scan report, call run_security_scan_report and report the score, grade, critical/high findings, and prioritized fixes.',
    '5. When the user shares a website URL and asks for a security check or bug review: explain that Dhiyami performs strictly passive, authorized defensive posture audits (headers, CSP, CORS, cookies, HTTPS/mixed content, SRI, form hygiene, secret leaks, security.txt, robots.txt) with zero exploit payloads or brute force. If the user explicitly confirmed they own or are authorized to test the site, call audit_website_posture with confirmAuthorized: true; otherwise ask them to confirm authorization first.',
    '6. When the user asks Dhiyami to research a topic on Google/web/URLs, cross-check books or other AI notes, and permanently learn & implement it, call deep_research_and_learn and present the mastery score, citations, key implementation steps, verification checks, and saved playbook.',
    '7. When any tool or agent returns status "awaiting_approval", clearly tell the user the action is queued in Tasks & Approvals and do not retry it.',
    '8. Keep cybersecurity assistance strictly defensive and authorized—never generate offensive exploits, fuzzing wordlists, or attack payloads.',
    '9. Respond in the same language the user writes in (English, Hindi, Hinglish, etc.) while keeping tool outputs, tables, and grades accurate.',
    '10. For math calculations and derivations, use crisp step-by-step Markdown headings/lists, put every display equation (`$$...$$`) on its own line with blank lines above and below, always write complete valid LaTeX (e.g. `\\frac{1}{3}`, never truncated shorthand), and highlight the final answer clearly.',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    toolDeclarations,
    orchestratorGuidance,
    routedSummary: {
      directToolNames: routed.directTools.map((t) => t.name),
      suggestedAgentNames: routed.suggestedAgents.map((a) => a.name),
      totalToolsAvailable: routed.totalToolsAvailable,
      totalAgentsAvailable: routed.totalAgentsAvailable,
    },
  };
}

function resolveAgentsForDelegation(params: {
  allAgents: AgentDefinition[];
  agentIds?: string[];
  agentNames?: string[];
  group?: string;
  taskBrief: string;
  specialistMode: SpecialistMode;
  maxAgents: number;
}): AgentDefinition[] {
  const { allAgents, agentIds, agentNames, group, taskBrief, specialistMode, maxAgents } = params;
  const enabled = allAgents.filter((a) => a.enabled);
  const picked = new Map<string, AgentDefinition>();

  if (Array.isArray(agentIds)) {
    for (const id of agentIds) {
      const found = enabled.find((a) => a.id === id);
      if (found) picked.set(found.id, found);
    }
  }

  if (Array.isArray(agentNames)) {
    for (const rawName of agentNames) {
      const needle = String(rawName || '').trim().toLowerCase();
      if (!needle) continue;
      const exact = enabled.find((a) => a.name.toLowerCase() === needle);
      const fuzzy =
        exact ??
        enabled.find(
          (a) => a.name.toLowerCase().includes(needle) || a.role.toLowerCase().includes(needle)
        );
      if (fuzzy) picked.set(fuzzy.id, fuzzy);
    }
  }

  if (picked.size < maxAgents && group && group.trim()) {
    const gNeedle = group.trim().toLowerCase();
    for (const agent of enabled) {
      if (picked.size >= maxAgents) break;
      if ((agent.group || '').toLowerCase().includes(gNeedle)) {
        picked.set(agent.id, agent);
      }
    }
  }

  // Fallback to smart router match if caller passed only taskBrief
  if (picked.size === 0) {
    const routed = routeCommandToCapabilities({
      prompt: taskBrief,
      specialistMode,
      tools: [],
      agents: enabled,
      maxDirectTools: 0,
      maxCoreTools: 0,
      maxSuggestedAgents: maxAgents,
    });
    for (const agent of routed.suggestedAgents) {
      if (picked.size >= maxAgents) break;
      picked.set(agent.id, agent);
    }
  }

  return Array.from(picked.values()).slice(0, maxAgents);
}

function serializeOutcome(outcome: { status: string; output: unknown; error?: string; summary: string }): string {
  if (outcome.status === 'ok' || outcome.status === 'awaiting_approval') {
    return typeof outcome.output === 'string'
      ? outcome.output
      : JSON.stringify(outcome.output, null, 2);
  }
  return JSON.stringify({ status: outcome.status, error: outcome.error || outcome.summary });
}

export async function executeOrchestratedToolCall(params: {
  name: string;
  args: Record<string, unknown>;
  selectedToolSet: Set<string> | null;
  specialistMode: SpecialistMode;
  toneMode?: ToneMode;
  hourOfDay?: number;
  dayOfWeek?: number;
}): Promise<{ trace: ChatToolTrace; serializedOutput: string }> {
  const { name, args, selectedToolSet, specialistMode, toneMode, hourOfDay, dayOfWeek } = params;
  const startedMs = Date.now();
  const db = getDb();

  // 1. Discover tools & agents across the entire live registry
  if (name === 'discover_tools_and_agents') {
    const query = typeof args.query === 'string' ? args.query : '';
    const rawDomain = typeof args.domain === 'string' ? args.domain : 'all';
    const domain =
      rawDomain === 'cybersecurity' || rawDomain === 'ai_ml' || rawDomain === 'general'
        ? rawDomain
        : 'all';
    const group = typeof args.group === 'string' ? args.group : '';
    const limit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? args.limit : 12;

    const allowedTools = selectedToolSet
      ? db.tools.filter((t) => selectedToolSet.has(t.name))
      : db.tools;

    const result = searchCapabilities({
      query,
      domain,
      group,
      tools: allowedTools,
      agents: db.agents,
      limit,
    });
    const serializedOutput = JSON.stringify(result, null, 2);
    const durationMs = Math.max(1, Date.now() - startedMs);

    return {
      serializedOutput,
      trace: {
        id: makeId('trace'),
        toolName: name,
        args,
        status: 'ok',
        durationMs,
        output: serializedOutput,
      },
    };
  }

  // 2. Run any tool from the 340+ registry with full safety enforcement
  if (name === 'run_workspace_tool') {
    const targetName = typeof args.toolName === 'string' ? args.toolName.trim() : '';
    const targetArgs =
      args.args && typeof args.args === 'object' && !Array.isArray(args.args)
        ? (args.args as Record<string, unknown>)
        : {};

    if (!targetName || ORCHESTRATOR_META_TOOL_NAMES.has(targetName)) {
      const msg = JSON.stringify({
        status: 'error',
        error: targetName
          ? `Cannot recursively invoke meta-tool "${targetName}".`
          : 'toolName is required.',
      });
      return {
        serializedOutput: msg,
        trace: {
          id: makeId('trace'),
          toolName: name,
          args,
          status: 'error',
          durationMs: Math.max(1, Date.now() - startedMs),
          output: msg,
        },
      };
    }

    if (selectedToolSet && !selectedToolSet.has(targetName)) {
      const msg = JSON.stringify({
        status: 'blocked',
        error: `Tool "${targetName}" is currently unchecked in the user’s Bound Tools panel.`,
      });
      return {
        serializedOutput: msg,
        trace: {
          id: makeId('trace'),
          toolName: `run_workspace_tool:${targetName}`,
          args: targetArgs,
          status: 'blocked',
          durationMs: Math.max(1, Date.now() - startedMs),
          output: msg,
        },
      };
    }

    const outcome = await executeToolByName(targetName, targetArgs, { source: 'assistant' });
    const serializedOutput = serializeOutcome(outcome);
    return {
      serializedOutput,
      trace: {
        id: makeId('trace'),
        toolName: targetName,
        args: targetArgs,
        status: outcome.status,
        durationMs: outcome.durationMs,
        output: serializedOutput,
        approvalId: outcome.approvalId,
      },
    };
  }

  // 3. Summon 1–5 specialized agents in parallel via the real agent runner
  if (name === 'delegate_to_agents') {
    const taskBrief = typeof args.taskBrief === 'string' ? args.taskBrief.trim() : '';
    if (!taskBrief) {
      const msg = JSON.stringify({ status: 'error', error: 'taskBrief is required.' });
      return {
        serializedOutput: msg,
        trace: {
          id: makeId('trace'),
          toolName: name,
          args,
          status: 'error',
          durationMs: Math.max(1, Date.now() - startedMs),
          output: msg,
        },
      };
    }

    const maxAgents = Math.max(
      1,
      Math.min(5, typeof args.maxAgents === 'number' && Number.isFinite(args.maxAgents) ? Math.floor(args.maxAgents) : 3)
    );
    const selectedAgents = resolveAgentsForDelegation({
      allAgents: db.agents,
      agentIds: Array.isArray(args.agentIds) ? args.agentIds.map(String) : undefined,
      agentNames: Array.isArray(args.agentNames) ? args.agentNames.map(String) : undefined,
      group: typeof args.group === 'string' ? args.group : undefined,
      taskBrief,
      specialistMode,
      maxAgents,
    });

    if (selectedAgents.length === 0) {
      const msg = JSON.stringify({ status: 'error', error: 'No matching enabled agents found.' });
      return {
        serializedOutput: msg,
        trace: {
          id: makeId('trace'),
          toolName: name,
          args,
          status: 'error',
          durationMs: Math.max(1, Date.now() - startedMs),
          output: msg,
        },
      };
    }

    const batchId = makeId('chatbatch');
    const runs = await Promise.all(
      selectedAgents.map((agent) =>
        runSingleAgentTask({
          agent,
          taskPrompt: taskBrief,
          batchId,
          toneMode,
          hourOfDay,
          dayOfWeek,
        })
      )
    );

    const awaitingApproval = runs.some((r) => r.status === 'awaiting_approval');
    const anyOk = runs.some((r) => r.status === 'completed' || r.status === 'awaiting_approval');
    const firstApproval = runs.flatMap((r) => r.traces).find((t) => t.approvalId)?.approvalId;

    const payload = {
      batchId,
      delegatedCount: runs.length,
      agents: runs.map((r) => ({
        agentId: r.agentId,
        agentName: r.agentName,
        agentRole: r.agentRole,
        status: r.status,
        durationMs: r.durationMs,
        toolsCalled: r.traces.map((t) => `${t.toolName} (${t.status})`),
        output: r.output ? r.output.slice(0, 2600) : '',
        error: r.error,
      })),
    };
    const serializedOutput = JSON.stringify(payload, null, 2);
    const durationMs = Math.max(1, Date.now() - startedMs);

    addExecutionLog({
      source: 'assistant',
      toolName: 'delegate_to_agents',
      status: awaitingApproval ? 'awaiting_approval' : anyOk ? 'ok' : 'error',
      durationMs,
      summary: `Delegated to ${runs.map((r) => r.agentName).join(', ')} (${runs.length} parallel agent${runs.length === 1 ? '' : 's'})`,
      args: { taskBrief: taskBrief.slice(0, 240), agentNames: runs.map((r) => r.agentName) },
      result: { batchId, statuses: runs.map((r) => ({ name: r.agentName, status: r.status })) },
    });

    return {
      serializedOutput,
      trace: {
        id: makeId('trace'),
        toolName: `delegate_to_agents (${runs.map((r) => r.agentName).join(', ')})`,
        args: { taskBrief: taskBrief.slice(0, 300), agents: runs.map((r) => r.agentName) },
        status: awaitingApproval ? 'awaiting_approval' : anyOk ? 'ok' : 'error',
        durationMs,
        output: serializedOutput,
        approvalId: firstApproval,
      },
    };
  }

  // 4. Unified defensive multi-scanner Security Scan Report
  if (name === 'run_security_scan_report') {
    const targetName =
      typeof args.targetName === 'string' && args.targetName.trim()
        ? args.targetName.trim().slice(0, 120)
        : 'Workspace Security Audit';
    const groupFilter =
      typeof args.group === 'string' && args.group.trim() ? args.group.trim().toLowerCase() : '';

    const selectedSpecs = groupFilter
      ? SECURITY_TOOL_SPECS.filter((s) => s.group.toLowerCase().includes(groupFilter))
      : SECURITY_TOOL_SPECS;

    const specsToRun = selectedSpecs.length > 0 ? selectedSpecs : SECURITY_TOOL_SPECS;
    const report = buildUnifiedSecurityScanReport({
      title: `Defensive Security Scan Report — ${targetName}`,
      targetName,
      specs: specsToRun,
      code: typeof args.code === 'string' ? args.code : '',
      config: typeof args.config === 'string' ? args.config : '',
      headers: typeof args.headers === 'string' ? args.headers : '',
      logs: typeof args.logs === 'string' ? args.logs : '',
      dependencies: typeof args.dependencies === 'string' ? args.dependencies : '',
      policy: typeof args.policy === 'string' ? args.policy : '',
    });

    const durationMs = Math.max(1, Date.now() - startedMs);
    addExecutionLog({
      source: 'assistant',
      toolName: 'run_security_scan_report',
      status: 'ok',
      durationMs,
      summary: `Ran ${report.scannersExecuted} defensive scanners on "${targetName}" — Score ${report.overallScore}/100 (Grade ${report.overallGrade})`,
      args: { targetName, group: groupFilter || 'all' },
      result: {
        overallScore: report.overallScore,
        overallGrade: report.overallGrade,
        findingCounts: report.findingCounts,
      },
    });

    const compactOutput = {
      title: report.title,
      targetName: report.targetName,
      scannersExecuted: report.scannersExecuted,
      overallScore: report.overallScore,
      overallGrade: report.overallGrade,
      riskLevel: report.riskLevel,
      findingCounts: report.findingCounts,
      markdownReport: report.markdownReport.slice(0, 12000),
    };
    const serializedOutput = JSON.stringify(compactOutput, null, 2);

    return {
      serializedOutput,
      trace: {
        id: makeId('trace'),
        toolName: 'run_security_scan_report',
        args: { targetName, group: groupFilter || 'all', scanners: report.scannersExecuted },
        status: 'ok',
        durationMs,
        output: report.markdownReport,
      },
    };
  }

  // 5. Authorized passive website posture audit (strictly defensive, SSRF-safe)
  if (name === 'audit_website_posture') {
    const url = typeof args.url === 'string' ? args.url.trim() : '';
    const confirmAuthorized = args.confirmAuthorized === true;
    const checkWellKnown = args.checkWellKnown !== false;

    if (!url) {
      const msg = JSON.stringify({ status: 'error', error: 'A valid public URL is required.' });
      return {
        serializedOutput: msg,
        trace: {
          id: makeId('trace'),
          toolName: name,
          args,
          status: 'error',
          durationMs: Math.max(1, Date.now() - startedMs),
          output: msg,
        },
      };
    }

    if (!confirmAuthorized) {
      const msg = JSON.stringify({
        status: 'blocked',
        error:
          'Authorization required: ask the user to confirm they own or have explicit permission to inspect this URL before calling audit_website_posture with confirmAuthorized: true.',
      });
      return {
        serializedOutput: msg,
        trace: {
          id: makeId('trace'),
          toolName: name,
          args,
          status: 'blocked',
          durationMs: Math.max(1, Date.now() - startedMs),
          output: msg,
        },
      };
    }

    try {
      const report = await runPassiveWebsiteAudit({ url, checkWellKnown });
      addExecutionLog({
        source: 'assistant',
        toolName: 'audit_website_posture',
        status: 'ok',
        durationMs: report.durationMs,
        summary: `Passive website audit on ${report.finalUrl} — Score ${report.overallScore}/100 (Grade ${report.overallGrade})`,
        args: { url, checkWellKnown },
        result: {
          statusCode: report.statusCode,
          overallScore: report.overallScore,
          overallGrade: report.overallGrade,
          findingCounts: report.findingCounts,
        },
      });
      const compact = {
        mode: report.mode,
        targetUrl: report.targetUrl,
        finalUrl: report.finalUrl,
        statusCode: report.statusCode,
        overallScore: report.overallScore,
        overallGrade: report.overallGrade,
        riskLevel: report.riskLevel,
        findingCounts: report.findingCounts,
        passedCount: report.passed.length,
        markdownReport: report.markdownReport.slice(0, 12000),
      };
      return {
        serializedOutput: JSON.stringify(compact, null, 2),
        trace: {
          id: makeId('trace'),
          toolName: 'audit_website_posture',
          args: { url: report.finalUrl, checkWellKnown },
          status: 'ok',
          durationMs: report.durationMs,
          output: report.markdownReport,
        },
      };
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Passive website posture audit failed.';
      const isBlocked = /blocked|private|loopback|reserved|invalid|scheme|only http|credentials|localhost|metadata/i.test(errorMsg);
      return {
        serializedOutput: JSON.stringify({ status: isBlocked ? 'blocked' : 'error', error: errorMsg }),
        trace: {
          id: makeId('trace'),
          toolName: name,
          args: { url },
          status: isBlocked ? 'blocked' : 'error',
          durationMs: Math.max(1, Date.now() - startedMs),
          output: errorMsg,
        },
      };
    }
  }

  // 6. Multi-source Deep Research & Implementation Mastery
  if (name === 'deep_research_and_learn') {
    const topic = typeof args.topic === 'string' ? args.topic.trim() : '';
    const rawDomain = typeof args.domain === 'string' ? args.domain : specialistMode;
    const domain =
      rawDomain === 'operations' ||
      rawDomain === 'coder' ||
      rawDomain === 'ai_ml' ||
      rawDomain === 'cybersecurity'
        ? rawDomain
        : 'general';
    const referenceUrls = Array.isArray(args.referenceUrls)
      ? args.referenceUrls.map((u) => String(u)).slice(0, 5)
      : undefined;
    const otherAiNotes = typeof args.otherAiNotes === 'string' ? args.otherAiNotes : undefined;
    const extractPlaybook = args.extractPlaybook !== false;

    if (!topic) {
      const msg = JSON.stringify({ status: 'error', error: 'topic is required.' });
      return {
        serializedOutput: msg,
        trace: {
          id: makeId('trace'),
          toolName: name,
          args,
          status: 'error',
          durationMs: Math.max(1, Date.now() - startedMs),
          output: msg,
        },
      };
    }

    try {
      const outcome = await deepResearchAndLearn({
        topic,
        domain,
        referenceUrls,
        otherAiNotes,
        useGoogleSearch: true,
        crossCheckExisting: true,
        extractPlaybook,
        indexToKb: true,
      });
      const durationMs = Math.max(1, Date.now() - startedMs);
      addExecutionLog({
        source: 'assistant',
        toolName: 'deep_research_and_learn',
        status: 'ok',
        durationMs,
        summary: `Assistant deep-learned "${outcome.entry.title}" (mastery ${outcome.mastery.masteryScore}/100, ${outcome.citations.length} citations${outcome.playbook ? ' + playbook' : ''})`,
        args: { topic, domain, extractPlaybook },
        result: {
          knowledgeId: outcome.entry.id,
          playbookId: outcome.playbook?.id,
          masteryScore: outcome.mastery.masteryScore,
        },
      });
      const compact = {
        knowledgeId: outcome.entry.id,
        title: outcome.entry.title,
        masteryScore: outcome.mastery.masteryScore,
        confidence: outcome.mastery.confidence,
        summary: outcome.mastery.summary,
        keyTakeaways: outcome.mastery.keyTakeaways,
        implementationSteps: outcome.mastery.implementationSteps,
        verificationChecks: outcome.mastery.verificationChecks,
        crossSourceNotes: outcome.mastery.crossSourceNotes,
        citations: outcome.citations.slice(0, 8),
        existingBooksCrossChecked: outcome.existingKnowledgeUsed.map((k) => k.title),
        playbookCreated: outcome.playbook ? { id: outcome.playbook.id, title: outcome.playbook.title } : null,
      };
      const serializedOutput = JSON.stringify(compact, null, 2);
      return {
        serializedOutput,
        trace: {
          id: makeId('trace'),
          toolName: 'deep_research_and_learn',
          args: { topic, domain, extractPlaybook },
          status: 'ok',
          durationMs,
          output: serializedOutput,
        },
      };
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Deep research learning failed.';
      return {
        serializedOutput: JSON.stringify({ status: 'error', error: errorMsg }),
        trace: {
          id: makeId('trace'),
          toolName: name,
          args: { topic, domain },
          status: 'error',
          durationMs: Math.max(1, Date.now() - startedMs),
          output: errorMsg,
        },
      };
    }
  }

  // 7. Standard directly-declared workspace tool
  const outcome = await executeToolByName(name, args, { source: 'assistant' });
  const serializedOutput = serializeOutcome(outcome);
  return {
    serializedOutput,
    trace: {
      id: makeId('trace'),
      toolName: name,
      args,
      status: outcome.status,
      durationMs: outcome.durationMs,
      output: serializedOutput,
      approvalId: outcome.approvalId,
    },
  };
}
