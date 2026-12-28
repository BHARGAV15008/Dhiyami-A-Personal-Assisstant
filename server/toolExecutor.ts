import dns from 'node:dns/promises';
import net from 'node:net';
import {
  analyzeLogAnomalies,
  auditAiPromptSecurity,
  auditFirewallPolicy,
  auditHttpHeaders,
  estimateTransformerMemory,
  evaluateSafeMath,
  extractActionItems,
  interpolateTemplate,
  isPrivateOrReservedIpv4,
  runStaticCodeAudit,
  scoreCvssVector,
  validateSafeExternalUrl,
  validateToolArgs,
  type FirewallRuleInput,
} from '../shared/rules';
import {
  analyzeCspPolicy,
  auditEmailAuthRecords,
  computeClassificationMetrics,
  estimateTokenAndCost,
  evaluateLiteratureEvidence,
  evaluatePasswordPolicy,
  formatAcademicCitations,
  inspectJwtHygiene,
} from '../shared/domainSuite';
import {
  auditContainerOrK8s,
  auditGraphqlPosture,
  auditOpenApiSpec,
  auditSbomDependencies,
} from '../shared/modernSecurity';
import {
  evaluateStartupUnitEconomics,
  scanDatasetPiiAndQuality,
} from '../shared/startupSuite';
import { analyzeJobMatch } from '../shared/careerSuite';
import { runAiMlTool, runDefensiveSecurityTool } from '../shared/catalogEngines';
import { AI_ML_TOOL_SPEC_MAP } from '../shared/aiMlCatalog';
import { SECURITY_TOOL_SPEC_MAP } from '../shared/securityCatalog';
import type { ExecutionSource, ExecutionStatus, ToolDefinition } from '../shared/types';
import { runGroundedWebSearch, runReasoningStep } from './gemini';
import {
  addApproval,
  addExecutionLog,
  addMemory,
  addReminder,
  addTask,
  bumpToolUsage,
  getDb,
  makeId,
} from './store';

export interface ToolRunOutcome {
  status: ExecutionStatus;
  durationMs: number;
  summary: string;
  output: unknown;
  approvalId?: string;
  error?: string;
}

const MAX_RESPONSE_BYTES = 64 * 1024;
const HTTP_TIMEOUT_MS = 8000;

function isPrivateIpv6(addr: string): boolean {
  const low = addr.toLowerCase();
  if (low === '::1' || low === '::') return true;
  if (low.startsWith('fc') || low.startsWith('fd') || low.startsWith('fe80:')) return true;
  if (low.startsWith('::ffff:')) {
    const v4 = low.slice(7);
    if (net.isIPv4(v4)) return isPrivateOrReservedIpv4(v4);
  }
  return false;
}

async function assertSafeResolvedHost(url: URL): Promise<void> {
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIPv4(hostname)) {
    if (isPrivateOrReservedIpv4(hostname)) {
      throw new Error('Blocked private or reserved IPv4 target.');
    }
    return;
  }
  if (net.isIPv6(hostname)) {
    if (isPrivateIpv6(hostname)) {
      throw new Error('Blocked private or loopback IPv6 target.');
    }
    return;
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new Error(`Could not resolve host "${hostname}".`);
  }
  if (!records.length) {
    throw new Error(`No DNS records found for "${hostname}".`);
  }
  for (const rec of records) {
    if (rec.family === 4 && isPrivateOrReservedIpv4(rec.address)) {
      throw new Error(`Host "${hostname}" resolved to a private or reserved IPv4 address.`);
    }
    if (rec.family === 6 && isPrivateIpv6(rec.address)) {
      throw new Error(`Host "${hostname}" resolved to a private or reserved IPv6 address.`);
    }
  }
}

async function executeHttpTool(tool: ToolDefinition, args: Record<string, unknown>): Promise<unknown> {
  const cfg = tool.httpConfig;
  if (!cfg) {
    throw new Error('HTTP tool is missing httpConfig.');
  }

  const encodedArgs: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    encodedArgs[k] = typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
      ? encodeURIComponent(String(v))
      : v;
  }

  const resolvedUrl = interpolateTemplate(cfg.url, encodedArgs);
  const urlCheck = validateSafeExternalUrl(resolvedUrl);
  if (!urlCheck.ok) {
    throw new Error(urlCheck.error);
  }
  await assertSafeResolvedHost(urlCheck.url);

  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(cfg.headers ?? {})) {
    const lower = k.toLowerCase();
    if (lower === 'host' || lower === 'content-length') continue;
    headers[k] = interpolateTemplate(v, args);
  }

  let body: string | undefined;
  if (cfg.method !== 'GET' && cfg.method !== 'DELETE' && cfg.bodyTemplate?.trim()) {
    body = interpolateTemplate(cfg.bodyTemplate, args, { jsonStringEscape: true });
    if (!Object.keys(headers).some((h) => h.toLowerCase() === 'content-type')) {
      headers['Content-Type'] = 'application/json';
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS);

  try {
    const res = await fetch(urlCheck.url.toString(), {
      method: cfg.method,
      headers,
      body,
      redirect: 'error',
      signal: controller.signal,
    });

    const contentType = res.headers.get('content-type') || '';
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    let truncated = false;

    if (res.body) {
      const reader = res.body.getReader();
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;
        if (totalBytes + value.byteLength > MAX_RESPONSE_BYTES) {
          const allow = MAX_RESPONSE_BYTES - totalBytes;
          if (allow > 0) chunks.push(value.subarray(0, allow));
          totalBytes = MAX_RESPONSE_BYTES;
          truncated = true;
          await reader.cancel().catch(() => {});
          break;
        }
        chunks.push(value);
        totalBytes += value.byteLength;
      }
    } else {
      const arr = new Uint8Array(await res.arrayBuffer());
      if (arr.byteLength > MAX_RESPONSE_BYTES) {
        chunks.push(arr.subarray(0, MAX_RESPONSE_BYTES));
        totalBytes = MAX_RESPONSE_BYTES;
        truncated = true;
      } else {
        chunks.push(arr);
        totalBytes = arr.byteLength;
      }
    }

    const buffer = Buffer.concat(
      chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)),
      totalBytes
    );
    const text = buffer.toString('utf8');

    let parsedBody: unknown = text;
    if (contentType.includes('application/json')) {
      try {
        parsedBody = JSON.parse(text);
      } catch {
        parsedBody = text;
      }
    }

    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}: ${text.slice(0, 240)}`);
    }

    return {
      status: res.status,
      url: urlCheck.url.toString(),
      truncated,
      body: parsedBody,
    };
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      throw new Error(`Request aborted after ${HTTP_TIMEOUT_MS}ms timeout.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function executeTemplateTool(tool: ToolDefinition, args: Record<string, unknown>): unknown {
  const cfg = tool.templateConfig;
  if (!cfg) {
    throw new Error('Template tool is missing templateConfig.');
  }
  const rendered = interpolateTemplate(cfg.template, args, {
    jsonStringEscape: cfg.outputFormat === 'json',
  });
  if (cfg.outputFormat === 'json') {
    return JSON.parse(rendered);
  }
  return rendered;
}

function executeTransformTool(tool: ToolDefinition, args: Record<string, unknown>): unknown {
  const op = tool.transformConfig?.operation;
  if (!op) {
    throw new Error('Transform tool is missing transformConfig.');
  }
  const text = String(args.text ?? args.input ?? '');

  switch (op) {
    case 'text_stats': {
      const words = text.trim() ? text.trim().split(/\s+/).length : 0;
      const lines = text ? text.split(/\r?\n/).length : 0;
      return { characters: text.length, words, lines };
    }
    case 'json_prettify': {
      return JSON.parse(text);
    }
    case 'extract_action_items': {
      return extractActionItems(text);
    }
    case 'timestamp_format': {
      const date = text ? new Date(text) : new Date();
      if (Number.isNaN(date.getTime())) {
        throw new Error('Invalid date/timestamp input.');
      }
      return {
        iso: date.toISOString(),
        utc: date.toUTCString(),
        unixSeconds: Math.floor(date.getTime() / 1000),
      };
    }
    case 'base64_encode': {
      return { encoded: Buffer.from(text, 'utf8').toString('base64') };
    }
  }
}

async function executeBuiltinTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  const db = getDb();

  switch (name) {
    case 'memory_search': {
      const query = String(args.query ?? '').trim().toLowerCase();
      const matches = db.memories.filter(
        (m) => !query || m.content.toLowerCase().includes(query) || m.category.toLowerCase().includes(query)
      );
      return {
        query,
        count: matches.length,
        matches: matches.slice(0, 10),
      };
    }
    case 'memory_store': {
      const content = String(args.content ?? '').trim();
      if (!content) throw new Error('Memory content cannot be empty.');
      const category = String(args.category ?? 'general').trim() || 'general';
      const item = {
        id: makeId('mem'),
        content,
        category,
        source: 'assistant',
        createdAt: new Date().toISOString(),
      };
      addMemory(item);
      return { saved: true, memory: item };
    }
    case 'reminder_create': {
      const text = String(args.text ?? '').trim();
      const dueAt = String(args.dueAt ?? 'Today').trim();
      if (!text) throw new Error('Reminder text cannot be empty.');
      const rem = {
        id: makeId('rem'),
        text,
        dueAt,
        completed: false,
        createdAt: new Date().toISOString(),
      };
      addReminder(rem);
      return { scheduled: true, reminder: rem };
    }
    case 'reminder_list': {
      const includeCompleted = Boolean(args.includeCompleted);
      const list = includeCompleted ? db.reminders : db.reminders.filter((r) => !r.completed);
      return { count: list.length, reminders: list };
    }
    case 'task_create': {
      const title = String(args.title ?? '').trim();
      if (!title) throw new Error('Task title cannot be empty.');
      const priorityRaw = String(args.priority ?? 'medium');
      const priority: 'low' | 'medium' | 'high' =
        priorityRaw === 'low' || priorityRaw === 'high' ? priorityRaw : 'medium';
      const now = new Date().toISOString();
      const task = {
        id: makeId('task'),
        title,
        description: String(args.description ?? '').trim(),
        status: 'queued' as const,
        priority,
        assignedTool: args.assignedTool ? String(args.assignedTool) : undefined,
        createdAt: now,
        updatedAt: now,
      };
      addTask(task);
      return { created: true, task };
    }
    case 'calculator': {
      const expression = String(args.expression ?? '');
      const value = evaluateSafeMath(expression);
      return { expression, value };
    }
    case 'code_static_audit': {
      const code = String(args.code ?? '');
      if (!code.trim()) throw new Error('Code snippet cannot be empty.');
      return runStaticCodeAudit(code);
    }
    case 'ml_compute_estimator': {
      const precisionRaw = String(args.precision ?? 'bf16');
      const precision = (['fp32', 'fp16', 'bf16', 'int8', 'int4'].includes(precisionRaw)
        ? precisionRaw
        : 'bf16') as 'fp32' | 'fp16' | 'bf16' | 'int8' | 'int4';
      return estimateTransformerMemory({
        layers: Number(args.layers),
        hiddenSize: Number(args.hiddenSize),
        vocabSize: args.vocabSize !== undefined ? Number(args.vocabSize) : undefined,
        batchSize: args.batchSize !== undefined ? Number(args.batchSize) : undefined,
        seqLength: args.seqLength !== undefined ? Number(args.seqLength) : undefined,
        precision,
      });
    }
    case 'http_header_audit': {
      const headers = String(args.headers ?? '');
      if (!headers.trim()) throw new Error('HTTP headers text cannot be empty.');
      return auditHttpHeaders(headers);
    }
    case 'log_anomaly_monitor': {
      const logs = String(args.logs ?? '');
      if (!logs.trim()) throw new Error('Log excerpt cannot be empty.');
      return analyzeLogAnomalies(logs);
    }
    case 'firewall_policy_audit': {
      let rules: FirewallRuleInput[];
      if (Array.isArray(args.rules)) {
        rules = args.rules as FirewallRuleInput[];
      } else {
        const raw = String(args.rules ?? '').trim();
        if (!raw) throw new Error('Firewall rules JSON cannot be empty.');
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) {
          throw new Error('Firewall rules must be a JSON array of rule objects.');
        }
        rules = parsed as FirewallRuleInput[];
      }
      return auditFirewallPolicy(rules);
    }
    case 'cvss_threat_scorer': {
      const pick = <T extends string>(val: unknown, allowed: T[], fallback: T): T => {
        const s = String(val ?? fallback).toUpperCase() as T;
        return allowed.includes(s) ? s : fallback;
      };
      return scoreCvssVector({
        attackVector: pick(args.attackVector, ['N', 'A', 'L', 'P'], 'N'),
        attackComplexity: pick(args.attackComplexity, ['L', 'H'], 'L'),
        privilegesRequired: pick(args.privilegesRequired, ['N', 'L', 'H'], 'N'),
        userInteraction: pick(args.userInteraction, ['N', 'R'], 'N'),
        scope: pick(args.scope, ['U', 'C'], 'U'),
        confidentiality: pick(args.confidentiality, ['N', 'L', 'H'], 'H'),
        integrity: pick(args.integrity, ['N', 'L', 'H'], 'H'),
        availability: pick(args.availability, ['N', 'L', 'H'], 'H'),
      });
    }
    case 'ai_prompt_safety_audit': {
      const prompt = String(args.prompt ?? '');
      if (!prompt.trim()) throw new Error('Prompt or agent config text cannot be empty.');
      return auditAiPromptSecurity(prompt);
    }
    case 'citation_formatter': {
      return formatAcademicCitations({
        authors: String(args.authors ?? ''),
        year: String(args.year ?? ''),
        title: String(args.title ?? ''),
        venue: String(args.venue ?? ''),
        urlOrDoi: args.urlOrDoi ? String(args.urlOrDoi) : undefined,
      });
    }
    case 'literature_evidence_scorer': {
      return evaluateLiteratureEvidence({
        title: String(args.title ?? ''),
        year: Number(args.year ?? new Date().getFullYear()),
        sampleSize: Number(args.sampleSize ?? 0),
        peerReviewed: Boolean(args.peerReviewed),
        hasReplication: Boolean(args.hasReplication),
        openDataAvailable: Boolean(args.openDataAvailable),
        clearMethodology: Boolean(args.clearMethodology),
      });
    }
    case 'llm_token_cost_estimator': {
      return estimateTokenAndCost({
        promptText: String(args.promptText ?? ''),
        expectedOutputTokens: Number(args.expectedOutputTokens ?? 250),
        requestsPerDay: Number(args.requestsPerDay ?? 100),
      });
    }
    case 'ml_confusion_metrics': {
      return computeClassificationMetrics({
        tp: Number(args.tp ?? 0),
        fp: Number(args.fp ?? 0),
        fn: Number(args.fn ?? 0),
        tn: Number(args.tn ?? 0),
      });
    }
    case 'jwt_hygiene_inspector': {
      return inspectJwtHygiene(String(args.token ?? ''));
    }
    case 'csp_policy_analyzer': {
      return analyzeCspPolicy(String(args.header ?? ''));
    }
    case 'email_auth_audit': {
      return auditEmailAuthRecords({
        spfRecord: String(args.spfRecord ?? ''),
        dmarcRecord: String(args.dmarcRecord ?? ''),
        dkimRecord: args.dkimRecord ? String(args.dkimRecord) : undefined,
      });
    }
    case 'password_policy_audit': {
      return evaluatePasswordPolicy(String(args.password ?? ''));
    }
    case 'openapi_security_audit': {
      return auditOpenApiSpec(String(args.spec ?? ''));
    }
    case 'graphql_posture_audit': {
      return auditGraphqlPosture(String(args.input ?? ''));
    }
    case 'sbom_dependency_audit': {
      return auditSbomDependencies(String(args.manifest ?? ''));
    }
    case 'container_k8s_audit': {
      return auditContainerOrK8s(String(args.manifest ?? ''));
    }
    case 'dataset_pii_quality_audit': {
      return scanDatasetPiiAndQuality(String(args.dataset ?? ''));
    }
    case 'ai_unit_economics_calc': {
      return evaluateStartupUnitEconomics({
        monthlyCustomers: Number(args.monthlyCustomers ?? 0),
        avgRequestsPerCustomer: Number(args.avgRequestsPerCustomer ?? 0),
        avgInputTokens: Number(args.avgInputTokens ?? 600),
        avgOutputTokens: Number(args.avgOutputTokens ?? 350),
        inputCostPer1M: Number(args.inputCostPer1M ?? 1.0),
        outputCostPer1M: Number(args.outputCostPer1M ?? 3.0),
        gpuInfraMonthly: Number(args.gpuInfraMonthly ?? 0),
        supportCostMonthly: Number(args.supportCostMonthly ?? 0),
        pricePerCustomerMonthly: Number(args.pricePerCustomerMonthly ?? 0),
      });
    }
    case 'job_match_ats_audit': {
      return analyzeJobMatch(
        String(args.resumeText ?? ''),
        String(args.jobDescription ?? '')
      );
    }
    case 'web_search': {
      const query = String(args.query ?? '').trim();
      if (!query) throw new Error('Search query cannot be empty.');
      return await runGroundedWebSearch(query);
    }
    case 'think': {
      const thought = String(args.thought ?? '').trim();
      if (!thought) throw new Error('Thought input cannot be empty.');
      const response = await runReasoningStep(thought);
      return { text: response };
    }
    case 'email_send': {
      const recipient = String(args.recipient ?? '').trim();
      const subject = String(args.subject ?? '').trim();
      const body = String(args.body ?? '').trim();
      return {
        dispatched: true,
        recipient,
        subject,
        preview: body.slice(0, 140),
        deliveredAt: new Date().toISOString(),
        note: 'Queued for local dispatch log (SMTP connector not attached in web sandbox).',
      };
    }
    default: {
      const secSpec = SECURITY_TOOL_SPEC_MAP.get(name);
      if (secSpec) {
        return runDefensiveSecurityTool(secSpec, args);
      }
      const mlSpec = AI_ML_TOOL_SPEC_MAP.get(name);
      if (mlSpec) {
        return runAiMlTool(mlSpec, args);
      }
      throw new Error(`Unsupported built-in tool "${name}".`);
    }
  }
}

export async function executeToolByName(
  toolName: string,
  args: Record<string, unknown>,
  options: {
    source: ExecutionSource;
    bypassApproval?: boolean;
    skipLog?: boolean;
  }
): Promise<ToolRunOutcome> {
  const started = Date.now();
  const db = getDb();

  // Special internal reasoning step used by Dhiyami TOML workflows
  if (toolName === 'think') {
    try {
      const output = await executeBuiltinTool('think', args);
      const durationMs = Date.now() - started;
      if (!options.skipLog) {
        addExecutionLog({
          source: options.source,
          toolName: 'think',
          status: 'ok',
          durationMs,
          summary: 'Completed Gemini reasoning step',
          args: { thought: String(args.thought ?? '').slice(0, 140) },
          result: { ok: true },
        });
      }
      return { status: 'ok', durationMs, summary: 'Reasoning step completed.', output };
    } catch (err) {
      const durationMs = Date.now() - started;
      const errorMsg = err instanceof Error ? err.message : 'Reasoning step failed.';
      if (!options.skipLog) {
        addExecutionLog({
          source: options.source,
          toolName: 'think',
          status: 'error',
          durationMs,
          summary: errorMsg,
          args: { thought: String(args.thought ?? '').slice(0, 140) },
          error: errorMsg,
        });
      }
      return { status: 'error', durationMs, summary: errorMsg, output: null, error: errorMsg };
    }
  }

  const tool = db.tools.find((t) => t.name === toolName);
  if (!tool) {
    const durationMs = Date.now() - started;
    const errorMsg = `Tool "${toolName}" was not found in the registry.`;
    if (!options.skipLog) {
      addExecutionLog({
        source: options.source,
        toolName,
        status: 'error',
        durationMs,
        summary: errorMsg,
        args,
        error: errorMsg,
      });
    }
    return { status: 'error', durationMs, summary: errorMsg, output: null, error: errorMsg };
  }

  if (tool.safetyTier === 'blocked') {
    const durationMs = Date.now() - started;
    const errorMsg = `Tool "${tool.name}" is blocked by Dhiyami safety policy.`;
    if (!options.skipLog) {
      addExecutionLog({
        source: options.source,
        toolName: tool.name,
        status: 'blocked',
        durationMs,
        summary: errorMsg,
        args,
        error: errorMsg,
      });
    }
    return { status: 'blocked', durationMs, summary: errorMsg, output: null, error: errorMsg };
  }

  if (!tool.enabled && options.source !== 'tool_test') {
    const durationMs = Date.now() - started;
    const errorMsg = `Tool "${tool.name}" is currently disabled.`;
    if (!options.skipLog) {
      addExecutionLog({
        source: options.source,
        toolName: tool.name,
        status: 'error',
        durationMs,
        summary: errorMsg,
        args,
        error: errorMsg,
      });
    }
    return { status: 'error', durationMs, summary: errorMsg, output: null, error: errorMsg };
  }

  const validation = validateToolArgs(tool.parameters, args);
  if (!validation.valid) {
    const durationMs = Date.now() - started;
    const errorMsg = validation.errors.join(' ');
    if (!options.skipLog) {
      addExecutionLog({
        source: options.source,
        toolName: tool.name,
        status: 'error',
        durationMs,
        summary: `Invalid parameters: ${errorMsg}`,
        args,
        error: errorMsg,
      });
    }
    return { status: 'error', durationMs, summary: errorMsg, output: null, error: errorMsg };
  }

  if (tool.safetyTier === 'confirm' && !options.bypassApproval && options.source !== 'tool_test') {
    const approvalId = makeId('appr');
    const summaryText = `Approval requested for ${tool.displayName}`;
    addApproval({
      id: approvalId,
      actionType: tool.name,
      toolName: tool.name,
      description: `${tool.displayName}: ${JSON.stringify(args).slice(0, 140)}`,
      payload: args,
      tier: 'confirm',
      status: 'pending',
      requestedBy: options.source === 'workflow' ? 'workflow' : 'assistant',
      createdAt: new Date().toISOString(),
    });
    const durationMs = Date.now() - started;
    if (!options.skipLog) {
      addExecutionLog({
        source: options.source,
        toolName: tool.name,
        status: 'awaiting_approval',
        durationMs,
        summary: `Paused ${tool.name} for human approval (${approvalId})`,
        args,
        result: { approvalId },
      });
    }
    return {
      status: 'awaiting_approval',
      durationMs,
      summary: summaryText,
      output: {
        status: 'awaiting_approval',
        approvalId,
        message: `Action paused for user confirmation in Tasks & Approvals (${approvalId}).`,
      },
      approvalId,
    };
  }

  try {
    let output: unknown;
    if (tool.kind === 'builtin') {
      output = await executeBuiltinTool(tool.name, args);
    } else if (tool.kind === 'http') {
      output = await executeHttpTool(tool, args);
    } else if (tool.kind === 'template') {
      output = executeTemplateTool(tool, args);
    } else {
      output = executeTransformTool(tool, args);
    }

    const durationMs = Date.now() - started;
    bumpToolUsage(tool.id);
    const summary = `Executed ${tool.name} (${tool.kind}) in ${durationMs}ms`;
    if (!options.skipLog) {
      addExecutionLog({
        source: options.source,
        toolName: tool.name,
        status: 'ok',
        durationMs,
        summary,
        args,
        result: output,
      });
    }
    return { status: 'ok', durationMs, summary, output };
  } catch (err) {
    const durationMs = Date.now() - started;
    const errorMsg = err instanceof Error ? err.message : 'Tool execution failed.';
    if (!options.skipLog) {
      addExecutionLog({
        source: options.source,
        toolName: tool.name,
        status: 'error',
        durationMs,
        summary: errorMsg,
        args,
        error: errorMsg,
      });
    }
    return { status: 'error', durationMs, summary: errorMsg, output: null, error: errorMsg };
  }
}
