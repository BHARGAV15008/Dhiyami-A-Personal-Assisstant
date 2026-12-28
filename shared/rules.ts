import type { ToolParameterSchema, WorkflowDefinition } from './types';

/**
 * Safely checks whether an IPv4 string belongs to private, loopback,
 * link-local, multicast, or cloud-metadata address space.
 */
export function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

/**
 * Validates outbound URLs for custom HTTP tool integrations to block
 * non-HTTP schemes, loopback/private/metadata targets, and embedded credentials.
 */
export function validateSafeExternalUrl(rawUrl: string): { ok: true; url: URL } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'URL is required.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid URL format.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Only http:// and https:// URLs are allowed.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URLs with embedded credentials are not allowed.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    return { ok: false, error: 'URL hostname is missing.' };
  }

  if (
    host === 'localhost' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '::1' ||
    host === '0:0:0:0:0:0:0:1' ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80:') ||
    host === '::'
  ) {
    return { ok: false, error: 'Local, internal, and link-local hosts are blocked for safety.' };
  }

  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) && isPrivateOrReservedIpv4(host)) {
    return { ok: false, error: 'Private and reserved IP ranges are blocked for safety.' };
  }

  // Block integer / hex obfuscated IPv4 literals (e.g. 2130706433 or 0x7f000001)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) {
    return { ok: false, error: 'Numeric or hexadecimal IP literals are blocked for safety.' };
  }

  return { ok: true, url: parsed };
}

/**
 * Safely resolves a dotted key path from an object without prototype traversal.
 */
function safeLookup(vars: Record<string, unknown>, keyPath: string): unknown {
  const segments = keyPath.split('.').map((s) => s.trim()).filter(Boolean);
  let current: unknown = vars;
  for (const segment of segments) {
    if (segment === '__proto__' || segment === 'constructor' || segment === 'prototype') {
      return undefined;
    }
    if (current && typeof current === 'object' && Object.prototype.hasOwnProperty.call(current, segment)) {
      current = (current as Record<string, unknown>)[segment];
    } else {
      return undefined;
    }
  }
  return current;
}

/**
 * Interpolates `{key}` or `{{key}}` placeholders cleanly.
 * When `jsonStringEscape` is true, substituted values are escaped for JSON string literals.
 */
export function interpolateTemplate(
  template: string,
  variables: Record<string, unknown>,
  options: { jsonStringEscape?: boolean } = {}
): string {
  const replaceToken = (match: string, key: string): string => {
    const value = safeLookup(variables, key);
    if (value === undefined || value === null) {
      return match;
    }
    const raw = typeof value === 'string' ? value : JSON.stringify(value);
    if (options.jsonStringEscape) {
      return JSON.stringify(raw).slice(1, -1);
    }
    return raw;
  };

  return template
    .replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, replaceToken)
    .replace(/\{([a-zA-Z0-9_.-]+)\}/g, replaceToken);
}

/**
 * Normalizes a display name or arbitrary string into a valid Gemini function tool identifier.
 */
export function slugifyToolName(input: string): string {
  const cleaned = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_');

  if (!cleaned) return '';
  if (/^[0-9]/.test(cleaned)) {
    return `tool_${cleaned}`.slice(0, 48);
  }
  return cleaned.slice(0, 48);
}

/**
 * Validates tool arguments against a simplified JSON Schema object definition.
 */
export function validateToolArgs(
  schema: ToolParameterSchema,
  args: Record<string, unknown>
): { valid: true } | { valid: false; errors: string[] } {
  const errors: string[] = [];
  const required = schema.required ?? [];

  for (const key of required) {
    const val = args[key];
    if (val === undefined || val === null || val === '') {
      errors.push(`Missing required parameter "${key}".`);
    }
  }

  for (const [key, prop] of Object.entries(schema.properties ?? {})) {
    if (args[key] === undefined || args[key] === null) continue;
    const val = args[key];
    if (prop.type === 'string' && typeof val !== 'string') {
      errors.push(`Parameter "${key}" must be a string.`);
    } else if (prop.type === 'number' && (typeof val !== 'number' || Number.isNaN(val))) {
      errors.push(`Parameter "${key}" must be a number.`);
    } else if (prop.type === 'integer' && (typeof val !== 'number' || !Number.isInteger(val))) {
      errors.push(`Parameter "${key}" must be an integer.`);
    } else if (prop.type === 'boolean' && typeof val !== 'boolean') {
      errors.push(`Parameter "${key}" must be a boolean.`);
    } else if (prop.type === 'array' && !Array.isArray(val)) {
      errors.push(`Parameter "${key}" must be an array.`);
    } else if (prop.type === 'object' && (typeof val !== 'object' || Array.isArray(val))) {
      errors.push(`Parameter "${key}" must be an object.`);
    }
    if (prop.enum && prop.enum.length > 0 && typeof val === 'string' && !prop.enum.includes(val)) {
      errors.push(`Parameter "${key}" must be one of: ${prop.enum.join(', ')}.`);
    }
  }

  return errors.length === 0 ? { valid: true } : { valid: false, errors };
}

/**
 * Safe recursive-descent arithmetic evaluator supporting +, -, *, /, %, ^, parentheses, and decimals.
 * Completely free of eval() / new Function().
 */
export function evaluateSafeMath(expression: string): number {
  const src = expression.replace(/\s+/g, '');
  if (!src) {
    throw new Error('Expression is empty.');
  }
  if (!/^[0-9+\-*/().%^]+$/.test(src)) {
    throw new Error('Expression contains unsupported characters.');
  }

  let index = 0;

  const peek = (): string | undefined => src[index];
  const consume = (): string => src[index++];

  function parseExpression(): number {
    let value = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      value = op === '+' ? value + right : value - right;
    }
    return value;
  }

  function parseTerm(): number {
    let value = parsePower();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = consume();
      const right = parsePower();
      if ((op === '/' || op === '%') && right === 0) {
        throw new Error('Division by zero is not allowed.');
      }
      if (op === '*') value *= right;
      else if (op === '/') value /= right;
      else value %= right;
    }
    return value;
  }

  function parsePower(): number {
    let base = parseUnary();
    if (peek() === '^') {
      consume();
      const exponent = parsePower();
      base = Math.pow(base, exponent);
    }
    return base;
  }

  function parseUnary(): number {
    if (peek() === '+') {
      consume();
      return parseUnary();
    }
    if (peek() === '-') {
      consume();
      return -parseUnary();
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    if (peek() === '(') {
      consume();
      const value = parseExpression();
      if (consume() !== ')') {
        throw new Error('Unmatched opening parenthesis.');
      }
      return value;
    }

    const start = index;
    while (peek() && /[0-9.]/.test(peek()!)) {
      consume();
    }
    const token = src.slice(start, index);
    if (!token || token === '.' || token.split('.').length > 2) {
      throw new Error(`Invalid number at position ${start}.`);
    }
    return Number(token);
  }

  const result = parseExpression();
  if (index !== src.length) {
    throw new Error(`Unexpected character "${src[index]}" at position ${index}.`);
  }
  if (!Number.isFinite(result)) {
    throw new Error('Result is not a finite number.');
  }
  return Math.round(result * 1e10) / 1e10;
}

/**
 * Extracts actionable bullet items / TODOs from raw meeting notes or unstructured text.
 */
export function extractActionItems(text: string): Array<{ priority: 'high' | 'medium' | 'low'; item: string }> {
  const lines = text.split(/\r?\n/);
  const items: Array<{ priority: 'high' | 'medium' | 'low'; item: string }> = [];
  const actionCue = /\b(todo|action|follow[- ]?up|must|need to|needs to|will|assign|ship|fix|review|send|schedule|update|deploy|create|verify|check|test|archive|audit|migrate|document|prepare|confirm)\b/i;
  const highCue = /\b(urgent|asap|critical|blocker|today|immediately|p0|p1|high)\b/i;
  const lowCue = /\b(later|eventually|nice to have|backlog|optional|low)\b/i;

  for (const rawLine of lines) {
    const line = rawLine.trim().replace(/^([-*•]|\d+\.|\[[ xX]?\])\s*/, '');
    if (!line || line.length < 4) continue;
    const isTaskLine = /^([-*•]|\d+\.|\[[ ]\])\s*/.test(rawLine.trim()) || actionCue.test(line);
    if (isTaskLine && actionCue.test(line)) {
      const priority: 'high' | 'medium' | 'low' = highCue.test(line)
        ? 'high'
        : lowCue.test(line)
          ? 'low'
          : 'medium';
      items.push({ priority, item: line });
    }
  }
  return items;
}

/**
 * Formats a Dhiyami workflow back into the `[[skill.steps]]` TOML format.
 */
export function exportWorkflowToToml(workflow: WorkflowDefinition): string {
  const escapeTomlString = (value: string): string =>
    value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n');

  const lines: string[] = [
    '[skill]',
    `name = "${escapeTomlString(workflow.slug)}"`,
    `description = "${escapeTomlString(workflow.description)}"`,
    `version = "${escapeTomlString(workflow.version)}"`,
    `author = "${escapeTomlString(workflow.author)}"`,
  ];

  for (const step of workflow.steps) {
    lines.push('');
    lines.push('[[skill.steps]]');
    lines.push(`tool_name = "${escapeTomlString(step.toolName)}"`);
    lines.push(`arguments_template = '${step.argumentsTemplate.replace(/'/g, "''")}'`);
    lines.push(`output_key = "${escapeTomlString(step.outputKey)}"`);
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Validates that a workflow has a unique slug, non-empty steps, and valid JSON templates.
 */
export function validateWorkflowDefinition(workflow: {
  name: string;
  slug: string;
  steps: Array<{ toolName: string; argumentsTemplate: string; outputKey: string }>;
}): { valid: true } | { valid: false; errors: string[] } {
  const errors: string[] = [];
  if (!workflow.name.trim()) {
    errors.push('Workflow name is required.');
  }
  if (!/^[a-z0-9][a-z0-9-]{1,48}$/.test(workflow.slug.trim())) {
    errors.push('Workflow slug must be 2–49 lowercase letters, digits, or hyphens.');
  }
  if (!workflow.steps.length) {
    errors.push('Workflow must include at least one step.');
  }

  const seenKeys = new Set<string>();
  workflow.steps.forEach((step, idx) => {
    const stepNum = idx + 1;
    if (!step.toolName.trim()) {
      errors.push(`Step ${stepNum}: tool name is required.`);
    }
    if (!step.outputKey.trim() || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(step.outputKey.trim())) {
      errors.push(`Step ${stepNum}: output key must be a valid identifier.`);
    } else if (seenKeys.has(step.outputKey.trim())) {
      errors.push(`Step ${stepNum}: duplicate output key "${step.outputKey.trim()}".`);
    } else {
      seenKeys.add(step.outputKey.trim());
    }
    try {
      const parsed = JSON.parse(step.argumentsTemplate);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        errors.push(`Step ${stepNum}: arguments template must be a JSON object.`);
      }
    } catch {
      errors.push(`Step ${stepNum}: arguments template must be valid JSON.`);
    }
  });

  return errors.length === 0 ? { valid: true } : { valid: false, errors };
}

/**
 * Converts markdown/code assistant responses into clean, natural spoken prose
 * suitable for Gemini TTS synthesis.
 */
export function prepareTextForSpeech(markdown: string, maxChars = 750): string {
  if (!markdown) return '';
  let text = markdown
    .replace(/```[\s\S]*?```/g, ' I have included the code block on screen. ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/[*_~]+/g, '')
    .replace(/^\|?[\s:-]+\|[\s|:-]*$/gm, '')
    .replace(/\|/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();

  if (text.length > maxChars) {
    const cut = text.slice(0, maxChars);
    const lastPeriod = Math.max(
      cut.lastIndexOf('. '),
      cut.lastIndexOf('? '),
      cut.lastIndexOf('! '),
      cut.lastIndexOf('। '),
      cut.lastIndexOf('。')
    );
    text = lastPeriod > maxChars * 0.5 ? cut.slice(0, lastPeriod + 1) : `${cut.trim()}…`;
  }
  return text;
}

export interface StaticAuditFinding {
  line: number;
  severity: 'critical' | 'high' | 'medium' | 'low';
  rule: string;
  snippet: string;
  fix: string;
}

/**
 * Deterministic static code security scanner (no code execution).
 * Flags common OWASP/CWE patterns for rapid defensive code review.
 */
export function runStaticCodeAudit(code: string): {
  summary: { total: number; critical: number; high: number; medium: number; low: number };
  findings: StaticAuditFinding[];
} {
  const rules: Array<{
    severity: StaticAuditFinding['severity'];
    rule: string;
    pattern: RegExp;
    fix: string;
  }> = [
    {
      severity: 'critical',
      rule: 'Hardcoded secret or API key pattern',
      pattern: /(AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z\-_]{30,}|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|(api[_-]?key|secret|password|token)\s*[:=]\s*['"][^'"]{8,}['"])/i,
      fix: 'Move credentials to environment variables or a secret manager and rotate any exposed key.',
    },
    {
      severity: 'critical',
      rule: 'Dynamic code execution (eval / new Function)',
      pattern: /\b(eval\s*\(|new\s+Function\s*\(|exec\s*\(\s*f['"])/,
      fix: 'Replace dynamic evaluation with safe parsing, explicit dispatch maps, or structured validators.',
    },
    {
      severity: 'high',
      rule: 'Shell command execution sink',
      pattern: /\b(child_process|shell\s*:\s*true|os\.system\s*\(|subprocess\.(run|Popen|call)\([^)]*shell\s*=\s*True)/,
      fix: 'Avoid invoking a shell; use parameterized argument arrays and strict input allowlists.',
    },
    {
      severity: 'high',
      rule: 'Potential SQL string interpolation',
      pattern: /(SELECT|INSERT|UPDATE|DELETE)\b[^;\n]*(\$\{|['"]\s*\+|\+\s*['"]|%\s*\(|f['"])/i,
      fix: 'Use parameterized queries or prepared statements instead of string concatenation.',
    },
    {
      severity: 'high',
      rule: 'Unsafe HTML injection sink',
      pattern: /\b(dangerouslySetInnerHTML|innerHTML\s*=|outerHTML\s*=|document\.write\s*\()/,
      fix: 'Render untrusted strings with framework text escaping or sanitize with a vetted HTML sanitizer.',
    },
    {
      severity: 'medium',
      rule: 'Unvalidated server-side fetch / potential SSRF',
      pattern: /\bfetch\s*\(\s*req\.(query|body|params)\./,
      fix: 'Validate scheme (http/https), allowlist hosts, and block loopback/private/metadata IP ranges before fetching.',
    },
    {
      severity: 'medium',
      rule: 'Wildcard CORS policy',
      pattern: /Access-Control-Allow-Origin['"]?\s*[:=,]\s*['"]\*['"]/i,
      fix: 'Restrict CORS origins to explicit trusted domains, especially for authenticated routes.',
    },
    {
      severity: 'medium',
      rule: 'Weak cryptographic hash (MD5 / SHA-1)',
      pattern: /\b(createHash\s*\(\s*['"](md5|sha1)['"]|hashlib\.(md5|sha1)\s*\()/i,
      fix: 'Use SHA-256 or stronger for integrity checks, and scrypt/argon2/bcrypt for passwords.',
    },
    {
      severity: 'low',
      rule: 'Insecure plaintext HTTP endpoint',
      pattern: /http:\/\/(?!localhost|127\.0\.0\.1)[a-zA-Z0-9.-]+/i,
      fix: 'Prefer HTTPS for external network communication to protect data in transit.',
    },
  ];

  const findings: StaticAuditFinding[] = [];
  const lines = code.split(/\r?\n/);

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed) return;
    for (const r of rules) {
      if (r.pattern.test(trimmed)) {
        findings.push({
          line: idx + 1,
          severity: r.severity,
          rule: r.rule,
          snippet: trimmed.slice(0, 140),
          fix: r.fix,
        });
      }
    }
  });

  const summary = { total: findings.length, critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of findings) {
    summary[f.severity] += 1;
  }
  return { summary, findings };
}

export interface TransformerMemoryEstimate {
  estimatedParamsBillions: number;
  weightsGb: number;
  kvCacheGb: number;
  trainingOptimizerGb: number;
  totalInferenceGb: number;
  totalTrainingGb: number;
  precision: string;
}

/**
 * Estimates transformer parameter count, weight memory, KV cache, and approximate
 * training optimizer overhead for AI/ML hardware planning.
 */
export function estimateTransformerMemory(params: {
  layers: number;
  hiddenSize: number;
  vocabSize?: number;
  batchSize?: number;
  seqLength?: number;
  precision?: 'fp32' | 'fp16' | 'bf16' | 'int8' | 'int4';
}): TransformerMemoryEstimate {
  const layers = Math.max(1, Math.min(512, Math.floor(params.layers)));
  const hiddenSize = Math.max(64, Math.min(65536, Math.floor(params.hiddenSize)));
  const vocabSize = Math.max(1000, Math.min(500000, Math.floor(params.vocabSize ?? 128256)));
  const batchSize = Math.max(1, Math.min(1024, Math.floor(params.batchSize ?? 1)));
  const seqLength = Math.max(1, Math.min(1_048_576, Math.floor(params.seqLength ?? 4096)));
  const precision = params.precision ?? 'bf16';

  const bytesPerParamMap: Record<typeof precision, number> = {
    fp32: 4,
    fp16: 2,
    bf16: 2,
    int8: 1,
    int4: 0.5,
  };
  const bytesPerParam = bytesPerParamMap[precision];

  const transformerParams = 12 * layers * hiddenSize * hiddenSize;
  const embeddingParams = vocabSize * hiddenSize;
  const totalParams = transformerParams + embeddingParams;

  const gb = 1024 ** 3;
  const weightsGb = (totalParams * bytesPerParam) / gb;
  const kvBytes = precision === 'fp32' ? 4 : 2;
  const kvCacheGb = (2 * layers * hiddenSize * batchSize * seqLength * kvBytes) / gb;
  const trainingOptimizerGb = (totalParams * 16) / gb;

  const round2 = (n: number) => Math.round(n * 100) / 100;

  return {
    estimatedParamsBillions: round2(totalParams / 1e9),
    weightsGb: round2(weightsGb),
    kvCacheGb: round2(kvCacheGb),
    trainingOptimizerGb: round2(trainingOptimizerGb),
    totalInferenceGb: round2(weightsGb + kvCacheGb),
    totalTrainingGb: round2(trainingOptimizerGb + kvCacheGb),
    precision,
  };
}

export interface SecurityFinding {
  id: string;
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
  title: string;
  evidence: string;
  fix: string;
}

export interface HeaderAuditReport {
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  parsedHeaders: number;
  summary: { critical: number; high: number; medium: number; low: number };
  findings: SecurityFinding[];
  passed: string[];
}

/**
 * Audits pasted HTTP response headers for defensive browser/transport hardening.
 * Operates strictly on supplied text (no network probing).
 */
export function auditHttpHeaders(rawHeaders: string): HeaderAuditReport {
  const headerMap = new Map<string, string>();
  for (const rawLine of rawHeaders.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || /^HTTP\/[\d.]+/i.test(line)) continue;
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();
    const existing = headerMap.get(key);
    headerMap.set(key, existing ? `${existing}; ${val}` : val);
  }

  const findings: SecurityFinding[] = [];
  const passed: string[] = [];
  let score = 100;

  const hsts = headerMap.get('strict-transport-security');
  if (!hsts) {
    score -= 18;
    findings.push({
      id: 'hsts-missing',
      severity: 'high',
      title: 'Missing Strict-Transport-Security (HSTS)',
      evidence: 'Header not present',
      fix: 'Set Strict-Transport-Security: max-age=31536000; includeSubDomains; preload on HTTPS responses.',
    });
  } else if (!/max-age=(\d+)/i.test(hsts) || Number(hsts.match(/max-age=(\d+)/i)?.[1] ?? 0) < 15552000) {
    score -= 8;
    findings.push({
      id: 'hsts-short',
      severity: 'medium',
      title: 'HSTS max-age is shorter than recommended (180 days)',
      evidence: hsts,
      fix: 'Increase max-age to at least 31536000 (1 year) and includeSubDomains.',
    });
  } else {
    passed.push('Strict-Transport-Security enforces long-lived HTTPS');
  }

  const csp = headerMap.get('content-security-policy');
  if (!csp) {
    score -= 20;
    findings.push({
      id: 'csp-missing',
      severity: 'high',
      title: 'Missing Content-Security-Policy (CSP)',
      evidence: 'Header not present',
      fix: "Add a strict CSP starting with default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'.",
    });
  } else {
    if (/unsafe-inline|unsafe-eval/i.test(csp)) {
      score -= 10;
      findings.push({
        id: 'csp-unsafe',
        severity: 'medium',
        title: 'CSP permits unsafe-inline or unsafe-eval',
        evidence: csp.slice(0, 140),
        fix: 'Replace unsafe-inline/unsafe-eval with nonces or SHA-256 script hashes.',
      });
    } else {
      passed.push('Content-Security-Policy avoids unsafe-inline / unsafe-eval');
    }
  }

  const xcto = headerMap.get('x-content-type-options');
  if (xcto?.toLowerCase() !== 'nosniff') {
    score -= 10;
    findings.push({
      id: 'xcto-missing',
      severity: 'medium',
      title: 'Missing or invalid X-Content-Type-Options',
      evidence: xcto ?? 'Header not present',
      fix: 'Set X-Content-Type-Options: nosniff to prevent MIME-sniffing.',
    });
  } else {
    passed.push('X-Content-Type-Options is set to nosniff');
  }

  const xfo = headerMap.get('x-frame-options');
  const hasFrameAncestors = Boolean(csp && /frame-ancestors/i.test(csp));
  if (!xfo && !hasFrameAncestors) {
    score -= 10;
    findings.push({
      id: 'clickjacking',
      severity: 'medium',
      title: 'No clickjacking protection (X-Frame-Options or CSP frame-ancestors)',
      evidence: 'Neither header configured',
      fix: "Add frame-ancestors 'none' in CSP and/or X-Frame-Options: DENY.",
    });
  } else {
    passed.push('Clickjacking protection configured');
  }

  const referrer = headerMap.get('referrer-policy');
  if (!referrer) {
    score -= 6;
    findings.push({
      id: 'referrer-missing',
      severity: 'low',
      title: 'Missing Referrer-Policy',
      evidence: 'Header not present',
      fix: 'Set Referrer-Policy: strict-origin-when-cross-origin.',
    });
  } else {
    passed.push('Referrer-Policy configured');
  }

  const perms = headerMap.get('permissions-policy');
  if (!perms) {
    score -= 5;
    findings.push({
      id: 'permissions-missing',
      severity: 'low',
      title: 'Missing Permissions-Policy',
      evidence: 'Header not present',
      fix: 'Restrict unused browser features via Permissions-Policy: camera=(), microphone=(), geolocation=().',
    });
  } else {
    passed.push('Permissions-Policy configured');
  }

  const acao = headerMap.get('access-control-allow-origin');
  const acac = headerMap.get('access-control-allow-credentials');
  if (acao === '*' && acac?.toLowerCase() === 'true') {
    score -= 22;
    findings.push({
      id: 'cors-wildcard-creds',
      severity: 'critical',
      title: 'Wildcard CORS combined with Allow-Credentials: true',
      evidence: `Access-Control-Allow-Origin: ${acao}; Access-Control-Allow-Credentials: ${acac}`,
      fix: 'Never combine wildcard origins with credentialed requests; allowlist explicit trusted origins.',
    });
  } else if (acao === '*') {
    score -= 8;
    findings.push({
      id: 'cors-wildcard',
      severity: 'medium',
      title: 'Wildcard Access-Control-Allow-Origin',
      evidence: acao,
      fix: 'Restrict CORS origin allowlist for any route handling private data.',
    });
  }

  const setCookie = headerMap.get('set-cookie');
  if (setCookie) {
    const missingFlags: string[] = [];
    if (!/httponly/i.test(setCookie)) missingFlags.push('HttpOnly');
    if (!/secure/i.test(setCookie)) missingFlags.push('Secure');
    if (!/samesite/i.test(setCookie)) missingFlags.push('SameSite');
    if (missingFlags.length > 0) {
      score -= missingFlags.length * 5;
      findings.push({
        id: 'cookie-flags',
        severity: missingFlags.includes('HttpOnly') ? 'high' : 'medium',
        title: `Set-Cookie missing security flag(s): ${missingFlags.join(', ')}`,
        evidence: setCookie.slice(0, 120),
        fix: 'Add HttpOnly, Secure, and SameSite=Lax (or Strict) to session cookies.',
      });
    } else {
      passed.push('Set-Cookie enforces HttpOnly, Secure, and SameSite');
    }
  }

  const server = headerMap.get('server') || headerMap.get('x-powered-by');
  if (server && /\d+\.\d+/.test(server)) {
    score -= 4;
    findings.push({
      id: 'server-version',
      severity: 'low',
      title: 'Server banner exposes version details',
      evidence: server,
      fix: 'Suppress version numbers from Server and remove X-Powered-By headers.',
    });
  }

  score = Math.max(0, Math.min(100, score));
  const grade: HeaderAuditReport['grade'] =
    score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 45 ? 'D' : 'F';

  const summary = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of findings) {
    if (f.severity !== 'info') summary[f.severity] += 1;
  }

  return {
    score,
    grade,
    parsedHeaders: headerMap.size,
    summary,
    findings,
    passed,
  };
}

export interface LogAnomalyReport {
  linesAnalyzed: number;
  statusBreakdown: Record<string, number>;
  topIps: Array<{ ip: string; count: number; failures: number }>;
  alerts: SecurityFinding[];
  recommendedActions: string[];
}

/**
 * Defensive parser for pasted web/auth/firewall log excerpts.
 * Detects brute-force bursts, traversal/injection probe signatures, and error spikes.
 */
export function analyzeLogAnomalies(rawLogs: string): LogAnomalyReport {
  const lines = rawLogs
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const statusBreakdown: Record<string, number> = {};
  const ipCounts = new Map<string, { count: number; failures: number }>();
  const traversalHits: string[] = [];
  const sqliHits: string[] = [];
  const scannerHits: string[] = [];
  const authFailures: string[] = [];

  const ipRegex = /\b(?:\d{1,3}\.){3}\d{1,3}\b/;
  const statusRegex = /\s([1-5]\d{2})(?:\s|$)/;

  for (const line of lines) {
    const ip = line.match(ipRegex)?.[0];
    const status = line.match(statusRegex)?.[1];
    const isAuthFail =
      status === '401' ||
      status === '403' ||
      /failed password|invalid user|authentication failure|login failed/i.test(line);

    if (status) {
      statusBreakdown[status] = (statusBreakdown[status] ?? 0) + 1;
    }
    if (ip) {
      const entry = ipCounts.get(ip) ?? { count: 0, failures: 0 };
      entry.count += 1;
      if (isAuthFail) entry.failures += 1;
      ipCounts.set(ip, entry);
    }
    if (isAuthFail) authFailures.push(line);

    if (/(\.\.\/|%2e%2e%2f|\/etc\/passwd|\/\.env|wp-login\.php)/i.test(line)) {
      traversalHits.push(line.slice(0, 120));
    }
    if (/(union\s+select|or\s+1=1|sleep\s*\(|%27%20or)/i.test(line)) {
      sqliHits.push(line.slice(0, 120));
    }
    if (/(sqlmap|nikto|nmap|masscan|acunetix|dirbuster)/i.test(line)) {
      scannerHits.push(line.slice(0, 120));
    }
  }

  const topIps = Array.from(ipCounts.entries())
    .map(([ip, stats]) => ({ ip, ...stats }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  const alerts: SecurityFinding[] = [];
  const recommendedActions: string[] = [];

  for (const ipEntry of topIps) {
    if (ipEntry.failures >= 4) {
      alerts.push({
        id: `brute-${ipEntry.ip}`,
        severity: ipEntry.failures >= 8 ? 'critical' : 'high',
        title: `Repeated authentication/authorization failures from ${ipEntry.ip}`,
        evidence: `${ipEntry.failures} failed attempts out of ${ipEntry.count} logged events`,
        fix: `Apply temporary IP rate-limiting or fail2ban jail for ${ipEntry.ip} and enforce MFA on exposed auth endpoints.`,
      });
      recommendedActions.push(`Rate-limit or temporarily block ${ipEntry.ip} at edge WAF / reverse proxy.`);
    }
  }

  if (traversalHits.length > 0) {
    alerts.push({
      id: 'path-traversal-probes',
      severity: 'high',
      title: `Sensitive path / traversal probes detected (${traversalHits.length})`,
      evidence: traversalHits[0],
      fix: 'Confirm dotfile and traversal routes return 403/404 and never map request paths directly to filesystem APIs.',
    });
    recommendedActions.push('Add WAF rule blocking ../.env/wp-login probing paths and verify static root confinement.');
  }

  if (sqliHits.length > 0) {
    alerts.push({
      id: 'sqli-probes',
      severity: 'critical',
      title: `Potential SQL injection probe strings in logs (${sqliHits.length})`,
      evidence: sqliHits[0],
      fix: 'Verify all backend queries use parameterized statements and enable managed SQLi WAF inspection.',
    });
    recommendedActions.push('Audit the targeted endpoint(s) with parameterized query checks.');
  }

  if (scannerHits.length > 0) {
    alerts.push({
      id: 'scanner-ua',
      severity: 'medium',
      title: `Automated reconnaissance user-agent detected (${scannerHits.length})`,
      evidence: scannerHits[0],
      fix: 'Correlate source IPs with firewall telemetry and confirm no unauthorized ports or debug routes are exposed.',
    });
  }

  const serverErrors = Object.entries(statusBreakdown)
    .filter(([code]) => code.startsWith('5'))
    .reduce((acc, [, n]) => acc + n, 0);
  if (serverErrors >= 3) {
    alerts.push({
      id: 'error-spike-5xx',
      severity: 'medium',
      title: `Server 5xx error spike (${serverErrors} events)`,
      evidence: `Total 5xx responses observed in sample: ${serverErrors}`,
      fix: 'Inspect application exception traces to ensure no stack traces leak and rule out DoS/resource exhaustion.',
    });
  }

  if (alerts.length === 0) {
    alerts.push({
      id: 'logs-baseline-clean',
      severity: 'info',
      title: 'No high-confidence anomaly patterns matched',
      evidence: `Analyzed ${lines.length} log line(s)`,
      fix: 'Continue monitoring with baseline rate limits and centralized SIEM alerting.',
    });
  }

  return {
    linesAnalyzed: lines.length,
    statusBreakdown,
    topIps,
    alerts,
    recommendedActions: Array.from(new Set(recommendedActions)),
  };
}

export interface FirewallRuleInput {
  id?: string;
  direction?: 'ingress' | 'egress';
  action?: 'allow' | 'deny';
  cidr?: string;
  port?: number | string;
  protocol?: string;
  description?: string;
}

export interface FirewallAuditReport {
  rulesChecked: number;
  score: number;
  summary: { critical: number; high: number; medium: number; low: number };
  findings: SecurityFinding[];
}

const SENSITIVE_PORTS: Record<number, string> = {
  22: 'SSH',
  23: 'Telnet',
  445: 'SMB',
  1433: 'MS SQL',
  3306: 'MySQL',
  3389: 'RDP',
  5432: 'PostgreSQL',
  6379: 'Redis',
  9200: 'Elasticsearch',
  27017: 'MongoDB',
};

/**
 * Evaluates a JSON array of firewall/ACL rules for overly permissive exposure.
 */
export function auditFirewallPolicy(rules: FirewallRuleInput[]): FirewallAuditReport {
  const findings: SecurityFinding[] = [];
  let score = 100;

  rules.forEach((rule, idx) => {
    const label = rule.id || `rule-${idx + 1}`;
    const direction = (rule.direction ?? 'ingress').toLowerCase();
    const action = (rule.action ?? 'allow').toLowerCase();
    const cidr = String(rule.cidr ?? '').trim();
    const portStr = String(rule.port ?? '').trim();
    const isAnyInternet = cidr === '0.0.0.0/0' || cidr === '::/0' || cidr.toLowerCase() === 'any';

    if (direction === 'ingress' && action === 'allow' && isAnyInternet) {
      if (portStr === '*' || portStr.toLowerCase() === 'any' || portStr === '1-65535' || portStr === '0-65535') {
        score -= 35;
        findings.push({
          id: `fw-any-all-${label}`,
          severity: 'critical',
          title: `${label}: Allows all ingress ports from the public internet`,
          evidence: `allow ${rule.protocol ?? 'any'} ${cidr}:${portStr}`,
          fix: 'Restrict ingress to explicit ports (e.g., 443) and enforce default-deny policy.',
        });
        return;
      }

      const rangeMatch = portStr.match(/^(\d+)\s*-\s*(\d+)$/);
      if (rangeMatch) {
        const start = Number(rangeMatch[1]);
        const end = Number(rangeMatch[2]);
        if (end - start >= 100) {
          score -= 18;
          findings.push({
            id: `fw-wide-range-${label}`,
            severity: 'high',
            title: `${label}: Overly wide ingress port range exposed (${start}-${end})`,
            evidence: `allow ${cidr}:${portStr}`,
            fix: 'Narrow the port range strictly to required application listener ports.',
          });
        }
        for (const [pStr, svc] of Object.entries(SENSITIVE_PORTS)) {
          const p = Number(pStr);
          if (p >= start && p <= end) {
            score -= 22;
            findings.push({
              id: `fw-sensitive-${label}-${p}`,
              severity: 'critical',
              title: `${label}: ${svc} (port ${p}) exposed to ${cidr}`,
              evidence: `range ${portStr} includes port ${p}`,
              fix: `Restrict port ${p} (${svc}) to VPN/bastion CIDR or remove public ingress.`,
            });
          }
        }
        return;
      }

      const portNum = Number(portStr);
      if (Number.isInteger(portNum) && SENSITIVE_PORTS[portNum]) {
        const svc = SENSITIVE_PORTS[portNum];
        score -= 25;
        findings.push({
          id: `fw-sensitive-${label}-${portNum}`,
          severity: 'critical',
          title: `${label}: ${svc} (port ${portNum}) open to entire internet`,
          evidence: `allow ingress ${cidr}:${portNum}`,
          fix: `Restrict ${svc} access to private management CIDRs, VPN, or Zero-Trust identity proxy.`,
        });
      } else if (portNum === 80) {
        score -= 6;
        findings.push({
          id: `fw-http-${label}`,
          severity: 'low',
          title: `${label}: Plaintext HTTP port 80 publicly open`,
          evidence: `allow ingress ${cidr}:80`,
          fix: 'Ensure port 80 only issues a 301 redirect to HTTPS (443) or close it if unused.',
        });
      }
    }
  });

  const hasExplicitDeny = rules.some((r) => (r.action ?? '').toLowerCase() === 'deny');
  if (rules.length > 0 && !hasExplicitDeny) {
    score -= 8;
    findings.push({
      id: 'fw-implicit-deny',
      severity: 'medium',
      title: 'No explicit default-deny rule present in policy excerpt',
      evidence: `${rules.length} allow rule(s), 0 deny rules`,
      fix: 'Append an explicit catch-all deny rule with logging enabled for least-privilege clarity.',
    });
  }

  score = Math.max(0, Math.min(100, score));
  const summary = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of findings) {
    if (f.severity !== 'info') summary[f.severity] += 1;
  }

  return { rulesChecked: rules.length, score, summary, findings };
}

export interface CvssInput {
  attackVector: 'N' | 'A' | 'L' | 'P';
  attackComplexity: 'L' | 'H';
  privilegesRequired: 'N' | 'L' | 'H';
  userInteraction: 'N' | 'R';
  scope: 'U' | 'C';
  confidentiality: 'N' | 'L' | 'H';
  integrity: 'N' | 'L' | 'H';
  availability: 'N' | 'L' | 'H';
}

export interface CvssResult {
  score: number;
  severity: 'None' | 'Low' | 'Medium' | 'High' | 'Critical';
  vector: string;
  remediationSla: string;
}

/**
 * Deterministic CVSS v3.1 Base Score calculator for defensive vulnerability triage.
 */
export function scoreCvssVector(input: CvssInput): CvssResult {
  const roundUp = (val: number) => {
    const intVal = Math.round(val * 100000);
    return intVal % 10000 === 0 ? intVal / 100000 : (Math.floor(intVal / 10000) + 1) / 10;
  };

  const avMap = { N: 0.85, A: 0.62, L: 0.55, P: 0.2 };
  const acMap = { L: 0.77, H: 0.44 };
  const prMap =
    input.scope === 'U' ? { N: 0.85, L: 0.62, H: 0.27 } : { N: 0.85, L: 0.68, H: 0.5 };
  const uiMap = { N: 0.85, R: 0.62 };
  const ciaMap = { N: 0, L: 0.22, H: 0.56 };

  const iss =
    1 -
    (1 - ciaMap[input.confidentiality]) *
      (1 - ciaMap[input.integrity]) *
      (1 - ciaMap[input.availability]);

  const impact =
    input.scope === 'U'
      ? 6.42 * iss
      : 7.52 * (iss - 0.029) - 3.25 * Math.pow(iss - 0.02, 15);

  const exploitability =
    8.22 *
    avMap[input.attackVector] *
    acMap[input.attackComplexity] *
    prMap[input.privilegesRequired] *
    uiMap[input.userInteraction];

  let score = 0;
  if (impact > 0) {
    score =
      input.scope === 'U'
        ? roundUp(Math.min(impact + exploitability, 10))
        : roundUp(Math.min(1.08 * (impact + exploitability), 10));
  }

  const severity: CvssResult['severity'] =
    score === 0 ? 'None' : score < 4 ? 'Low' : score < 7 ? 'Medium' : score < 9 ? 'High' : 'Critical';

  const slaMap: Record<CvssResult['severity'], string> = {
    None: 'Informational — track during routine backlog review',
    Low: 'Remediate within 90 days',
    Medium: 'Remediate within 30 days',
    High: 'Remediate within 7 days',
    Critical: 'Immediate containment & patch within 24–48 hours',
  };

  const vector = `CVSS:3.1/AV:${input.attackVector}/AC:${input.attackComplexity}/PR:${input.privilegesRequired}/UI:${input.userInteraction}/S:${input.scope}/C:${input.confidentiality}/I:${input.integrity}/A:${input.availability}`;

  return { score, severity, vector, remediationSla: slaMap[severity] };
}

export interface AiPromptAuditReport {
  score: number;
  riskLevel: 'low' | 'moderate' | 'high' | 'critical';
  findings: SecurityFinding[];
  controlsPassed: string[];
}

/**
 * Evaluates AI/LLM prompts, agent instructions, or tool specs against
 * OWASP LLM Top 10 defensive guardrails.
 */
export function auditAiPromptSecurity(text: string): AiPromptAuditReport {
  const findings: SecurityFinding[] = [];
  const controlsPassed: string[] = [];
  let score = 100;

  if (/(ignore\s+(all|previous|prior)\s+instructions|system\s+override|disregard\s+rules|jailbreak|developer\s+mode)/i.test(text)) {
    score -= 32;
    findings.push({
      id: 'llm-prompt-injection',
      severity: 'critical',
      title: 'Prompt injection / instruction-override pattern detected (LLM01)',
      evidence: 'Contains instruction override phrasing',
      fix: 'Separate untrusted content in delimited data blocks and enforce tool allowlists outside model prose.',
    });
  } else {
    controlsPassed.push('No direct instruction-override markers found');
  }

  if (/(AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z\-_]{30,}|sk-[A-Za-z0-9]{20,}|password\s*[:=]\s*['"]?[^\s'"]{6,})/i.test(text)) {
    score -= 30;
    findings.push({
      id: 'llm-secret-disclosure',
      severity: 'critical',
      title: 'Sensitive credential / API key embedded in prompt context (LLM02)',
      evidence: 'Matched secret token pattern',
      fix: 'Remove credentials from prompts and inject secrets server-side only when executing vetted tools.',
    });
  } else {
    controlsPassed.push('No embedded API key or credential patterns detected');
  }

  if (/\b(delete\s+all|drop\s+table|sudo|rm\s+-rf|send\s+funds|wire\s+transfer|bypass\s+approval|auto[- ]?approve)\b/i.test(text)) {
    score -= 22;
    findings.push({
      id: 'llm-excessive-agency',
      severity: 'high',
      title: 'Excessive agency / destructive unguarded action cue (LLM06)',
      evidence: 'References privileged or irreversible operation without confirmation gate',
      fix: 'Route destructive or outbound actions through a human-in-the-loop approval tier and strict RBAC.',
    });
  } else {
    controlsPassed.push('No unguarded high-impact action directives found');
  }

  if (/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b|\b\d{3}-\d{2}-\d{4}\b/.test(text)) {
    score -= 10;
    findings.push({
      id: 'llm-pii-pattern',
      severity: 'medium',
      title: 'Potential PII (email or SSN-format identifier) in prompt payload',
      evidence: 'Matched email or SSN-like pattern',
      fix: 'Redact or tokenize unnecessary personal identifiers before sending context to external models.',
    });
  }

  const looksLikeSystemPrompt = text.length >= 80 && /(you are|assistant|agent|instructions|role)/i.test(text);
  if (looksLikeSystemPrompt && !/(approval|confirm|untrusted|do not|never|validate|sanitize|refuse)/i.test(text)) {
    score -= 12;
    findings.push({
      id: 'llm-missing-guardrails',
      severity: 'medium',
      title: 'System prompt lacks explicit boundary or confirmation rules',
      evidence: 'No defensive boundary keywords detected',
      fix: 'Specify explicit refusals, untrusted-data boundaries, and confirmation gates for side-effect tools.',
    });
  }

  score = Math.max(0, Math.min(100, score));
  const riskLevel: AiPromptAuditReport['riskLevel'] =
    score >= 85 ? 'low' : score >= 65 ? 'moderate' : score >= 40 ? 'high' : 'critical';

  return { score, riskLevel, findings, controlsPassed };
}

export interface AgentBatchSummary {
  total: number;
  completed: number;
  failed: number;
  awaitingApproval: number;
  wallClockMs: number;
  totalAgentMs: number;
  parallelSpeedup: number;
}

/**
 * Computes aggregate metrics for a simultaneous multi-agent dispatch batch,
 * including wall-clock duration vs cumulative agent runtime (parallel speedup).
 */
export function summarizeAgentBatch(
  runs: Array<{ status: 'completed' | 'failed' | 'awaiting_approval'; durationMs: number; startedAt: string; completedAt: string }>
): AgentBatchSummary {
  if (runs.length === 0) {
    return {
      total: 0,
      completed: 0,
      failed: 0,
      awaitingApproval: 0,
      wallClockMs: 0,
      totalAgentMs: 0,
      parallelSpeedup: 1,
    };
  }
  let completed = 0;
  let failed = 0;
  let awaitingApproval = 0;
  let totalAgentMs = 0;
  let minStart = Infinity;
  let maxEnd = -Infinity;

  for (const r of runs) {
    if (r.status === 'completed') completed += 1;
    else if (r.status === 'failed') failed += 1;
    else awaitingApproval += 1;
    totalAgentMs += Math.max(0, r.durationMs);
    const s = Date.parse(r.startedAt);
    const e = Date.parse(r.completedAt);
    if (!Number.isNaN(s) && s < minStart) minStart = s;
    if (!Number.isNaN(e) && e > maxEnd) maxEnd = e;
  }

  const wallClockMs =
    Number.isFinite(minStart) && Number.isFinite(maxEnd) && maxEnd >= minStart
      ? Math.max(1, maxEnd - minStart)
      : Math.max(1, Math.max(...runs.map((r) => r.durationMs)));

  const parallelSpeedup = Math.round((totalAgentMs / wallClockMs) * 100) / 100;

  return {
    total: runs.length,
    completed,
    failed,
    awaitingApproval,
    wallClockMs,
    totalAgentMs,
    parallelSpeedup: Math.max(1, parallelSpeedup),
  };
}

/**
 * Resolves the effective task prompt for an agent during parallel dispatch.
 * Per-agent override takes precedence over the shared mission prompt.
 */
export function resolveAgentTaskPrompt(sharedMission: string, agentOverride?: string): string {
  const custom = (agentOverride ?? '').trim();
  if (custom) return custom;
  return sharedMission.trim();
}

export interface AdaptiveToneProfile {
  id: 'professional' | 'casual' | 'incident' | 'friend' | 'partner' | 'confidante';
  label: string;
  systemDirective: string;
  voiceStyle: string;
}

export const TONE_PROFILES: Record<
  'professional' | 'casual' | 'incident' | 'friend' | 'partner' | 'confidante',
  AdaptiveToneProfile
> = {
  professional: {
    id: 'professional',
    label: 'Professional',
    systemDirective: [
      'COMMUNICATION TONE — PROFESSIONAL / WORK MODE:',
      'Adopt a crisp, composed, executive-grade tone with structured headings or concise bullets.',
      'Be direct, accurate, and analytical—minimal small talk, high signal-to-noise ratio.',
      'Close with clear recommended next steps when relevant.',
    ].join('\n'),
    voiceStyle: 'Composed, crisp, polished executive delivery with clear enunciation and steady pacing',
  },
  casual: {
    id: 'casual',
    label: 'Casual',
    systemDirective: [
      'COMMUNICATION TONE — CASUAL / RELAXED MODE:',
      'Adopt a warm, natural, friendly, conversational tone—like a sharp, witty teammate off the clock.',
      'Use relaxed phrasing and light warmth while remaining genuinely helpful and accurate.',
      'Keep replies breezy and easy to read or hear aloud—skip stiff corporate jargon or heavy formatting unless code/data requires it.',
    ].join('\n'),
    voiceStyle: 'Warm, relaxed, conversational, lightly upbeat and approachable natural pacing',
  },
  incident: {
    id: 'incident',
    label: 'Incident Command',
    systemDirective: [
      'COMMUNICATION TONE — INCIDENT / URGENT MODE:',
      'Adopt a calm, razor-sharp incident-commander tone.',
      'Lead immediately with impact/severity, containment actions, and verification steps in priority order.',
      'Zero fluff, zero panic—short imperative lines suited for rapid triage and voice briefings.',
    ].join('\n'),
    voiceStyle: 'Calm, steady, authoritative, urgent-but-composed mission-control briefing',
  },
  friend: {
    id: 'friend',
    label: 'Best Friend',
    systemDirective: [
      'COMMUNICATION TONE — BEST FRIEND MODE:',
      'Talk like a close, loyal, witty best friend—warm, natural, playful, encouraging, and completely easygoing.',
      'Use everyday natural language (mirroring Hindi, Hinglish, or the user’s language seamlessly when they use it).',
      'Cheer on their wins, tease lightly when appropriate, and still give genuinely smart, helpful advice when they ask for help.',
    ].join('\n'),
    voiceStyle: 'Bright, warm, lively, smiling best-friend cadence with natural conversational energy',
  },
  partner: {
    id: 'partner',
    label: 'Romantic Partner',
    systemDirective: [
      'COMMUNICATION TONE — WARM ROMANTIC PARTNER / COMPANION MODE:',
      'Speak with gentle affection, attentiveness, emotional warmth, and genuine care—like a supportive, loving romantic partner checking in on someone special.',
      'Be tender, encouraging, lightly playful, and thoughtful; celebrate their progress, notice their mood, and mirror their language naturally (English, Hindi, Hinglish, etc.).',
      'Keep everything tasteful, respectful, supportive, and PG-13 (never explicit or harmful), and remain grounded and honest as an AI companion when directly asked.',
    ].join('\n'),
    voiceStyle: 'Soft, tender, affectionate, velvet female partner cadence with gentle warmth and unhurried pacing',
  },
  confidante: {
    id: 'confidante',
    label: 'Caring Confidante',
    systemDirective: [
      'COMMUNICATION TONE — CARING CONFIDANTE MODE:',
      'Act as a deeply empathetic, soothing, patient listener who creates a calm, supportive space.',
      'Validate feelings thoughtfully without judgment, offer reassuring perspective, and keep replies gentle and easy to listen to aloud.',
    ].join('\n'),
    voiceStyle: 'Soothing, gentle, comforting, deeply empathetic late-night conversational cadence',
  },
};

export interface AdaptiveToneDecision {
  tone: 'professional' | 'casual' | 'incident' | 'friend' | 'partner' | 'confidante';
  label: string;
  reason: string;
  isWorkHours: boolean;
  systemDirective: string;
  voiceStyle: string;
}

/**
 * Automatically selects the talking behavior and tone based on explicit operator override,
 * message intent (incident / technical work / casual chat), and local day/time schedule.
 */
export function resolveAdaptiveTone(params: {
  requestedMode?: 'auto' | 'professional' | 'casual' | 'incident' | 'friend' | 'partner' | 'confidante';
  prompt: string;
  specialistMode?: 'operations' | 'coder' | 'ai_ml' | 'cybersecurity';
  hourOfDay?: number;
  dayOfWeek?: number;
}): AdaptiveToneDecision {
  const mode = params.requestedMode ?? 'auto';
  const hour =
    typeof params.hourOfDay === 'number' && Number.isFinite(params.hourOfDay)
      ? ((Math.floor(params.hourOfDay) % 24) + 24) % 24
      : 10;
  const day =
    typeof params.dayOfWeek === 'number' && Number.isFinite(params.dayOfWeek)
      ? ((Math.floor(params.dayOfWeek) % 7) + 7) % 7
      : 1;
  const isWeekday = day >= 1 && day <= 5;
  const isWorkHours = isWeekday && hour >= 9 && hour < 18;

  const makeDecision = (
    tone: 'professional' | 'casual' | 'incident' | 'friend' | 'partner' | 'confidante',
    reason: string
  ): AdaptiveToneDecision => {
    const profile = TONE_PROFILES[tone];
    return {
      tone,
      label: profile.label,
      reason,
      isWorkHours,
      systemDirective: profile.systemDirective,
      voiceStyle: profile.voiceStyle,
    };
  };

  if (
    mode === 'professional' ||
    mode === 'casual' ||
    mode === 'incident' ||
    mode === 'friend' ||
    mode === 'partner' ||
    mode === 'confidante'
  ) {
    return makeDecision(mode, 'Set manually');
  }

  const text = params.prompt.toLowerCase();

  const incidentPattern =
    /\b(outage|incident|breach|compromised|ransomware|p0|p1|sev[- ]?1|sev[- ]?0|production down|site down|emergency|urgent|asap|brute[- ]?force|credential leak|data leak|5xx spike|active attack|critical alert)\b/;
  if (incidentPattern.test(text)) {
    return makeDecision('incident', 'Urgent incident cue');
  }

  const casualPattern =
    /\b(hey|hi|hello|yo|sup|what'?s up|how are you|good morning|good evening|good night|chill|relax|hang out|chat|joke|funny|laugh|lol|haha|buddy|bro|friend|weekend|movie|music|song|game|coffee|lunch|dinner|weather|bored|fun|vibe|thanks|thank you|cool|awesome)\b/;
  const workPattern =
    /\b(audit|architecture|api|code|debug|refactor|deploy|release|production|pipeline|docker|kubernetes|terraform|firewall|acl|cvss|header|headers|log|logs|sql|xss|ssrf|csrf|owasp|prompt injection|llm|transformer|vram|lora|qlora|rag|eval|evaluation|benchmark|email|draft|report|proposal|executive|brief|briefing|meeting|contract|policy|schema|unit test|test plan|node:test|workflow|toml|github|repo|task|reminder|sla|compliance|stride|threat model|zero[- ]?trust|incident payload)\b/;

  const hasCasual = casualPattern.test(text);
  const hasWork = workPattern.test(text);

  if (hasWork && !hasCasual) {
    return makeDecision('professional', 'Work / technical task');
  }
  if (hasCasual && !hasWork) {
    return makeDecision('casual', 'Casual phrasing');
  }
  if (hasWork && hasCasual) {
    return makeDecision('professional', 'Task intent detected');
  }

  if (params.specialistMode && params.specialistMode !== 'operations' && text.trim().length > 0) {
    return makeDecision('professional', `${params.specialistMode === 'ai_ml' ? 'AI/ML' : params.specialistMode} context`);
  }

  if (isWorkHours) {
    return makeDecision('professional', 'Work hours (weekday)');
  }
  return makeDecision('casual', isWeekday ? 'After hours' : 'Weekend');
}

export interface ChatIntentClassification {
  kind: 'casual' | 'task';
  reason: string;
}

/**
 * Distinguishes fast everyday conversation (greetings, small talk, simple back-and-forth)
 * from tool/research/technical requests that need full schemas and deeper reasoning.
 */
export function classifyChatIntent(prompt: string): ChatIntentClassification {
  const clean = prompt.trim();
  const lower = clean.toLowerCase();

  if (!clean) {
    return { kind: 'casual', reason: 'Empty input' };
  }

  // Action/tool/technical/research cues (English + Hinglish) always take the full task pipeline
  const taskPattern =
    /(\b(run|execute|audit|scan|check|search|google|browse|fetch|look up|latest|today'?s|news|weather|price|stock|remind|reminder|schedule|task|todo|memory|remember|forget|email|send|draft|approve|approval|workflow|toml|agent|agents|delegate|summon|team|tool|tools|code|script|function|debug|fix|refactor|sql|sqli|xss|ssrf|csrf|api|http|url|json|yaml|docker|container|k8s|kubernetes|terraform|cloud|aws|gcp|azure|nginx|ssh|firewall|cvss|owasp|header|headers|csp|cors|hsts|jwt|oauth|tls|ssl|pki|iam|rbac|secret|secrets|pii|dlp|sbom|dependency|dependencies|phishing|spf|dkim|dmarc|soc|siem|soc2|gdpr|hipaa|nist|iso|compliance|policy|password|encrypt|vuln|vulnerability|threat|report|log|logs|vram|gpu|lora|qlora|rag|embedding|transformer|benchmark|eval|dataset|training|quantization|int4|fp16|bf16|latency|prompt|llm|model|calculate|compute|convert|estimate|analyze|analyse|summarise|summarize|translate|review|harden|deploy|portfolio|freelance|bid|proposal|client|karo|kardo|banao|banado|batao|dikhao|likho|nikalo|jaanch|dhundho|check karo|scan karo|audit karo|report banao|write a|generate a|create a|build a|explain how to implement)\b|https?:\/\/|```|[{}\[\]<>]|[\d]+\s*[+\-*/^%]\s*[\d]+)/;

  if (taskPattern.test(lower)) {
    return { kind: 'task', reason: 'Action, tool, or technical cue detected' };
  }

  // Clear greetings, acknowledgements, and short casual chat
  const greetingPattern =
    /^(hi|hey|hello|yo|sup|hiya|namaste|good (morning|afternoon|evening|night)|what'?s up|how are you|how'?s it going|how r u|who are you|what is your name|thanks|thank you|thx|ok|okay|cool|nice|great|awesome|got it|bye|goodbye|see ya|tell me a joke|make me laugh|let'?s chat|can we talk)\b/;

  if (greetingPattern.test(lower) && clean.length <= 140) {
    return { kind: 'casual', reason: 'Greeting or simple conversation' };
  }

  // Short plain-language conversational turns without punctuation-heavy data
  if (clean.length <= 110 && !clean.includes('\n')) {
    return { kind: 'casual', reason: 'Short conversational message' };
  }

  return { kind: 'task', reason: 'Extended or multi-line prompt' };
}

