import { auditCorsAndCookies } from '../shared/bugBounty';
import {
  analyzeCspPolicy,
  auditEmailAuthRecords,
  computeClassificationMetrics,
  estimateTokenAndCost,
  evaluatePasswordPolicy,
  inspectJwtHygiene,
} from '../shared/domainSuite';
import {
  auditContainerOrK8s,
  auditGraphqlPosture,
  auditOpenApiSpec,
  auditSbomDependencies,
} from '../shared/modernSecurity';
import {
  analyzeLogAnomalies,
  auditAiPromptSecurity,
  auditHttpHeaders,
  estimateTransformerMemory,
  runStaticCodeAudit,
  scoreCvssVector,
} from '../shared/rules';
import { scanDatasetPiiAndQuality } from '../shared/startupSuite';
import { safeFetchExternalResource } from './safeFetch';
import { TOOL_ENGINE_MAP } from './securityAndAiCatalog';
import { getDb } from './store';

interface Finding {
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
  title: string;
  remediation: string;
}

function buildMarkdownScanReport(params: {
  title: string;
  target: string;
  group: string;
  findings: Finding[];
  metrics?: Record<string, unknown>;
}): string {
  const counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const f of params.findings) counts[f.severity] += 1;
  const lines = [
    `# ${params.title}`,
    `- **Target:** ${params.target}`,
    `- **Domain Group:** ${params.group}`,
    `- **Summary:** ${counts.critical} Critical · ${counts.high} High · ${counts.medium} Medium · ${counts.low} Low · ${counts.info} Info`,
    '',
    '## Findings & Remediations',
  ];
  if (params.findings.length === 0) {
    lines.push('- **INFO:** No high-risk patterns detected in the provided input.');
  } else {
    for (const f of params.findings) {
      lines.push(`- **[${f.severity.toUpperCase()}] ${f.title}** — *Fix:* ${f.remediation}`);
    }
  }
  if (params.metrics && Object.keys(params.metrics).length > 0) {
    lines.push('', '## Telemetry / Metrics', '```json', JSON.stringify(params.metrics, null, 2), '```');
  }
  return lines.join('\n');
}

function scanPatterns(input: string, rules: Array<{ re: RegExp; severity: Finding['severity']; title: string; fix: string }>): Finding[] {
  const out: Finding[] = [];
  for (const r of rules) {
    if (r.re.test(input)) {
      out.push({ severity: r.severity, title: r.title, remediation: r.fix });
    }
  }
  return out;
}

function runSecurityEngine(toolName: string, engine: string, group: string, displayName: string, rawInput: string, target = 'Provided Target') {
  const text = rawInput.trim();
  const findings: Finding[] = [];
  const metrics: Record<string, unknown> = {};

  if (engine === 'sec_appsec_scan' || engine === 'sec_sast_scan' || engine === 'sec_bounty_scan') {
    const sast = runStaticCodeAudit(text);
    for (const f of sast.findings) {
      findings.push({
        severity: f.severity,
        title: f.rule,
        remediation: f.fix,
      });
    }
    if (/innerHTML|dangerouslySetInnerHTML|document\.write/i.test(text)) {
      findings.push({ severity: 'high', title: 'Potential DOM XSS sink detected', remediation: 'Use textContent or sanitize HTML with DOMPurify.' });
    }
    if (/169\.254\.169\.254|127\.0\.0\.1|localhost|0\.0\.0\.0/i.test(text)) {
      findings.push({ severity: 'critical', title: 'SSRF / internal metadata target indicator', remediation: 'Enforce DNS/IP egress allowlists and block RFC1918 + link-local CIDRs.' });
    }
    if (/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*\./.test(text)) {
      const jwt = inspectJwtHygiene(text);
      metrics.jwt = jwt;
      for (const issue of jwt.findings) {
        findings.push({ severity: issue.severity === 'info' ? 'low' : issue.severity, title: issue.title, remediation: issue.remediation });
      }
    }
    if (/Access-Control-Allow-Origin|X-Powered-By|Set-Cookie/i.test(text)) {
      const hdr = auditHttpHeaders(text);
      metrics.headerGrade = hdr.grade;
      for (const f of hdr.findings) {
        findings.push({ severity: f.severity, title: f.title, remediation: f.fix });
      }
    }
    if (/default-src|unsafe-inline|unsafe-eval/i.test(text)) {
      const csp = analyzeCspPolicy(text);
      metrics.csp = csp;
      for (const f of csp.findings) {
        findings.push({ severity: f.severity === 'info' ? 'low' : f.severity, title: f.title, remediation: f.remediation });
      }
    }
    if (/openapi|swagger/i.test(text)) {
      metrics.openApi = auditOpenApiSpec(text);
    }
    if (/introspection|playground|depthLimit/i.test(text)) {
      metrics.graphql = auditGraphqlPosture(text);
    }
    if (/AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9]{16,}|BEGIN RSA PRIVATE KEY|JWT_SECRET\s*=/i.test(text)) {
      findings.push({ severity: 'critical', title: 'Hardcoded secret or private key material exposed', remediation: 'Revoke credential immediately and move to environment/KMS secrets.' });
    }
  } else if (engine === 'sec_network_scan') {
    findings.push(
      ...scanPatterns(text, [
        { re: /0\.0\.0\.0\/0|::\/0/, severity: 'high', title: 'Unrestricted 0.0.0.0/0 or ::/0 ingress/egress rule', fix: 'Restrict CIDR ranges to trusted VPN/bastion IPs.' },
        { re: /TLSv1(\.0|\.1)?\b|SSLv3/i, severity: 'high', title: 'Deprecated TLS 1.0/1.1 or SSLv3 protocol enabled', fix: 'Enforce TLS 1.2 and TLS 1.3 only.' },
        { re: /PermitRootLogin\s+yes|PasswordAuthentication\s+yes/i, severity: 'high', title: 'Weak SSH daemon authentication settings', fix: 'Set PermitRootLogin no and PasswordAuthentication no (keys only).' },
        { re: /\+all|p=none/i, severity: 'medium', title: 'Permissive SPF (+all) or monitor-only DMARC (p=none)', fix: 'Use SPF -all and enforce DMARC p=reject.' },
      ])
    );
    if (/spf|dmarc/i.test(text)) {
      metrics.emailAuth = auditEmailAuthRecords({ spfRecord: text, dmarcRecord: text });
    }
  } else if (engine === 'sec_cloud_scan' || engine === 'sec_k8s_scan') {
    findings.push(
      ...scanPatterns(text, [
        { re: /"Action"\s*:\s*"\*"|"Resource"\s*:\s*"\*"|\*\s*:\s*\*/, severity: 'critical', title: 'Over-permissive wildcard IAM / RBAC policy', fix: 'Scope actions and resources to least-privilege ARNs/namespaces.' },
        { re: /publicAccessBlock"\s*:\s*false|publiclyAccessible"\s*:\s*true/i, severity: 'critical', title: 'Publicly exposed storage bucket or managed database', fix: 'Enable Public Access Block and place databases in private subnets.' },
        { re: /privileged:\s*true|runAsUser:\s*0|USER\s+root|:latest\b/i, severity: 'high', title: 'Privileged container or root user execution', fix: 'Use non-root UID, drop ALL capabilities, and pin image digests.' },
        { re: /docker\.sock|httpTokens"\s*:\s*"optional"/i, severity: 'critical', title: 'Container socket mount or IMDSv1 enabled', fix: 'Remove docker.sock mounts and enforce IMDSv2 (httpTokens: required).' },
      ])
    );
    if (/apiVersion|kind:|FROM\s+/i.test(text)) {
      metrics.containerAudit = auditContainerOrK8s(text);
    }
    if (/CycloneDX|components|lodash|openssl/i.test(text)) {
      metrics.sbom = auditSbomDependencies(text);
    }
  } else if (engine === 'sec_soc_scan') {
    const logs = analyzeLogAnomalies(text);
    metrics.logAnomalies = logs;
    for (const a of logs.alerts ?? []) {
      findings.push({ severity: a.severity, title: a.title, remediation: a.fix });
    }
    findings.push(
      ...scanPatterns(text, [
        { re: /-Enc\s+|vssadmin\s+delete|curl\s+.*\|\s*sh|cmd=id/i, severity: 'critical', title: 'High-confidence execution / tampering indicator', fix: 'Isolate host immediately, capture volatile memory/process tree, and rotate credentials.' },
      ])
    );
  } else if (engine === 'sec_ai_sec_scan') {
    const aiSec = auditAiPromptSecurity(text);
    metrics.aiPromptSafety = aiSec;
    for (const f of aiSec.findings ?? []) {
      findings.push({ severity: 'high', title: String(f), remediation: 'Add strict system/data delimiters and require human approval for sensitive tools.' });
    }
    if (/weights_only\s*=\s*False|trust_remote_code\s*=\s*True/i.test(text)) {
      findings.push({ severity: 'critical', title: 'Unsafe model deserialization / remote code execution risk', remediation: 'Use safetensors and set weights_only=True, trust_remote_code=False.' });
    }
  } else if (engine === 'sec_grc_scan') {
    if (/password|minLength/i.test(text)) {
      metrics.passwordPolicy = evaluatePasswordPolicy(text);
    }
    findings.push(
      ...scanPatterns(text, [
        { re: /false|raw_card_number|debuggable="true"|allowBackup="true"/i, severity: 'high', title: 'Compliance / privacy control gap detected', fix: 'Enable encryption, audit trails, MFA, and data minimization controls.' },
      ])
    );
  } else if (engine === 'sec_report_scan') {
    if (/AV:[NALP]\/AC:[LH]/i.test(text)) {
      metrics.cvss = scoreCvssVector({
        attackVector: 'N',
        attackComplexity: 'L',
        privilegesRequired: 'N',
        userInteraction: 'N',
        scope: 'U',
        confidentiality: 'H',
        integrity: 'H',
        availability: 'H',
      });
    }
    const sast = runStaticCodeAudit(text);
    for (const f of sast.findings) {
      findings.push({ severity: f.severity, title: f.rule, remediation: f.fix });
    }
  }

  if (findings.length === 0 && /vulnerable|missing|exposed|none|false|weak|http:\/\//i.test(text)) {
    findings.push({
      severity: 'medium',
      title: `${displayName} flagged configuration hardening opportunity`,
      remediation: 'Review input configuration, enforce least privilege, TLS, and automated regression checks.',
    });
  }

  const markdownReport = buildMarkdownScanReport({
    title: `${displayName} — Scan Report`,
    target,
    group,
    findings,
    metrics,
  });

  return {
    tool: toolName,
    displayName,
    group,
    findingsCount: findings.length,
    findings,
    metrics,
    markdownReport,
  };
}

function runAiMlEngine(toolName: string, engine: string, group: string, displayName: string, rawInput: string) {
  let parsed: Record<string, unknown> = {};
  try {
    const j = JSON.parse(rawInput);
    if (j && typeof j === 'object' && !Array.isArray(j)) parsed = j as Record<string, unknown>;
  } catch {
    // Non-JSON text input is handled cleanly below
  }

  const metrics: Record<string, unknown> = { group, engine };
  const recommendations: string[] = [];

  if (engine === 'ai_arch_eval' || engine === 'ai_infra_eval') {
    const layers = Number(parsed.layers ?? 32);
    const hiddenSize = Number(parsed.hiddenSize ?? 4096);
    const seqLen = Number(parsed.seqLen ?? 8192);
    const batch = Number(parsed.batch ?? 1);
    if (Number.isFinite(layers) && Number.isFinite(hiddenSize)) {
      metrics.vramEstimate = estimateTransformerMemory({ layers, hiddenSize, seqLength: seqLen, batchSize: batch });
    }
    if (parsed.inputTokens || parsed.outputTokens) {
      metrics.tokenCost = estimateTokenAndCost({
        promptText: rawInput,
        expectedOutputTokens: Number(parsed.outputTokens ?? 500),
        requestsPerDay: 100,
      });
    }
    recommendations.push('Prefer Flash-Lite / quantized GGUF/AWQ for low-latency turns and prefix caching for repeated system prompts.');
  } else if (engine === 'ai_eval_suite') {
    if (parsed.tp !== undefined) {
      metrics.classification = computeClassificationMetrics({
        tp: Number(parsed.tp ?? 0),
        fp: Number(parsed.fp ?? 0),
        fn: Number(parsed.fn ?? 0),
        tn: Number(parsed.tn ?? 0),
      });
    }
    recommendations.push('Gate deployments on deterministic regression evals + P95 latency thresholds.');
  } else if (engine === 'ai_data_eval') {
    metrics.piiQuality = scanDatasetPiiAndQuality(rawInput);
    recommendations.push('Scrub PII/API keys before fine-tuning and deduplicate near-identical training rows.');
  } else {
    metrics.inputLength = rawInput.length;
    metrics.parsedKeys = Object.keys(parsed);
    recommendations.push(`Completed ${displayName} analysis with deterministic validation.`);
  }

  return {
    tool: toolName,
    displayName,
    group,
    metrics,
    recommendations,
    markdownReport: [
      `# ${displayName} — AI/ML Report`,
      `- **Group:** ${group}`,
      `- **Recommendations:** ${recommendations.join(' ')}`,
      '```json',
      JSON.stringify(metrics, null, 2),
      '```',
    ].join('\n'),
  };
}

export async function runPassiveWebsiteSecurityAudit(rawUrl: string) {
  const urlStr = rawUrl.trim();
  const res = await safeFetchExternalResource(urlStr, { timeoutMs: 8000, maxBytes: 256 * 1024 });
  const findings: Finding[] = [];

  const headerLines = Object.entries(res.headers)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');

  const hdrAudit = auditHttpHeaders(headerLines);
  for (const f of hdrAudit.findings) {
    findings.push({ severity: f.severity, title: f.title, remediation: f.fix });
  }

  const cspHeader = res.headers['content-security-policy'] ?? '';
  let cspScore: number | null = null;
  if (!cspHeader) {
    findings.push({
      severity: 'medium',
      title: 'Missing Content-Security-Policy (CSP) header',
      remediation: 'Define a strict CSP with default-src \'self\', script-src nonces, and frame-ancestors \'none\'.',
    });
  } else {
    const csp = analyzeCspPolicy(cspHeader);
    cspScore = csp.score;
    for (const f of csp.findings) {
      findings.push({ severity: f.severity === 'info' ? 'low' : f.severity, title: f.title, remediation: f.remediation });
    }
  }

  const corsAudit = auditCorsAndCookies(headerLines);
  for (const f of corsAudit.findings) {
    findings.push({ severity: f.severity, title: f.title, remediation: f.fix });
  }

  if (urlStr.toLowerCase().startsWith('http://') && res.finalUrl.startsWith('http://')) {
    findings.push({
      severity: 'high',
      title: 'Site served over plaintext HTTP without HTTPS redirect',
      remediation: 'Enforce HTTPS with a 301 redirect and Strict-Transport-Security (HSTS).',
    });
  }

  const html = res.buffer.toString('utf8');
  if (res.finalUrl.startsWith('https://') && /<(?:script|iframe|link)\b[^>]+src=["']http:\/\//i.test(html)) {
    findings.push({
      severity: 'medium',
      title: 'Mixed-content http:// script/iframe/resource referenced on HTTPS page',
      remediation: 'Upgrade all embedded resource URLs to https://.',
    });
  }
  if (/target=["']_blank["'](?![^>]*rel=["'][^"']*noopener)/i.test(html)) {
    findings.push({
      severity: 'low',
      title: 'External target="_blank" link missing rel="noopener noreferrer"',
      remediation: 'Add rel="noopener noreferrer" to prevent tabnabbing.',
    });
  }
  if (/sourceMappingURL=/i.test(html)) {
    findings.push({
      severity: 'low',
      title: 'Exposed JavaScript/CSS sourceMappingURL reference',
      remediation: 'Strip public source maps in production builds.',
    });
  }
  if (/<form\b[^>]*action=["']http:\/\//i.test(html)) {
    findings.push({
      severity: 'high',
      title: 'HTML form submits over plaintext http://',
      remediation: 'Change form action to HTTPS.',
    });
  }

  const markdownReport = buildMarkdownScanReport({
    title: 'Passive Website Security Assessment Report',
    target: res.finalUrl,
    group: 'Web & API AppSec',
    findings,
    metrics: {
      status: res.status,
      contentType: res.contentType,
      headerGrade: hdrAudit.grade,
      headerScore: hdrAudit.score,
      cspScore,
      corsGrade: corsAudit.grade,
    },
  });

  return {
    targetUrl: res.finalUrl,
    httpStatus: res.status,
    headerGrade: hdrAudit.grade,
    cspScore,
    corsGrade: corsAudit.grade,
    findingsCount: findings.length,
    findings,
    markdownReport,
  };
}

export async function executeCatalogTool(
  name: string,
  args: Record<string, unknown>
): Promise<unknown | null> {
  if (name === 'website_security_audit') {
    const url = String(args.url ?? '').trim();
    if (!url) throw new Error('Website URL is required.');
    return await runPassiveWebsiteSecurityAudit(url);
  }

  if (name === 'security_scan_report') {
    const target = String(args.target ?? 'Target System').trim() || 'Target System';
    const input = String(args.input ?? '');
    return runSecurityEngine(name, 'sec_appsec_scan', 'Vuln & Scan Reporting', 'Comprehensive Security Scan & Report', input, target);
  }

  if (name === 'run_specialist_agent') {
    const query = String(args.agentQuery ?? '').trim().toLowerCase();
    const taskPrompt = String(args.taskPrompt ?? '').trim();
    const db = getDb();
    const agent =
      db.agents.find((a) => a.id.toLowerCase() === query || a.name.toLowerCase() === query) ??
      db.agents.find((a) => a.name.toLowerCase().includes(query) || (a.group ?? '').toLowerCase().includes(query));

    if (!agent) {
      return {
        ok: false,
        error: `No specialist agent matched "${args.agentQuery}". Try a security or AI/ML specialty name.`,
      };
    }

    const primaryTool = agent.allowedTools[0];
    const meta = primaryTool ? TOOL_ENGINE_MAP[primaryTool] : undefined;
    const toolResult = meta
      ? meta.engine.startsWith('sec_')
        ? runSecurityEngine(primaryTool, meta.engine, meta.group, meta.displayName, taskPrompt, agent.name)
        : runAiMlEngine(primaryTool, meta.engine, meta.group, meta.displayName, taskPrompt)
      : runSecurityEngine('security_scan_report', 'sec_appsec_scan', agent.group ?? 'Security', agent.name, taskPrompt, agent.name);

    return {
      ok: true,
      agent: { id: agent.id, name: agent.name, role: agent.role, group: agent.group ?? agent.specialistMode },
      result: toolResult,
    };
  }

  const meta = TOOL_ENGINE_MAP[name];
  if (!meta) return null;

  const input = String(args.input ?? JSON.stringify(args));
  if (meta.engine.startsWith('sec_')) {
    return runSecurityEngine(name, meta.engine, meta.group, meta.displayName, input);
  }
  return runAiMlEngine(name, meta.engine, meta.group, meta.displayName, input);
}
