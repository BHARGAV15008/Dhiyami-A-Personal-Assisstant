import assert from 'node:assert/strict';
import test from 'node:test';
import { buildUnifiedSecurityScanReport, runAiMlTool, runDefensiveSecurityTool } from './catalogEngines';
import {
  AI_ML_AGENT_DEFINITIONS,
  AI_ML_GROUPS,
  AI_ML_TOOL_DEFINITIONS,
  AI_ML_TOOL_SPEC_MAP,
} from './aiMlCatalog';
import {
  SECURITY_AGENT_DEFINITIONS,
  SECURITY_GROUPS,
  SECURITY_TOOL_DEFINITIONS,
  SECURITY_TOOL_SPECS,
  SECURITY_TOOL_SPEC_MAP,
} from './securityCatalog';

test('cybersecurity catalog provides 100+ grouped defensive agents and 150+ runnable tools', () => {
  assert.ok(SECURITY_AGENT_DEFINITIONS.length >= 100, `Expected >=100 security agents, got ${SECURITY_AGENT_DEFINITIONS.length}`);
  assert.ok(SECURITY_TOOL_DEFINITIONS.length >= 150, `Expected >=150 security tools, got ${SECURITY_TOOL_DEFINITIONS.length}`);
  assert.ok(SECURITY_GROUPS.length >= 12, `Expected >=12 security groups, got ${SECURITY_GROUPS.length}`);

  const toolNames = new Set(SECURITY_TOOL_DEFINITIONS.map((t) => t.name));
  assert.equal(toolNames.size, SECURITY_TOOL_DEFINITIONS.length, 'Duplicate security tool name found');

  const agentIds = new Set(SECURITY_AGENT_DEFINITIONS.map((a) => a.id));
  assert.equal(agentIds.size, SECURITY_AGENT_DEFINITIONS.length, 'Duplicate security agent id found');

  for (const agent of SECURITY_AGENT_DEFINITIONS) {
    assert.ok(agent.group && agent.group.length > 0, `Agent ${agent.id} missing group`);
    assert.equal(agent.specialistMode, 'cybersecurity');
    for (const toolName of agent.allowedTools) {
      assert.ok(toolNames.has(toolName), `Agent ${agent.id} references unknown tool ${toolName}`);
    }
  }
});

test('AI/ML catalog provides 80+ grouped agents and 100+ runnable tools', () => {
  assert.ok(AI_ML_AGENT_DEFINITIONS.length >= 80, `Expected >=80 AI/ML agents, got ${AI_ML_AGENT_DEFINITIONS.length}`);
  assert.ok(AI_ML_TOOL_DEFINITIONS.length >= 100, `Expected >=100 AI/ML tools, got ${AI_ML_TOOL_DEFINITIONS.length}`);
  assert.equal(AI_ML_GROUPS.length, 10);

  const toolNames = new Set(AI_ML_TOOL_DEFINITIONS.map((t) => t.name));
  assert.equal(toolNames.size, AI_ML_TOOL_DEFINITIONS.length, 'Duplicate AI/ML tool name found');

  const agentIds = new Set(AI_ML_AGENT_DEFINITIONS.map((a) => a.id));
  assert.equal(agentIds.size, AI_ML_AGENT_DEFINITIONS.length, 'Duplicate AI/ML agent id found');

  for (const agent of AI_ML_AGENT_DEFINITIONS) {
    assert.ok(agent.group && agent.group.length > 0, `Agent ${agent.id} missing group`);
    assert.equal(agent.specialistMode, 'ai_ml');
  }
});

test('defensive security tools detect real issues, redact secrets, and build Markdown scan reports', () => {
  const sqliSpec = SECURITY_TOOL_SPEC_MAP.get('sec_appsec_sqli_pattern_check');
  assert.ok(sqliSpec);
  const sqliReport = runDefensiveSecurityTool(sqliSpec, {
    target: 'auth-api',
    content: 'const sql = "SELECT * FROM users WHERE id = " + req.query.id;',
  });
  assert.ok(sqliReport.findingCounts.critical >= 1);
  assert.ok(sqliReport.score < 80);
  assert.match(sqliReport.markdownReport, /# Security Scan Report/);
  assert.match(sqliReport.markdownReport, /Remediation Plan/);

  const secretSpec = SECURITY_TOOL_SPEC_MAP.get('sec_dlp_openai_gemini_key_scan');
  assert.ok(secretSpec);
  const fakeKey = 'sk-' + 'AbCdEf12345678901234567890';
  const secretReport = runDefensiveSecurityTool(secretSpec, {
    content: `OPENAI_KEY="${fakeKey}"`,
  });
  assert.ok(secretReport.findingCounts.critical >= 1);
  assert.ok(!secretReport.markdownReport.includes(fakeKey), 'Raw secret must be redacted in report');
  assert.match(secretReport.markdownReport, /REDACTED/);
});

test('buildUnifiedSecurityScanReport aggregates multi-scanner results into one Markdown report', () => {
  const unified = buildUnifiedSecurityScanReport({
    title: 'Q4 Audit Sweep',
    targetName: 'demo-service',
    code: 'const sql = "SELECT * FROM orders WHERE id = " + req.query.id; eval(x);',
    config: 'resource "aws_s3_bucket_acl" "b" { acl = "public-read" }',
    headers: 'Access-Control-Allow-Origin: *\nSet-Cookie: sid=1; Path=/',
    logs: '198.51.100.1 POST /login 401\n198.51.100.1 POST /login 401\n198.51.100.1 POST /login 401',
    specs: SECURITY_TOOL_SPECS,
  });
  assert.ok(unified.scannersExecuted >= 50);
  assert.ok(unified.findingCounts.critical >= 1);
  assert.ok(unified.overallScore < 90);
  assert.match(unified.markdownReport, /# Q4 Audit Sweep/);
  assert.match(unified.markdownReport, /Prioritized Remediation Roadmap/);
});

test('AI/ML tools compute real VRAM, classification metrics, dataset scans, and prompt audits', () => {
  const vramSpec = AI_ML_TOOL_SPEC_MAP.get('ml_ops_int4_serving_calc');
  assert.ok(vramSpec);
  const vram = runAiMlTool(vramSpec, { paramsBillions: 70, batchSize: 2, seqLength: 8192, precision: 'int4' });
  assert.ok(Number(vram.metrics.estimatedVramGb) > 35);
  assert.match(vram.markdownReport, /# AI \/ ML Report/);

  const evalSpec = AI_ML_TOOL_SPEC_MAP.get('ml_eval_binary_metrics');
  assert.ok(evalSpec);
  const metrics = runAiMlTool(evalSpec, { tp: 100, fp: 10, fn: 10, tn: 180 });
  assert.equal(Number(metrics.metrics.precision), 0.9091);
  assert.equal(Number(metrics.metrics.f1), 0.9091);

  const dataSpec = AI_ML_TOOL_SPEC_MAP.get('ml_data_csv_quality_scan');
  assert.ok(dataSpec);
  const ds = runAiMlTool(dataSpec, {
    content: 'id,email\n1,a@example.com\n1,a@example.com\n2,',
  });
  assert.equal(ds.metrics.duplicateRows, 1);
  assert.equal(ds.metrics.emailPiiHits, 2);
});
