import { chunkDocumentText } from './suite';

export type GradeLetter = 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';
export type FindingSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export interface DomainFinding {
  severity: FindingSeverity;
  title: string;
  detail: string;
  remediation: string;
}

function scoreToGrade(score: number): GradeLetter {
  if (score >= 95) return 'A+';
  if (score >= 85) return 'A';
  if (score >= 73) return 'B';
  if (score >= 60) return 'C';
  if (score >= 45) return 'D';
  return 'F';
}

// ===========================================================================
// 1. RESEARCH TOOLS
// ===========================================================================

export interface CitationInput {
  authors: string; // comma-separated, e.g. "Vaswani, A., Shazeer, N."
  year: string;
  title: string;
  venue: string;
  urlOrDoi?: string;
}

export interface CitationResult {
  apa: string;
  ieee: string;
  mla: string;
  bibtex: string;
}

export function formatAcademicCitations(input: CitationInput): CitationResult {
  const title = (input.title || 'Untitled Work').trim().replace(/\.$/, '');
  const venue = (input.venue || 'Preprint / Technical Report').trim();
  const year = (input.year || String(new Date().getFullYear())).trim();
  const authorsRaw = (input.authors || 'Anonymous').trim();
  const ref = (input.urlOrDoi || '').trim();
  const refSuffix = ref ? ` ${ref}` : '';

  const authorTokens = authorsRaw.split(/\s+and\s+|;\s*/i).map((s) => s.trim()).filter(Boolean);
  const firstAuthorWord = (authorTokens[0] || 'anon').replace(/[^a-zA-Z]/g, '').toLowerCase() || 'anon';
  const titleWord = (title.split(/\s+/)[0] || 'work').replace(/[^a-zA-Z]/g, '').toLowerCase() || 'work';
  const bibKey = `${firstAuthorWord}${year}${titleWord}`;

  return {
    apa: `${authorsRaw} (${year}). ${title}. *${venue}*.${refSuffix}`.trim(),
    ieee: `${authorsRaw}, "${title}," *${venue}*, ${year}.${refSuffix}`.trim(),
    mla: `${authorsRaw}. "${title}." *${venue}*, ${year}.${refSuffix}`.trim(),
    bibtex: `@article{${bibKey},\n  author  = {${authorsRaw}},\n  title   = {${title}},\n  journal = {${venue}},\n  year    = {${year}}${ref ? `,\n  url     = {${ref}}` : ''}\n}`,
  };
}

export interface LiteratureEvidenceInput {
  title: string;
  year: number;
  sampleSize: number;
  peerReviewed: boolean;
  hasReplication: boolean;
  openDataAvailable: boolean;
  clearMethodology: boolean;
}

export interface LiteratureEvidenceResult {
  score: number;
  grade: GradeLetter;
  strengths: string[];
  limitations: string[];
  dimensions: Array<{ label: string; score: number }>;
}

export function evaluateLiteratureEvidence(input: LiteratureEvidenceInput): LiteratureEvidenceResult {
  const currentYear = new Date().getFullYear();
  const age = Math.max(0, currentYear - (Number(input.year) || currentYear));
  const recencyScore = age <= 2 ? 100 : age <= 5 ? 82 : age <= 10 ? 60 : 38;
  const n = Math.max(0, Number(input.sampleSize) || 0);
  const sampleScore = n >= 1000 ? 100 : n >= 200 ? 85 : n >= 50 ? 65 : n >= 15 ? 42 : 20;
  const peerScore = input.peerReviewed ? 100 : 40;
  const rigorScore =
    (input.clearMethodology ? 45 : 10) +
    (input.hasReplication ? 30 : 0) +
    (input.openDataAvailable ? 25 : 0);

  const total = Math.round(recencyScore * 0.2 + sampleScore * 0.25 + peerScore * 0.25 + rigorScore * 0.3);

  const strengths: string[] = [];
  const limitations: string[] = [];

  if (input.peerReviewed) strengths.push('Peer-reviewed publication venue.');
  else limitations.push('Not peer-reviewed yet (treat findings as preliminary).');

  if (n >= 200) strengths.push(`Strong sample size (n=${n.toLocaleString()}).`);
  else limitations.push(`Limited sample size (n=${n.toLocaleString()}) may reduce statistical power.`);

  if (input.hasReplication) strengths.push('Independently replicated results.');
  else limitations.push('No external replication reported.');

  if (input.openDataAvailable) strengths.push('Open dataset / artifacts available for verification.');
  else limitations.push('Dataset or code artifacts not openly published.');

  if (age <= 3) strengths.push(`Recent study (${input.year}).`);
  else if (age > 7) limitations.push(`Older publication (${input.year}) — check for newer benchmarks.`);

  return {
    score: total,
    grade: scoreToGrade(total),
    strengths,
    limitations,
    dimensions: [
      { label: 'Recency', score: recencyScore },
      { label: 'Sample Power', score: sampleScore },
      { label: 'Peer Review', score: peerScore },
      { label: 'Reproducibility', score: rigorScore },
    ],
  };
}

// ===========================================================================
// 2. AI / ML STUDIO TOOLS
// ===========================================================================

export interface TokenCostEstimate {
  inputTokens: number;
  outputTokens: number;
  requestsPerDay: number;
  models: Array<{
    name: string;
    tier: string;
    costPerReqUsd: number;
    monthlyCostUsd: number;
    contextSharePct: number;
  }>;
}

const MODEL_PRICING_PER_M = [
  { name: 'Gemini Flash-Lite', tier: 'Fast / Edge', inUsd: 0.075, outUsd: 0.3, ctx: 1_000_000 },
  { name: 'Gemini Flash', tier: 'Balanced', inUsd: 0.15, outUsd: 0.6, ctx: 1_000_000 },
  { name: 'Gemini Pro', tier: 'Deep Reasoning', inUsd: 1.25, outUsd: 5.0, ctx: 2_000_000 },
  { name: 'Self-Hosted 8B (est.)', tier: 'Local GPU', inUsd: 0.04, outUsd: 0.08, ctx: 128_000 },
];

export function estimateTokenAndCost(params: {
  promptText: string;
  expectedOutputTokens: number;
  requestsPerDay: number;
}): TokenCostEstimate {
  const text = params.promptText || '';
  const codeLikeChars = (text.match(/[{}()[\];=<>:/_]/g) || []).length;
  const charsPerToken = codeLikeChars > text.length * 0.06 ? 3.2 : 4.0;
  const inputTokens = Math.max(0, Math.ceil(text.length / charsPerToken));
  const outputTokens = Math.max(0, Math.round(Number(params.expectedOutputTokens) || 0));
  const rpd = Math.max(1, Math.round(Number(params.requestsPerDay) || 1));

  return {
    inputTokens,
    outputTokens,
    requestsPerDay: rpd,
    models: MODEL_PRICING_PER_M.map((m) => {
      const costPerReq = (inputTokens / 1_000_000) * m.inUsd + (outputTokens / 1_000_000) * m.outUsd;
      return {
        name: m.name,
        tier: m.tier,
        costPerReqUsd: Number(costPerReq.toFixed(6)),
        monthlyCostUsd: Number((costPerReq * rpd * 30).toFixed(2)),
        contextSharePct: Number(Math.min(100, ((inputTokens + outputTokens) / m.ctx) * 100).toFixed(3)),
      };
    }),
  };
}

export interface ClassificationMetricsResult {
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  total: number;
  accuracy: number;
  precision: number;
  recall: number;
  specificity: number;
  f1: number;
  balancedAccuracy: number;
  mcc: number;
}

export function computeClassificationMetrics(params: {
  tp: number;
  fp: number;
  fn: number;
  tn: number;
}): ClassificationMetricsResult {
  const tp = Math.max(0, Math.round(Number(params.tp) || 0));
  const fp = Math.max(0, Math.round(Number(params.fp) || 0));
  const fn = Math.max(0, Math.round(Number(params.fn) || 0));
  const tn = Math.max(0, Math.round(Number(params.tn) || 0));
  const total = tp + fp + fn + tn;

  const safeDiv = (a: number, b: number) => (b <= 0 ? 0 : a / b);
  const accuracy = safeDiv(tp + tn, total);
  const precision = safeDiv(tp, tp + fp);
  const recall = safeDiv(tp, tp + fn);
  const specificity = safeDiv(tn, tn + fp);
  const f1 = safeDiv(2 * precision * recall, precision + recall);
  const balancedAccuracy = (recall + specificity) / 2;
  const mccDen = Math.sqrt((tp + fp) * (tp + fn) * (tn + fp) * (tn + fn));
  const mcc = mccDen > 0 ? (tp * tn - fp * fn) / mccDen : 0;

  const pct = (v: number) => Number((v * 100).toFixed(1));
  return {
    tp,
    fp,
    fn,
    tn,
    total,
    accuracy: pct(accuracy),
    precision: pct(precision),
    recall: pct(recall),
    specificity: pct(specificity),
    f1: pct(f1),
    balancedAccuracy: pct(balancedAccuracy),
    mcc: Number(mcc.toFixed(3)),
  };
}

export function analyzeRagChunking(content: string, maxChars = 480, overlapChars = 80) {
  const chunks = chunkDocumentText('preview', 'sample.md', content, maxChars, overlapChars);
  const lengths = chunks.map((c) => c.text.length);
  const avgChars = lengths.length > 0 ? Math.round(lengths.reduce((a, b) => a + b, 0) / lengths.length) : 0;
  const totalTerms = chunks.reduce((a, c) => a + c.terms.length, 0);
  return {
    chunkCount: chunks.length,
    avgChars,
    estTokensPerChunk: Math.ceil(avgChars / 4),
    overlapPct: maxChars > 0 ? Math.round((overlapChars / maxChars) * 100) : 0,
    totalUniqueTermRefs: totalTerms,
    chunks: chunks.slice(0, 12).map((c, idx) => ({
      index: idx + 1,
      chars: c.text.length,
      preview: c.text.length > 180 ? `${c.text.slice(0, 177)}…` : c.text,
      topTerms: c.terms.slice(0, 6),
    })),
  };
}

// ===========================================================================
// 3. DEFENSIVE SECURITY & HYGIENE AUDITORS
// ===========================================================================

export interface JwtHygieneReport {
  validFormat: boolean;
  header: Record<string, unknown> | null;
  payload: Record<string, unknown> | null;
  score: number;
  grade: GradeLetter;
  findings: DomainFinding[];
  expiresInLabel: string;
}

function decodeBase64Url(segment: string): string {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const b64 = padded + '='.repeat(padLen);
  if (typeof atob === 'function') {
    return decodeURIComponent(
      Array.from(atob(b64))
        .map((c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`)
        .join('')
    );
  }
  return Buffer.from(b64, 'base64').toString('utf8');
}

export function inspectJwtHygiene(token: string): JwtHygieneReport {
  const clean = (token || '').trim().replace(/^Bearer\s+/i, '');
  const parts = clean.split('.');
  if (parts.length !== 3) {
    return {
      validFormat: false,
      header: null,
      payload: null,
      score: 0,
      grade: 'F',
      expiresInLabel: 'Invalid token format',
      findings: [
        {
          severity: 'high',
          title: 'Malformed JWT structure',
          detail: `Expected 3 dot-separated base64url segments, found ${parts.length}.`,
          remediation: 'Provide a standard header.payload.signature JWT string for offline hygiene inspection.',
        },
      ],
    };
  }

  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(decodeBase64Url(parts[0])) as Record<string, unknown>;
    payload = JSON.parse(decodeBase64Url(parts[1])) as Record<string, unknown>;
  } catch {
    return {
      validFormat: false,
      header: null,
      payload: null,
      score: 0,
      grade: 'F',
      expiresInLabel: 'Unreadable encoding',
      findings: [
        {
          severity: 'high',
          title: 'Could not decode base64url JSON',
          detail: 'Header or payload segment is not valid UTF-8 JSON.',
          remediation: 'Check token truncation or encoding.',
        },
      ],
    };
  }

  let score = 100;
  const findings: DomainFinding[] = [];
  const alg = String(header.alg || '').trim();

  if (!alg || alg.toLowerCase() === 'none') {
    score -= 55;
    findings.push({
      severity: 'critical',
      title: 'Unsigned JWT algorithm ("none")',
      detail: 'Tokens using alg=none accept unverified payload tampering.',
      remediation: 'Enforce strong allowlisted signing algorithms such as RS256, ES256, or EdDSA on the server.',
    });
  } else if (alg.toUpperCase() === 'HS256') {
    score -= 8;
    findings.push({
      severity: 'info',
      title: 'Symmetric signing algorithm (HS256)',
      detail: 'HS256 requires sharing the same secret between issuer and all verifiers.',
      remediation: 'Use a high-entropy secret (>=256 bits) or prefer asymmetric ES256/RS256 for multi-service APIs.',
    });
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const exp = typeof payload.exp === 'number' ? payload.exp : null;
  const iat = typeof payload.iat === 'number' ? payload.iat : null;
  let expiresInLabel = 'No exp claim';

  if (exp === null) {
    score -= 22;
    findings.push({
      severity: 'high',
      title: 'Missing expiration claim (exp)',
      detail: 'Non-expiring tokens remain valid forever if leaked.',
      remediation: 'Always issue short-lived access tokens with an explicit exp claim (e.g., 15–60 minutes).',
    });
  } else {
    const remaining = exp - nowSec;
    const formatSpan = (sec: number) => {
      const abs = Math.abs(sec);
      if (abs >= 86400) return `${Math.round(abs / 86400)}d`;
      if (abs >= 3600) return `${Math.round(abs / 3600)}h`;
      return `${Math.max(1, Math.round(abs / 60))}m`;
    };
    expiresInLabel =
      remaining <= 0
        ? `Expired ${formatSpan(remaining)} ago`
        : `Expires in ${formatSpan(remaining)}`;
    if (remaining <= 0) {
      findings.push({
        severity: 'low',
        title: 'Token is expired',
        detail: `exp timestamp passed (${new Date(exp * 1000).toISOString()}).`,
        remediation: 'Rotate via refresh token flow.',
      });
    }
    if (iat !== null && exp - iat > 86400 * 7) {
      score -= 15;
      findings.push({
        severity: 'medium',
        title: 'Excessive token lifetime (>7 days)',
        detail: `Lifetime is ${((exp - iat) / 86400).toFixed(1)} days.`,
        remediation: 'Shorten access token TTL and use revocable refresh tokens.',
      });
    }
  }

  if (!payload.iss) {
    score -= 8;
    findings.push({
      severity: 'low',
      title: 'Missing issuer claim (iss)',
      detail: 'Without iss validation, tokens from sibling environments may be accepted.',
      remediation: 'Set and verify the iss claim.',
    });
  }
  if (!payload.aud) {
    score -= 8;
    findings.push({
      severity: 'low',
      title: 'Missing audience claim (aud)',
      detail: 'Without aud validation, tokens can be replayed across different APIs.',
      remediation: 'Bind tokens to a specific audience and verify it server-side.',
    });
  }

  const sensitiveKeys = Object.keys(payload).filter((k) =>
    /password|passwd|secret|api[_-]?key|token|ssn|card|cvv/i.test(k)
  );
  if (sensitiveKeys.length > 0) {
    score -= 25;
    findings.push({
      severity: 'high',
      title: `Sensitive fields in readable payload (${sensitiveKeys.join(', ')})`,
      detail: 'JWT payloads are only base64-encoded, never encrypted.',
      remediation: 'Remove secrets and PII from JWT claims immediately.',
    });
  }

  if (findings.length === 0) {
    findings.push({
      severity: 'info',
      title: 'Clean JWT claim hygiene',
      detail: 'Algorithm, expiry, issuer, and audience checks passed offline review.',
      remediation: 'Ensure the backend cryptographically verifies the signature against the expected algorithm.',
    });
  }

  score = Math.max(0, Math.min(100, score));
  return {
    validFormat: true,
    header,
    payload,
    score,
    grade: scoreToGrade(score),
    findings,
    expiresInLabel,
  };
}

export interface CspAuditReport {
  score: number;
  grade: GradeLetter;
  directives: Array<{ name: string; value: string }>;
  findings: DomainFinding[];
  recommendedPolicy: string;
}

export function analyzeCspPolicy(rawHeader: string): CspAuditReport {
  const clean = (rawHeader || '').trim().replace(/^content-security-policy:\s*/i, '');
  const parts = clean
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

  const directives = parts.map((p) => {
    const [name, ...rest] = p.split(/\s+/);
    return { name: name.toLowerCase(), value: rest.join(' ') };
  });
  const map = new Map(directives.map((d) => [d.name, d.value]));

  let score = 100;
  const findings: DomainFinding[] = [];

  if (!map.has('default-src')) {
    score -= 18;
    findings.push({
      severity: 'high',
      title: 'Missing default-src fallback directive',
      detail: 'Unspecified fetch directives fall back to unrestricted behavior.',
      remediation: "Add default-src 'self';",
    });
  }

  const scriptSrc = map.get('script-src') ?? map.get('default-src') ?? '';
  if (scriptSrc.includes("'unsafe-inline'")) {
    score -= 24;
    findings.push({
      severity: 'high',
      title: "script-src permits 'unsafe-inline'",
      detail: 'Inline script execution weakens XSS defense significantly.',
      remediation: "Replace 'unsafe-inline' with per-request cryptographic nonces or hashes.",
    });
  }
  if (scriptSrc.includes("'unsafe-eval'")) {
    score -= 20;
    findings.push({
      severity: 'high',
      title: "script-src permits 'unsafe-eval'",
      detail: 'Dynamic string-to-code execution increases injection blast radius.',
      remediation: "Remove 'unsafe-eval' and refactor dynamic evaluation.",
    });
  }
  if (/(^|\s)\*(\s|$)/.test(scriptSrc)) {
    score -= 25;
    findings.push({
      severity: 'critical',
      title: 'Wildcard (*) allowed in script-src',
      detail: 'Any external origin can load scripts into the page.',
      remediation: 'Restrict script-src to explicit trusted origins or nonces.',
    });
  }
  if (!map.has('object-src')) {
    score -= 10;
    findings.push({
      severity: 'medium',
      title: 'Missing object-src directive',
      detail: 'Legacy plugin embeds are not explicitly blocked.',
      remediation: "Add object-src 'none';",
    });
  }
  if (!map.has('frame-ancestors')) {
    score -= 10;
    findings.push({
      severity: 'medium',
      title: 'Missing frame-ancestors directive',
      detail: 'Modern clickjacking protection should restrict framing origins.',
      remediation: "Add frame-ancestors 'none'; (or 'self').",
    });
  }
  if (!map.has('base-uri')) {
    score -= 8;
    findings.push({
      severity: 'low',
      title: 'Missing base-uri directive',
      detail: 'Unrestricted <base> tags can alter relative script URLs.',
      remediation: "Add base-uri 'self';",
    });
  }

  score = Math.max(0, Math.min(100, score));
  return {
    score,
    grade: scoreToGrade(score),
    directives,
    findings,
    recommendedPolicy:
      "default-src 'self'; script-src 'self' 'nonce-{RANDOM}'; style-src 'self'; img-src 'self' data: https:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; upgrade-insecure-requests;",
  };
}

export interface EmailAuthAuditReport {
  score: number;
  grade: GradeLetter;
  spfStatus: string;
  dmarcStatus: string;
  dkimPresent: boolean;
  findings: DomainFinding[];
}

export function auditEmailAuthRecords(params: {
  spfRecord: string;
  dmarcRecord: string;
  dkimRecord?: string;
}): EmailAuthAuditReport {
  const spf = (params.spfRecord || '').trim();
  const dmarc = (params.dmarcRecord || '').trim();
  const dkim = (params.dkimRecord || '').trim();
  let score = 100;
  const findings: DomainFinding[] = [];
  let spfStatus = 'Missing';
  let dmarcStatus = 'Missing';

  if (!/^v=spf1\b/i.test(spf)) {
    score -= 32;
    findings.push({
      severity: 'high',
      title: 'Missing or invalid SPF record',
      detail: 'No valid v=spf1 DNS TXT record found.',
      remediation: 'Publish v=spf1 include:_spf.yourprovider.com -all to authorize legitimate senders.',
    });
  } else if (/\+all\b/i.test(spf)) {
    score -= 40;
    spfStatus = 'Critical (+all)';
    findings.push({
      severity: 'critical',
      title: 'SPF ends with +all (allows any sender)',
      detail: 'Any mail server on the internet passes SPF for your domain.',
      remediation: 'Change +all to -all (hard fail) after verifying authorized senders.',
    });
  } else if (/~all\b/i.test(spf)) {
    score -= 8;
    spfStatus = 'Softfail (~all)';
    findings.push({
      severity: 'low',
      title: 'SPF uses softfail (~all)',
      detail: 'Unauthorized mail is marked suspicious rather than rejected outright.',
      remediation: 'Tighten to -all once all legitimate sources are listed.',
    });
  } else if (/-all\b/i.test(spf)) {
    spfStatus = 'Hard fail (-all)';
  } else {
    score -= 15;
    spfStatus = 'Incomplete';
  }

  if (!/^v=DMARC1\b/i.test(dmarc)) {
    score -= 35;
    findings.push({
      severity: 'high',
      title: 'Missing or invalid DMARC policy',
      detail: 'No valid v=DMARC1 policy found.',
      remediation: 'Publish v=DMARC1; p=quarantine; rua=mailto:dmarc@yourdomain.com and move to p=reject.',
    });
  } else if (/p\s*=\s*none\b/i.test(dmarc)) {
    score -= 22;
    dmarcStatus = 'Monitor only (p=none)';
    findings.push({
      severity: 'medium',
      title: 'DMARC is monitor-only (p=none)',
      detail: 'Spoofed messages are not quarantined or rejected.',
      remediation: 'Review aggregate reports and escalate policy to p=quarantine then p=reject.',
    });
  } else if (/p\s*=\s*quarantine\b/i.test(dmarc)) {
    score -= 6;
    dmarcStatus = 'Quarantine';
  } else if (/p\s*=\s*reject\b/i.test(dmarc)) {
    dmarcStatus = 'Enforced (p=reject)';
  }

  const dkimPresent = /v=DKIM1|p=[A-Za-z0-9+/=]{24,}/i.test(dkim);
  if (!dkimPresent) {
    score -= 20;
    findings.push({
      severity: 'medium',
      title: 'DKIM public key record not provided',
      detail: 'Cryptographic message signing could not be confirmed.',
      remediation: 'Enable 2048-bit DKIM signing with your email provider and publish the selector TXT record.',
    });
  }

  score = Math.max(0, Math.min(100, score));
  return {
    score,
    grade: scoreToGrade(score),
    spfStatus,
    dmarcStatus,
    dkimPresent,
    findings,
  };
}

export interface PasswordStrengthReport {
  length: number;
  entropyBits: number;
  score: number;
  grade: GradeLetter;
  label: string;
  charsetSize: number;
  defensiveCrackEstimate: string;
  suggestions: string[];
}

export function evaluatePasswordPolicy(candidate: string): PasswordStrengthReport {
  const pw = candidate || '';
  const hasLower = /[a-z]/.test(pw);
  const hasUpper = /[A-Z]/.test(pw);
  const hasDigit = /\d/.test(pw);
  const hasSymbol = /[^a-zA-Z0-9]/.test(pw);
  const charsetSize = (hasLower ? 26 : 0) + (hasUpper ? 26 : 0) + (hasDigit ? 10 : 0) + (hasSymbol ? 33 : 0);
  const rawEntropy = charsetSize > 0 ? pw.length * Math.log2(charsetSize) : 0;

  let penalty = 0;
  const suggestions: string[] = [];
  if (pw.length < 12) {
    penalty += 18;
    suggestions.push('Use at least 14+ characters (passphrases outperform complex short passwords).');
  }
  if (!hasUpper || !hasLower) suggestions.push('Mix uppercase and lowercase letters.');
  if (!hasDigit) suggestions.push('Include numbers.');
  if (!hasSymbol) suggestions.push('Include symbols or separators.');
  if (/(.)\1\1/.test(pw)) {
    penalty += 16;
    suggestions.push('Avoid repeating the same character three or more times.');
  }
  if (/(?:password|admin|welcome|qwerty|123456|letmein|dhiyami)/i.test(pw)) {
    penalty += 38;
    suggestions.push('Avoid common dictionary words or predictable sequences.');
  }

  const entropyBits = Math.max(0, Number((rawEntropy - penalty).toFixed(1)));
  const score = Math.max(0, Math.min(100, Math.round((entropyBits / 92) * 100)));
  const label =
    entropyBits >= 80 ? 'Very strong' : entropyBits >= 60 ? 'Strong' : entropyBits >= 42 ? 'Moderate' : 'Weak';

  // Defensive order-of-magnitude estimate assuming 10^10 offline guesses/sec on modern GPU cluster
  const log10Seconds = entropyBits * Math.log10(2) - 10;
  let defensiveCrackEstimate = 'Instant';
  if (log10Seconds >= 9.5) defensiveCrackEstimate = 'Centuries+';
  else if (log10Seconds >= 7.5) defensiveCrackEstimate = 'Years';
  else if (log10Seconds >= 6.4) defensiveCrackEstimate = 'Months';
  else if (log10Seconds >= 5.0) defensiveCrackEstimate = 'Days';
  else if (log10Seconds >= 3.5) defensiveCrackEstimate = 'Hours';
  else if (log10Seconds >= 1.8) defensiveCrackEstimate = 'Minutes';

  return {
    length: pw.length,
    entropyBits,
    score,
    grade: scoreToGrade(score),
    label,
    charsetSize,
    defensiveCrackEstimate,
    suggestions,
  };
}

// ===========================================================================
// 4. AUTHORIZED ETHICAL ASSESSMENT / GOVERNANCE TOOLS (NON-OFFENSIVE)
// ===========================================================================

export type ControlStatus = 'pass' | 'partial' | 'fail' | 'na';

export interface OwaspControlItem {
  id: string;
  code: string;
  title: string;
  suite: 'OWASP Web' | 'OWASP LLM';
  guidance: string;
}

export const OWASP_CONTROLS: OwaspControlItem[] = [
  { id: 'w1', code: 'A01', title: 'Broken Access Control', suite: 'OWASP Web', guidance: 'Enforce deny-by-default RBAC & object ownership checks server-side.' },
  { id: 'w2', code: 'A02', title: 'Cryptographic Failures', suite: 'OWASP Web', guidance: 'TLS 1.2+/1.3 in transit, modern AEAD/Argon2id at rest, zero hardcoded keys.' },
  { id: 'w3', code: 'A03', title: 'Injection Defense', suite: 'OWASP Web', guidance: 'Use parameterized queries, strict validation, and safe template encoding.' },
  { id: 'w4', code: 'A05', title: 'Security Misconfiguration', suite: 'OWASP Web', guidance: 'Hardened headers (CSP/HSTS), disabled debug endpoints, least privilege.' },
  { id: 'w5', code: 'A06', title: 'Vulnerable Components', suite: 'OWASP Web', guidance: 'Maintain SBOM, pin lockfiles, and remediate critical CVEs continuously.' },
  { id: 'w6', code: 'A09', title: 'Logging & Monitoring', suite: 'OWASP Web', guidance: 'Tamper-evident audit logs, alerting on auth anomalies, zero PII in logs.' },
  { id: 'l1', code: 'LLM01', title: 'Prompt Injection Guardrails', suite: 'OWASP LLM', guidance: 'Isolate untrusted inputs from system instructions & validate outputs.' },
  { id: 'l2', code: 'LLM02', title: 'Sensitive Data Disclosure', suite: 'OWASP LLM', guidance: 'Redact secrets/PII before prompting and block credentials in memory.' },
  { id: 'l3', code: 'LLM06', title: 'Excessive Agency Controls', suite: 'OWASP LLM', guidance: 'Gate destructive/outbound tool calls behind human approval tiers.' },
  { id: 'l4', code: 'LLM09', title: 'Hallucination & Grounding', suite: 'OWASP LLM', guidance: 'Ground answers in RAG citations and label confidence honestly.' },
];

export function scoreOwaspChecklist(statuses: Record<string, ControlStatus>) {
  let applicable = 0;
  let points = 0;
  let passed = 0;
  let partial = 0;
  let failed = 0;

  for (const ctrl of OWASP_CONTROLS) {
    const st = statuses[ctrl.id] ?? 'na';
    if (st === 'na') continue;
    applicable += 1;
    if (st === 'pass') {
      points += 1;
      passed += 1;
    } else if (st === 'partial') {
      points += 0.5;
      partial += 1;
    } else {
      failed += 1;
    }
  }

  const pct = applicable > 0 ? Math.round((points / applicable) * 100) : 0;
  return {
    applicable,
    passed,
    partial,
    failed,
    score: pct,
    grade: scoreToGrade(pct),
    prioritizedGaps: OWASP_CONTROLS.filter((c) => statuses[c.id] === 'fail' || statuses[c.id] === 'partial'),
  };
}

export interface StrideThreatEntry {
  id: string;
  category: 'Spoofing' | 'Tampering' | 'Repudiation' | 'Info Disclosure' | 'Denial of Service' | 'Elevation of Privilege';
  asset: string;
  likelihood: 1 | 2 | 3 | 4 | 5;
  impact: 1 | 2 | 3 | 4 | 5;
  mitigation: string;
}

export function scoreStrideRisk(likelihood: number, impact: number): {
  score: number;
  severity: FindingSeverity;
} {
  const score = Math.max(1, Math.min(25, Math.round(likelihood) * Math.round(impact)));
  const severity: FindingSeverity =
    score >= 20 ? 'critical' : score >= 12 ? 'high' : score >= 6 ? 'medium' : 'low';
  return { score, severity };
}

export function buildRoeDocument(params: {
  orgName: string;
  engagementName: string;
  inScope: string;
  outOfScope: string;
  windowLabel: string;
  emergencyContact: string;
}): string {
  return [
    `# Authorized Security Assessment — Rules of Engagement`,
    ``,
    `**Organization:** ${params.orgName || 'Organization Name'}`,
    `**Engagement:** ${params.engagementName || 'Defensive Security Assessment'}`,
    `**Testing Window:** ${params.windowLabel || 'TBD (approved business hours)'}`,
    `**Emergency Contact:** ${params.emergencyContact || 'security@example.com'}`,
    ``,
    `## 1. Authorized In-Scope Assets`,
    params.inScope.trim() || '- (Specify explicitly owned domains/apps)',
    ``,
    `## 2. Strictly Out-of-Scope Assets`,
    params.outOfScope.trim() || '- Third-party SaaS providers, production customer PII, destructive DoS testing',
    ``,
    `## 3. Safety & Stop Conditions`,
    `- Stop immediately and notify the emergency contact if unexpected downtime or sensitive data exposure occurs.`,
    `- Zero destructive actions, zero credential stuffing, and zero unauthorized lateral movement.`,
    `- Document every finding with reproducible defensive steps, CVSS score, and remediation guidance.`,
    ``,
    `## 4. Sign-Off Checklist`,
    `- [ ] Written authorization signed by asset owner`,
    `- [ ] Incident response & escalation channel verified`,
    `- [ ] Backups confirmed before assessment window`,
    `- [ ] Post-assessment remediation retest scheduled`,
  ].join('\n');
}
