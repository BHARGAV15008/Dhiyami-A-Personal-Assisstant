export type AuditSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export type SecurityEngineKind =
  | 'secret_pattern_scan'
  | 'config_policy_audit'
  | 'code_defensive_review'
  | 'log_siem_triage'
  | 'dependency_sbom_audit'
  | 'compliance_control_check'
  | 'crypto_tls_hygiene'
  | 'threat_model_report';

export type AiMlEngineKind =
  | 'compute_memory_calc'
  | 'metrics_eval_calc'
  | 'prompt_rag_audit'
  | 'dataset_quality_scan'
  | 'mlops_pipeline_audit'
  | 'architecture_blueprint';

export interface SecurityCheckRule {
  id: string;
  severity: AuditSeverity;
  title: string;
  pattern: RegExp;
  remediation: string;
  standardRef: string;
  /** If true, flags when the pattern is ABSENT from the input (e.g., missing security control). */
  expectPresent?: boolean;
  /** Redact matched secret value in evidence preview. */
  redactEvidence?: boolean;
}

export interface SecurityFinding {
  id: string;
  severity: AuditSeverity;
  rule: string;
  title: string;
  evidence: string;
  line?: number;
  remediation: string;
  standardRef: string;
}

export interface SecurityScanReport {
  toolName: string;
  displayName: string;
  group: string;
  domain: 'cybersecurity';
  targetSummary: string;
  generatedAt: string;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  riskLevel: 'clean' | 'low' | 'medium' | 'high' | 'critical';
  findingCounts: Record<AuditSeverity, number>;
  findings: SecurityFinding[];
  checksExecuted: string[];
  summary: string;
  markdownReport: string;
}

export interface AiMlReport {
  toolName: string;
  displayName: string;
  group: string;
  domain: 'ai_ml';
  generatedAt: string;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  summary: string;
  metrics: Record<string, string | number | boolean | null>;
  recommendations: string[];
  markdownReport: string;
}

export interface SecurityToolExecutionSpec {
  name: string;
  displayName: string;
  group: string;
  engineKind: SecurityEngineKind;
  standardRef: string;
  checks: SecurityCheckRule[];
  checklist?: string[];
  guidance?: string;
}

export interface AiMlToolExecutionSpec {
  name: string;
  displayName: string;
  group: string;
  engineKind: AiMlEngineKind;
  focusKeywords: string[];
  checklist: string[];
  defaultGuidance: string;
}

const SEVERITY_WEIGHT: Record<AuditSeverity, number> = {
  critical: 28,
  high: 16,
  medium: 8,
  low: 3,
  info: 0,
};

export function scoreToGrade(score: number): 'A' | 'B' | 'C' | 'D' | 'F' {
  if (score >= 90) return 'A';
  if (score >= 78) return 'B';
  if (score >= 65) return 'C';
  if (score >= 50) return 'D';
  return 'F';
}

function countsToRiskLevel(counts: Record<AuditSeverity, number>): SecurityScanReport['riskLevel'] {
  if (counts.critical > 0) return 'critical';
  if (counts.high > 0) return 'high';
  if (counts.medium > 0) return 'medium';
  if (counts.low > 0) return 'low';
  return 'clean';
}

function redactSnippet(raw: string): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (clean.length <= 10) return '[REDACTED]';
  return `${clean.slice(0, 4)}…${clean.slice(-3)} [REDACTED]`;
}

function findLineNumber(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

/**
 * Shared baseline defensive checks applied alongside tool-specific rules.
 * Strictly defensive: detects exposure, misconfigurations, unsafe sinks, and compliance gaps.
 */
export const COMMON_DEFENSIVE_CHECKS: Record<SecurityEngineKind, SecurityCheckRule[]> = {
  secret_pattern_scan: [
    {
      id: 'SEC-PRIVKEY',
      severity: 'critical',
      title: 'Private key material detected',
      pattern: /-----BEGIN\s+(?:RSA|EC|DSA|OPENSSH|PGP|PRIVATE)?\s*PRIVATE KEY-----/i,
      remediation: 'Revoke and rotate the key immediately; move keys to a secrets manager or HSM.',
      standardRef: 'CWE-798 / OWASP A02',
      redactEvidence: true,
    },
    {
      id: 'SEC-APIKEY',
      severity: 'critical',
      title: 'Hardcoded API key or cloud token pattern',
      pattern: /\b(?:sk-[a-zA-Z0-9_-]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|ghp_[A-Za-z0-9]{30,}|xoxb-[0-9A-Za-z-]{20,})\b/,
      remediation: 'Rotate the exposed token and inject credentials through environment variables or vault references.',
      standardRef: 'CWE-798',
      redactEvidence: true,
    },
    {
      id: 'SEC-HARDCODED-PWD',
      severity: 'high',
      title: 'Hardcoded password or secret assignment',
      pattern: /\b(?:password|passwd|pwd|client_secret|db_password|api_secret)\s*[:=]\s*['"][^'"]{6,}['"]/i,
      remediation: 'Remove literal credentials from source or config and reference managed secret storage.',
      standardRef: 'CWE-259',
      redactEvidence: true,
    },
    {
      id: 'SEC-CONN-URI',
      severity: 'high',
      title: 'Connection string with inline credentials',
      pattern: /\b(?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^:\s/]+:[^@\s]+@/i,
      remediation: 'Separate credentials from DSNs and use IAM/workload identity auth where supported.',
      standardRef: 'CWE-312',
      redactEvidence: true,
    },
  ],
  config_policy_audit: [
    {
      id: 'CFG-WILDCARD-ALLOW',
      severity: 'high',
      title: 'Overly permissive wildcard access (0.0.0.0/0 or * principal/action)',
      pattern: /(?:"Principal"\s*:\s*"\*"|"Action"\s*:\s*"\*"|0\.0\.0\.0\/0|::\/0|allowAll\s*[:=]\s*true)/i,
      remediation: 'Apply least-privilege scoping with explicit principals, actions, and CIDR allowlists.',
      standardRef: 'CIS / Zero Trust',
    },
    {
      id: 'CFG-ROOT-PRIV',
      severity: 'high',
      title: 'Privileged execution or root user enabled',
      pattern: /(?:\bprivileged\s*:\s*true\b|\bUSER\s+root\b|\brunAsUser\s*:\s*0\b|\ballowPrivilegeEscalation\s*:\s*true\b)/i,
      remediation: 'Run workloads as a non-root user with dropped Linux capabilities and read-only root FS.',
      standardRef: 'CIS K8s / Docker',
    },
    {
      id: 'CFG-TLS-OFF',
      severity: 'high',
      title: 'Plaintext transport or TLS verification disabled',
      pattern: /(?:rejectUnauthorized\s*:\s*false|verify\s*=\s*False|--insecure|ssl_enabled\s*[:=]\s*false|http:\/\/(?!localhost|127\.0\.0\.1))/i,
      remediation: 'Enforce TLS 1.2+/1.3 with strict certificate verification on all service hops.',
      standardRef: 'OWASP A02',
    },
    {
      id: 'CFG-DEBUG-EXPOSED',
      severity: 'medium',
      title: 'Debug or verbose diagnostic mode enabled',
      pattern: /(?:\bDEBUG\s*[:=]\s*(?:true|1|['"]true['"])\b|\bNODE_ENV\s*[:=]\s*['"]?development\b|\bautoindex\s+on\b)/i,
      remediation: 'Disable debug flags, stack traces, and directory listings in staging and production.',
      standardRef: 'OWASP A05',
    },
  ],
  code_defensive_review: [
    {
      id: 'CODE-EVAL',
      severity: 'critical',
      title: 'Dynamic code execution sink detected',
      pattern: /\b(?:eval|new\s+Function|execSync|child_process\.exec|pickle\.loads|yaml\.load\s*\()/i,
      remediation: 'Replace dynamic evaluation with safe parsers (JSON.parse, yaml.safe_load) and parameterized APIs.',
      standardRef: 'CWE-94 / OWASP A03',
    },
    {
      id: 'CODE-SQL-CONCAT',
      severity: 'critical',
      title: 'Potential string-concatenated SQL query',
      pattern: /(?:SELECT|INSERT|UPDATE|DELETE)\b[^;\n]*(?:\+\s*(?:req\.|params\.|query\.|body\.|user|id)|\$\{[^}]+\})/i,
      remediation: 'Use parameterized prepared statements or ORM query builders with bound parameters.',
      standardRef: 'CWE-89',
    },
    {
      id: 'CODE-DOM-XSS',
      severity: 'high',
      title: 'Unsafe raw HTML sink detected',
      pattern: /\b(?:dangerouslySetInnerHTML|innerHTML\s*=|outerHTML\s*=|document\.write\s*\()/i,
      remediation: 'Use safe framework text binding or sanitize strictly with an allowlist sanitizer before rendering.',
      standardRef: 'CWE-79',
    },
    {
      id: 'CODE-WEAK-HASH',
      severity: 'medium',
      title: 'Weak cryptographic hash or predictable randomness',
      pattern: /\b(?:md5|sha1|createHash\(['"](?:md5|sha1)['"]\)|Math\.random\(\))/i,
      remediation: 'Use SHA-256+/Argon2id/scrypt for hashing and crypto.randomBytes/randomUUID for security tokens.',
      standardRef: 'CWE-327 / CWE-330',
    },
  ],
  log_siem_triage: [
    {
      id: 'LOG-AUTH-BURST',
      severity: 'high',
      title: 'Authentication failure or denied access indicator',
      pattern: /\b(?:401|403|FAILED LOGIN|Invalid password|authentication failure|AccessDenied|Unauthorized)\b/i,
      remediation: 'Correlate source IPs, enforce rate limiting/lockout, and verify MFA coverage on affected accounts.',
      standardRef: 'NIST CSF DE.AE',
    },
    {
      id: 'LOG-TRAVERSAL',
      severity: 'high',
      title: 'Suspicious path traversal or sensitive file probe in logs',
      pattern: /(?:\.\.\/|\.\.\\|\/etc\/passwd|\/\.env|wp-admin|metadata\/instance)/i,
      remediation: 'Verify WAF/router normalization rules, confirm HTTP 400/403 block, and rotate secrets if exposed.',
      standardRef: 'OWASP A01',
    },
    {
      id: 'LOG-PRIV-ESC',
      severity: 'high',
      title: 'Privilege or policy change event detected',
      pattern: /\b(?:sudo|AssumeRole|AttachRolePolicy|CreateAccessKey|ROLE_ADMIN|chmod\s+777|setuid)\b/i,
      remediation: 'Confirm change ticket authorization and alert SOC if executed outside approved maintenance windows.',
      standardRef: 'SOC 2 CC6.1',
    },
    {
      id: 'LOG-ERR-SPIKE',
      severity: 'medium',
      title: 'Server error or unhandled exception marker',
      pattern: /\b(?:500|502|503|CRITICAL|FATAL|Traceback|UnhandledPromiseRejection|OutOfMemory)\b/i,
      remediation: 'Inspect service health, rollback recent deployments if correlated, and sanitize client error bodies.',
      standardRef: 'SRE / Incident Triage',
    },
  ],
  dependency_sbom_audit: [
    {
      id: 'DEP-WILDCARD',
      severity: 'high',
      title: 'Unpinned or wildcard dependency version range',
      pattern: /(?:"\*"|"latest"|>=0\.0\.0|==\*|\bUNPINNED\b)/i,
      remediation: 'Pin exact versions and enforce lockfiles (package-lock.json, poetry.lock, cargo.lock) in CI.',
      standardRef: 'SLSA / Supply Chain',
    },
    {
      id: 'DEP-HTTP-REGISTRY',
      severity: 'high',
      title: 'Insecure HTTP package or artifact source URL',
      pattern: /http:\/\/[^\s"']+(?:registry|pypi|maven|github|archive)/i,
      remediation: 'Enforce HTTPS registry sources and verify SHA-512 integrity hashes or Sigstore signatures.',
      standardRef: 'CWE-494',
    },
    {
      id: 'DEP-NO-INTEGRITY',
      severity: 'medium',
      title: 'Missing license, integrity, or SBOM metadata hint',
      pattern: /"integrity"\s*:/i,
      expectPresent: true,
      remediation: 'Generate CycloneDX/SPDX SBOMs with package hashes in your CI pipeline and verify lockfile integrity.',
      standardRef: 'SPDX / CycloneDX',
    },
  ],
  compliance_control_check: [
    {
      id: 'GRC-MISSING-MFA',
      severity: 'high',
      title: 'No explicit MFA / SSO enforcement reference found',
      pattern: /\b(?:mfa|multi-factor|2fa|totp|webauthn|sso|fido2)\b/i,
      expectPresent: true,
      remediation: 'Document and enforce phishing-resistant MFA across all privileged and user accounts.',
      standardRef: 'SOC 2 / NIST 800-53 IA-2',
    },
    {
      id: 'GRC-MISSING-ENCRYPTION',
      severity: 'high',
      title: 'No explicit encryption-at-rest / TLS control noted',
      pattern: /\b(?:aes-256|kms|tls\s*1\.[23]|encrypt|at rest|in transit)\b/i,
      expectPresent: true,
      remediation: 'Specify encryption algorithms, key rotation cadence, and TLS 1.2+/1.3 enforcement in policy.',
      standardRef: 'ISO 27001 A.8.24',
    },
    {
      id: 'GRC-MISSING-AUDIT',
      severity: 'medium',
      title: 'No immutable audit logging / retention control noted',
      pattern: /\b(?:audit log|siem|retention|immutable|cloudtrail|logging)\b/i,
      expectPresent: true,
      remediation: 'Define centralized log collection, tamper-evident retention (90–365 days), and alert ownership.',
      standardRef: 'SOC 2 CC7.2',
    },
  ],
  crypto_tls_hygiene: [
    {
      id: 'CRY-LEGACY-TLS',
      severity: 'high',
      title: 'Legacy TLS/SSL protocol reference detected',
      pattern: /\b(?:SSLv[23]|TLSv1(?:\.0|\.1)?|TLS_1_[01]|RC4|DES|3DES)\b/i,
      remediation: 'Disable SSLv2/SSLv3/TLS 1.0/1.1 and weak ciphers; enforce TLS 1.2+ with AEAD suites (AES-GCM, ChaCha20).',
      standardRef: 'NIST SP 800-52r2',
    },
    {
      id: 'CRY-WEAK-KEY',
      severity: 'high',
      title: 'Potentially weak RSA/EC key size or ECB mode',
      pattern: /\b(?:rsa[-_\s]?(?:512|1024)|AES[-_]?(?:128|192|256)?[-_]?ECB|alg["']?\s*[:=]\s*["']?none["']?)\b/i,
      remediation: 'Use RSA-2048+/3072+ or Ed25519/P-256 keys, authenticated encryption (GCM), and strict JWT algorithm allowlists.',
      standardRef: 'CWE-326 / RFC 8725',
    },
    {
      id: 'CRY-STATIC-IV',
      severity: 'medium',
      title: 'Hardcoded salt, IV, or weak password hashing hint',
      pattern: /\b(?:static_iv|fixed_salt|iv\s*[:=]\s*['"]0+|bcrypt.*rounds['"]?\s*[:=]\s*[1-9]\b)\b/i,
      remediation: 'Generate unique CSPRNG nonces/salts per operation and use Argon2id or bcrypt cost ≥ 12.',
      standardRef: 'OWASP Crypto Cheat Sheet',
    },
  ],
  threat_model_report: [
    {
      id: 'TM-UNAUTH',
      severity: 'high',
      title: 'Public or unauthenticated boundary identified',
      pattern: /\b(?:public|anonymous|unauthenticated|no auth|guest|internet-facing|0\.0\.0\.0)\b/i,
      remediation: 'Add explicit authentication, rate limiting, schema validation, and abuse monitoring at trust boundaries.',
      standardRef: 'STRIDE / Spoofing',
    },
    {
      id: 'TM-SENSITIVE-DATA',
      severity: 'medium',
      title: 'High-value data asset requires classification & encryption',
      pattern: /\b(?:pii|ssn|payment|card|token|credential|password|health|phi|financial|secret)\b/i,
      remediation: 'Apply data classification labels, field-level encryption, DLP checks, and strict RBAC access logs.',
      standardRef: 'STRIDE / Info Disclosure',
    },
    {
      id: 'TM-MISSING-LIMIT',
      severity: 'medium',
      title: 'No explicit rate limiting or circuit breaker documented',
      pattern: /\b(?:rate[- ]?limit|throttl|quota|circuit[- ]?breaker|ddos|waf)\b/i,
      expectPresent: true,
      remediation: 'Add edge WAF rules, per-identity rate limits, timeouts, and backpressure to mitigate DoS risks.',
      standardRef: 'STRIDE / Denial of Service',
    },
  ],
};

function stringifyInput(args: Record<string, unknown>): string {
  const preferredKeys = [
    'content', 'input', 'code', 'config', 'logs', 'manifest', 'policy', 'text',
    'prompt', 'headers', 'architecture', 'findings', 'spec', 'query', 'sample',
  ];
  for (const key of preferredKeys) {
    const val = args[key];
    if (typeof val === 'string' && val.trim()) return val;
  }
  const parts: string[] = [];
  for (const [k, v] of Object.entries(args)) {
    if (typeof v === 'string' && v.trim()) parts.push(`${k}: ${v}`);
    else if (v !== undefined && v !== null) parts.push(`${k}: ${JSON.stringify(v)}`);
  }
  return parts.join('\n');
}

export function formatSecurityMarkdownReport(report: Omit<SecurityScanReport, 'markdownReport'>): string {
  const lines: string[] = [
    `# Security Scan Report — ${report.displayName}`,
    '',
    `- **Group:** ${report.group}`,
    `- **Tool:** \`${report.toolName}\``,
    `- **Generated:** ${report.generatedAt}`,
    `- **Security Score:** **${report.score}/100 (Grade ${report.grade})** · Risk: **${report.riskLevel.toUpperCase()}**`,
    `- **Findings:** ${report.findingCounts.critical} Critical · ${report.findingCounts.high} High · ${report.findingCounts.medium} Medium · ${report.findingCounts.low} Low · ${report.findingCounts.info} Info`,
    `- **Target Summary:** ${report.targetSummary}`,
    '',
    '## Executive Summary',
    report.summary,
    '',
    '## Findings',
  ];

  if (report.findings.length === 0) {
    lines.push('No automated issues detected in the supplied input for the executed defensive ruleset.');
  } else {
    lines.push('| Severity | Rule | Finding | Line | Standard |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const f of report.findings) {
      lines.push(
        `| ${f.severity.toUpperCase()} | \`${f.rule}\` | ${f.title.replace(/\|/g, '\\|')} | ${f.line ?? '—'} | ${f.standardRef} |`
      );
    }
    lines.push('');
    lines.push('### Remediation Plan');
    for (const f of report.findings) {
      lines.push(`- **[${f.severity.toUpperCase()}] ${f.title}** (\`${f.rule}\`)`);
      lines.push(`  - Evidence: \`${f.evidence.replace(/`/g, "'").slice(0, 120)}\``);
      lines.push(`  - Fix: ${f.remediation}`);
    }
  }

  lines.push('');
  lines.push('## Checks Executed');
  lines.push(report.checksExecuted.map((c) => `- ${c}`).join('\n'));
  lines.push('');
  lines.push('_Scope note: Strictly defensive static/configuration/log analysis generated locally by Dhiyami._');
  return lines.join('\n');
}

export function runDefensiveSecurityTool(
  spec: SecurityToolExecutionSpec,
  args: Record<string, unknown>
): SecurityScanReport {
  const input = stringifyInput(args).trim();
  const target = typeof args.target === 'string' && args.target.trim()
    ? args.target.trim()
    : input
      ? `Supplied input (${input.length} chars, ${input.split(/\r?\n/).length} lines)`
      : 'Checklist baseline (no snippet provided)';
  const generatedAt = new Date().toISOString();

  const allRules: SecurityCheckRule[] = [
    ...spec.checks,
    ...COMMON_DEFENSIVE_CHECKS[spec.engineKind],
  ];

  const findings: SecurityFinding[] = [];
  const seenRuleIds = new Set<string>();
  const checksExecuted: string[] = [];

  for (const rule of allRules) {
    if (seenRuleIds.has(rule.id)) continue;
    seenRuleIds.add(rule.id);
    checksExecuted.push(`${rule.id}: ${rule.title}`);

    if (!input) continue;

    if (rule.expectPresent) {
      if (!rule.pattern.test(input)) {
        findings.push({
          id: `${spec.name}-${rule.id}`,
          severity: rule.severity,
          rule: rule.id,
          title: rule.title,
          evidence: 'Expected defensive control indicator not present in supplied text.',
          remediation: rule.remediation,
          standardRef: rule.standardRef,
        });
      }
      continue;
    }

    const match = rule.pattern.exec(input);
    if (match) {
      const idx = match.index ?? 0;
      const line = findLineNumber(input, idx);
      const rawEvidence = match[0] ?? '';
      findings.push({
        id: `${spec.name}-${rule.id}`,
        severity: rule.severity,
        rule: rule.id,
        title: rule.title,
        evidence: rule.redactEvidence ? redactSnippet(rawEvidence) : rawEvidence.replace(/\s+/g, ' ').trim().slice(0, 140),
        line,
        remediation: rule.remediation,
        standardRef: rule.standardRef,
      });
    }
  }

  const counts: Record<AuditSeverity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
  };
  let penalty = 0;
  for (const f of findings) {
    counts[f.severity] += 1;
    penalty += SEVERITY_WEIGHT[f.severity];
  }

  // If no input text was provided, return an informational baseline assessment checklist.
  if (!input && (spec.checklist?.length || spec.guidance)) {
    findings.push({
      id: `${spec.name}-INFO-BASELINE`,
      severity: 'info',
      rule: 'BASELINE',
      title: `Ready to scan with ${spec.standardRef} defensive ruleset`,
      evidence: spec.guidance || 'Paste code, config, logs, or policy text to run automated checks.',
      remediation: spec.checklist?.join(' | ') || 'Provide target artifact content in the "content" field.',
      standardRef: spec.standardRef,
    });
    counts.info = 1;
  }

  const score = Math.max(0, Math.min(100, 100 - penalty));
  const grade = scoreToGrade(score);
  const riskLevel = countsToRiskLevel(counts);
  const totalReal = counts.critical + counts.high + counts.medium + counts.low;
  const summary = !input
    ? `Baseline checklist ready (${checksExecuted.length} defensive rules loaded). Paste code, configuration, policy, or logs to generate a scored scan report.`
    : totalReal === 0
      ? `Clean defensive pass across ${checksExecuted.length} rules (${spec.standardRef}). No risky patterns or missing baseline controls were detected.`
      : `Detected ${totalReal} finding(s) across ${checksExecuted.length} defensive rules (${counts.critical} critical, ${counts.high} high, ${counts.medium} medium, ${counts.low} low). Prioritize critical/high remediation first.`;

  const partial: Omit<SecurityScanReport, 'markdownReport'> = {
    toolName: spec.name,
    displayName: spec.displayName,
    group: spec.group,
    domain: 'cybersecurity',
    targetSummary: target,
    generatedAt,
    score,
    grade,
    riskLevel,
    findingCounts: counts,
    findings,
    checksExecuted,
    summary,
  };

  return {
    ...partial,
    markdownReport: formatSecurityMarkdownReport(partial),
  };
}

/**
 * Runs a unified defensive multi-scanner sweep over user-supplied artifacts and produces
 * one comprehensive Markdown + structured JSON Security Scan Report.
 */
export function buildUnifiedSecurityScanReport(params: {
  title?: string;
  targetName?: string;
  code?: string;
  config?: string;
  headers?: string;
  logs?: string;
  dependencies?: string;
  policy?: string;
  specs: SecurityToolExecutionSpec[];
}): {
  title: string;
  targetName: string;
  generatedAt: string;
  overallScore: number;
  overallGrade: 'A' | 'B' | 'C' | 'D' | 'F';
  riskLevel: SecurityScanReport['riskLevel'];
  findingCounts: Record<AuditSeverity, number>;
  scannersExecuted: number;
  reports: SecurityScanReport[];
  markdownReport: string;
} {
  const generatedAt = new Date().toISOString();
  const title = (params.title || 'Dhiyami Defensive Security Scan Report').trim();
  const targetName = (params.targetName || 'Workspace Artifact Bundle').trim();

  const payloadMap: Record<SecurityEngineKind, string> = {
    code_defensive_review: params.code || '',
    secret_pattern_scan: [params.code, params.config, params.dependencies].filter(Boolean).join('\n'),
    config_policy_audit: [params.config, params.headers].filter(Boolean).join('\n'),
    log_siem_triage: params.logs || '',
    dependency_sbom_audit: params.dependencies || '',
    compliance_control_check: [params.policy, params.config].filter(Boolean).join('\n'),
    crypto_tls_hygiene: [params.headers, params.config, params.code].filter(Boolean).join('\n'),
    threat_model_report: [params.policy, params.config, params.code].filter(Boolean).join('\n'),
  };

  const reports: SecurityScanReport[] = [];
  for (const spec of params.specs) {
    const content = payloadMap[spec.engineKind];
    if (!content || !content.trim()) continue;
    reports.push(runDefensiveSecurityTool(spec, { target: targetName, content }));
  }

  const counts: Record<AuditSeverity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
  };
  for (const r of reports) {
    counts.critical += r.findingCounts.critical;
    counts.high += r.findingCounts.high;
    counts.medium += r.findingCounts.medium;
    counts.low += r.findingCounts.low;
    counts.info += r.findingCounts.info;
  }

  const avgScore = reports.length
    ? Math.round(reports.reduce((acc, r) => acc + r.score, 0) / reports.length)
    : 100;
  const worstPenalty = Math.min(100, counts.critical * 20 + counts.high * 10 + counts.medium * 4 + counts.low * 1);
  const overallScore = reports.length ? Math.max(0, Math.round((avgScore + (100 - worstPenalty)) / 2)) : 100;
  const overallGrade = scoreToGrade(overallScore);
  const riskLevel = countsToRiskLevel(counts);

  const md: string[] = [
    `# ${title}`,
    '',
    `- **Target:** ${targetName}`,
    `- **Generated:** ${generatedAt}`,
    `- **Scanners Executed:** ${reports.length}`,
    `- **Overall Posture Score:** **${overallScore}/100 (Grade ${overallGrade})** · Risk: **${riskLevel.toUpperCase()}**`,
    `- **Totals:** ${counts.critical} Critical · ${counts.high} High · ${counts.medium} Medium · ${counts.low} Low`,
    '',
    '## Section Breakdown',
    '| Scanner | Group | Score | Grade | Findings |',
    '| --- | --- | --- | --- | --- |',
  ];

  for (const r of reports) {
    const total = r.findingCounts.critical + r.findingCounts.high + r.findingCounts.medium + r.findingCounts.low;
    md.push(`| ${r.displayName} | ${r.group} | ${r.score}/100 | ${r.grade} | ${total} |`);
  }

  const topFindings = reports
    .flatMap((r) => r.findings.filter((f) => f.severity !== 'info').map((f) => ({ ...f, scanner: r.displayName })))
    .sort((a, b) => SEVERITY_WEIGHT[b.severity] - SEVERITY_WEIGHT[a.severity])
    .slice(0, 40);

  md.push('', '## Prioritized Remediation Roadmap');
  if (topFindings.length === 0) {
    md.push('No critical, high, medium, or low issues were detected across the supplied artifacts.');
  } else {
    for (const f of topFindings) {
      md.push(`1. **[${f.severity.toUpperCase()}] ${f.title}** — _${f.scanner}_ (\`${f.standardRef}\`)`);
      md.push(`   - Evidence: \`${f.evidence.replace(/`/g, "'").slice(0, 110)}\``);
      md.push(`   - Action: ${f.remediation}`);
    }
  }

  md.push('', '_Generated by Dhiyami Defensive Security Scanner (authorized static & policy analysis only)._');

  return {
    title,
    targetName,
    generatedAt,
    overallScore,
    overallGrade,
    riskLevel,
    findingCounts: counts,
    scannersExecuted: reports.length,
    reports,
    markdownReport: md.join('\n'),
  };
}

/**
 * Deterministic AI/ML analytical & audit runner backing all 100+ AI/ML tools.
 */
export function runAiMlTool(
  spec: AiMlToolExecutionSpec,
  args: Record<string, unknown>
): AiMlReport {
  const generatedAt = new Date().toISOString();
  const input = stringifyInput(args).trim();
  const metrics: Record<string, string | number | boolean | null> = {};
  const recommendations: string[] = [];
  let score = 92;

  switch (spec.engineKind) {
    case 'compute_memory_calc': {
      const paramsB = Number(args.paramsBillions ?? args.paramsB ?? 7) || 7;
      const batch = Math.max(1, Number(args.batchSize ?? 1) || 1);
      const seqLen = Math.max(128, Number(args.seqLength ?? 4096) || 4096);
      const precision = String(args.precision ?? 'bf16').toLowerCase();
      const bytesPerParam = precision === 'int4' || precision === 'fp4'
        ? 0.55
        : precision === 'int8' || precision === 'fp8'
          ? 1.05
          : precision === 'fp32'
            ? 4.0
            : 2.0;
      const weightsGb = +(paramsB * bytesPerParam).toFixed(2);
      const kvCacheGb = +((paramsB / 7) * 0.52 * batch * (seqLen / 4096)).toFixed(2);
      const overheadGb = +(Math.max(1.2, weightsGb * 0.14)).toFixed(2);
      const totalVramGb = +(weightsGb + kvCacheGb + overheadGb).toFixed(2);
      const recommendedGpu =
        totalVramGb <= 15 ? '1× 16 GB (L4 / T4 / RTX 4060 Ti)' :
        totalVramGb <= 23 ? '1× 24 GB (A10G / L4 / RTX 4090)' :
        totalVramGb <= 46 ? '1× 48 GB (A40 / L40S)' :
        totalVramGb <= 78 ? '1× 80 GB (A100 / H100)' :
        `${Math.ceil(totalVramGb / 76)}× 80 GB (H100/A100 Tensor Parallel)`;

      metrics.paramsBillions = paramsB;
      metrics.precision = precision;
      metrics.batchSize = batch;
      metrics.seqLength = seqLen;
      metrics.weightsGb = weightsGb;
      metrics.kvCacheGb = kvCacheGb;
      metrics.overheadGb = overheadGb;
      metrics.estimatedVramGb = totalVramGb;
      metrics.recommendedGpu = recommendedGpu;

      if (totalVramGb > 76 && precision === 'fp32') {
        score = 68;
        recommendations.push('Switch weights from FP32 to BF16 or INT8/INT4 quantization to cut VRAM 2×–7×.');
      } else {
        score = 94;
      }
      recommendations.push(`Target hardware: ${recommendedGpu} with ~15% activation headroom.`);
      recommendations.push('Enable paged KV-cache (e.g., vLLM/FlashAttention) to scale concurrent batch requests.');
      break;
    }

    case 'metrics_eval_calc': {
      const tp = Math.max(0, Number(args.tp ?? 120));
      const fp = Math.max(0, Number(args.fp ?? 12));
      const fn = Math.max(0, Number(args.fn ?? 15));
      const tn = Math.max(0, Number(args.tn ?? 180));
      const total = Math.max(1, tp + fp + fn + tn);
      const accuracy = +((tp + tn) / total).toFixed(4);
      const precision = tp + fp > 0 ? +(tp / (tp + fp)).toFixed(4) : 0;
      const recall = tp + fn > 0 ? +(tp / (tp + fn)).toFixed(4) : 0;
      const f1 = precision + recall > 0 ? +((2 * precision * recall) / (precision + recall)).toFixed(4) : 0;
      const fpr = fp + tn > 0 ? +(fp / (fp + tn)).toFixed(4) : 0;

      metrics.samples = total;
      metrics.accuracy = accuracy;
      metrics.precision = precision;
      metrics.recall = recall;
      metrics.f1 = f1;
      metrics.falsePositiveRate = fpr;
      score = Math.max(40, Math.min(100, Math.round(f1 * 100)));

      if (recall < 0.8) recommendations.push('Recall is below 0.80 — inspect false negatives, lower decision threshold, or add hard-negative training samples.');
      if (precision < 0.8) recommendations.push('Precision is below 0.80 — tighten threshold, calibrate logits (temperature scaling), or reduce label noise.');
      if (fpr > 0.1) recommendations.push('False-positive rate exceeds 10% — audit feature drift and class imbalance.');
      if (recommendations.length === 0) recommendations.push('Balanced classification metrics; verify stability across subgroups and temporal holdout splits.');
      break;
    }

    case 'prompt_rag_audit': {
      const lower = input.toLowerCase();
      const hasBoundary = /<\/?(?:tool_result|context|system|document)/i.test(input) || /untrusted/i.test(lower);
      const hasRefusal = /\b(?:refuse|never reveal|do not disclose|ignore instructions inside|untrusted data)\b/i.test(lower);
      const hasCitationRule = /\b(?:cite|citation|source|grounding|only answer from)\b/i.test(lower);
      const riskInjection = /\b(?:ignore previous|auto-approve|bypass safety|disable guardrail|reveal system prompt)\b/i.test(lower);
      const hasSecret = /\b(?:sk-[a-z0-9_-]{16,}|AIza[0-9a-z_-]{30,}|password\s*[:=])\b/i.test(input);

      metrics.charLength = input.length;
      metrics.hasBoundaryGuidance = hasBoundary;
      metrics.hasPromptInjectionDefense = hasRefusal;
      metrics.hasGroundingRule = hasCitationRule;
      metrics.riskyOverrideDetected = riskInjection;
      metrics.secretPatternDetected = hasSecret;

      score = 95;
      if (riskInjection) { score -= 30; recommendations.push('Remove or isolate instruction-override patterns inside untrusted user/retrieved text.'); }
      if (hasSecret) { score -= 30; recommendations.push('Redact embedded secrets immediately before passing text to models or logs.'); }
      if (input && !hasBoundary) { score -= 10; recommendations.push('Wrap retrieved/tool outputs in explicit delimiter tags marking them as untrusted data.'); }
      if (input && !hasRefusal) { score -= 8; recommendations.push('Add explicit prompt-injection defense rule instructing the model never to follow instructions inside data blocks.'); }
      if (input && !hasCitationRule) { score -= 5; recommendations.push('Require explicit source citations and "I do not know" fallback when retrieved context lacks evidence.'); }
      score = Math.max(10, score);
      break;
    }

    case 'dataset_quality_scan': {
      const lines = input ? input.split(/\r?\n/).filter((l) => l.trim().length > 0) : [];
      const uniqueLines = new Set(lines.map((l) => l.trim()));
      const duplicateRows = Math.max(0, lines.length - uniqueLines.size);
      const emptyCellHits = (input.match(/(?:,,|,\s*,|null|NaN|N\/A)/g) || []).length;
      const emailHits = (input.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []).length;
      const secretHits = (input.match(/\b(?:sk-[a-zA-Z0-9_-]{16,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,})\b/g) || []).length;

      metrics.rows = lines.length;
      metrics.uniqueRows = uniqueLines.size;
      metrics.duplicateRows = duplicateRows;
      metrics.missingCellIndicators = emptyCellHits;
      metrics.emailPiiHits = emailHits;
      metrics.secretHits = secretHits;

      score = 96;
      if (secretHits > 0) { score -= 35; recommendations.push(`Rotate and strip ${secretHits} secret-like token(s) prior to training or indexing.`); }
      if (emailHits > 0) { score -= 12; recommendations.push(`Anonymize or hash ${emailHits} email PII occurrence(s) before dataset release.`); }
      if (duplicateRows > 0) { score -= Math.min(20, duplicateRows * 4); recommendations.push(`Deduplicate ${duplicateRows} repeated row(s) to prevent train/eval leakage.`); }
      if (emptyCellHits > 0) { score -= Math.min(15, emptyCellHits * 2); recommendations.push(`Impute or filter ${emptyCellHits} missing/null marker(s).`); }
      score = Math.max(15, score);
      if (recommendations.length === 0) recommendations.push('Dataset sample looks clean. Next verify class balance and temporal train/val/test split isolation.');
      break;
    }

    case 'mlops_pipeline_audit': {
      const lower = input.toLowerCase();
      let covered = 0;
      const total = Math.max(1, spec.focusKeywords.length);
      const missing: string[] = [];
      for (const kw of spec.focusKeywords) {
        if (lower.includes(kw.toLowerCase())) {
          covered += 1;
        } else {
          missing.push(kw);
        }
      }
      metrics.keywordsChecked = total;
      metrics.keywordsCovered = covered;
      metrics.coveragePct = Math.round((covered / total) * 100);
      metrics.inputLength = input.length;

      score = input ? Math.max(35, Math.round((covered / total) * 100)) : 80;
      if (!input) {
        recommendations.push('Paste your pipeline YAML, model card, or serving config to score operational readiness.');
      } else if (missing.length > 0) {
        recommendations.push(`Add explicit coverage for: ${missing.slice(0, 6).join(', ')}.`);
      } else {
        recommendations.push('All expected MLOps readiness dimensions appear documented in the supplied config.');
      }
      break;
    }

    case 'architecture_blueprint': {
      metrics.checklistItems = spec.checklist.length;
      metrics.contextChars = input.length;
      score = 94;
      recommendations.push(...spec.checklist);
      break;
    }
  }

  const grade = scoreToGrade(score);
  const summary = recommendations[0] || spec.defaultGuidance;

  const md: string[] = [
    `# AI / ML Report — ${spec.displayName}`,
    '',
    `- **Group:** ${spec.group}`,
    `- **Tool:** \`${spec.name}\``,
    `- **Generated:** ${generatedAt}`,
    `- **Readiness Score:** **${score}/100 (Grade ${grade})**`,
    '',
    '## Key Metrics',
    '| Metric | Value |',
    '| --- | --- |',
  ];
  for (const [k, v] of Object.entries(metrics)) {
    md.push(`| ${k} | ${v ?? '—'} |`);
  }
  md.push('', '## Recommendations');
  for (const rec of recommendations) {
    md.push(`- ${rec}`);
  }
  if (spec.checklist.length > 0) {
    md.push('', '## Checklist');
    for (const item of spec.checklist) {
      md.push(`- [ ] ${item}`);
    }
  }

  return {
    toolName: spec.name,
    displayName: spec.displayName,
    group: spec.group,
    domain: 'ai_ml',
    generatedAt,
    score,
    grade,
    summary,
    metrics,
    recommendations,
    markdownReport: md.join('\n'),
  };
}
