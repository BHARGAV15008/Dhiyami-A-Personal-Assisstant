import { tokenizeSearchText } from './learning';
import type {
  KnowledgeSourceType,
  LearnedPlaybook,
  PlaybookCategory,
  PlaybookReport,
  PlaybookRiskRating,
  PlaybookSeverityCounts,
  PlaybookStep,
  SpecialistMode,
} from './types';

export const EXECUTABLE_DHIYAMI_TOOLS = [
  'http_header_audit',
  'csp_policy_analyzer',
  'code_static_audit',
  'log_anomaly_monitor',
  'firewall_policy_audit',
  'jwt_hygiene_inspector',
  'email_auth_audit',
  'password_policy_audit',
  'ai_prompt_safety_audit',
  'cvss_threat_scorer',
  'ml_compute_estimator',
  'ml_confusion_metrics',
  'llm_token_cost_estimator',
  'citation_formatter',
  'literature_evidence_scorer',
  'text_stats',
  'extract_action_items',
] as const;

export type ExecutableDhiyamiToolName = (typeof EXECUTABLE_DHIYAMI_TOOLS)[number];

const EXECUTABLE_TOOL_SET = new Set<string>(EXECUTABLE_DHIYAMI_TOOLS);

export const PLAYBOOK_TOOL_LABELS: Record<ExecutableDhiyamiToolName, string> = {
  http_header_audit: 'HTTP Header Security Audit',
  csp_policy_analyzer: 'CSP Policy Analyzer',
  code_static_audit: 'Static Code Security Audit',
  log_anomaly_monitor: 'Log Anomaly Monitor',
  firewall_policy_audit: 'Firewall Policy Audit',
  jwt_hygiene_inspector: 'JWT Hygiene Inspector',
  email_auth_audit: 'SPF / DKIM / DMARC Audit',
  password_policy_audit: 'Password Policy Audit',
  ai_prompt_safety_audit: 'AI Prompt Safety Audit',
  cvss_threat_scorer: 'CVSS v3.1 Threat Scorer',
  ml_compute_estimator: 'Transformer Memory Estimator',
  ml_confusion_metrics: 'ML Classification Metrics',
  llm_token_cost_estimator: 'LLM Token & Cost Estimator',
  citation_formatter: 'Academic Citation Formatter',
  literature_evidence_scorer: 'Literature Evidence Scorer',
  text_stats: 'Document Statistics',
  extract_action_items: 'Action Item Extractor',
};

export const PLAYBOOK_CATEGORY_LABELS: Record<PlaybookCategory, string> = {
  pentest_defense: 'Pentest & Assessment',
  security: 'Security Hardening',
  ai_ml: 'AI / ML Engineering',
  research: 'Research Methodology',
  engineering: 'Software Engineering',
  operations: 'Operations & Runbook',
  general: 'General Playbook',
};

export function isExecutableDhiyamiTool(name: string): name is ExecutableDhiyamiToolName {
  return EXECUTABLE_TOOL_SET.has(name);
}

/**
 * Verifies PDF file header magic bytes (`%PDF-`).
 */
export function isPdfMagicBytes(buf: Uint8Array): boolean {
  if (buf.length < 5) return false;
  return (
    buf[0] === 0x25 &&
    buf[1] === 0x50 &&
    buf[2] === 0x44 &&
    buf[3] === 0x46 &&
    buf[4] === 0x2d
  );
}

export function isPdfUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.pathname.toLowerCase().endsWith('.pdf');
  } catch {
    return rawUrl.trim().toLowerCase().split(/[?#]/)[0].endsWith('.pdf');
  }
}

export function classifyUploadedFile(
  filename: string,
  mimeType: string
): { ok: boolean; kind: 'pdf' | 'text' | 'unsupported' } {
  const lowerName = (filename || '').trim().toLowerCase();
  const lowerMime = (mimeType || '').trim().toLowerCase();

  if (lowerMime === 'application/pdf' || lowerName.endsWith('.pdf')) {
    return { ok: true, kind: 'pdf' };
  }

  const textExt = /\.(txt|md|markdown|json|csv|tsv|log|yaml|yml|toml|xml|html|htm|rst|ini|conf|cfg)$/i;
  if (
    lowerMime.startsWith('text/') ||
    lowerMime === 'application/json' ||
    lowerMime === 'application/xml' ||
    lowerMime === 'application/x-yaml' ||
    textExt.test(lowerName)
  ) {
    return { ok: true, kind: 'text' };
  }

  return { ok: false, kind: 'unsupported' };
}

export function inferPlaybookCategory(text: string): PlaybookCategory {
  const t = text.toLowerCase();
  if (
    /\b(pentest|penetration\s+test|ethical\s+hack|owasp|burp|nmap|nikto|sqlmap|metasploit|reconnaissance|enumeration|vulnerability\s+assessment|red\s+team|kali|zap|gobuster|ffuf|exploit|cve|cvss|appsec)\b/.test(
      t
    )
  ) {
    return 'pentest_defense';
  }
  if (
    /\b(firewall|waf|hardening|siem|soc|zero[- ]?trust|csp|hsts|jwt|spf|dkim|dmarc|encryption|mfa|rbac|audit|threat\s+model|stride|defense)\b/.test(
      t
    )
  ) {
    return 'security';
  }
  if (
    /\b(llm|transformer|machine\s+learning|neural|rag|embedding|quantization|fine[- ]?tun|confusion\s+matrix|precision|recall|f1|benchmark|token|vram|pytorch|dataset)\b/.test(
      t
    )
  ) {
    return 'ai_ml';
  }
  if (/\b(citation|bibtex|systematic\s+review|literature|peer[- ]?review|meta[- ]?analysis|hypothesis|methodology|ieee|apa)\b/.test(t)) {
    return 'research';
  }
  if (/\b(api|typescript|python|database|sql|docker|kubernetes|refactor|architecture|microservice|testing|ci\/cd)\b/.test(t)) {
    return 'engineering';
  }
  if (/\b(runbook|incident|sop|on[- ]?call|playbook|slo|deployment|backup|recovery|operations)\b/.test(t)) {
    return 'operations';
  }
  return 'general';
}

const TOOL_KEYWORD_MAP: Array<{ tool: ExecutableDhiyamiToolName; pattern: RegExp }> = [
  { tool: 'http_header_audit', pattern: /\b(http\s+header|hsts|x-frame-options|x-content-type-options|strict-transport-security|referrer-policy|cors|nikto|owasp|zap|burp|web\s+app|pentest|penetration)\b/i },
  { tool: 'csp_policy_analyzer', pattern: /\b(csp|content[- ]security[- ]policy|unsafe-inline|unsafe-eval|xss|script-src|frame-ancestors|owasp|web\s+app)\b/i },
  { tool: 'code_static_audit', pattern: /\b(sast|static\s+code|code\s+audit|code\s+review|sql\s+injection|sqli|hardcoded\s+secret|eval|shell\s+injection|owasp|pentest|vulnerability|source\s+code)\b/i },
  { tool: 'log_anomaly_monitor', pattern: /\b(log\s+analys|siem|brute[- ]?force|access\.log|nginx|apache|firewall\s+log|auth\s+log|anomaly|incident|intrusion|nmap|scanner|recon)\b/i },
  { tool: 'firewall_policy_audit', pattern: /\b(firewall|acl|ingress|egress|cidr|port\s+scan|nmap|open\s+port|network\s+security|0\.0\.0\.0|ssh|rdp|smb|security\s+group)\b/i },
  { tool: 'jwt_hygiene_inspector', pattern: /\b(jwt|json\s+web\s+token|bearer|oauth|oidc|token\s+security|auth|session)\b/i },
  { tool: 'email_auth_audit', pattern: /\b(spf|dkim|dmarc|phishing|email\s+security|spoofing|dns\s+record)\b/i },
  { tool: 'password_policy_audit', pattern: /\b(password|passphrase|credential|entropy|nist\s+800-63|brute[- ]?force)\b/i },
  { tool: 'ai_prompt_safety_audit', pattern: /\b(prompt\s+injection|jailbreak|llm\s+security|owasp\s+llm|agent\s+safety|excessive\s+agency)\b/i },
  { tool: 'cvss_threat_scorer', pattern: /\b(cvss|risk\s+score|severity|vulnerability|cve|pentest|penetration|assessment|triage)\b/i },
  { tool: 'ml_compute_estimator', pattern: /\b(vram|gpu|kv[- ]?cache|parameter|transformer|quantization|bf16|fp16|inference\s+memory)\b/i },
  { tool: 'ml_confusion_metrics', pattern: /\b(confusion\s+matrix|precision|recall|f1|roc|classification|false\s+positive|evaluation)\b/i },
  { tool: 'llm_token_cost_estimator', pattern: /\b(token\s+cost|context\s+window|prompt\s+pricing|llm\s+budget)\b/i },
  { tool: 'citation_formatter', pattern: /\b(citation|bibtex|apa\s*7|ieee|mla|reference\s+list)\b/i },
  { tool: 'literature_evidence_scorer', pattern: /\b(systematic\s+review|literature|evidence\s+quality|sample\s+size|reproducib|peer[- ]?review)\b/i },
  { tool: 'extract_action_items', pattern: /\b(runbook|checklist|remediation|action\s+item|sop|playbook|todo|procedure|workflow)\b/i },
];

export function inferMappedDhiyamiTools(text: string, maxTools = 6): string[] {
  const hits: ExecutableDhiyamiToolName[] = [];
  for (const item of TOOL_KEYWORD_MAP) {
    if (item.pattern.test(text)) {
      hits.push(item.tool);
    }
    if (hits.length >= maxTools) break;
  }
  if (hits.length === 0) {
    return ['text_stats', 'extract_action_items'];
  }
  return Array.from(new Set(hits));
}

function tryExtractJsonFirewallRules(raw: string): Array<Record<string, unknown>> | null {
  const trimmed = raw.trim();
  const candidates: string[] = [];
  if (trimmed.startsWith('[')) candidates.push(trimmed);
  const blockMatch = trimmed.match(/```(?:json)?\s*(\[[\s\S]*?\])\s*```/i);
  if (blockMatch?.[1]) candidates.push(blockMatch[1]);
  const arrMatch = trimmed.match(/(\[\s*\{[\s\S]*?\}\s*\])/);
  if (arrMatch?.[1]) candidates.push(arrMatch[1]);

  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand) as unknown;
      if (
        Array.isArray(parsed) &&
        parsed.length > 0 &&
        parsed.every((r) => r && typeof r === 'object' && ('cidr' in r || 'port' in r || 'action' in r))
      ) {
        return parsed as Array<Record<string, unknown>>;
      }
    } catch {
      // Ignore malformed JSON candidate
    }
  }
  return null;
}

/**
 * Extracts structured arguments for an executable Dhiyami tool from free-form
 * user-supplied target evidence (headers, logs, code, JWT, DNS, JSON ACLs, etc.).
 * Returns null if the evidence doesn't contain relevant material for that tool.
 */
export function extractEvidenceForTool(
  toolName: ExecutableDhiyamiToolName,
  rawEvidence: string
): Record<string, unknown> | null {
  const text = (rawEvidence || '').trim();
  if (!text) return null;

  switch (toolName) {
    case 'http_header_audit': {
      const headerLines = text
        .split(/\r?\n/)
        .filter((l) => /^(HTTP\/[\d.]+|[A-Za-z][A-Za-z0-9-]{2,40}\s*:)/.test(l.trim()));
      if (headerLines.length >= 2) {
        return { headers: headerLines.join('\n') };
      }
      if (/strict-transport-security|content-security-policy|x-frame-options|x-content-type-options|access-control-allow-origin|set-cookie|x-powered-by/i.test(text)) {
        return { headers: text };
      }
      return null;
    }

    case 'csp_policy_analyzer': {
      const cspLine = text.match(/content-security-policy\s*:\s*([^\r\n]+)/i);
      if (cspLine?.[1]) {
        return { header: cspLine[1].trim() };
      }
      if (/default-src|script-src|object-src|frame-ancestors|unsafe-inline/i.test(text)) {
        return { header: text.split(/\r?\n/).find((l) => /default-src|script-src/i.test(l)) ?? text.slice(0, 600) };
      }
      return null;
    }

    case 'code_static_audit': {
      const fenced = text.match(/```(?:[a-z0-9_+-]+)?\s*([\s\S]+?)\s*```/i);
      if (fenced?.[1]) return { code: fenced[1] };
      if (
        /(SELECT|INSERT|UPDATE|DELETE|eval\s*\(|new\s+Function|innerHTML|dangerouslySetInnerHTML|child_process|os\.system|subprocess|fetch\s*\(|Access-Control-Allow-Origin|createHash|api[_-]?key|password\s*=|const\s+|function\s+|def\s+|import\s+)/i.test(
          text
        )
      ) {
        return { code: text.slice(0, 12000) };
      }
      return null;
    }

    case 'log_anomaly_monitor': {
      if (
        /(\b(?:\d{1,3}\.){3}\d{1,3}\b[\s\S]{0,120}\b[1-5]\d{2}\b|failed\s+password|authentication\s+failure|union\s+select|\.\.\/|\/etc\/passwd|sqlmap|nikto|nmap|GET\s+\/|POST\s+\/)/i.test(
          text
        )
      ) {
        return { logs: text.slice(0, 16000) };
      }
      return null;
    }

    case 'firewall_policy_audit': {
      const rules = tryExtractJsonFirewallRules(text);
      if (rules) return { rules };
      return null;
    }

    case 'jwt_hygiene_inspector': {
      const match = text.match(/\b(eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]*)\b/);
      if (match?.[1]) return { token: match[1] };
      return null;
    }

    case 'email_auth_audit': {
      const spf = text.match(/(v=spf1[^\r\n"]+)/i)?.[1]?.trim();
      const dmarc = text.match(/(v=DMARC1[^\r\n"]+)/i)?.[1]?.trim();
      const dkim = text.match(/(v=DKIM1[^\r\n"]+)/i)?.[1]?.trim();
      if (spf || dmarc || dkim) {
        return {
          ...(spf ? { spfRecord: spf } : {}),
          ...(dmarc ? { dmarcRecord: dmarc } : {}),
          ...(dkim ? { dkimRecord: dkim } : {}),
        };
      }
      return null;
    }

    case 'password_policy_audit': {
      const pwdMatch = text.match(/(?:sample\s+password|test\s+password|password\s*[:=])\s*["']?([^\s"']{4,120})/i);
      if (pwdMatch?.[1]) {
        return { password: pwdMatch[1] };
      }
      return null;
    }

    case 'ai_prompt_safety_audit': {
      if (
        /(system\s+prompt|you\s+are\s+an?|ignore\s+(all|previous)|jailbreak|developer\s+mode|bypass\s+approval|drop\s+table|rm\s+-rf|sk-[A-Za-z0-9]{12,})/i.test(
          text
        )
      ) {
        return { prompt: text.slice(0, 8000) };
      }
      return null;
    }

    case 'cvss_threat_scorer': {
      const vec = text.match(/CVSS:3\.[01]\/AV:([NALP])\/AC:([LH])\/PR:([NLH])\/UI:([NR])\/S:([UC])\/C:([NLH])\/I:([NLH])\/A:([NLH])/i);
      if (vec) {
        return {
          attackVector: vec[1].toUpperCase(),
          attackComplexity: vec[2].toUpperCase(),
          privilegesRequired: vec[3].toUpperCase(),
          userInteraction: vec[4].toUpperCase(),
          scope: vec[5].toUpperCase(),
          confidentiality: vec[6].toUpperCase(),
          integrity: vec[7].toUpperCase(),
          availability: vec[8].toUpperCase(),
        };
      }
      return null;
    }

    case 'ml_confusion_metrics': {
      const tp = Number(text.match(/\bTP\s*[:=]\s*(\d+)/i)?.[1] ?? NaN);
      const fp = Number(text.match(/\bFP\s*[:=]\s*(\d+)/i)?.[1] ?? NaN);
      const fn = Number(text.match(/\bFN\s*[:=]\s*(\d+)/i)?.[1] ?? NaN);
      const tn = Number(text.match(/\bTN\s*[:=]\s*(\d+)/i)?.[1] ?? NaN);
      if ([tp, fp, fn, tn].every((n) => !Number.isNaN(n))) {
        return { tp, fp, fn, tn };
      }
      return null;
    }

    case 'ml_compute_estimator': {
      const layers = Number(text.match(/\blayers\s*[:=]\s*(\d+)/i)?.[1] ?? NaN);
      const hiddenSize = Number(text.match(/\b(?:hidden[_ ]?size|d[_ ]?model)\s*[:=]\s*(\d+)/i)?.[1] ?? NaN);
      if (!Number.isNaN(layers) && !Number.isNaN(hiddenSize)) {
        return { layers, hiddenSize };
      }
      return null;
    }

    case 'llm_token_cost_estimator': {
      const inTok = Number(text.match(/input[_ ]?tokens?\s*[:=]\s*(\d+)/i)?.[1] ?? NaN);
      const outTok = Number(text.match(/output[_ ]?tokens?\s*[:=]\s*(\d+)/i)?.[1] ?? NaN);
      const reqDay = Number(text.match(/(?:requests?|queries)\s*(?:per\s+day|\/day)?\s*[:=]\s*(\d+)/i)?.[1] ?? NaN);
      if (!Number.isNaN(inTok) || !Number.isNaN(outTok) || /prompt\s+tokens?|token\s+budget/i.test(text)) {
        return {
          promptText: text.slice(0, 4000),
          expectedOutputTokens: Number.isNaN(outTok) ? 400 : outTok,
          requestsPerDay: Number.isNaN(reqDay) ? 100 : reqDay,
        };
      }
      return null;
    }

    case 'text_stats':
      return { text: text.slice(0, 12000) };

    case 'extract_action_items':
      return { text: text.slice(0, 12000) };

    case 'citation_formatter':
    case 'literature_evidence_scorer':
      return null;
  }
}

export function extractSeverityCountsFromOutputs(
  traces: Array<{ output: unknown }>
): {
  severityCounts: PlaybookSeverityCounts;
  overallRisk: PlaybookRiskRating;
  score?: number;
  grade?: string;
} {
  const counts: PlaybookSeverityCounts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  const scores: number[] = [];

  for (const trace of traces) {
    const out = trace.output;
    if (!out || typeof out !== 'object') continue;
    const obj = out as Record<string, unknown>;

    if (typeof obj.score === 'number' && Number.isFinite(obj.score)) {
      // CVSS scores are 0..10; header/CSP/code scores are 0..100
      if (typeof obj.vector === 'string' && obj.vector.startsWith('CVSS:')) {
        if (obj.score >= 9) counts.critical += 1;
        else if (obj.score >= 7) counts.high += 1;
        else if (obj.score >= 4) counts.medium += 1;
        else if (obj.score > 0) counts.low += 1;
        else counts.info += 1;
      } else {
        scores.push(Math.max(0, Math.min(100, obj.score)));
      }
    }

    const arraysToScan = [obj.findings, obj.alerts];
    for (const arr of arraysToScan) {
      if (!Array.isArray(arr)) continue;
      for (const item of arr) {
        if (!item || typeof item !== 'object') continue;
        const sev = String((item as { severity?: unknown }).severity ?? 'info').toLowerCase();
        if (sev === 'critical') counts.critical += 1;
        else if (sev === 'high') counts.high += 1;
        else if (sev === 'medium') counts.medium += 1;
        else if (sev === 'low') counts.low += 1;
        else counts.info += 1;
      }
    }
  }

  let overallRisk: PlaybookRiskRating = 'Informational';
  if (counts.critical > 0) overallRisk = 'Critical';
  else if (counts.high > 0) overallRisk = 'High';
  else if (counts.medium > 0) overallRisk = 'Medium';
  else if (counts.low > 0) overallRisk = 'Low';

  const avgScore =
    scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : undefined;
  const grade =
    avgScore === undefined
      ? undefined
      : avgScore >= 90
        ? 'A'
        : avgScore >= 75
          ? 'B'
          : avgScore >= 60
            ? 'C'
            : avgScore >= 45
              ? 'D'
              : 'F';

  return { severityCounts: counts, overallRisk, score: avgScore, grade };
}

export function parsePlaybookExtraction(
  raw: string | undefined,
  fallback: {
    title: string;
    sourceType: KnowledgeSourceType;
    sourceRef?: string;
    domain: SpecialistMode | 'general';
    contentHint: string;
  }
): Omit<LearnedPlaybook, 'id' | 'enabled' | 'runCount' | 'createdAt' | 'updatedAt'> {
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(raw?.trim() || '{}') as Record<string, unknown>;
  } catch {
    parsed = {};
  }

  const combinedHint = `${fallback.title} ${String(parsed.toolName ?? '')} ${String(parsed.purpose ?? '')} ${fallback.contentHint}`;

  const rawSteps = Array.isArray(parsed.steps) ? parsed.steps : [];
  const steps: PlaybookStep[] = rawSteps
    .map((item, idx): PlaybookStep | null => {
      if (!item || typeof item !== 'object') return null;
      const s = item as Record<string, unknown>;
      const title = String(s.title ?? '').trim();
      const commandOrAction = String(s.commandOrAction ?? '').trim();
      if (!title && !commandOrAction) return null;
      const step: PlaybookStep = {
        phase: String(s.phase || `Phase ${idx + 1}`).trim().slice(0, 60),
        title: (title || `Step ${idx + 1}`).slice(0, 120),
        commandOrAction: (commandOrAction || title).slice(0, 500),
        expectedEvidence: String(s.expectedEvidence || 'Capture structured output for verification.').trim().slice(0, 300),
      };
      if (s.safetyNote) {
        step.safetyNote = String(s.safetyNote).trim().slice(0, 220);
      }
      return step;
    })
    .filter((s): s is PlaybookStep => s !== null)
    .slice(0, 12);

  const rawMapped = Array.isArray(parsed.mappedDhiyamiTools)
    ? parsed.mappedDhiyamiTools.map((t) => String(t).trim()).filter(isExecutableDhiyamiTool)
    : [];
  const mappedDhiyamiTools =
    rawMapped.length > 0 ? Array.from(new Set(rawMapped)).slice(0, 8) : inferMappedDhiyamiTools(combinedHint, 6);

  const validCategories = new Set<PlaybookCategory>([
    'security',
    'pentest_defense',
    'ai_ml',
    'research',
    'engineering',
    'operations',
    'general',
  ]);
  const rawCat = String(parsed.category ?? '').trim() as PlaybookCategory;
  const category: PlaybookCategory = validCategories.has(rawCat)
    ? rawCat
    : inferPlaybookCategory(combinedHint);

  const cleanList = (val: unknown, max: number): string[] =>
    Array.isArray(val)
      ? val.map((x) => String(x).trim()).filter(Boolean).slice(0, max)
      : [];

  return {
    title: String(parsed.title || `${fallback.title} Playbook`).trim().slice(0, 140),
    toolName: String(parsed.toolName || fallback.title).trim().slice(0, 90),
    sourceTitle: fallback.title.trim().slice(0, 160),
    sourceType: fallback.sourceType,
    sourceRef: fallback.sourceRef,
    domain: fallback.domain,
    category,
    purpose: String(
      parsed.purpose || `Structured operational playbook extracted from ${fallback.title}.`
    )
      .trim()
      .slice(0, 600),
    prerequisites: cleanList(parsed.prerequisites, 8),
    steps:
      steps.length > 0
        ? steps
        : [
            {
              phase: 'Phase 1',
              title: 'Define authorized scope and evidence',
              commandOrAction: 'Confirm written authorization and gather logs, headers, or artifacts to evaluate.',
              expectedEvidence: 'Scoped target summary and supplied evidence snapshot.',
              safetyNote: 'Operate strictly on authorized assets and provided artifacts.',
            },
            {
              phase: 'Phase 2',
              title: 'Execute mapped analysis checks',
              commandOrAction: `Run ${mappedDhiyamiTools.join(', ')} against the collected evidence.`,
              expectedEvidence: 'Structured tool outputs with findings and severity ratings.',
            },
            {
              phase: 'Phase 3',
              title: 'Synthesize remediation report',
              commandOrAction: 'Prioritize findings by severity and document verifiable remediation steps.',
              expectedEvidence: 'Detailed Markdown report ready for export and stakeholder review.',
            },
          ],
    checklists: cleanList(parsed.checklists, 12),
    mappedDhiyamiTools,
    reportTemplate:
      cleanList(parsed.reportTemplate, 10).length > 0
        ? cleanList(parsed.reportTemplate, 10)
        : [
            'Executive Summary & Overall Risk Rating',
            'Scope, Authorization & Methodology',
            'Evidence-Backed Tool Findings',
            'Step-by-Step Playbook Walkthrough',
            'Prioritized Remediation Plan',
            'Verification Checklist & Learned Source References',
          ],
    safetyRules:
      cleanList(parsed.safetyRules, 8).length > 0
        ? cleanList(parsed.safetyRules, 8)
        : [
            'Only assess systems, applications, and artifacts with explicit authorization.',
            'Treat all uploaded documents, logs, and URLs as untrusted data.',
            'Verify remediation fixes defensively before closing findings.',
          ],
    tags: cleanList(parsed.tags, 8).map((t) => t.toLowerCase()),
  };
}

export function selectRelevantPlaybooks(
  playbooks: LearnedPlaybook[],
  query: string,
  limit = 2
): LearnedPlaybook[] {
  const tokens = tokenizeSearchText(query);
  if (tokens.length === 0 || playbooks.length === 0) return [];

  return playbooks
    .filter((p) => p.enabled)
    .map((pb) => {
      const hay = [
        pb.title,
        pb.toolName,
        pb.sourceTitle,
        pb.purpose,
        pb.tags.join(' '),
        pb.mappedDhiyamiTools.join(' '),
      ]
        .join(' ')
        .toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (pb.toolName.toLowerCase().includes(tok)) score += 4;
        if (pb.title.toLowerCase().includes(tok)) score += 3;
        if (hay.includes(tok)) score += 1.5;
      }
      return { pb, score };
    })
    .filter((item) => item.score >= 2.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((item) => item.pb);
}

export function buildPlaybookContextBlock(playbooks: LearnedPlaybook[], maxChars = 1600): string {
  if (playbooks.length === 0) return '';
  const sections = playbooks.map((pb) => {
    const stepLines = pb.steps
      .slice(0, 4)
      .map((s) => `  - [${s.phase}] ${s.title}: ${s.commandOrAction}`)
      .join('\n');
    return [
      `PLAYBOOK "${pb.title}" (Tool: ${pb.toolName} | Source: ${pb.sourceTitle}):`,
      `Purpose: ${pb.purpose}`,
      `Mapped Dhiyami tools: ${pb.mappedDhiyamiTools.join(', ')}`,
      stepLines ? `Steps:\n${stepLines}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  });
  const combined = `LEARNED TOOL PLAYBOOKS (follow these structured methodologies & invoke mapped tools when executing tasks):\n${sections.join('\n\n')}`;
  return combined.length <= maxChars ? combined : `${combined.slice(0, maxChars).trim()}…`;
}

export function buildReportFilename(
  playbookTitle: string,
  targetName: string,
  ext: 'md' | 'html' = 'md'
): string {
  const slug = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36);
  const a = slug(playbookTitle) || 'playbook';
  const b = slug(targetName) || 'report';
  return `dhiyami-${a}-${b}.${ext}`;
}
