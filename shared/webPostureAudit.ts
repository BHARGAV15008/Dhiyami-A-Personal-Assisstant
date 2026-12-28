import { auditHttpHeaders, type HeaderAuditReport } from './rules';
import { scrubSensitiveInput } from './safetyShield';

export type WebFindingSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export interface WebPostureFinding {
  id: string;
  severity: WebFindingSeverity;
  category:
    | 'transport'
    | 'headers'
    | 'cookies'
    | 'cors'
    | 'html_hygiene'
    | 'supply_chain'
    | 'exposure'
    | 'disclosure';
  cwe?: string;
  owasp?: string;
  title: string;
  evidence: string;
  fix: string;
}

export interface CookieAuditItem {
  name: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite: string | null;
  domain: string | null;
  path: string | null;
  issues: string[];
}

export interface WebPostureSnapshot {
  requestedUrl: string;
  finalUrl: string;
  statusCode: number;
  redirectChain: string[];
  contentType: string;
  headers: Record<string, string>;
  setCookieHeaders: string[];
  bodyHtml: string;
  bodyTruncated?: boolean;
  securityTxt?: {
    found: boolean;
    status?: number;
    hasContact?: boolean;
    expires?: string | null;
    expired?: boolean;
    snippet?: string;
  };
  robotsTxt?: {
    found: boolean;
    status?: number;
    sensitivePaths: string[];
    snippet?: string;
  };
  durationMs: number;
  checkedAt?: string;
}

export interface WebPostureReport {
  mode: 'passive_posture_only';
  targetUrl: string;
  finalUrl: string;
  statusCode: number;
  redirectChain: string[];
  checkedAt: string;
  durationMs: number;
  overallScore: number;
  overallGrade: 'A' | 'B' | 'C' | 'D' | 'F';
  riskLevel: 'clean' | 'low' | 'medium' | 'high' | 'critical';
  findingCounts: Record<WebFindingSeverity, number>;
  headerAudit: HeaderAuditReport;
  cookies: CookieAuditItem[];
  findings: WebPostureFinding[];
  passed: string[];
  securityTxt?: WebPostureSnapshot['securityTxt'];
  robotsTxt?: WebPostureSnapshot['robotsTxt'];
  markdownReport: string;
}

const SEVERITY_RANK: Record<WebFindingSeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

const SEVERITY_PENALTY: Record<WebFindingSeverity, number> = {
  critical: 24,
  high: 14,
  medium: 7,
  low: 3,
  info: 0,
};

function sanitizeEvidence(raw: string, maxLen = 160): string {
  const scrubbed = scrubSensitiveInput(raw.replace(/\s+/g, ' ').trim()).sanitized;
  if (scrubbed.length <= maxLen) return scrubbed;
  return `${scrubbed.slice(0, maxLen - 1)}…`;
}

export function scoreToGrade(score: number): 'A' | 'B' | 'C' | 'D' | 'F' {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 55) return 'D';
  return 'F';
}

function gradeToRisk(
  counts: Record<WebFindingSeverity, number>,
  score: number
): 'clean' | 'low' | 'medium' | 'high' | 'critical' {
  if (counts.critical > 0 || score < 40) return 'critical';
  if (counts.high >= 2 || score < 60) return 'high';
  if (counts.high >= 1 || counts.medium >= 2 || score < 78) return 'medium';
  if (counts.medium >= 1 || counts.low >= 1 || score < 95) return 'low';
  return 'clean';
}

export function parseSetCookieHeaders(rawCookies: string[]): CookieAuditItem[] {
  return rawCookies
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(';').map((p) => p.trim());
      const [nameVal, ...attrs] = parts;
      const eq = nameVal.indexOf('=');
      const name = (eq > 0 ? nameVal.slice(0, eq) : nameVal).trim() || 'unnamed';
      let secure = false;
      let httpOnly = false;
      let sameSite: string | null = null;
      let domain: string | null = null;
      let path: string | null = null;

      for (const attr of attrs) {
        const low = attr.toLowerCase();
        if (low === 'secure') secure = true;
        else if (low === 'httponly') httpOnly = true;
        else if (low.startsWith('samesite=')) sameSite = attr.slice(9).trim();
        else if (low.startsWith('domain=')) domain = attr.slice(7).trim();
        else if (low.startsWith('path=')) path = attr.slice(5).trim();
      }

      const issues: string[] = [];
      const looksSensitive = /(sess|sid|auth|token|jwt|login|csrf|xsrf|id)/i.test(name);
      if (!secure) issues.push('Missing Secure flag');
      if (!httpOnly && !/(csrf|xsrf)/i.test(name)) issues.push('Missing HttpOnly flag');
      if (!sameSite) issues.push('Missing SameSite attribute');
      else if (sameSite.toLowerCase() === 'none' && !secure) {
        issues.push('SameSite=None requires Secure');
      }
      if (domain && domain.startsWith('.')) {
        issues.push(`Broad wildcard Domain (${domain})`);
      }
      if (looksSensitive && !name.startsWith('__Host-') && !name.startsWith('__Secure-')) {
        issues.push('Consider __Host- or __Secure- cookie prefix for sensitive cookies');
      }

      return { name, secure, httpOnly, sameSite, domain, path, issues };
    });
}

export function extractRobotsSensitivePaths(robotsText: string): string[] {
  const interesting = /(admin|wp-admin|backup|bak|debug|config|internal|private|secret|staging|dev|api\/internal|phpmyadmin|graphql|swagger|openapi|metrics|actuator|\.env|\.git)/i;
  const found = new Set<string>();
  for (const rawLine of robotsText.split(/\r?\n/)) {
    const line = rawLine.trim();
    const match = line.match(/^disallow:\s*(.+)$/i);
    if (!match) continue;
    const pathVal = match[1].trim();
    if (pathVal && interesting.test(pathVal)) {
      found.add(pathVal.slice(0, 80));
    }
  }
  return Array.from(found).slice(0, 12);
}

/**
 * Pure, deterministic passive security posture analyzer for a single HTTP response snapshot.
 * Strictly defensive: never crafts exploit payloads, never probes hidden routes, never mutates state.
 */
export function analyzeWebPostureSnapshot(snapshot: WebPostureSnapshot): WebPostureReport {
  const checkedAt = snapshot.checkedAt || new Date().toISOString();
  const findings: WebPostureFinding[] = [];
  const passed: string[] = [];

  const lowerHeaders: Record<string, string> = {};
  const rawHeaderLines: string[] = [];
  for (const [k, v] of Object.entries(snapshot.headers)) {
    const lk = k.toLowerCase();
    lowerHeaders[lk] = v;
    if (lk !== 'set-cookie') {
      rawHeaderLines.push(`${k}: ${v}`);
    }
  }

  // 1. Transport & redirect posture
  let requestedProto = 'https:';
  let finalProto = 'https:';
  try {
    requestedProto = new URL(snapshot.requestedUrl).protocol;
  } catch {
    // keep default
  }
  try {
    finalProto = new URL(snapshot.finalUrl).protocol;
  } catch {
    // keep default
  }

  if (finalProto !== 'https:') {
    findings.push({
      id: 'transport-http-only',
      severity: 'high',
      category: 'transport',
      cwe: 'CWE-319',
      owasp: 'A02:2021 Cryptographic Failures',
      title: 'Page served over unencrypted HTTP',
      evidence: sanitizeEvidence(snapshot.finalUrl),
      fix: 'Enable TLS (HTTPS) with a valid certificate and redirect all HTTP traffic with HTTP 301 to HTTPS.',
    });
  } else if (requestedProto === 'http:' && finalProto === 'https:') {
    passed.push('Plain HTTP URL automatically redirects to HTTPS');
  } else {
    passed.push('Primary page is served over HTTPS');
  }

  // 2. Reuse Dhiyami's existing deterministic HTTP header auditor
  const headerAudit = auditHttpHeaders(rawHeaderLines.join('\n'));
  for (const hf of headerAudit.findings) {
    const cat: WebPostureFinding['category'] = hf.id.includes('cors')
      ? 'cors'
      : hf.id.includes('server') || hf.id.includes('powered')
        ? 'disclosure'
        : 'headers';
    const cwe =
      hf.id.includes('hsts')
        ? 'CWE-319'
        : hf.id.includes('csp')
          ? 'CWE-693'
          : hf.id.includes('cors')
            ? 'CWE-942'
            : hf.id.includes('frame')
              ? 'CWE-1021'
              : 'CWE-693';
    findings.push({
      id: `hdr-${hf.id}`,
      severity: hf.severity,
      category: cat,
      cwe,
      owasp: cat === 'cors' ? 'A05:2021 Security Misconfiguration' : 'A05:2021 Security Misconfiguration',
      title: hf.title,
      evidence: sanitizeEvidence(hf.evidence),
      fix: hf.fix,
    });
  }
  for (const p of headerAudit.passed) passed.push(p);

  // Additional modern cross-origin isolation & caching headers
  if (!lowerHeaders['cross-origin-opener-policy']) {
    findings.push({
      id: 'hdr-coop-missing',
      severity: 'low',
      category: 'headers',
      cwe: 'CWE-693',
      owasp: 'A05:2021 Security Misconfiguration',
      title: 'Missing Cross-Origin-Opener-Policy (COOP)',
      evidence: 'Header not present',
      fix: 'Set Cross-Origin-Opener-Policy: same-origin to isolate top-level browsing context against cross-origin window leaks.',
    });
  } else {
    passed.push('Cross-Origin-Opener-Policy header present');
  }

  if (!lowerHeaders['cross-origin-resource-policy']) {
    findings.push({
      id: 'hdr-corp-missing',
      severity: 'info',
      category: 'headers',
      cwe: 'CWE-693',
      title: 'Consider setting Cross-Origin-Resource-Policy (CORP)',
      evidence: 'Header not present',
      fix: 'Set Cross-Origin-Resource-Policy: same-origin (or same-site) on private/HTML responses.',
    });
  }

  const acao = lowerHeaders['access-control-allow-origin'];
  if (acao && acao !== '*' && !/\borigin\b/i.test(lowerHeaders['vary'] || '')) {
    findings.push({
      id: 'cors-missing-vary-origin',
      severity: 'low',
      category: 'cors',
      cwe: 'CWE-942',
      owasp: 'A05:2021 Security Misconfiguration',
      title: 'Dynamic CORS origin header missing Vary: Origin',
      evidence: sanitizeEvidence(`Access-Control-Allow-Origin: ${acao}`),
      fix: 'Add Vary: Origin whenever Access-Control-Allow-Origin is echoed or restricted per origin to prevent cache poisoning.',
    });
  }

  // 3. Cookies audit
  const cookies = parseSetCookieHeaders(snapshot.setCookieHeaders);
  for (const ck of cookies) {
    if (!ck.secure) {
      findings.push({
        id: `cookie-insecure-${ck.name}`,
        severity: /(sess|sid|auth|token|jwt|login)/i.test(ck.name) ? 'high' : 'medium',
        category: 'cookies',
        cwe: 'CWE-614',
        owasp: 'A02:2021 Cryptographic Failures',
        title: `Cookie "${ck.name}" missing Secure flag`,
        evidence: sanitizeEvidence(`Set-Cookie: ${ck.name}=***`),
        fix: 'Add the Secure attribute so the browser only transmits this cookie over HTTPS.',
      });
    }
    if (!ck.httpOnly && !/(csrf|xsrf)/i.test(ck.name)) {
      findings.push({
        id: `cookie-no-httponly-${ck.name}`,
        severity: /(sess|sid|auth|token|jwt|login)/i.test(ck.name) ? 'high' : 'medium',
        category: 'cookies',
        cwe: 'CWE-1004',
        owasp: 'A07:2021 Identification & Authentication Failures',
        title: `Cookie "${ck.name}" missing HttpOnly flag`,
        evidence: sanitizeEvidence(`Set-Cookie: ${ck.name}=***`),
        fix: 'Add the HttpOnly attribute to prevent client-side JavaScript from reading authentication/session cookies.',
      });
    }
    if (!ck.sameSite) {
      findings.push({
        id: `cookie-no-samesite-${ck.name}`,
        severity: 'medium',
        category: 'cookies',
        cwe: 'CWE-352',
        owasp: 'A01:2021 Broken Access Control',
        title: `Cookie "${ck.name}" missing SameSite attribute`,
        evidence: sanitizeEvidence(`Set-Cookie: ${ck.name}=***`),
        fix: 'Set SameSite=Lax (or Strict for sensitive actions) to mitigate cross-site request forgery.',
      });
    }
    if (ck.domain && ck.domain.startsWith('.')) {
      findings.push({
        id: `cookie-broad-domain-${ck.name}`,
        severity: 'low',
        category: 'cookies',
        cwe: 'CWE-565',
        title: `Cookie "${ck.name}" uses broad wildcard Domain (${ck.domain})`,
        evidence: sanitizeEvidence(`Domain=${ck.domain}`),
        fix: 'Omit Domain unless subdomain sharing is strictly required so cookies stay host-only.',
      });
    }
  }
  if (cookies.length > 0 && cookies.every((c) => c.secure && c.sameSite)) {
    passed.push(`All ${cookies.length} response cookie(s) set Secure and SameSite`);
  }

  // 4. Passive HTML / client-side defensive hygiene
  const isHtml =
    snapshot.contentType.includes('text/html') ||
    /<!doctype html|<html[\s>]/i.test(snapshot.bodyHtml.slice(0, 1024));
  const html = isHtml ? snapshot.bodyHtml : '';

  if (html) {
    let originHost = '';
    try {
      originHost = new URL(snapshot.finalUrl).hostname.toLowerCase();
    } catch {
      originHost = '';
    }

    // 4a. Mixed content subresources on HTTPS page
    if (finalProto === 'https:') {
      const mixedMatches = html.match(/<(?:script|img|link|iframe|video|audio|source)\b[^>]*\b(?:src|href)=["']http:\/\/[^"']+["']/gi) || [];
      if (mixedMatches.length > 0) {
        findings.push({
          id: 'html-mixed-content',
          severity: 'medium',
          category: 'transport',
          cwe: 'CWE-319',
          owasp: 'A02:2021 Cryptographic Failures',
          title: `Detected ${mixedMatches.length} mixed-content HTTP subresource reference(s)`,
          evidence: sanitizeEvidence(mixedMatches[0] ?? ''),
          fix: 'Switch all script, stylesheet, image, and iframe URLs to HTTPS or relative paths.',
        });
      }
    }

    // 4b. External scripts without Subresource Integrity (SRI)
    const scriptTags = html.match(/<script\b[^>]*\bsrc=["']https?:\/\/[^"']+["'][^>]*>/gi) || [];
    const missingSri: string[] = [];
    for (const tag of scriptTags) {
      const srcMatch = tag.match(/\bsrc=["'](https?:\/\/[^"']+)["']/i);
      if (!srcMatch) continue;
      let scriptHost = '';
      try {
        scriptHost = new URL(srcMatch[1]).hostname.toLowerCase();
      } catch {
        continue;
      }
      if (scriptHost && originHost && scriptHost !== originHost && !/\bintegrity=/i.test(tag)) {
        missingSri.push(srcMatch[1]);
      }
    }
    if (missingSri.length > 0) {
      findings.push({
        id: 'supply-chain-missing-sri',
        severity: 'medium',
        category: 'supply_chain',
        cwe: 'CWE-353',
        owasp: 'A08:2021 Software & Data Integrity Failures',
        title: `${missingSri.length} third-party script(s) missing Subresource Integrity (SRI)`,
        evidence: sanitizeEvidence(missingSri.slice(0, 2).join(', ')),
        fix: 'Add integrity="sha384-..." and crossorigin="anonymous" on pinned CDN scripts, or self-host trusted bundles.',
      });
    } else if (scriptTags.length > 0) {
      passed.push('External scripts either self-hosted or include SRI integrity attributes');
    }

    // 4c. target="_blank" missing rel="noopener"
    const blankLinks = html.match(/<a\b[^>]*\btarget=["']_blank["'][^>]*>/gi) || [];
    const unsafeBlank = blankLinks.filter((tag) => !/\brel=["'][^"']*noopener/i.test(tag));
    if (unsafeBlank.length > 0) {
      findings.push({
        id: 'html-tabnabbing-blank',
        severity: 'low',
        category: 'html_hygiene',
        cwe: 'CWE-1022',
        owasp: 'A05:2021 Security Misconfiguration',
        title: `${unsafeBlank.length} target="_blank" link(s) missing rel="noopener noreferrer"`,
        evidence: sanitizeEvidence(unsafeBlank[0]),
        fix: 'Add rel="noopener noreferrer" to external target="_blank" links for defense-in-depth.',
      });
    }

    // 4d. Insecure forms (http action or password over GET)
    const formTags = html.match(/<form\b[\s\S]*?<\/form>/gi) || [];
    for (const form of formTags) {
      const openMatch = form.match(/<form\b[^>]*>/i)?.[0] || '';
      const hasPassword = /<input\b[^>]*\btype=["']password["']/i.test(form);
      const actionMatch = openMatch.match(/\baction=["']([^"']+)["']/i);
      const methodMatch = openMatch.match(/\bmethod=["']([^"']+)["']/i);
      const method = (methodMatch?.[1] || 'get').toLowerCase();
      if (actionMatch && /^http:\/\//i.test(actionMatch[1])) {
        findings.push({
          id: 'html-form-http-action',
          severity: hasPassword ? 'critical' : 'high',
          category: 'transport',
          cwe: 'CWE-319',
          owasp: 'A02:2021 Cryptographic Failures',
          title: 'HTML form submits data over unencrypted HTTP',
          evidence: sanitizeEvidence(openMatch),
          fix: 'Change the form action URL to HTTPS so submitted credentials and user data remain encrypted in transit.',
        });
      }
      if (hasPassword && method === 'get') {
        findings.push({
          id: 'html-password-get-form',
          severity: 'critical',
          category: 'html_hygiene',
          cwe: 'CWE-598',
          owasp: 'A07:2021 Identification & Authentication Failures',
          title: 'Password input inside GET form (exposes credentials in URL/logs)',
          evidence: sanitizeEvidence(openMatch),
          fix: 'Set method="POST" on all login/password forms and ensure credentials are never sent in query strings.',
        });
      }
    }

    // 4e. Inline event handlers & excessive inline scripts (weakens CSP)
    const inlineEventMatches = html.match(/\son(?:click|load|error|mouseover|submit|keyup|keydown)=["']/gi) || [];
    if (inlineEventMatches.length > 0) {
      findings.push({
        id: 'html-inline-handlers',
        severity: 'low',
        category: 'html_hygiene',
        cwe: 'CWE-79',
        owasp: 'A03:2021 Injection',
        title: `Found ${inlineEventMatches.length} inline DOM event handler(s)`,
        evidence: sanitizeEvidence(inlineEventMatches.slice(0, 3).join(', ')),
        fix: 'Move event listeners into external bundled JS modules so you can drop "unsafe-inline" from CSP.',
      });
    }

    // 4f. Meta generator version disclosure
    const genMatch = html.match(/<meta\b[^>]*name=["']generator["'][^>]*content=["']([^"']+)["'][^>]*>/i);
    if (genMatch?.[1]) {
      findings.push({
        id: 'disclosure-meta-generator',
        severity: 'info',
        category: 'disclosure',
        cwe: 'CWE-200',
        title: 'HTML meta generator exposes platform/version',
        evidence: sanitizeEvidence(genMatch[1]),
        fix: 'Strip the generator meta tag in production builds to minimize unnecessary stack fingerprinting.',
      });
    }

    // 4g. Potential exposed secrets/tokens accidentally rendered in public HTML (always redacted!)
    const secretHit = scrubSensitiveInput(html);
    if (secretHit.redactedCount > 0) {
      findings.push({
        id: 'exposure-html-secret-pattern',
        severity: 'critical',
        category: 'exposure',
        cwe: 'CWE-798',
        owasp: 'A02:2021 Cryptographic Failures',
        title: `Possible credential/token pattern detected in public HTML (${secretHit.redactedCount} redacted)`,
        evidence: `Redacted categories: ${secretHit.categories.join(', ')}`,
        fix: 'Rotate any accidentally exposed key immediately and move private API keys strictly server-side.',
      });
    }

    // 4h. Debug/TODO hints in HTML comments
    const debugComments = (html.match(/<!--[\s\S]*?-->/g) || []).filter((c) =>
      /(TODO|FIXME|DEBUG|staging|admin password|internal api|secret|token|apikey)/i.test(c)
    );
    if (debugComments.length > 0) {
      findings.push({
        id: 'disclosure-html-comments',
        severity: 'low',
        category: 'disclosure',
        cwe: 'CWE-615',
        title: `Found ${debugComments.length} HTML comment(s) with internal/debug keywords`,
        evidence: sanitizeEvidence(debugComments[0], 110),
        fix: 'Strip developer comments from production HTML templates during the build step.',
      });
    }
  }

  // 5. Passive /.well-known/security.txt & /robots.txt notes
  if (snapshot.securityTxt) {
    if (!snapshot.securityTxt.found) {
      findings.push({
        id: 'exposure-no-security-txt',
        severity: 'info',
        category: 'disclosure',
        title: 'Missing /.well-known/security.txt (RFC 9116)',
        evidence: 'Not published on target origin',
        fix: 'Publish /.well-known/security.txt with Contact and Expires fields so researchers can report issues responsibly.',
      });
    } else if (snapshot.securityTxt.expired) {
      findings.push({
        id: 'disclosure-expired-security-txt',
        severity: 'low',
        category: 'disclosure',
        title: 'security.txt Expires date is in the past',
        evidence: sanitizeEvidence(snapshot.securityTxt.expires || 'expired'),
        fix: 'Update the Expires field in /.well-known/security.txt (recommended within 12 months).',
      });
    } else {
      passed.push('Valid /.well-known/security.txt is published');
    }
  }

  if (snapshot.robotsTxt?.found && snapshot.robotsTxt.sensitivePaths.length > 0) {
    findings.push({
      id: 'disclosure-robots-sensitive-paths',
      severity: 'info',
      category: 'disclosure',
      cwe: 'CWE-200',
      title: `robots.txt lists ${snapshot.robotsTxt.sensitivePaths.length} sensitive-looking Disallow path(s)`,
      evidence: sanitizeEvidence(snapshot.robotsTxt.sensitivePaths.slice(0, 4).join(', ')),
      fix: 'Remember robots.txt is public; enforce real server-side authentication on admin/internal routes rather than relying on Disallow.',
    });
  }

  // Deduplicate & sort findings by severity
  const seen = new Set<string>();
  const uniqueFindings = findings
    .filter((f) => {
      if (seen.has(f.id)) return false;
      seen.add(f.id);
      return true;
    })
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);

  const counts: Record<WebFindingSeverity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
  };
  let score = 100;
  for (const f of uniqueFindings) {
    counts[f.severity]++;
    score -= SEVERITY_PENALTY[f.severity];
  }
  const overallScore = Math.max(0, Math.min(100, score));
  const overallGrade = scoreToGrade(overallScore);
  const riskLevel = gradeToRisk(counts, overallScore);

  const lines: string[] = [
    `# Authorized Passive Website Security Posture Report`,
    '',
    `- **Target:** \`${snapshot.requestedUrl}\``,
    `- **Final URL:** \`${snapshot.finalUrl}\` (HTTP ${snapshot.statusCode})`,
    `- **Checked:** ${checkedAt}`,
    `- **Scan Mode:** Strictly passive defensive review (no exploit payloads, no fuzzing, no brute force, no active probing)`,
    `- **Overall Score:** **${overallScore}/100 (Grade ${overallGrade})** · Risk: **${riskLevel.toUpperCase()}**`,
    `- **Findings:** ${counts.critical} Critical · ${counts.high} High · ${counts.medium} Medium · ${counts.low} Low · ${counts.info} Info`,
    '',
  ];

  if (snapshot.redirectChain.length > 0) {
    lines.push(`**Redirect chain:** ${snapshot.redirectChain.map((u) => `\`${u}\``).join(' → ')}`, '');
  }

  if (uniqueFindings.length > 0) {
    lines.push('## Prioritized Findings', '');
    lines.push('| Severity | Finding | Category | Reference | Evidence | Remediation |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const f of uniqueFindings) {
      const ref = [f.cwe, f.owasp?.split(' ')[0]].filter(Boolean).join(' / ') || 'Hardening';
      lines.push(
        `| **${f.severity.toUpperCase()}** | ${f.title.replace(/\|/g, '/')} | ${f.category} | ${ref} | \`${f.evidence.replace(/\|/g, '/')}\` | ${f.fix.replace(/\|/g, '/')} |`
      );
    }
    lines.push('');
  } else {
    lines.push('## Findings', '', 'No passive configuration issues were detected in the inspected response.', '');
  }

  if (cookies.length > 0) {
    lines.push('## Cookie Hygiene', '');
    lines.push('| Cookie | Secure | HttpOnly | SameSite | Notes |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const c of cookies) {
      lines.push(
        `| \`${c.name}\` | ${c.secure ? 'Yes' : 'No'} | ${c.httpOnly ? 'Yes' : 'No'} | ${c.sameSite || 'Missing'} | ${c.issues.join('; ') || 'OK'} |`
      );
    }
    lines.push('');
  }

  if (passed.length > 0) {
    lines.push('## Passed Defensive Checks', '');
    for (const p of passed) lines.push(`- ${p}`);
    lines.push('');
  }

  lines.push(
    '## Quick Hardening Baseline (Nginx / Express)',
    '',
    '```nginx',
    'add_header Strict-Transport-Security "max-age=31536000; includeSubDomains; preload" always;',
    'add_header Content-Security-Policy "default-src \'self\'; object-src \'none\'; frame-ancestors \'none\'; base-uri \'self\';" always;',
    'add_header X-Content-Type-Options "nosniff" always;',
    'add_header X-Frame-Options "DENY" always;',
    'add_header Referrer-Policy "strict-origin-when-cross-origin" always;',
    'add_header Permissions-Policy "geolocation=(), microphone=(), camera=()" always;',
    'add_header Cross-Origin-Opener-Policy "same-origin" always;',
    'server_tokens off;',
    '```',
    '',
    '> **Scope Notice:** This report inspects only the single authorized HTTP response (plus optional public `security.txt` and `robots.txt`). For deep application testing on systems you own, pair this passive review with authenticated static code audits (`ScanReportModal → Artifact Bundle Scan`) and authorized staging CI/CD checks.'
  );

  return {
    mode: 'passive_posture_only',
    targetUrl: snapshot.requestedUrl,
    finalUrl: snapshot.finalUrl,
    statusCode: snapshot.statusCode,
    redirectChain: snapshot.redirectChain,
    checkedAt,
    durationMs: snapshot.durationMs,
    overallScore,
    overallGrade,
    riskLevel,
    findingCounts: counts,
    headerAudit,
    cookies,
    findings: uniqueFindings,
    passed,
    securityTxt: snapshot.securityTxt,
    robotsTxt: snapshot.robotsTxt,
    markdownReport: lines.join('\n'),
  };
}
