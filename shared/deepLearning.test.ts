import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildMasteryMarkdown,
  buildMasteryQueries,
  computeKnowledgeReadiness,
  parseDeepResearchOutput,
  sanitizeReferenceUrls,
} from './deepLearning';

describe('deepLearning helpers', () => {
  it('allows public HTTP(S) URLs and blocks private, loopback, credentialed, and non-HTTP URLs', () => {
    const res = sanitizeReferenceUrls([
      'https://owasp.org/Top10/',
      'https://owasp.org/Top10/',
      'http://127.0.0.1:8080/admin',
      'http://169.254.169.254/latest/meta-data',
      'file:///etc/passwd',
      'https://user:pass@example.com/secret',
      'https://internal.local/doc',
      'not a url',
      'https://docs.python.org/3/',
    ]);
    assert.deepEqual(res.valid, ['https://owasp.org/Top10/', 'https://docs.python.org/3/']);
    assert.equal(res.rejected.length, 6);
  });

  it('expands a topic into 3 multi-angle mastery research queries', () => {
    const queries = buildMasteryQueries('JWT key rotation', 'cybersecurity');
    assert.equal(queries.length, 3);
    assert.ok(queries[0].includes('JWT key rotation'));
    assert.ok(queries[0].toLowerCase().includes('security'));
  });

  it('parses deep research JSON safely and computes bounded mastery score', () => {
    const parsed = parseDeepResearchOutput(
      JSON.stringify({
        title: 'Zero-Trust mTLS Rotation',
        summary: 'Short-lived workload certificates with automated rotation.',
        keyTakeaways: ['Use SPIFFE IDs', 'Automate 24h rotation'],
        implementationSteps: ['Deploy CA', 'Enable mTLS strict mode'],
        verificationChecks: ['Verify handshake failure without cert'],
        codeOrCommandNotes: ['openssl s_client -connect host:443'],
        crossSourceNotes: {
          agreements: ['Short TTL limits blast radius'],
          contradictionsOrGaps: ['Legacy sidecars need permissive migration'],
        },
        tags: ['mTLS', 'Zero-Trust'],
        confidence: 1.5,
      }),
      'Fallback'
    );
    assert.equal(parsed.confidence, 0.99);
    assert.deepEqual(parsed.tags, ['mtls', 'zero-trust']);

    const score = computeKnowledgeReadiness({
      citationsCount: 4,
      urlsReadCount: 2,
      existingBooksMatched: 2,
      hasOtherAiNotes: true,
      takeawaysCount: 5,
      implementationStepsCount: 4,
      verificationChecksCount: 3,
      hasPlaybook: true,
    });
    assert.ok(score >= 85 && score <= 100);
  });

  it('builds structured Markdown mastery guide with citations and checklist', () => {
    const md = buildMasteryMarkdown({
      result: {
        title: 'RAG Evaluation Guide',
        summary: 'Measure faithfulness and recall before shipping.',
        keyTakeaways: ['Track context recall'],
        implementationSteps: ['Build golden QA set'],
        verificationChecks: ['Verify faithfulness >= 0.85'],
        codeOrCommandNotes: ['npm test'],
        crossSourceNotes: { agreements: ['Golden sets prevent regressions'], contradictionsOrGaps: [] },
        tags: ['rag', 'eval'],
        confidence: 0.9,
        masteryScore: 88,
      },
      topic: 'RAG evaluation',
      domain: 'ai_ml',
      citations: [{ url: 'https://example.com/rag', title: 'RAG Docs' }],
      existingKnowledgeRefs: [{ title: 'AI Systems Handbook', sourceType: 'book' }],
      usedOtherAiNotes: true,
    });
    assert.ok(md.includes('## Step-by-Step Implementation Blueprint'));
    assert.ok(md.includes('- [ ] Verify faithfulness >= 0.85'));
    assert.ok(md.includes('[RAG Docs](https://example.com/rag)'));
    assert.ok(md.includes('[book] AI Systems Handbook'));
  });
});
