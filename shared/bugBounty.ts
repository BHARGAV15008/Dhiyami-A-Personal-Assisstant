import type { SecurityFinding } from './rules';

export interface OpenSecurityStandard {
  id: string;
  title: string;
  publisher: string;
  category: 'Methodology' | 'API Security' | 'Verification' | 'Defensive Guides' | 'Standards' | 'Scoring';
  url: string;
  licenseNote: string;
  summary: string;
  keyTakeaways: string[];
  tags: string[];
}

export const OPEN_SECURITY_STANDARDS: OpenSecurityStandard[] = [
  {
    id: 'know-owasp-wstg',
    title: 'OWASP Web Security Testing Guide (WSTG v4.2)',
    publisher: 'OWASP Foundation',
    category: 'Methodology',
    url: 'https://owasp.org/www-project-web-security-testing-guide/',
    licenseNote: 'Free & open (CC BY-SA 4.0)',
    summary:
      'Industry-standard open methodology for authorized web application security reviews covering information gathering, auth/session controls, input validation, error handling, and reporting.',
    keyTakeaways: [
      'Confirm written scope, rate limits, and escalation contacts before reviewing any asset.',
      'Organize assessments systematically across configuration, identity, session, authorization, and cryptography controls.',
      'Pair every finding with clear business impact, root-cause CWE mapping, and reproducible verification criteria.',
    ],
    tags: ['owasp', 'wstg', 'pentest', 'methodology', 'web-security', 'open-standard'],
  },
  {
    id: 'know-owasp-api-top10',
    title: 'OWASP API Security Top 10 (2023)',
    publisher: 'OWASP Foundation',
    category: 'API Security',
    url: 'https://owasp.org/API-Security/editions/2023/en/0x11-t10/',
    licenseNote: 'Free & open (CC BY-SA 4.0)',
    summary:
      'Prioritized list of critical API risks including broken object-level authorization (BOLA), broken authentication, unrestricted resource consumption, SSRF, and unsafe inventory management.',
    keyTakeaways: [
      'Enforce object-level and function-level authorization checks server-side on every API route.',
      'Apply per-identity rate limits, response size caps, and pagination limits to prevent resource exhaustion.',
      'Validate outbound URL destinations against private/loopback IP ranges and restrict redirect handling.',
    ],
    tags: ['owasp', 'api', 'bola', 'ssrf', 'rate-limiting', 'bug-bounty', 'open-standard'],
  },
  {
    id: 'know-owasp-asvs',
    title: 'OWASP Application Security Verification Standard (ASVS)',
    publisher: 'OWASP Foundation',
    category: 'Verification',
    url: 'https://owasp.org/www-project-application-security-verification-standard/',
    licenseNote: 'Free & open (CC BY-SA 4.0)',
    summary:
      'Measurable defensive verification baseline organized into Levels 1–3 for validating authentication, session management, access control, validation, encoding, and logging.',
    keyTakeaways: [
      'Use Level 1 as a baseline for all web apps, Level 2 for sensitive data, and Level 3 for high-assurance systems.',
      'Map bug bounty findings and code-review fixes to concrete ASVS requirement IDs for regression tracking.',
      'Verify fixes with automated unit tests and server-side checks rather than client-side UI restrictions.',
    ],
    tags: ['owasp', 'asvs', 'verification', 'checklist', 'compliance', 'open-standard'],
  },
  {
    id: 'know-owasp-cheatsheets',
    title: 'OWASP Cheat Sheet Series',
    publisher: 'OWASP Foundation',
    category: 'Defensive Guides',
    url: 'https://cheatsheetseries.owasp.org/',
    licenseNote: 'Free & open (CC BY-SA 4.0)',
    summary:
      'Concise, actionable secure-coding reference guides for defending against CSRF, CORS misconfigurations, SSRF, insecure deserialization, session fixation, and injection weaknesses.',
    keyTakeaways: [
      'Prefer exact-origin allowlists for CORS and never combine wildcard Access-Control-Allow-Origin with credentials.',
      'Protect session cookies with Secure, HttpOnly, and SameSite=Lax/Strict attributes and rotate tokens on login.',
      'Use parameterized database queries, strict output encoding, and deny-by-default authorization.',
    ],
    tags: ['owasp', 'cheatsheet', 'cors', 'csrf', 'cookies', 'remediation', 'open-standard'],
  },
  {
    id: 'know-nist-800-115',
    title: 'NIST SP 800-115 — Technical Guide to Information Security Testing',
    publisher: 'NIST',
    category: 'Standards',
    url: 'https://csrc.nist.gov/publications/detail/sp/800-115/final',
    licenseNote: 'Public U.S. government publication',
    summary:
      'Structured framework for planning, authorizing, executing, analyzing, and reporting technical security assessments with minimal operational disruption.',
    keyTakeaways: [
      'Document Rules of Engagement (ROE), maintenance windows, and emergency stop contacts before testing.',
      'Balance automated policy checks with manual architectural and business-logic review.',
      'Deliver risk-ranked reports separating quick containment actions from long-term root-cause fixes.',
    ],
    tags: ['nist', 'sp-800-115', 'roe', 'authorization', 'reporting', 'open-standard'],
  },
  {
    id: 'know-mitre-cwe25',
    title: 'MITRE CWE Top 25 Most Dangerous Software Weaknesses',
    publisher: 'MITRE',
    category: 'Standards',
    url: 'https://cwe.mitre.org/top25/',
    licenseNote: 'Free public reference',
    summary:
      'Annual catalog of the most impactful root-cause software weaknesses (access control, injection, CSRF, path traversal, SSRF, hardcoded credentials) used for triage and remediation tracking.',
    keyTakeaways: [
      'Tag every security finding with a specific CWE identifier to spot recurring root-cause patterns across repos.',
      'Prioritize fixing systemic defect classes (e.g. missing authorization helpers) over one-off point patches.',
      'Pair CWE classification with regression unit tests to confirm weaknesses do not reappear.',
    ],
    tags: ['mitre', 'cwe', 'triage', 'bug-bounty', 'root-cause', 'open-standard'],
  },
  {
    id: 'know-first-cvss',
    title: 'FIRST CVSS v3.1 Specification Document',
    publisher: 'FIRST.org',
    category: 'Scoring',
    url: 'https://www.first.org/cvss/v3.1/specification-document',
    licenseNote: 'Free public specification',
    summary:
      'Official scoring reference for calculating CVSS v3.1 base metrics (Attack Vector, Complexity, Privileges, User Interaction, Scope, Confidentiality, Integrity, Availability).',
    keyTakeaways: [
      'Score based on realistic preconditions and verified impact rather than worst-case assumptions.',
      'Document why Scope is Changed vs Unchanged and calibrate Confidentiality/Integrity/Availability accurately.',
      'Pair CVSS base score with real business context (data sensitivity, exposure) when assigning fix SLAs.',
    ],
    tags: ['cvss', 'first', 'severity', 'scoring', 'sla', 'bug-bounty', 'open-standard'],
  },
  {
    id: 'know-owasp-llm-2025',
    title: 'OWASP Top 10 for LLM & Agentic Applications',
    publisher: 'OWASP GenAI Security Project',
    category: 'API Security',
    url: 'https://genai.owasp.org/llm-top-10/',
    licenseNote: 'Free & open (CC BY-SA 4.0)',
    summary:
      'Modern security standard addressing prompt injection, sensitive information disclosure, excessive agent agency, supply-chain risks, and vector/RAG poisoning in AI-enabled apps.',
    keyTakeaways: [
      'Isolate untrusted retrieved docs/tool outputs from privileged system instructions to reduce prompt injection risk.',
      'Enforce strict tool allowlists and human-in-the-loop approvals outside model prose (least agency).',
      'Audit embeddings, agent plugins, and external MCP/tool connectors with the same rigor as production APIs.',
    ],
    tags: ['owasp', 'llm', 'ai-security', 'agentic', 'rag', 'open-standard'],
  },
  {
    id: 'know-slsa-v1',
    title: 'SLSA v1.0 — Supply-Chain Levels for Software Artifacts',
    publisher: 'OpenSSF / Linux Foundation',
    category: 'Standards',
    url: 'https://slsa.dev/spec/v1.0/',
    licenseNote: 'Free & open (CC BY 4.0)',
    summary:
      'Industry framework for preventing software supply-chain tampering across source control, CI/CD builds, artifact signing, and reproducible provenance verification.',
    keyTakeaways: [
      'Pin dependencies by immutable digests/SHAs and maintain signed CycloneDX or SPDX SBOMs in CI.',
      'Run builds on ephemeral, isolated runners with signed provenance attestations.',
      'Verify artifact signatures and provenance before deploying containers or packages to production.',
    ],
    tags: ['slsa', 'sbom', 'supply-chain', 'cicd', 'devsecops', 'open-standard'],
  },
  {
    id: 'know-openssf-scorecard',
    title: 'OpenSSF Scorecard — Open Source Security Health',
    publisher: 'OpenSSF / Linux Foundation',
    category: 'Verification',
    url: 'https://scorecard.dev/',
    licenseNote: 'Free & open (Apache-2.0)',
    summary:
      'Automated open-source risk assessment checks covering branch protection, pinned dependencies, dangerous CI workflows, code review enforcement, and vulnerability disclosure policies.',
    keyTakeaways: [
      'Evaluate third-party packages for active maintenance, signed releases, and SECURITY.md disclosure contacts.',
      'Eliminate unpinned Actions/dependencies and overly permissive CI tokens before merging PRs.',
      'Combine Scorecard hygiene metrics with SBOM digest audits during bug-bounty and vendor reviews.',
    ],
    tags: ['openssf', 'scorecard', 'supply-chain', 'ci-security', 'dependencies', 'open-standard'],
  },
  {
    id: 'know-cis-k8s',
    title: 'CIS Kubernetes & Cloud-Native Security Benchmarks',
    publisher: 'Center for Internet Security (CIS)',
    category: 'Defensive Guides',
    url: 'https://www.cisecurity.org/benchmark/kubernetes',
    licenseNote: 'Free official benchmark download (registration)',
    summary:
      'Widely adopted hardening baseline for Kubernetes clusters, Pod Security Standards, RBAC least privilege, container non-root execution, read-only root filesystems, and network policies.',
    keyTakeaways: [
      'Block privileged pods, hostNetwork/hostPID, and privilege escalation via Pod Security Admission (Restricted).',
      'Enforce runAsNonRoot, readOnlyRootFilesystem, and explicit CPU/memory limits on production workloads.',
      'Disable automountServiceAccountToken on pods that do not call the Kubernetes API and segment namespaces with NetworkPolicies.',
    ],
    tags: ['kubernetes', 'docker', 'cis', 'cloud-native', 'hardening', 'open-standard'],
  },
];

export type ScopeStatus = 'in_scope' | 'out_of_scope' | 'unmatched';

export interface ScopeCheckResult {
  rawAsset: string;
  normalizedHost: string;
  pathname: string;
  status: ScopeStatus;
  matchedRule?: string;
  reason: string;
}

function parseAssetCandidate(raw: string): { host: string; pathname: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const u = new URL(withScheme);
    return {
      host: u.hostname.toLowerCase().replace(/\.$/, ''),
      pathname: u.pathname || '/',
    };
  } catch {
    return null;
  }
}

function matchScopePattern(host: string, pathname: string, rawPattern: string): boolean {
  const cleaned = rawPattern.trim().toLowerCase();
  if (!cleaned) return false;

  // Allow optional path suffix like example.com/api/* or *.example.com/v1
  const withoutScheme = cleaned.replace(/^https?:\/\//, '');
  const slashIdx = withoutScheme.indexOf('/');
  const hostPattern = (slashIdx >= 0 ? withoutScheme.slice(0, slashIdx) : withoutScheme).replace(/\.$/, '');
  const pathPattern = slashIdx >= 0 ? withoutScheme.slice(slashIdx) : '';

  let hostMatch = false;
  if (hostPattern.startsWith('*.')) {
    const suffix = hostPattern.slice(2);
    hostMatch = host === suffix || host.endsWith(`.${suffix}`);
  } else {
    hostMatch = host === hostPattern;
  }
  if (!hostMatch) return false;

  if (!pathPattern || pathPattern === '/' || pathPattern === '/*') return true;
  if (pathPattern.endsWith('*')) {
    return pathname.startsWith(pathPattern.slice(0, -1));
  }
  return pathname === pathPattern || pathname.startsWith(`${pathPattern}/`);
}

/**
 * Evaluates a candidate asset against program In-Scope and Out-of-Scope rules.
 * Out-of-scope rules always take precedence for authorized testing safety.
 */
export function evaluateAssetScope(params: {
  asset: string;
  inScopePatterns: string[];
  outOfScopePatterns: string[];
}): ScopeCheckResult {
  const parsed = parseAssetCandidate(params.asset);
  if (!parsed) {
    return {
      rawAsset: params.asset.trim(),
      normalizedHost: '',
      pathname: '',
      status: 'unmatched',
      reason: 'Could not parse hostname or URL.',
    };
  }

  for (const rule of params.outOfScopePatterns) {
    if (matchScopePattern(parsed.host, parsed.pathname, rule)) {
      return {
        rawAsset: params.asset.trim(),
        normalizedHost: parsed.host,
        pathname: parsed.pathname,
        status: 'out_of_scope',
        matchedRule: rule.trim(),
        reason: `Explicitly excluded by out-of-scope rule "${rule.trim()}". Do not test.`,
      };
    }
  }

  for (const rule of params.inScopePatterns) {
    if (matchScopePattern(parsed.host, parsed.pathname, rule)) {
      return {
        rawAsset: params.asset.trim(),
        normalizedHost: parsed.host,
        pathname: parsed.pathname,
        status: 'in_scope',
        matchedRule: rule.trim(),
        reason: `Matched authorized in-scope rule "${rule.trim()}".`,
      };
    }
  }

  return {
    rawAsset: params.asset.trim(),
    normalizedHost: parsed.host,
    pathname: parsed.pathname,
    status: 'unmatched',
    reason: 'Did not match any in-scope rule. Verify written authorization before reviewing.',
  };
}

export interface CorsCookieAuditReport {
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  cookiesReviewed: number;
  corsHeaderPresent: boolean;
  findings: SecurityFinding[];
  passed: string[];
}

/**
 * Passive defensive audit of pasted HTTP response headers focusing specifically
 * on CORS policy misconfigurations and Set-Cookie security flags.
 */
export function auditCorsAndCookies(rawHeaders: string): CorsCookieAuditReport {
  const lines = rawHeaders
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const singleHeaders = new Map<string, string>();
  const setCookies: string[] = [];

  for (const line of lines) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();
    if (key === 'set-cookie') setCookies.push(val);
    else singleHeaders.set(key, val);
  }

  const findings: SecurityFinding[] = [];
  const passed: string[] = [];
  let score = 100;

  const acao = singleHeaders.get('access-control-allow-origin') ?? '';
  const acac = (singleHeaders.get('access-control-allow-credentials') ?? '').toLowerCase();
  const acam = singleHeaders.get('access-control-allow-methods') ?? '';
  const acah = singleHeaders.get('access-control-allow-headers') ?? '';
  const vary = (singleHeaders.get('vary') ?? '').toLowerCase();
  const corsHeaderPresent = Boolean(acao || acac || acam || acah);

  if (corsHeaderPresent) {
    if (acao === '*' && acac === 'true') {
      score -= 35;
      findings.push({
        id: 'cors-wildcard-creds',
        severity: 'critical',
        title: 'Wildcard CORS combined with credentials',
        evidence: `Access-Control-Allow-Origin: ${acao} | Allow-Credentials: ${acac}`,
        fix: 'Replace "*" with an explicit allowlist of trusted origins and validate Origin strictly server-side.',
      });
    } else if (acao.toLowerCase() === 'null') {
      score -= 28;
      findings.push({
        id: 'cors-null-origin',
        severity: 'high',
        title: 'CORS trusts the "null" origin',
        evidence: `Access-Control-Allow-Origin: ${acao}`,
        fix: 'Remove "null" from allowed origins; sandboxed iframes and local files can produce a null Origin header.',
      });
    } else if (acao === '*') {
      score -= 10;
      findings.push({
        id: 'cors-wildcard',
        severity: 'low',
        title: 'Wildcard CORS allows any origin to read responses',
        evidence: `Access-Control-Allow-Origin: *`,
        fix: 'Keep "*" only for strictly public, unauthenticated assets. Use an explicit origin allowlist for sensitive APIs.',
      });
    } else if (acao) {
      passed.push(`CORS restricts origin to "${acao}".`);
      if (!vary.includes('origin')) {
        score -= 8;
        findings.push({
          id: 'cors-missing-vary',
          severity: 'low',
          title: 'Dynamic CORS origin response missing Vary: Origin',
          evidence: `Access-Control-Allow-Origin: ${acao} (no Vary: Origin header)`,
          fix: 'Add "Vary: Origin" so CDNs and shared caches do not serve one origin\'s CORS response to another.',
        });
      } else {
        passed.push('Vary: Origin header is set for cache safety.');
      }
    }

    if (acah === '*') {
      score -= 10;
      findings.push({
        id: 'cors-wildcard-headers',
        severity: 'medium',
        title: 'Access-Control-Allow-Headers uses wildcard (*)',
        evidence: `Access-Control-Allow-Headers: ${acah}`,
        fix: 'Explicitly allow only required request headers (e.g., Content-Type, Authorization).',
      });
    }

    if (acam === '*' || /\b(DELETE|PUT|PATCH)\b/i.test(acam)) {
      if (acao === '*' || acao.toLowerCase() === 'null') {
        score -= 15;
        findings.push({
          id: 'cors-broad-methods',
          severity: 'high',
          title: 'State-changing HTTP methods allowed with permissive CORS origin',
          evidence: `Allow-Methods: ${acam} | Allow-Origin: ${acao}`,
          fix: 'Limit Allow-Methods to minimum required verbs and strictly restrict Allow-Origin to trusted domains.',
        });
      }
    }
  } else {
    passed.push('No permissive CORS response headers detected.');
  }

  for (let i = 0; i < setCookies.length; i++) {
    const raw = setCookies[i];
    const parts = raw.split(';').map((p) => p.trim());
    const nameValue = parts[0] || '';
    const cookieName = nameValue.split('=')[0]?.trim() || `cookie_${i + 1}`;
    const attrs = parts.slice(1).map((a) => a.toLowerCase());
    const hasSecure = attrs.includes('secure');
    const hasHttpOnly = attrs.includes('httponly');
    const sameSiteAttr = attrs.find((a) => a.startsWith('samesite='));
    const domainAttr = attrs.find((a) => a.startsWith('domain='));
    const pathAttr = attrs.find((a) => a.startsWith('path='));

    if (!hasSecure) {
      score -= 12;
      findings.push({
        id: `cookie-secure-${i}`,
        severity: 'medium',
        title: `Cookie "${cookieName}" missing Secure flag`,
        evidence: `Set-Cookie: ${raw.slice(0, 140)}`,
        fix: 'Add the Secure attribute so the cookie is sent exclusively over HTTPS.',
      });
    }
    if (!hasHttpOnly) {
      score -= 12;
      findings.push({
        id: `cookie-httponly-${i}`,
        severity: 'medium',
        title: `Cookie "${cookieName}" missing HttpOnly flag`,
        evidence: `Set-Cookie: ${raw.slice(0, 140)}`,
        fix: 'Add the HttpOnly attribute on session/auth cookies to block JavaScript access via document.cookie.',
      });
    }
    if (!sameSiteAttr) {
      score -= 8;
      findings.push({
        id: `cookie-samesite-${i}`,
        severity: 'medium',
        title: `Cookie "${cookieName}" missing SameSite attribute`,
        evidence: `Set-Cookie: ${raw.slice(0, 140)}`,
        fix: 'Set SameSite=Lax (or Strict for high-sensitivity cookies) to reduce CSRF exposure.',
      });
    } else if (sameSiteAttr === 'samesite=none' && !hasSecure) {
      score -= 15;
      findings.push({
        id: `cookie-samesite-none-${i}`,
        severity: 'high',
        title: `Cookie "${cookieName}" sets SameSite=None without Secure`,
        evidence: `Set-Cookie: ${raw.slice(0, 140)}`,
        fix: 'Modern browsers reject SameSite=None without Secure; add Secure or switch to SameSite=Lax.',
      });
    }
    if (cookieName.startsWith('__Host-')) {
      if (!hasSecure || domainAttr || pathAttr !== 'path=/') {
        score -= 10;
        findings.push({
          id: `cookie-host-prefix-${i}`,
          severity: 'medium',
          title: `Cookie "${cookieName}" violates __Host- prefix requirements`,
          evidence: `Set-Cookie: ${raw.slice(0, 140)}`,
          fix: '__Host- cookies must specify Secure, Path=/, and omit the Domain attribute.',
        });
      } else {
        passed.push(`Cookie "${cookieName}" complies with __Host- prefix rules.`);
      }
    }
    if (hasSecure && hasHttpOnly && sameSiteAttr && sameSiteAttr !== 'samesite=none') {
      passed.push(`Cookie "${cookieName}" sets Secure, HttpOnly, and ${sameSiteAttr.split('=')[1]}.`);
    }
  }

  const finalScore = Math.max(0, Math.min(100, score));
  const grade: CorsCookieAuditReport['grade'] =
    finalScore >= 90 ? 'A' : finalScore >= 80 ? 'B' : finalScore >= 65 ? 'C' : finalScore >= 50 ? 'D' : 'F';

  return {
    score: finalScore,
    grade,
    cookiesReviewed: setCookies.length,
    corsHeaderPresent,
    findings,
    passed,
  };
}

export interface BugBountyReportInput {
  title: string;
  asset: string;
  category: string;
  cvssVector: string;
  summary: string;
  impact: string;
  verificationNotes: string;
  remediation: string;
  retestCriteria: string;
}

export interface ReportReadinessResult {
  score: number;
  grade: 'Ready' | 'Needs polish' | 'Incomplete';
  missing: string[];
  checksPassed: string[];
}

export function gradeFindingReport(
  input: BugBountyReportInput,
  scopeStatus?: ScopeStatus
): ReportReadinessResult {
  let score = 0;
  const missing: string[] = [];
  const checksPassed: string[] = [];

  if (input.title.trim().length >= 10) {
    score += 12;
    checksPassed.push('Clear descriptive title.');
  } else {
    missing.push('Add a descriptive title (at least 10 characters).');
  }

  if (scopeStatus === 'in_scope') {
    score += 18;
    checksPassed.push('Asset verified in scope.');
  } else if (scopeStatus === 'out_of_scope') {
    missing.push('Asset matches an OUT-OF-SCOPE rule — do not submit.');
  } else {
    score += 4;
    missing.push('Verify target asset against program in-scope rules.');
  }

  if (input.category.trim().length >= 4) {
    score += 10;
    checksPassed.push('Weakness category (CWE/OWASP) tagged.');
  } else {
    missing.push('Select or enter a CWE/OWASP weakness category.');
  }

  if (input.summary.trim().length >= 30) {
    score += 12;
    checksPassed.push('Technical summary included.');
  } else {
    missing.push('Expand summary with concise root-cause context (30+ chars).');
  }

  if (input.impact.trim().length >= 30) {
    score += 16;
    checksPassed.push('Business/security impact articulated.');
  } else {
    missing.push('Explain concrete security or business impact (30+ chars).');
  }

  if (input.verificationNotes.trim().length >= 25) {
    score += 12;
    checksPassed.push('Non-destructive verification notes provided.');
  } else {
    missing.push('Add safe, minimal verification notes or observed evidence.');
  }

  if (input.remediation.trim().length >= 25) {
    score += 12;
    checksPassed.push('Actionable remediation guidance provided.');
  } else {
    missing.push('Include concrete defensive remediation steps.');
  }

  if (input.retestCriteria.trim().length >= 15) {
    score += 8;
    checksPassed.push('Retest verification criteria defined.');
  } else {
    missing.push('Add clear criteria to confirm the fix during retest.');
  }

  const finalScore = Math.max(0, Math.min(100, score));
  const grade: ReportReadinessResult['grade'] =
    scopeStatus === 'out_of_scope'
      ? 'Incomplete'
      : finalScore >= 82
        ? 'Ready'
        : finalScore >= 55
          ? 'Needs polish'
          : 'Incomplete';

  return { score: finalScore, grade, missing, checksPassed };
}

export function buildBugBountyMarkdownReport(params: {
  input: BugBountyReportInput;
  scope: ScopeCheckResult;
  cvssScore: number;
  cvssSeverity: string;
  readiness: ReportReadinessResult;
}): string {
  const { input, scope, cvssScore, cvssSeverity, readiness } = params;
  const dateStr = new Date().toISOString().slice(0, 10);
  return [
    `# Security Finding: ${input.title.trim() || 'Untitled Finding'}`,
    '',
    `| Field | Value |`,
    `| --- | --- |`,
    `| Date | ${dateStr} |`,
    `| Affected Asset | \`${input.asset.trim() || 'unspecified'}\` |`,
    `| Scope Check | **${scope.status.toUpperCase()}** (${scope.reason}) |`,
    `| Weakness Category | ${input.category.trim() || 'Unclassified'} |`,
    `| Severity | **${cvssSeverity.toUpperCase()}** (CVSS v3.1: ${cvssScore.toFixed(1)}) |`,
    `| CVSS Vector | \`${input.cvssVector.trim()}\` |`,
    `| Report Readiness | ${readiness.score}/100 (${readiness.grade}) |`,
    '',
    '## Summary',
    input.summary.trim() || '_No summary provided._',
    '',
    '## Security & Business Impact',
    input.impact.trim() || '_No impact description provided._',
    '',
    '## Safe Verification Notes',
    input.verificationNotes.trim() || '_Add minimal, non-destructive verification evidence._',
    '',
    '## Recommended Remediation',
    input.remediation.trim() || '_Add concrete defensive fix recommendations._',
    '',
    '## Retest Criteria',
    input.retestCriteria.trim() || '_Define observable conditions confirming remediation._',
    '',
    '---',
    '_Prepared responsibly for authorized defensive triage and remediation._',
  ].join('\n');
}
