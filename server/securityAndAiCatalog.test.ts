import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALL_AI_TOOL_BLUEPRINTS,
  ALL_SECURITY_TOOL_BLUEPRINTS,
  buildMassiveSecurityAndAiAgents,
  buildMassiveSecurityAndAiTools,
} from './securityAndAiCatalog';
import { executeCatalogTool } from './securityAndAiExecutor';

test('massive security and AI/ML catalog meets counts and grouping', () => {
  const ts = '2026-12-27T00:00:00.000Z';
  const agents = buildMassiveSecurityAndAiAgents(ts);
  const tools = buildMassiveSecurityAndAiTools(ts);

  const secAgents = agents.filter((a) => a.specialistMode === 'cybersecurity');
  const aiAgents = agents.filter((a) => a.specialistMode === 'ai_ml');

  assert.ok(secAgents.length >= 100, `Expected >=100 security agents, got ${secAgents.length}`);
  assert.ok(aiAgents.length >= 80, `Expected >=80 AI/ML agents, got ${aiAgents.length}`);
  assert.ok(ALL_SECURITY_TOOL_BLUEPRINTS.length >= 150, `Expected >=150 security tools, got ${ALL_SECURITY_TOOL_BLUEPRINTS.length}`);
  assert.ok(ALL_AI_TOOL_BLUEPRINTS.length >= 100, `Expected >=100 AI/ML tools, got ${ALL_AI_TOOL_BLUEPRINTS.length}`);
  assert.ok(tools.length >= 250);

  for (const a of agents) assert.ok(a.group && a.group.length > 0);
  for (const t of tools) assert.ok(t.group && t.group.length > 0);
});

test('security_scan_report and domain tools produce real findings and Markdown scan reports', async () => {
  const report = (await executeCatalogTool('security_scan_report', {
    target: 'TestAPI',
    input: 'el.innerHTML = req.query.q; fetch("http://169.254.169.254/latest/meta-data/");',
  })) as { findingsCount: number; markdownReport: string };

  assert.ok(report.findingsCount >= 2);
  assert.ok(report.markdownReport.includes('# Comprehensive Security Scan & Report'));
  assert.ok(report.markdownReport.includes('CRITICAL'));

  const aiRes = (await executeCatalogTool('ai_transformer_vram_est', {
    input: '{"layers":32,"hiddenSize":4096,"seqLen":8192,"batch":1}',
  })) as { markdownReport: string; metrics: { vramEstimate?: unknown } };

  assert.ok(aiRes.metrics.vramEstimate);
  assert.ok(aiRes.markdownReport.includes('AI/ML Report'));
});
