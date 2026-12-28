import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KnowledgeStore,
  buildLearnedContext,
  chunkText,
  computeDomainMastery,
  extractReadableText,
  rankChunks,
} from '../server/learningEngine';

test('extractReadableText strips scripts/nav/styles and preserves headings', () => {
  const html = `
    <html>
      <head><title>Zero Trust Guide</title><style>.x{color:red}</style><script>alert(1)</script></head>
      <body>
        <nav>Menu Home</nav>
        <main>
          <h1>Core Architecture</h1>
          <p>Verify explicitly &amp; use least privilege access everywhere.</p>
        </main>
        <footer>Copyright 2026</footer>
      </body>
    </html>
  `;
  const out = extractReadableText(html, 'text/html');
  assert.equal(out.title, 'Zero Trust Guide');
  assert.ok(out.text.includes('# Core Architecture'));
  assert.ok(out.text.includes('Verify explicitly & use least privilege'));
  assert.ok(!out.text.includes('alert(1)'));
  assert.ok(!out.text.includes('Menu Home'));
});

test('chunkText creates overlapping heading-aware chunks', () => {
  const body = `# Chapter 1\n\n${'distributed consensus raft leader election log replication '.repeat(60)}`;
  const chunks = chunkText(body, { targetWords: 80, overlapWords: 15 });
  assert.ok(chunks.length >= 4);
  assert.equal(chunks[0].heading, 'Chapter 1');
  assert.ok(chunks[0].wordCount <= 85);
});

test('KnowledgeStore persists, ranks via BM25, builds chat context, and tracks mastery', () => {
  const store = new KnowledgeStore(null);
  const srcA = store.addSource({
    type: 'book',
    title: 'Designing Data-Intensive Applications',
    domain: 'Distributed Systems',
    origin: 'Martin Kleppmann',
    rawText: '# Consensus\n\nLinearizability provides a recency guarantee on reads and writes using total order broadcast and Raft leader leases.',
    summary: 'Deep dive on consistency and consensus.',
    concepts: ['Linearizability', 'Raft', 'Total Order Broadcast'],
    citations: [{ url: 'https://dataintensive.net', title: 'DDIA' }],
    blueprint: {
      objective: 'Build fault-tolerant replicated state machine',
      principles: ['Use quorum reads/writes', 'Bound clock drift assumptions'],
      pitfalls: ['Split-brain during network partition'],
      steps: ['Elect leader with monotonic term', 'Append replicated log entries'],
      codeOrConfig: 'term += 1; voteFor = selfId;',
      verificationChecklist: ['Kill leader and assert recovery'],
    },
    quiz: [{ question: 'What does linearizability guarantee?', expectedAnswer: 'Recency guarantee for single-object reads/writes.' }],
  });

  store.addSource({
    type: 'google',
    title: 'CSS Grid Layout Notes',
    domain: 'Frontend',
    origin: 'css grid guide',
    rawText: 'CSS grid enables two-dimensional responsive layouts with fr units and minmax tracks.',
    summary: 'Overview of CSS Grid.',
    concepts: ['CSS Grid'],
    blueprint: {
      objective: 'Build responsive dashboard grid',
      principles: ['Use minmax for fluidity'],
      pitfalls: [],
      steps: ['Define grid-template-columns'],
      codeOrConfig: '',
      verificationChecklist: [],
    },
  });

  const hits = store.search('raft consensus linearizability', 3);
  assert.ok(hits.length >= 1);
  assert.equal(hits[0].source?.id, srcA.id);

  const before = srcA.masteryScore;
  store.markVerified(srcA.id);
  store.recordImplementation('Implement Raft log', 'Distributed Systems', [srcA.id]);
  assert.ok((store.getSource(srcA.id)?.masteryScore || 0) >= before);

  const ctx = buildLearnedContext('how to avoid split brain in raft', store, 2);
  assert.ok(ctx.context.includes('Designing Data-Intensive Applications'));
  assert.equal(ctx.usedSources[0].id, srcA.id);

  const domains = computeDomainMastery(store.overview().sources);
  assert.equal(domains.length, 2);
  assert.ok(store.deleteSource(srcA.id));
  assert.equal(store.getSource(srcA.id), undefined);
});

test('rankChunks handles empty query gracefully', () => {
  assert.deepEqual(rankChunks('', [], new Map(), 5), []);
});
