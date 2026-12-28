import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AI_ML_AGENT_DEFINITIONS, AI_ML_TOOL_DEFINITIONS } from './aiMlCatalog';
import { routeCommandToCapabilities, searchCapabilities } from './commandRouter';
import { classifyChatIntent } from './rules';
import { SECURITY_AGENT_DEFINITIONS, SECURITY_TOOL_DEFINITIONS } from './securityCatalog';
import type { AgentDefinition, ToolDefinition } from './types';

function makeTools(): ToolDefinition[] {
  const now = '2026-12-27T00:00:00.000Z';
  const raw = [...SECURITY_TOOL_DEFINITIONS, ...AI_ML_TOOL_DEFINITIONS];
  return raw.map((t, i) => ({
    ...t,
    id: `tool-${i}`,
    runCount: 0,
    createdAt: now,
    updatedAt: now,
  }));
}

function makeAgents(): AgentDefinition[] {
  const now = '2026-12-27T00:00:00.000Z';
  const raw = [...SECURITY_AGENT_DEFINITIONS, ...AI_ML_AGENT_DEFINITIONS];
  return raw.map((a, i) => ({
    ...a,
    id: `agent-${i}`,
    runCount: 0,
    createdAt: now,
    updatedAt: now,
  }));
}

describe('commandRouter', () => {
  const tools = makeTools();
  const agents = makeAgents();

  it('routes SQL injection code review commands to AppSec tools & agents', () => {
    const res = routeCommandToCapabilities({
      prompt: 'Check this Express API query for SQL injection and parameterization issues',
      specialistMode: 'cybersecurity',
      tools,
      agents,
    });
    assert.ok(res.directTools.length <= 24, 'Direct tools must stay compact for low latency');
    assert.ok(
      res.directTools.some((t) => t.name.includes('sqli')),
      'Expected SQLi security tool to be prioritized'
    );
    assert.ok(
      res.suggestedAgents.some((a) => (a.group || '').includes('AppSec')),
      'Expected AppSec specialist agent in suggestedAgents'
    );
  });

  it('routes INT4 VRAM GPU serving requests to MLOps tools & agents', () => {
    const res = routeCommandToCapabilities({
      prompt: '70B model INT4 serving ke liye kitni GPU VRAM lagegi?',
      specialistMode: 'ai_ml',
      tools,
      agents,
    });
    assert.ok(
      res.directTools.some((t) => t.name === 'ml_ops_int4_serving_calc' || t.name.includes('vram')),
      'Expected INT4 / VRAM calculator to be routed for Hinglish prompt'
    );
    assert.ok(
      res.suggestedAgents.some((a) => (a.group || '').includes('MLOps')),
      'Expected MLOps agent to be suggested'
    );
  });

  it('searches across all 305+ security & AI/ML tools and 225+ agents', () => {
    const secHit = searchCapabilities({
      query: 'dmarc phishing',
      domain: 'cybersecurity',
      tools,
      agents,
    });
    assert.ok(secHit.totalToolMatches >= 1);
    assert.ok(secHit.totalAgentMatches >= 1);

    const ragHit = searchCapabilities({
      query: 'rag citation',
      domain: 'ai_ml',
      tools,
      agents,
    });
    assert.ok(ragHit.totalToolMatches >= 1);
    assert.ok(ragHit.totalAgentMatches >= 1);
  });

  it('never routes blocked or disabled tools into direct declarations', () => {
    const patched: ToolDefinition[] = [
      ...tools,
      {
        id: 'blocked-1',
        name: 'sec_sqli_blocked_test',
        displayName: 'Blocked SQLi Test',
        description: 'SQL injection blocked test tool',
        category: 'security',
        domain: 'cybersecurity',
        kind: 'builtin',
        safetyTier: 'blocked',
        enabled: true,
        isBuiltin: false,
        parameters: { type: 'object', properties: {}, required: [] },
        runCount: 0,
        createdAt: '2026-12-27T00:00:00.000Z',
        updatedAt: '2026-12-27T00:00:00.000Z',
      },
    ];
    const res = routeCommandToCapabilities({
      prompt: 'sec_sqli_blocked_test',
      specialistMode: 'cybersecurity',
      tools: patched,
      agents,
    });
    assert.ok(!res.directTools.some((t) => t.name === 'sec_sqli_blocked_test'));
  });

  it('classifies Hinglish security/AI commands as task turns while keeping greetings casual', () => {
    assert.equal(classifyChatIntent('Security report banao mere API ka').kind, 'task');
    assert.equal(classifyChatIntent('70B INT4 VRAM batao').kind, 'task');
    assert.equal(classifyChatIntent('Mera website jaanch karo').kind, 'task');
    assert.equal(classifyChatIntent('hi dhiyami').kind, 'casual');
  });
});
