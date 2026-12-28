/**
 * Deterministic Defensive Static Scanner & Report Exporter.
 * Runs locally in <20ms on pasted code, configs, Dockerfiles, logs, or prompts.
 * Strictly defensive: detects risks and suggests remediation patches.
 */

export type FindingSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export interface ScanFinding {
  id: string;
  severity: FindingSeverity;
  title: string;
  category: string;
  cwe?: string;
  owasp?: string;
  line?: number;
  snippet?: string;
  impact: string;
  remediation: string;
  toolName: string;
  source: 'static' | 'ai';
}

export interface ScanReport {
  id: string;
  createdAt: number;
  targetName: string;
  agentId: string;
  agentName: string;
  domain: 'cyber' | 'aiml';
  toolsUsed: string[];
  engine: 'ai+static' | 'static';
  modelUsed?: string;
  score: number; // 0 (highest risk) to 100 (cleanest)
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  summary: string;
  findings: ScanFinding[];
  counts: Record<FindingSeverity, number>;
  recommendations: string[];
  headersObserved?: Record<string, string>;
  aiNote?: string;
}

interface StaticRule {
  id: string;
  title: string;
  severity: FindingSeverity;
  category: string;
  cwe: string;
  owasp: string;
  toolName: string;
  pattern: RegExp;
  impact: string;
  remediation: string;
}

const STATIC_RULES: StaticRule[] = [
  {
    id: 'sec-aws-key',
    title: 'Hardcoded AWS Access Key ID detected',
    severity: 'critical',
    category: 'Secrets & Credential Hygiene',
    cwe: 'CWE-798',
    owasp: 'OWASP-A07',
    toolName: 'AWS Credential Guard',
    pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
    impact: 'Exposed cloud credentials can grant unauthorized access to cloud resources and billing.',
    remediation: 'Revoke and rotate the key immediately; use IAM roles, OIDC federation, or environment secrets.',
  },
  {
    id: 'sec-private-key',
    title: 'Embedded private key header found',
    severity: 'critical',
    category: 'Secrets & Credential Hygiene',
    cwe: 'CWE-321',
    owasp: 'OWASP-A02',
    toolName: 'Private Key Header Detector',
    pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/,
    impact: 'Anyone with read access to the repo or bundle can impersonate services or decrypt traffic.',
    remediation: 'Remove the key from source control, rotate certificates, and load keys from KMS or a secret manager.',
  },
  {
    id: 'sec-api-key',
    title: 'Possible hardcoded API key or token literal',
    severity: 'critical',
    category: 'Secrets & Credential Hygiene',
    cwe: 'CWE-798',
    owasp: 'OWASP-A07',
    toolName: 'API Key Pattern Scanner',
    pattern: /(?:api[_-]?key|secret[_-]?key|auth[_-]?token|jwt[_-]?secret|password)\s*[:=]\s*['"`][A-Za-z0-9_\-.+/]{10,}['"`]/i,
    impact: 'Embedded secrets leak through repositories, CI logs, or browser bundles.',
    remediation: 'Move credentials to server-side environment variables (e.g., process.env) and rotate the exposed value.',
  },
  {
    id: 'sec-eval',
    title: 'Dynamic code execution sink (eval / new Function)',
    severity: 'critical',
    category: 'Static Code Analysis (SAST)',
    cwe: 'CWE-95',
    owasp: 'OWASP-A03',
    toolName: 'Eval & Dynamic Code Detector',
    pattern: /\b(?:eval|Function)\s*\(/,
    impact: 'Passing untrusted strings into eval or Function can allow arbitrary code execution.',
    remediation: 'Replace dynamic evaluation with safe declarative lookups, JSON.parse, or a tokenized parser.',
  },
  {
    id: 'sec-sqli',
    title: 'Potential SQL string interpolation / concatenation',
    severity: 'critical',
    category: 'Static Code Analysis (SAST)',
    cwe: 'CWE-89',
    owasp: 'OWASP-A03',
    toolName: 'SQL Sink Inspector',
    pattern: /(?:SELECT|INSERT|UPDATE|DELETE)\b[^;\n]*(?:\+\s*[a-zA-Z_$]|\$\{)/i,
    impact: 'Unsanitized input interpolated into SQL queries can let attackers alter queries or read unauthorized rows.',
    remediation: 'Use parameterized queries / prepared statements ($1, ?, :param) or safe ORM query builders.',
  },
  {
    id: 'sec-cmd-shell',
    title: 'Risky OS command invocation with shell execution',
    severity: 'high',
    category: 'Static Code Analysis (SAST)',
    cwe: 'CWE-78',
    owasp: 'OWASP-A03',
    toolName: 'Command Sink Guard',
    pattern: /(?:shell\s*=\s*True|child_process\.exec\s*\(|os\.system\s*\()/,
    impact: 'Command strings invoking a shell can be manipulated when combined with untrusted input.',
    remediation: 'Use execFile / subprocess.run with shell=False and an explicit argument array.',
  },
  {
    id: 'sec-xss',
    title: 'Unsafe HTML rendering sink detected',
    severity: 'high',
    category: 'Static Code Analysis (SAST)',
    cwe: 'CWE-79',
    owasp: 'OWASP-A03',
    toolName: 'XSS Escape Auditor',
    pattern: /(?:dangerouslySetInnerHTML|\.innerHTML\s*=|\.outerHTML\s*=|document\.write\s*\()/,
    impact: 'Unescaped HTML injection enables cross-site scripting and session hijacking.',
    remediation: 'Prefer safe framework text bindings or sanitize strictly with DOMPurify before rendering.',
  },
  {
    id: 'sec-deser',
    title: 'Unsafe deserialization call detected',
    severity: 'high',
    category: 'Static Code Analysis (SAST)',
    cwe: 'CWE-502',
    owasp: 'OWASP-A08',
    toolName: 'Deserialization Safety Scanner',
    pattern: /\b(?:pickle\.loads?|yaml\.load\s*\((?![^)]*SafeLoader)|Marshal\.load)/,
    impact: 'Deserializing untrusted payloads can execute unexpected constructors or code.',
    remediation: 'Switch to JSON with schema validation or yaml.safe_load().',
  },
  {
    id: 'sec-tls-bypass',
    title: 'TLS certificate verification disabled',
    severity: 'high',
    category: 'Network & TLS Auditing',
    cwe: 'CWE-295',
    owasp: 'OWASP-A02',
    toolName: 'Certificate Verification Guard',
    pattern: /(?:rejectUnauthorized\s*:\s*false|verify\s*=\s*False|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0)/,
    impact: 'Disabling certificate verification exposes connections to interception and spoofing.',
    remediation: 'Re-enable TLS verification and configure trusted CA certificates properly.',
  },
  {
    id: 'sec-cors-wildcard',
    title: 'Overly permissive wildcard CORS policy',
    severity: 'medium',
    category: 'Web & API Hardening',
    cwe: 'CWE-942',
    owasp: 'OWASP-A05',
    toolName: 'CORS Policy Inspector',
    pattern: /(?:Access-Control-Allow-Origin['"]?\s*[:=]\s*['"]?\*|origin\s*:\s*(?:['"]\*['"]|true))/,
    impact: 'Wildcard or reflected origins weaken browser same-origin protections for sensitive APIs.',
    remediation: 'Specify an explicit allowlist of trusted origins, especially when credentials are enabled.',
  },
  {
    id: 'sec-weak-crypto',
    title: 'Deprecated cryptographic hash or cipher usage',
    severity: 'medium',
    category: 'Static Code Analysis (SAST)',
    cwe: 'CWE-327',
    owasp: 'OWASP-A02',
    toolName: 'Weak Crypto Auditor',
    pattern: /\b(?:createHash\(['"](?:md5|sha1)['"]\)|hashlib\.(?:md5|sha1)\b|DES-CBC|RC4)/i,
    impact: 'MD5, SHA-1, DES, and RC4 are cryptographically weak and susceptible to collisions or cracking.',
    remediation: 'Use SHA-256/SHA-512 for integrity, Argon2id/bcrypt for passwords, and AES-GCM for encryption.',
  },
  {
    id: 'sec-docker-root',
    title: 'Container running as root or privileged mode',
    severity: 'high',
    category: 'Containers & IaC Security',
    cwe: 'CWE-250',
    owasp: 'OWASP-A05',
    toolName: 'K8s Pod Security Auditor',
    pattern: /(?:privileged\s*:\s*true|runAsUser\s*:\s*0|\bUSER\s+root\b|hostNetwork\s*:\s*true)/i,
    impact: 'Root or privileged containers greatly expand blast radius if an application process is compromised.',
    remediation: 'Run as a non-root UID, set privileged: false, and drop unnecessary Linux capabilities.',
  },
  {
    id: 'sec-docker-latest',
    title: 'Unpinned container image tag (:latest)',
    severity: 'low',
    category: 'Containers & IaC Security',
    cwe: 'CWE-1104',
    owasp: 'OWASP-A06',
    toolName: 'Container Base Digest Checker',
    pattern: /^\s*(?:FROM|image:)\s+\S+:latest\b/im,
    impact: 'Mutable tags reduce build reproducibility and can pull unexpected breaking or vulnerable updates.',
    remediation: 'Pin images to an immutable version tag and SHA256 digest.',
  },
  {
    id: 'sec-open-cidr',
    title: 'Unrestricted 0.0.0.0/0 network ingress rule',
    severity: 'high',
    category: 'Cloud & IAM Posture',
    cwe: 'CWE-284',
    owasp: 'OWASP-A05',
    toolName: 'Cloud Network ACL Reviewer',
    pattern: /0\.0\.0\.0\/0/,
    impact: 'Exposing databases, SSH, or admin ports to the public internet increases brute-force and exploit exposure.',
    remediation: 'Restrict ingress CIDRs to trusted VPN, office, or internal VPC security groups.',
  },
  {
    id: 'sec-iam-wildcard',
    title: 'Overly broad IAM wildcard permission',
    severity: 'high',
    category: 'Cloud & IAM Posture',
    cwe: 'CWE-269',
    owasp: 'OWASP-A01',
    toolName: 'IAM Wildcard Policy Auditor',
    pattern: /['"]Action['"]\s*:\s*['"]\*['"]|['"]Resource['"]\s*:\s*['"]\*['"]/i,
    impact: 'Wildcard IAM statements violate least privilege and widen potential incident impact.',
    remediation: 'Enumerate only the exact actions and resource ARNs required by the workload.',
  },
  {
    id: 'aiml-torch-unsafe',
    title: 'Unsafe model deserialization (torch.load / trust_remote_code)',
    severity: 'high',
    category: 'Training & Fine-Tuning',
    cwe: 'CWE-502',
    owasp: 'OWASP-LLM05',
    toolName: 'Unsafe Model Load Guard',
    pattern: /(?:torch\.load\s*\((?![^)]*weights_only\s*=\s*True)|trust_remote_code\s*=\s*True)/,
    impact: 'Loading untrusted pickle checkpoints or remote model scripts can execute arbitrary Python code.',
    remediation: 'Use safetensors format, pass weights_only=True, and avoid trust_remote_code on untrusted repos.',
  },
  {
    id: 'aiml-pii-email',
    title: 'Potential PII (email address) in prompt or dataset',
    severity: 'medium',
    category: 'Dataset & Labeling Quality',
    cwe: 'CWE-359',
    owasp: 'OWASP-LLM06',
    toolName: 'PII Redaction Scanner',
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/,
    impact: 'Including unredacted personal emails in prompts, logs, or training sets creates privacy risks.',
    remediation: 'Mask or hash PII before sending text to external models or persisting datasets.',
  },
  {
    id: 'aiml-prompt-concat',
    title: 'Possible unseparated prompt concatenation',
    severity: 'medium',
    category: 'LLM Prompt & Safety Audits',
    cwe: 'CWE-74',
    owasp: 'OWASP-LLM01',
    toolName: 'Prompt Injection Scanner',
    pattern: /(?:system_?prompt|system_?instruction)\s*(?:\+|=\s*f?['"`].*\{)/i,
    impact: 'Merging raw user input into system instructions increases susceptibility to prompt injection.',
    remediation: 'Pass system instructions and user input in separate structured roles/fields with clear delimiters.',
  },
  {
    id: 'sec-http-endpoint',
    title: 'Plaintext http:// endpoint reference',
    severity: 'low',
    category: 'Network & TLS Auditing',
    cwe: 'CWE-319',
    owasp: 'OWASP-A02',
    toolName: 'HTTP Endpoint Scheme Checker',
    pattern: /http:\/\/(?!localhost|127\.0\.0\.1|0\.0\.0\.0)[a-zA-Z0-9.-]+/,
    impact: 'Unencrypted HTTP traffic can be observed or modified in transit.',
    remediation: 'Upgrade endpoints to HTTPS with valid TLS certificates.',
  },
  {
    id: 'sec-error-leak',
    title: 'Possible stack trace exposed in HTTP response',
    severity: 'low',
    category: 'Static Code Analysis (SAST)',
    cwe: 'CWE-209',
    owasp: 'OWASP-A05',
    toolName: 'Error Leak Inspector',
    pattern: /res\.(?:json|send)\([^)]*(?:err\.stack|error\.stack)/,
    impact: 'Stack traces leak file paths, framework internals, and library versions to callers.',
    remediation: 'Log full error stacks server-side and return generic user-friendly error messages.',
  },
  {
    id: 'web-powered-by',
    title: 'Server/framework version banner disclosed',
    severity: 'low',
    category: 'Web & API Hardening',
    cwe: 'CWE-200',
    owasp: 'OWASP-A05',
    toolName: 'Security Headers Inspector',
    pattern: /^(?:x-powered-by|server)\s*:\s*.+\d/i,
    impact: 'Disclosing exact software versions helps attackers prioritize known CVEs.',
    remediation: 'Disable X-Powered-By (app.disable("x-powered-by") / Helmet) and strip version tokens from Server headers.',
  },
  {
    id: 'web-csp-unsafe',
    title: 'Weak Content-Security-Policy (unsafe-inline / unsafe-eval)',
    severity: 'medium',
    category: 'Web & API Hardening',
    cwe: 'CWE-693',
    owasp: 'OWASP-A05',
    toolName: 'CSP Policy Linter',
    pattern: /content-security-policy\s*:.*(?:'unsafe-inline'|'unsafe-eval')/i,
    impact: 'Allowing unsafe-inline or unsafe-eval significantly weakens CSP XSS protection.',
    remediation: 'Use per-request nonces or SHA-256/384 hashes instead of unsafe-inline/unsafe-eval.',
  },
  {
    id: 'web-cookie-weak',
    title: 'Set-Cookie header may be missing HttpOnly / Secure / SameSite',
    severity: 'medium',
    category: 'Web & API Hardening',
    cwe: 'CWE-614',
    owasp: 'OWASP-A05',
    toolName: 'Cookie Flag Auditor',
    pattern: /^set-cookie\s*:(?![^\n]*httponly)/i,
    impact: 'Session cookies without HttpOnly/Secure/SameSite are more exposed to XSS theft or CSRF.',
    remediation: 'Add HttpOnly; Secure; SameSite=Lax (or Strict) to authentication and session cookies.',
  },
  {
    id: 'web-mixed-content',
    title: 'Mixed-content insecure asset or form action (http://)',
    severity: 'medium',
    category: 'Network & TLS Auditing',
    cwe: 'CWE-319',
    owasp: 'OWASP-A02',
    toolName: 'HTTP Endpoint Scheme Checker',
    pattern: /<(?:script|link|img|iframe|form)\b[^>]*(?:src|href|action)\s*=\s*['"]http:\/\/(?!localhost|127\.0\.0\.1)/i,
    impact: 'Loading scripts, frames, or submitting forms over plaintext HTTP exposes traffic to tampering.',
    remediation: 'Use https:// URLs or relative paths for all resources and form actions.',
  },
  {
    id: 'web-sri-missing',
    title: 'External <script> loaded without Subresource Integrity (SRI)',
    severity: 'low',
    category: 'Dependency & Supply Chain (SCA)',
    cwe: 'CWE-353',
    owasp: 'OWASP-A08',
    toolName: 'CDN SRI Integrity Checker',
    pattern: /<script\b[^>]*src\s*=\s*['"]https?:\/\/(?![^'"]*(?:localhost|127\.0\.0\.1))[^'"]+['"](?![^>]*\bintegrity\s*=)/i,
    impact: 'If a third-party CDN is compromised, unverified scripts execute with full origin privileges.',
    remediation: 'Add integrity="sha384-..." and crossorigin="anonymous" attributes, or self-host the script.',
  },
  {
    id: 'web-tabnabbing',
    title: 'External target="_blank" link missing rel="noopener"',
    severity: 'low',
    category: 'Web & API Hardening',
    cwe: 'CWE-1022',
    owasp: 'OWASP-A05',
    toolName: 'Security Headers Inspector',
    pattern: /<a\b[^>]*target\s*=\s*['"]_blank['"](?![^>]*noopener)/i,
    impact: 'Older browser contexts can expose window.opener to linked third-party pages.',
    remediation: 'Add rel="noopener noreferrer" to external target="_blank" links.',
  },
];

const SEVERITY_WEIGHT: Record<FindingSeverity, number> = {
  critical: 22,
  high: 14,
  medium: 7,
  low: 3,
  info: 0,
};

export function countFindings(findings: ScanFinding[]): Record<FindingSeverity, number> {
  const counts: Record<FindingSeverity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
  };
  for (const f of findings) counts[f.severity] = (counts[f.severity] || 0) + 1;
  return counts;
}

export function scoreFindings(findings: ScanFinding[]): { score: number; grade: ScanReport['grade'] } {
  const penalty = findings.reduce((sum, f) => sum + SEVERITY_WEIGHT[f.severity], 0);
  const score = Math.max(0, Math.min(100, 100 - penalty));
  const grade: ScanReport['grade'] =
    score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F';
  return { score, grade };
}

export function runLocalStaticScan(content: string): ScanFinding[] {
  const lines = content.split(/\r?\n/);
  const findings: ScanFinding[] = [];
  const seen = new Set<string>();

  lines.forEach((lineText, idx) => {
    for (const rule of STATIC_RULES) {
      if (rule.pattern.test(lineText)) {
        const dedup = `${rule.id}:${idx + 1}`;
        if (seen.has(dedup)) continue;
        seen.add(dedup);
        findings.push({
          id: `st-${findings.length + 1}-${rule.id}`,
          severity: rule.severity,
          title: rule.title,
          category: rule.category,
          cwe: rule.cwe,
          owasp: rule.owasp,
          line: idx + 1,
          snippet: lineText.trim().slice(0, 140),
          impact: rule.impact,
          remediation: rule.remediation,
          toolName: rule.toolName,
          source: 'static',
        });
      }
    }
  });

  // Sort highest severity first
  const order: Record<FindingSeverity, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
  return findings.sort((a, b) => order[a.severity] - order[b.severity]);
}

const REPORTS_KEY = 'dhiyami-scan-reports';

export function loadScanReports(): ScanReport[] {
  try {
    const raw = JSON.parse(localStorage.getItem(REPORTS_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function saveScanReports(reports: ScanReport[]): void {
  try {
    localStorage.setItem(REPORTS_KEY, JSON.stringify(reports.slice(0, 40)));
  } catch {
    /* ignore storage quota */
  }
}

export function formatReportMarkdown(report: ScanReport): string {
  const lines: string[] = [
    `# Dhiyami Security & AI Audit Report`,
    ``,
    `- **Target:** ${report.targetName}`,
    `- **Agent:** ${report.agentName} (${report.domain === 'cyber' ? 'Cybersecurity' : 'AI / ML'})`,
    `- **Date:** ${new Date(report.createdAt).toLocaleString()}`,
    `- **Engine:** ${report.engine === 'ai+static' ? `Gemini AI + Static (${report.modelUsed || 'gemini-helium'})` : 'Local Static Engine'}`,
    `- **Score:** ${report.score}/100 (Grade **${report.grade}**)`,
    `- **Severity Summary:** Critical ${report.counts.critical} · High ${report.counts.high} · Medium ${report.counts.medium} · Low ${report.counts.low} · Info ${report.counts.info}`,
    `- **Tools Used:** ${report.toolsUsed.join(', ') || 'Default suite'}`,
    ``,
    `## Executive Summary`,
    report.summary,
    ``,
    `## Findings (${report.findings.length})`,
  ];

  if (!report.findings.length) {
    lines.push('No high-risk issues detected in the provided input.');
  } else {
    report.findings.forEach((f, idx) => {
      lines.push(
        ``,
        `### ${idx + 1}. [${f.severity.toUpperCase()}] ${f.title}`,
        `- **Category:** ${f.category}${f.cwe ? ` · **${f.cwe}**` : ''}${f.owasp ? ` · **${f.owasp}**` : ''}`,
        `- **Tool:** ${f.toolName}${f.line ? ` · **Line:** ${f.line}` : ''}`,
        ...(f.snippet ? [`- **Snippet:** \`${f.snippet}\``] : []),
        `- **Impact:** ${f.impact}`,
        `- **Remediation:** ${f.remediation}`,
      );
    });
  }

  if (report.recommendations.length) {
    lines.push('', '## Priority Recommendations');
    report.recommendations.forEach((r) => lines.push(`- ${r}`));
  }

  return lines.join('\n');
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
