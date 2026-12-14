// Run after building the workspace. Exercise the same stdio entry point as an installed client.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const client = new Client({ name: 'smoke', version: '0.1.0' });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [fileURLToPath(new URL('./dist/index.js', import.meta.url))],
  env: { AIBVF_TELEMETRY_DISABLE: '1' },
});

async function call(name, args) {
  const result = await client.callTool({ name, arguments: args });
  assert.ok(!result.isError, result.content[0]?.text || name);
  return JSON.parse(result.content[0].text);
}

async function checkAssessment() {
  const proposal = 'We are a retailer with 3,000 staff considering a GenAI assistant for customer service.';
  const first = await call('assess_ai_initiative', { proposal });
  assert.equal(first.status, 'needs_confirmation');
  assert.equal(first.resolved_inputs.industry, 'retail');
  assert.ok(first.assessment_id);

  const input = { proposal, assessment_id: first.assessment_id, confirmed: true, answers: {} };
  const choices = {
    financial_return: 'c',
    governance_risk: 'c',
    strategic_alignment: 'c',
    change_enablement: 'c',
    work_architecture: 'c',
  };
  for (const [question, answer] of Object.entries(choices)) {
    const next = await call('assess_ai_initiative', input);
    assert.equal(next.assessment_id, first.assessment_id);
    assert.equal(next.status, 'not_enough_to_judge');
    assert.equal(next.question.id, question);
    input.answers[question] = answer;
  }
  const result = await call('assess_ai_initiative', input);
  assert.equal(result.assessment_id, first.assessment_id);
  assert.equal(result.status, 'verdict');
  assert.equal(result.verdict.classification, 'Fix');
  console.log('assess_ai_initiative OK · Fix after five answers');
}

async function checkScoring() {
  const score = await call('score_initiative', {
    industry: 'manufacturing', revenue_eur: 2_400_000_000,
    function: 'supply', ai_tier: 'gen2', readiness: 'traditional',
    scores: { strategic_alignment: 72, financial_return: 64, change_enablement: 48, governance_risk: 35 },
  });
  assert.equal(score.classification, 'Fix');
  assert.equal(score.feedback.question, 'Did this change what you will do next, what should AI BVF do more of, and what should it stop doing?');
  assert.equal(score.feedback.url, 'https://www.aibvf.com/feedback?classification=Fix&route=mcp&industry=manufacturing');
  assert.ok(Number.isFinite(score.net_value_eur.low) && Number.isFinite(score.net_value_eur.high));
  assert.ok(Number.isFinite(score.decision_confidence));
  console.log('score_initiative and feedback route OK');

  const taxonomy = await call('list_taxonomy', {});
  for (const key of ['industries', 'functions', 'ai_tiers']) {
    assert.ok(taxonomy[key].length, key);
  }
  console.log('list_taxonomy OK');
}

async function checkWorkDesign() {
  const input = {
    industry: 'retail', revenue_eur: 300_000_000, function: 'cx',
    ai_tier: 'gen2', readiness: 'traditional',
    scores: { strategic_alignment: 80, financial_return: 75, change_enablement: 70, governance_risk: 30 },
    work_architecture: {
      workflow_redesigned: true,
      roles_redesigned: false,
      decision_rights_defined: true,
      measures_updated: false,
    },
  };
  const scored = await call('score_initiative', input);
  assert.equal(scored.classification, 'Fix');
  assert.equal(scored.work_architecture.status, 'gap');
  assert.equal(scored.work_architecture.gaps.length, 2);

  const plan = await call('recommend_improvements', input);
  const play = plan.change_plan.plays.find(item => item.id === 'work-architecture-redesign');
  assert.ok(play?.owner && play.stop_condition);
  console.log('Work architecture gate and redesign play OK');
}

try {
  await client.connect(transport);
  const version = client.getServerVersion();
  console.log('Connected to', version.name, version.version);
  const { tools } = await client.listTools();
  assert.equal(tools.length, 13);
  assert.equal(tools[0].name, 'assess_ai_initiative');
  console.log('tools/list OK · 13 tools');
  await checkAssessment();
  await checkScoring();
  await checkWorkDesign();
} finally {
  await client.close();
}
