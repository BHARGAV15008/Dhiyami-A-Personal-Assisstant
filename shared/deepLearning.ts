import type { KnowledgeEntry, SpecialistMode } from './types';

export interface DeepResearchResult {
  title: string;
  summary: string;
  keyTakeaways: string[];
  implementationSteps: string[];
  verificationChecks: string[];
  codeOrCommandNotes: string[];
  crossSourceNotes: {
    agreements: string[];
    contradictionsOrGaps: string[];
  };
  tags: string[];
  confidence: number;
  masteryScore: number;
}

const PRIVATE_HOST_RE =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\]|172\.(1[6-9]|2\d|3[0-1])\.)/i;

/**
 * Validates up to 5 public HTTP(S) URLs for browser/url_context reading,
 * stripping duplicates, credentials, non-HTTP schemes, and private/loopback targets.
 */
export function sanitizeReferenceUrls(rawUrls: string[], maxCount = 5): {
  valid: string[];
  rejected: string[];
} {
  const valid: string[] = [];
  const rejected: string[] = [];
  const seen = new Set<string>();

  for (const item of rawUrls) {
    const trimmed = String(item || '').trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        rejected.push(trimmed);
        continue;
      }
      if (parsed.username || parsed.password) {
        rejected.push(trimmed);
        continue;
      }
      const host = parsed.hostname.toLowerCase();
      if (!host || PRIVATE_HOST_RE.test(host) || host.endsWith('.local') || host.endsWith('.internal')) {
        rejected.push(trimmed);
        continue;
      }
      const canonical = parsed.toString();
      if (!seen.has(canonical) && valid.length < maxCount) {
        seen.add(canonical);
        valid.push(canonical);
      }
    } catch {
      rejected.push(trimmed);
    }
  }

  return { valid, rejected };
}

/**
 * Expands a single user learning topic into focused multi-angle research prompts
 * covering current standards, pitfalls/security, and concrete implementation steps.
 */
export function buildMasteryQueries(
  topic: string,
  domain: SpecialistMode | 'general' = 'general'
): string[] {
  const clean = topic.trim();
  if (!clean) return [];
  const domainHint =
    domain === 'cybersecurity'
      ? 'defensive security controls & OWASP/NIST guidance'
      : domain === 'ai_ml'
        ? 'model architecture, benchmarks, evaluation & deployment'
        : domain === 'coder'
          ? 'production architecture, TypeScript/Node patterns & testing'
          : domain === 'operations'
            ? 'reliability, automation & observability workflows'
            : 'authoritative best practices & production standards';

  return [
    `${clean} latest official documentation and ${domainHint}`,
    `${clean} common failure modes, caveats, and real-world engineering trade-offs`,
    `${clean} step-by-step implementation guide and verification checklist`,
  ];
}

/**
 * Safely parses the structured JSON returned by Gemini during deep mastery distillation.
 */
export function parseDeepResearchOutput(
  raw: string | undefined,
  fallbackTitle: string
): Omit<DeepResearchResult, 'masteryScore'> {
  const cleanArray = (val: unknown, max: number): string[] =>
    Array.isArray(val)
      ? val.map((v) => String(v ?? '').trim()).filter(Boolean).slice(0, max)
      : [];

  try {
    const parsed = JSON.parse(raw?.trim() || '{}') as Record<string, unknown>;
    const cross =
      parsed.crossSourceNotes && typeof parsed.crossSourceNotes === 'object'
        ? (parsed.crossSourceNotes as Record<string, unknown>)
        : {};
    const confidenceRaw = Number(parsed.confidence);
    const confidence = Number.isFinite(confidenceRaw)
      ? Math.max(0.4, Math.min(0.99, Math.round(confidenceRaw * 100) / 100))
      : 0.84;

    return {
      title: String(parsed.title || fallbackTitle).trim().slice(0, 140),
      summary: String(parsed.summary || '').trim().slice(0, 800),
      keyTakeaways: cleanArray(parsed.keyTakeaways, 8),
      implementationSteps: cleanArray(parsed.implementationSteps, 8),
      verificationChecks: cleanArray(parsed.verificationChecks, 6),
      codeOrCommandNotes: cleanArray(parsed.codeOrCommandNotes, 6),
      crossSourceNotes: {
        agreements: cleanArray(cross.agreements, 6),
        contradictionsOrGaps: cleanArray(cross.contradictionsOrGaps, 6),
      },
      tags: cleanArray(parsed.tags, 8).map((t) => t.toLowerCase()),
      confidence,
    };
  } catch {
    return {
      title: fallbackTitle.slice(0, 140),
      summary: (raw || '').trim().slice(0, 600),
      keyTakeaways: [],
      implementationSteps: [],
      verificationChecks: [],
      codeOrCommandNotes: [],
      crossSourceNotes: { agreements: [], contradictionsOrGaps: [] },
      tags: ['deep-research'],
      confidence: 0.72,
    };
  }
}

/**
 * Deterministic mastery score (0–100) reflecting how thoroughly a learned topic
 * is backed by live citations, cross-checked books/AI notes, executable steps, and playbooks.
 */
export function computeKnowledgeReadiness(params: {
  citationsCount: number;
  urlsReadCount: number;
  existingBooksMatched: number;
  hasOtherAiNotes: boolean;
  takeawaysCount: number;
  implementationStepsCount: number;
  verificationChecksCount: number;
  hasPlaybook: boolean;
}): number {
  let score = 20;
  score += Math.min(20, params.citationsCount * 4);
  score += Math.min(10, params.urlsReadCount * 5);
  score += Math.min(10, params.existingBooksMatched * 3);
  if (params.hasOtherAiNotes) score += 8;
  score += Math.min(12, params.takeawaysCount * 2);
  score += Math.min(10, params.implementationStepsCount * 2);
  score += Math.min(5, params.verificationChecksCount);
  if (params.hasPlaybook) score += 5;
  return Math.max(0, Math.min(100, Math.round(score)));
}

/**
 * Builds a rich Markdown mastery guide stored in Dhiyami's searchable RAG Knowledge Base
 * so future chat turns and specialist agents can retrieve exact steps and checks.
 */
export function buildMasteryMarkdown(params: {
  result: DeepResearchResult;
  topic: string;
  domain: SpecialistMode | 'general';
  citations: Array<{ url: string; title?: string }>;
  existingKnowledgeRefs: Array<Pick<KnowledgeEntry, 'title' | 'sourceType'>>;
  usedOtherAiNotes: boolean;
}): string {
  const sections: string[] = [
    `# ${params.result.title}`,
    '',
    `**Topic:** ${params.topic}  `,
    `**Domain:** ${params.domain}  `,
    `**Mastery Score:** ${params.result.masteryScore}/100 · **Confidence:** ${Math.round(params.result.confidence * 100)}%`,
    '',
    '## Executive Summary',
    params.result.summary,
  ];

  if (params.result.keyTakeaways.length > 0) {
    sections.push('', '## Key Principles & Takeaways');
    for (const item of params.result.keyTakeaways) sections.push(`- ${item}`);
  }

  if (params.result.implementationSteps.length > 0) {
    sections.push('', '## Step-by-Step Implementation Blueprint');
    params.result.implementationSteps.forEach((step, idx) => {
      sections.push(`${idx + 1}. ${step}`);
    });
  }

  if (params.result.codeOrCommandNotes.length > 0) {
    sections.push('', '## Commands & Implementation Patterns');
    for (const note of params.result.codeOrCommandNotes) sections.push(`- ${note}`);
  }

  if (params.result.verificationChecks.length > 0) {
    sections.push('', '## Verification & QA Checklist');
    for (const chk of params.result.verificationChecks) sections.push(`- [ ] ${chk}`);
  }

  if (
    params.result.crossSourceNotes.agreements.length > 0 ||
    params.result.crossSourceNotes.contradictionsOrGaps.length > 0
  ) {
    sections.push('', '## Cross-Source Analysis');
    for (const ag of params.result.crossSourceNotes.agreements) {
      sections.push(`- **Verified agreement:** ${ag}`);
    }
    for (const gap of params.result.crossSourceNotes.contradictionsOrGaps) {
      sections.push(`- **Caveat / divergence:** ${gap}`);
    }
  }

  if (params.existingKnowledgeRefs.length > 0 || params.usedOtherAiNotes) {
    sections.push('', '## Internal Sources Cross-Checked');
    if (params.usedOtherAiNotes) {
      sections.push('- External AI response notes provided by operator');
    }
    for (const ref of params.existingKnowledgeRefs) {
      sections.push(`- [${ref.sourceType}] ${ref.title}`);
    }
  }

  if (params.citations.length > 0) {
    sections.push('', '## Grounded Web Citations');
    for (const cit of params.citations) {
      sections.push(`- [${cit.title || cit.url}](${cit.url})`);
    }
  }

  return sections.join('\n');
}
