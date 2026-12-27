import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLearnedContextBlock,
  computeEvolutionStats,
  computeLineDiff,
  extractReadableTextFromHtml,
  scoreKnowledgeRelevance,
  selectRelevantKnowledge,
  tokenizeSearchText,
} from './learning';
import type { EvolutionProposal, KnowledgeEntry, UserFeedbackRecord } from './types';

const sampleEntries: KnowledgeEntry[] = [
  {
    id: 'k-sec',
    title: 'OWASP LLM Top 10 Prompt Injection Defenses',
    sourceType: 'web',
    domain: 'cybersecurity',
    summary: 'Isolate untrusted tool outputs and enforce allowlists outside model prompts.',
    keyTakeaways: ['Use strict JSON schemas', 'Enforce human approval for side effects'],
    tags: ['owasp', 'llm', 'prompt-injection', 'security'],
    confidence: 0.92,
    enabled: true,
    usageCount: 0,
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
  },
  {
    id: 'k-book',
    title: 'Designing Data-Intensive Applications',
    sourceType: 'book',
    author: 'Martin Kleppmann',
    domain: 'coder',
    summary: 'Prefer idempotent writes, event logs, and clear consistency models.',
    keyTakeaways: ['Treat distributed failures as normal', 'Keep derived views reproducible'],
    tags: ['architecture', 'distributed-systems', 'databases'],
    confidence: 0.95,
    enabled: true,
    usageCount: 0,
    createdAt: '2026-12-11T00:00:00.000Z',
    updatedAt: '2026-12-11T00:00:00.000Z',
  },
  {
    id: 'k-disabled',
    title: 'Disabled Old Note',
    sourceType: 'article',
    domain: 'general',
    summary: 'Should never be retrieved when disabled.',
    keyTakeaways: ['Ignore me'],
    tags: ['owasp', 'security'],
    confidence: 1,
    enabled: false,
    usageCount: 0,
    createdAt: '2026-12-09T00:00:00.000Z',
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'k-feedback',
    title: 'Operator prefers concise bullet summaries',
    sourceType: 'user_feedback',
    domain: 'general',
    summary: 'Always lead with the direct answer before supporting details.',
    keyTakeaways: ['Lead with conclusion', 'Use short bullets for comparisons'],
    tags: ['style', 'brevity', 'preference'],
    confidence: 0.9,
    enabled: true,
    usageCount: 0,
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-12T00:00:00.000Z',
  },
];

test('tokenizeSearchText deduplicates and drops stop words', () => {
  const tokens = tokenizeSearchText('The OWASP LLM guide and the OWASP defenses!');
  assert.deepEqual(tokens, ['owasp', 'llm', 'guide', 'defenses']);
});

test('scoreKnowledgeRelevance ignores disabled entries and boosts matching domain + tags', () => {
  assert.equal(scoreKnowledgeRelevance(sampleEntries[2], 'owasp security', 'cybersecurity'), -1);
  const secScore = scoreKnowledgeRelevance(sampleEntries[0], 'owasp prompt injection', 'cybersecurity');
  const bookScore = scoreKnowledgeRelevance(sampleEntries[1], 'owasp prompt injection', 'cybersecurity');
  assert.ok(secScore > bookScore);
});

test('selectRelevantKnowledge returns ordered enabled matches', () => {
  const matches = selectRelevantKnowledge(sampleEntries, 'distributed databases architecture', 'coder', 2);
  assert.equal(matches.length, 2);
  assert.equal(matches[0].id, 'k-book');
  assert.ok(matches.every((m) => m.enabled));
});

test('buildLearnedContextBlock injects latest applied core directive and knowledge', () => {
  const evo: EvolutionProposal = {
    id: 'evo-1',
    title: 'Sharper verification habit',
    targetType: 'core_directive',
    targetName: 'Dhiyami Core Directives',
    rationale: 'User feedback requested direct answers first.',
    previousContent: 'Old directive',
    proposedContent: 'Always state the direct conclusion in the first sentence.',
    confidence: 0.9,
    basedOnKnowledgeIds: ['k-feedback'],
    basedOnFeedbackIds: [],
    status: 'applied',
    versionTag: 'v1.1',
    createdAt: '2026-12-12T00:00:00.000Z',
    appliedAt: '2026-12-12T01:00:00.000Z',
  };
  const block = buildLearnedContextBlock({
    relevantKnowledge: [sampleEntries[1], sampleEntries[3]],
    appliedCoreDirectives: [evo],
  });
  assert.match(block, /SELF-EVOLVED CORE DIRECTIVE \(v1\.1/);
  assert.match(block, /Always state the direct conclusion/);
  assert.match(block, /\[Book\] Designing Data-Intensive Applications by Martin Kleppmann/);
  assert.match(block, /\[Feedback\] Operator prefers concise bullet summaries/);
});

test('computeEvolutionStats aggregates groups, sentiment, and version tag', () => {
  const feedback: UserFeedbackRecord[] = [
    { id: 'f1', rating: 'up', userPrompt: 'hi', assistantReply: 'hello', createdAt: '2026-12-12T00:00:00Z' },
    { id: 'f2', rating: 'up', userPrompt: 'ok', assistantReply: 'done', createdAt: '2026-12-12T00:00:00Z' },
    { id: 'f3', rating: 'down', userPrompt: 'x', assistantReply: 'y', createdAt: '2026-12-12T00:00:00Z' },
    { id: 'f4', rating: 'correction', userPrompt: 'a', assistantReply: 'b', correctionNote: 'be brief', createdAt: '2026-12-12T00:00:00Z' },
  ];
  const evolutions: EvolutionProposal[] = [
    {
      id: 'e1',
      title: 'A',
      targetType: 'core_directive',
      targetName: 'Core',
      rationale: 'r',
      previousContent: '',
      proposedContent: 'p',
      confidence: 0.9,
      basedOnKnowledgeIds: [],
      basedOnFeedbackIds: [],
      status: 'applied',
      versionTag: 'v1.1',
      createdAt: '2026-12-12T00:00:00Z',
    },
    {
      id: 'e2',
      title: 'B',
      targetType: 'agent_prompt',
      targetName: 'Principal Engineer',
      rationale: 'r',
      previousContent: '',
      proposedContent: 'p',
      confidence: 0.8,
      basedOnKnowledgeIds: [],
      basedOnFeedbackIds: [],
      status: 'pending',
      versionTag: 'v1.2',
      createdAt: '2026-12-12T00:00:00Z',
    },
  ];
  const stats = computeEvolutionStats(sampleEntries, feedback, evolutions);
  assert.equal(stats.totalKnowledge, 4);
  assert.equal(stats.activeKnowledge, 3);
  assert.equal(stats.byGroup.internet, 1);
  assert.equal(stats.byGroup.books, 2);
  assert.equal(stats.byGroup.feedback, 1);
  assert.equal(stats.satisfactionPct, 67);
  assert.equal(stats.appliedEvolutions, 1);
  assert.equal(stats.pendingProposals, 1);
  assert.equal(stats.versionTag, 'v1.1');
});

test('computeLineDiff marks same, removed, and added lines accurately', () => {
  const diff = computeLineDiff('line1\nold\nline3', 'line1\nnew\nline3\nextra');
  assert.deepEqual(diff, [
    { type: 'same', text: 'line1' },
    { type: 'removed', text: 'old' },
    { type: 'added', text: 'new' },
    { type: 'same', text: 'line3' },
    { type: 'added', text: 'extra' },
  ]);
});

test('extractReadableTextFromHtml removes scripts/styles and decodes entities', () => {
  const html = '<html><head><style>.a{color:red}</style><script>alert(1)</script></head><body><h1>Title</h1><p>Hello &amp; welcome</p></body></html>';
  const text = extractReadableTextFromHtml(html);
  assert.ok(!text.includes('alert'));
  assert.ok(!text.includes('color:red'));
  assert.ok(text.includes('Title'));
  assert.ok(text.includes('Hello & welcome'));
});

test('inferDomainFromTopic classifies security, AI/ML, engineering, and operations prompts', async () => {
  const { inferDomainFromTopic } = await import('./learning');
  assert.equal(inferDomainFromTopic('Zero-Trust mTLS firewall hardening'), 'cybersecurity');
  assert.equal(inferDomainFromTopic('Transformer KV-cache quantization and RAG evals'), 'ai_ml');
  assert.equal(inferDomainFromTopic('Idempotent TypeScript API caching architecture'), 'coder');
  assert.equal(inferDomainFromTopic('SLO incident monitoring workflow'), 'operations');
  assert.equal(inferDomainFromTopic('Time management habits'), 'general');
});

test('pickNextIdleTopic prioritizes queued topics and alternates web/ai synthesis', async () => {
  const { pickNextIdleTopic } = await import('./learning');
  const first = pickNextIdleTopic({
    queuedTopics: ['Advanced Kubernetes RBAC hardening', 'LoRA fine-tuning tradeoffs'],
    existingKnowledge: sampleEntries,
    completedHistoryCount: 0,
  });
  assert.equal(first.fromQueue, true);
  assert.equal(first.topic, 'Advanced Kubernetes RBAC hardening');
  assert.equal(first.domain, 'cybersecurity');
  assert.equal(first.mode, 'web');

  const second = pickNextIdleTopic({
    queuedTopics: [],
    existingKnowledge: sampleEntries,
    completedHistoryCount: 1,
    recentTopics: ['Indirect prompt injection defense patterns for tool-using AI agents'],
  });
  assert.equal(second.fromQueue, false);
  assert.ok(second.topic.length > 10);
});

test('shouldRunIdleCycle gates on enabled, idle window, cooldown, and daily cap', async () => {
  const { shouldRunIdleCycle, countCyclesToday } = await import('./learning');
  const now = Date.parse('2026-12-19T10:00:00.000Z');

  assert.equal(
    countCyclesToday(
      [
        { completedAt: '2026-12-19T01:00:00.000Z' },
        { completedAt: '2026-12-19T08:00:00.000Z' },
        { completedAt: '2026-12-18T23:59:00.000Z' },
      ],
      now
    ),
    2
  );

  // Disabled
  assert.equal(
    shouldRunIdleCycle({
      enabled: false,
      isRunning: false,
      geminiConfigured: true,
      lastActivityMs: now - 60 * 60_000,
      idleMinutes: 5,
      intervalMinutes: 30,
      cyclesToday: 0,
      maxDailyCycles: 6,
      nowMs: now,
    }).run,
    false
  );

  // Still active (not idle yet)
  const activeRes = shouldRunIdleCycle({
    enabled: true,
    isRunning: false,
    geminiConfigured: true,
    lastActivityMs: now - 2 * 60_000,
    idleMinutes: 5,
    intervalMinutes: 30,
    cyclesToday: 0,
    maxDailyCycles: 6,
    nowMs: now,
  });
  assert.equal(activeRes.run, false);
  assert.ok(activeRes.nextEligibleAt);

  // Daily cap hit
  assert.equal(
    shouldRunIdleCycle({
      enabled: true,
      isRunning: false,
      geminiConfigured: true,
      lastActivityMs: now - 60 * 60_000,
      idleMinutes: 5,
      intervalMinutes: 30,
      cyclesToday: 6,
      maxDailyCycles: 6,
      nowMs: now,
    }).run,
    false
  );

  // Ready to run
  assert.equal(
    shouldRunIdleCycle({
      enabled: true,
      isRunning: false,
      geminiConfigured: true,
      lastActivityMs: now - 10 * 60_000,
      lastCycleMs: now - 45 * 60_000,
      idleMinutes: 5,
      intervalMinutes: 30,
      cyclesToday: 2,
      maxDailyCycles: 6,
      nowMs: now,
    }).run,
    true
  );
});
