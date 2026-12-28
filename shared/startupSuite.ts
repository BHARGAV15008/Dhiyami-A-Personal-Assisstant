import { auditAiPromptSecurity, type SecurityFinding } from './rules';
import {
  auditContainerOrK8s,
  auditOpenApiSpec,
  auditSbomDependencies,
} from './modernSecurity';
import type {
  ComplianceControl,
  ComplianceFramework,
  ModelCardEntry,
} from './types';

export interface FrameworkReadiness {
  framework: ComplianceFramework;
  total: number;
  passing: number;
  inProgress: number;
  gap: number;
  percent: number;
}

export interface ComplianceSummary {
  overallPercent: number;
  total: number;
  passing: number;
  inProgress: number;
  gap: number;
  byFramework: FrameworkReadiness[];
}

const FRAMEWORKS: ComplianceFramework[] = ['SOC 2', 'ISO 27001', 'GDPR', 'EU AI Act'];

export function computeComplianceSummary(controls: ComplianceControl[]): ComplianceSummary {
  let total = 0;
  let passing = 0;
  let inProgress = 0;
  let gap = 0;

  const byFramework: FrameworkReadiness[] = FRAMEWORKS.map((fw) => {
    const subset = controls.filter((c) => c.framework === fw);
    const p = subset.filter((c) => c.status === 'passing').length;
    const ip = subset.filter((c) => c.status === 'in_progress').length;
    const g = subset.filter((c) => c.status === 'gap').length;
    total += subset.length;
    passing += p;
    inProgress += ip;
    gap += g;
    const weighted = subset.length > 0 ? Math.round(((p + ip * 0.5) / subset.length) * 100) : 0;
    return {
      framework: fw,
      total: subset.length,
      passing: p,
      inProgress: ip,
      gap: g,
      percent: weighted,
    };
  });

  const overallPercent = total > 0 ? Math.round(((passing + inProgress * 0.5) / total) * 100) : 0;
  return { overallPercent, total, passing, inProgress, gap, byFramework };
}

export interface DatasetAuditReport {
  format: 'JSON' | 'CSV / Tabular' | 'Text Records';
  recordsAnalyzed: number;
  missingCells: number;
  duplicateRows: number;
  piiCounts: {
    emails: number;
    phones: number;
    ssnLike: number;
    cardLike: number;
    secrets: number;
  };
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  findings: SecurityFinding[];
  passed: string[];
}

/**
 * Deterministic passive scanner for AI/ML training or RAG datasets (CSV, JSON, or JSONL).
 * Flags PII patterns, hardcoded API keys/secrets, duplicate records, and missing values.
 */
export function scanDatasetPiiAndQuality(rawText: string): DatasetAuditReport {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Dataset sample cannot be empty.');
  }

  let format: DatasetAuditReport['format'] = 'Text Records';
  let recordsAnalyzed = 0;
  let missingCells = 0;
  let duplicateRows = 0;

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const rows = Array.isArray(parsed) ? parsed : [parsed];
      format = 'JSON';
      recordsAnalyzed = rows.length;
      const seen = new Set<string>();
      for (const row of rows) {
        const key = JSON.stringify(row);
        if (seen.has(key)) duplicateRows += 1;
        else seen.add(key);
        if (row && typeof row === 'object') {
          for (const val of Object.values(row as Record<string, unknown>)) {
            if (val === null || val === undefined || String(val).trim() === '') {
              missingCells += 1;
            }
          }
        }
      }
    } catch {
      format = 'Text Records';
    }
  }

  if (recordsAnalyzed === 0) {
    const lines = trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const hasCsvHeader = lines.length >= 2 && lines[0].includes(',');
    format = hasCsvHeader ? 'CSV / Tabular' : 'Text Records';
    const dataLines = hasCsvHeader ? lines.slice(1) : lines;
    recordsAnalyzed = dataLines.length;
    const seen = new Set<string>();
    for (const line of dataLines) {
      if (seen.has(line)) duplicateRows += 1;
      else seen.add(line);
      if (hasCsvHeader) {
        const cols = line.split(',');
        for (const col of cols) {
          if (col.trim() === '' || /^null$/i.test(col.trim()) || /^n\/a$/i.test(col.trim())) {
            missingCells += 1;
          }
        }
      }
    }
  }

  const emails = (trimmed.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g) ?? []).length;
  const phones = (trimmed.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}\b/g) ?? []).length;
  const ssnLike = (trimmed.match(/\b\d{3}-\d{2}-\d{4}\b/g) ?? []).length;
  const cardLike = (trimmed.match(/\b(?:\d[ -]*?){13,16}\b/g) ?? []).filter((m) => {
    const digits = m.replace(/\D/g, '');
    return digits.length >= 13 && digits.length <= 16;
  }).length;
  const secrets = (
    trimmed.match(/(AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z\-_]{30,}|sk-[A-Za-z0-9]{18,}|ghp_[A-Za-z0-9]{20,})/g) ?? []
  ).length;

  const findings: SecurityFinding[] = [];
  const passed: string[] = [];
  let score = 100;

  if (secrets > 0) {
    score -= 35;
    findings.push({
      id: 'ds-secrets',
      severity: 'critical',
      title: `Exposed API key or secret token pattern (${secrets})`,
      evidence: `${secrets} secret-like string(s) detected in dataset`,
      fix: 'Scrub secrets immediately, rotate any live keys, and add pre-ingestion regex redaction.',
    });
  } else {
    passed.push('No hardcoded API key or token patterns found.');
  }

  if (ssnLike > 0 || cardLike > 0) {
    score -= 28;
    findings.push({
      id: 'ds-sensitive-id',
      severity: 'critical',
      title: `High-sensitivity ID/card pattern detected (SSN: ${ssnLike}, Card: ${cardLike})`,
      evidence: `Found ${ssnLike} SSN-like and ${cardLike} payment-card-like sequence(s)`,
      fix: 'Remove or tokenize regulated financial/government identifiers before training or RAG indexing.',
    });
  }

  if (emails > 0 || phones > 0) {
    score -= Math.min(20, emails * 4 + phones * 4);
    findings.push({
      id: 'ds-contact-pii',
      severity: 'high',
      title: `Personal contact PII detected (Emails: ${emails}, Phones: ${phones})`,
      evidence: `${emails} email(s), ${phones} phone number(s)`,
      fix: 'Anonymize or replace personal identifiers with synthetic placeholders ([EMAIL], [PHONE]) for GDPR/CCPA readiness.',
    });
  } else {
    passed.push('No raw email addresses or phone numbers detected.');
  }

  if (duplicateRows > 0) {
    score -= Math.min(12, duplicateRows * 4);
    findings.push({
      id: 'ds-duplicates',
      severity: 'medium',
      title: `Duplicate rows detected (${duplicateRows})`,
      evidence: `${duplicateRows} repeated record(s) across ${recordsAnalyzed} rows`,
      fix: 'Deduplicate records to prevent train/eval leakage and inflated benchmark accuracy.',
    });
  } else {
    passed.push('No exact duplicate records detected.');
  }

  if (missingCells > 0) {
    score -= Math.min(10, missingCells * 2);
    findings.push({
      id: 'ds-missing',
      severity: 'low',
      title: `Missing or empty values found (${missingCells})`,
      evidence: `${missingCells} empty/null cell(s)`,
      fix: 'Impute, filter, or validate required columns prior to fine-tuning or evaluation.',
    });
  } else {
    passed.push('No missing/empty cells detected in sample.');
  }

  const finalScore = Math.max(0, Math.min(100, score));
  const grade: DatasetAuditReport['grade'] =
    finalScore >= 90 ? 'A' : finalScore >= 80 ? 'B' : finalScore >= 65 ? 'C' : finalScore >= 50 ? 'D' : 'F';

  return {
    format,
    recordsAnalyzed,
    missingCells,
    duplicateRows,
    piiCounts: { emails, phones, ssnLike, cardLike, secrets },
    score: finalScore,
    grade,
    findings,
    passed,
  };
}

export interface UnitEconomicsInput {
  monthlyCustomers: number;
  avgRequestsPerCustomer: number;
  avgInputTokens: number;
  avgOutputTokens: number;
  inputCostPer1M: number;
  outputCostPer1M: number;
  gpuInfraMonthly: number;
  supportCostMonthly: number;
  pricePerCustomerMonthly: number;
}

export interface UnitEconomicsResult {
  totalMonthlyRequests: number;
  monthlyInputTokensM: number;
  monthlyOutputTokensM: number;
  monthlyApiCost: number;
  monthlyTotalCogs: number;
  cogsPerCustomer: number;
  monthlyRevenue: number;
  grossProfit: number;
  grossMarginPct: number;
  breakEvenCustomers: number | null;
  suggestedTiers: Array<{ tier: string; monthlyPrice: number; targetMarginPct: number }>;
}

export function evaluateStartupUnitEconomics(input: UnitEconomicsInput): UnitEconomicsResult {
  const customers = Math.max(0, Number(input.monthlyCustomers) || 0);
  const reqsPerCust = Math.max(0, Number(input.avgRequestsPerCustomer) || 0);
  const inTok = Math.max(0, Number(input.avgInputTokens) || 0);
  const outTok = Math.max(0, Number(input.avgOutputTokens) || 0);
  const inPrice = Math.max(0, Number(input.inputCostPer1M) || 0);
  const outPrice = Math.max(0, Number(input.outputCostPer1M) || 0);
  const gpu = Math.max(0, Number(input.gpuInfraMonthly) || 0);
  const support = Math.max(0, Number(input.supportCostMonthly) || 0);
  const price = Math.max(0, Number(input.pricePerCustomerMonthly) || 0);

  const totalMonthlyRequests = customers * reqsPerCust;
  const monthlyInputTokensM = (totalMonthlyRequests * inTok) / 1_000_000;
  const monthlyOutputTokensM = (totalMonthlyRequests * outTok) / 1_000_000;
  const monthlyApiCost = monthlyInputTokensM * inPrice + monthlyOutputTokensM * outPrice;
  const fixedCogs = gpu + support;
  const monthlyTotalCogs = monthlyApiCost + fixedCogs;
  const variableCostPerCust =
    (reqsPerCust * inTok) / 1_000_000 * inPrice + (reqsPerCust * outTok) / 1_000_000 * outPrice;
  const cogsPerCustomer = customers > 0 ? monthlyTotalCogs / customers : variableCostPerCust;
  const monthlyRevenue = customers * price;
  const grossProfit = monthlyRevenue - monthlyTotalCogs;
  const grossMarginPct = monthlyRevenue > 0 ? (grossProfit / monthlyRevenue) * 100 : 0;

  const contributionPerCust = price - variableCostPerCust;
  const breakEvenCustomers =
    contributionPerCust > 0 ? Math.ceil(fixedCogs / contributionPerCust) : null;

  const round2 = (n: number) => Math.round(n * 100) / 100;
  const baseUnit = Math.max(1, cogsPerCustomer);

  return {
    totalMonthlyRequests: Math.round(totalMonthlyRequests),
    monthlyInputTokensM: round2(monthlyInputTokensM),
    monthlyOutputTokensM: round2(monthlyOutputTokensM),
    monthlyApiCost: round2(monthlyApiCost),
    monthlyTotalCogs: round2(monthlyTotalCogs),
    cogsPerCustomer: round2(cogsPerCustomer),
    monthlyRevenue: round2(monthlyRevenue),
    grossProfit: round2(grossProfit),
    grossMarginPct: round2(grossMarginPct),
    breakEvenCustomers,
    suggestedTiers: [
      { tier: 'Starter', monthlyPrice: Math.max(19, Math.ceil(baseUnit / 0.35)), targetMarginPct: 65 },
      { tier: 'Growth', monthlyPrice: Math.max(79, Math.ceil((baseUnit * 2.5) / 0.28)), targetMarginPct: 72 },
      { tier: 'Enterprise', monthlyPrice: Math.max(299, Math.ceil((baseUnit * 7) / 0.22)), targetMarginPct: 78 },
    ],
  };
}

export interface ReleaseGateResult {
  decision: 'GO' | 'CONDITIONAL' | 'HOLD';
  overallScore: number;
  checksRun: Array<{
    area: string;
    score: number;
    critical: number;
    high: number;
    status: 'pass' | 'warn' | 'block';
  }>;
  blockingIssues: string[];
  signOffMarkdown: string;
}

/**
 * Combined pre-release gate checking any supplied OpenAPI spec, SBOM/package.json,
 * Dockerfile/K8s manifest, and AI system prompt.
 */
export function evaluateReleaseGate(params: {
  releaseName: string;
  openApiSpec?: string;
  sbomManifest?: string;
  containerManifest?: string;
  aiPrompt?: string;
}): ReleaseGateResult {
  const checksRun: ReleaseGateResult['checksRun'] = [];
  const blockingIssues: string[] = [];

  const pushCheck = (area: string, score: number, findings: SecurityFinding[]) => {
    const critical = findings.filter((f) => f.severity === 'critical').length;
    const high = findings.filter((f) => f.severity === 'high').length;
    const status: 'pass' | 'warn' | 'block' =
      critical > 0 || score < 55 ? 'block' : high > 0 || score < 80 ? 'warn' : 'pass';
    checksRun.push({ area, score, critical, high, status });
    for (const f of findings) {
      if (f.severity === 'critical' || f.severity === 'high') {
        blockingIssues.push(`[${area} · ${f.severity.toUpperCase()}] ${f.title}`);
      }
    }
  };

  if (params.openApiSpec?.trim()) {
    try {
      const r = auditOpenApiSpec(params.openApiSpec);
      pushCheck('OpenAPI / REST', r.score, r.findings);
    } catch (err) {
      checksRun.push({ area: 'OpenAPI / REST', score: 0, critical: 1, high: 0, status: 'block' });
      blockingIssues.push(`[OpenAPI / REST · ERROR] ${err instanceof Error ? err.message : 'Invalid JSON'}`);
    }
  }

  if (params.sbomManifest?.trim()) {
    try {
      const r = auditSbomDependencies(params.sbomManifest);
      pushCheck('SBOM / Supply Chain', r.score, r.findings);
    } catch (err) {
      checksRun.push({ area: 'SBOM / Supply Chain', score: 0, critical: 1, high: 0, status: 'block' });
      blockingIssues.push(`[SBOM / Supply Chain · ERROR] ${err instanceof Error ? err.message : 'Invalid manifest'}`);
    }
  }

  if (params.containerManifest?.trim()) {
    const r = auditContainerOrK8s(params.containerManifest);
    pushCheck('Dockerfile / K8s', r.score, r.findings);
  }

  if (params.aiPrompt?.trim()) {
    const r = auditAiPromptSecurity(params.aiPrompt);
    pushCheck('AI Prompt Guardrails', r.score, r.findings);
  }

  const overallScore =
    checksRun.length > 0
      ? Math.round(checksRun.reduce((sum, c) => sum + c.score, 0) / checksRun.length)
      : 0;

  const hasBlock = checksRun.some((c) => c.status === 'block');
  const hasWarn = checksRun.some((c) => c.status === 'warn');
  const decision: ReleaseGateResult['decision'] =
    checksRun.length === 0 || hasBlock ? 'HOLD' : hasWarn ? 'CONDITIONAL' : 'GO';

  const dateStr = new Date().toISOString().slice(0, 10);
  const signOffMarkdown = [
    `# Release Security Gate — ${params.releaseName.trim() || 'Untitled Release'}`,
    '',
    `| Field | Value |`,
    `| --- | --- |`,
    `| Date | ${dateStr} |`,
    `| Decision | **${decision}** |`,
    `| Overall Score | ${overallScore}/100 |`,
    `| Checks Executed | ${checksRun.length} |`,
    '',
    '## Area Breakdown',
    ...checksRun.map((c) => `- **${c.area}**: ${c.score}/100 (${c.status.toUpperCase()} — C:${c.critical} H:${c.high})`),
    '',
    '## Blocking / High-Priority Items',
    ...(blockingIssues.length > 0 ? blockingIssues.map((i) => `- ${i}`) : ['- None. Release meets baseline defensive gate.']),
  ].join('\n');

  return { decision, overallScore, checksRun, blockingIssues, signOffMarkdown };
}

export function buildModelCardMarkdown(card: ModelCardEntry): string {
  return [
    `# AI Model Card — ${card.modelName}`,
    '',
    `| Field | Value |`,
    `| --- | --- |`,
    `| Version | \`${card.version}\` |`,
    `| Provider / Base | ${card.provider} |`,
    `| Owner | ${card.owner} |`,
    `| Risk Tier | **${card.riskTier.toUpperCase()}** (EU AI Act readiness) |`,
    `| Last Reviewed | ${card.updatedAt.slice(0, 10)} |`,
    '',
    '## Intended Use',
    card.intendedUse,
    '',
    '## Evaluation Metrics',
    card.evalMetrics,
    '',
    '## Guardrails & Safety Controls',
    card.guardrails,
    '',
    '## Known Limitations & Out-of-Scope Uses',
    card.limitations,
    '',
    '## Compliance Tags',
    card.complianceTags.length > 0 ? card.complianceTags.map((t) => `\`${t}\``).join(', ') : '_None specified_',
  ].join('\n');
}
