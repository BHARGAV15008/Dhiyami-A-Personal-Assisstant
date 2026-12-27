import { buildLearnedContextBlock, selectRelevantKnowledge } from '../shared/learning';
import { buildPlaybookContextBlock, selectRelevantPlaybooks } from '../shared/playbooks';
import { resolveAdaptiveTone } from '../shared/rules';
import { SPECIALIST_PROFILES } from '../shared/specialists';
import type { AgentDefinition, AgentRunRecord, ChatToolTrace, ToneMode } from '../shared/types';
import { extractCitations, getGeminiClient } from './gemini';
import { bumpKnowledgeUsage, getDb, makeId, recordAgentRun } from './store';
import { executeToolByName } from './toolExecutor';

/**
 * Executes a single specialized AI agent against its own allowed tool subset
 * with up to 3 parallel tool-calling rounds. Designed for concurrent dispatch.
 */
export async function runSingleAgentTask(params: {
  agent: AgentDefinition;
  taskPrompt: string;
  batchId?: string;
  toneMode?: ToneMode;
  hourOfDay?: number;
  dayOfWeek?: number;
}): Promise<AgentRunRecord> {
  const { agent, taskPrompt, batchId, toneMode, hourOfDay, dayOfWeek } = params;
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();
  const db = getDb();

  const allowedSet = new Set(agent.allowedTools);
  const boundTools = db.tools.filter(
    (t) => t.enabled && t.safetyTier !== 'blocked' && allowedSet.has(t.name)
  );

  const toolDeclarations = boundTools.map((tool) => ({
    type: 'function' as const,
    name: tool.name,
    description: `${tool.description}${tool.safetyTier === 'confirm' ? ' (Note: execution pauses for operator approval.)' : ''}`,
    parameters: tool.parameters as unknown as Record<string, unknown>,
  }));

  const toneDecision = resolveAdaptiveTone({
    requestedMode: toneMode ?? agent.toneMode ?? 'auto',
    prompt: taskPrompt,
    specialistMode: agent.specialistMode,
    hourOfDay,
    dayOfWeek,
  });

  const relevantKnowledge = db.learningSettings?.autoInjectKnowledge
    ? selectRelevantKnowledge(
        db.knowledge ?? [],
        taskPrompt,
        agent.specialistMode,
        db.learningSettings.maxInjectedEntries
      )
    : [];
  const learnedBlock = buildLearnedContextBlock({
    relevantKnowledge,
    appliedCoreDirectives: db.evolutions ?? [],
  });
  const playbookBlock = buildPlaybookContextBlock(
    selectRelevantPlaybooks(db.playbooks ?? [], taskPrompt, 2)
  );
  if (relevantKnowledge.length > 0) {
    bumpKnowledgeUsage(relevantKnowledge.map((k) => k.id));
  }

  const profile = SPECIALIST_PROFILES[agent.specialistMode];
  const systemInstruction = [
    profile.systemPrompt,
    toneDecision.systemDirective,
    `Agent Name: ${agent.name} (${agent.role})`,
    agent.systemPrompt,
    learnedBlock,
    playbookBlock,
    `Allowed tools for this agent: ${boundTools.map((t) => `${t.name} [${t.safetyTier}]`).join(', ') || 'none'}.`,
    'You are running as a specialized agent inside a concurrent multi-agent team. Focus strictly on your assigned domain and keep your deliverable concise, structured, and grounded in actual tool outputs.',
  ]
    .filter(Boolean)
    .join('\n');

  const traces: ChatToolTrace[] = [];
  const citations: Array<{ url: string; title?: string }> = [];
  let awaitingApproval = false;

  try {
    const ai = getGeminiClient();
    let interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: taskPrompt,
      system_instruction: systemInstruction,
      tools: toolDeclarations.length > 0 ? toolDeclarations : undefined,
      generation_config: { thinking_level: agent.thinkingLevel },
    });

    citations.push(...extractCitations(interaction.steps as Array<Record<string, unknown>> | undefined));

    for (let round = 0; round < 3; round++) {
      const calls = (interaction.steps ?? []).filter(
        (step): step is { type: 'function_call'; id: string; name: string; arguments: Record<string, unknown> } =>
          step.type === 'function_call'
      );
      if (calls.length === 0) break;

      const resultSteps = await Promise.all(
        calls.map(async (call) => {
          const callArgs =
            call.arguments && typeof call.arguments === 'object' ? (call.arguments as Record<string, unknown>) : {};
          if (!allowedSet.has(call.name)) {
            const deniedMsg = `Tool "${call.name}" is outside ${agent.name}'s allowlist.`;
            traces.push({
              id: makeId('trace'),
              toolName: call.name,
              args: callArgs,
              status: 'blocked',
              durationMs: 0,
              output: deniedMsg,
            });
            return {
              type: 'function_result' as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ status: 'blocked', error: deniedMsg }),
            };
          }

          const outcome = await executeToolByName(call.name, callArgs, { source: 'assistant' });
          if (outcome.status === 'awaiting_approval') awaitingApproval = true;

          const serialized =
            outcome.status === 'ok' || outcome.status === 'awaiting_approval'
              ? typeof outcome.output === 'string'
                ? outcome.output
                : JSON.stringify(outcome.output, null, 2)
              : JSON.stringify({ status: outcome.status, error: outcome.error || outcome.summary });

          traces.push({
            id: makeId('trace'),
            toolName: call.name,
            args: callArgs,
            status: outcome.status,
            durationMs: outcome.durationMs,
            output: serialized,
            approvalId: outcome.approvalId,
          });

          return {
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            result: serialized,
          };
        })
      );

      interaction = await ai.interactions.create({
        model: 'gemini-helium',
        previous_interaction_id: interaction.id,
        input: resultSteps,
        system_instruction: systemInstruction,
        tools: toolDeclarations.length > 0 ? toolDeclarations : undefined,
        generation_config: { thinking_level: agent.thinkingLevel },
      });
      citations.push(...extractCitations(interaction.steps as Array<Record<string, unknown>> | undefined));
    }

    const completedAt = new Date().toISOString();
    const record: AgentRunRecord = {
      id: makeId('arun'),
      batchId,
      agentId: agent.id,
      agentName: agent.name,
      agentRole: agent.role,
      taskPrompt,
      status: awaitingApproval ? 'awaiting_approval' : 'completed',
      output: interaction.output_text?.trim() || 'Completed tool calls without additional text output.',
      tone: toneDecision.tone,
      toneReason: toneDecision.reason,
      traces,
      citations: citations.length > 0 ? citations : undefined,
      durationMs: Math.max(1, Date.now() - startedMs),
      startedAt,
      completedAt,
    };
    recordAgentRun(record);
    return record;
  } catch (err) {
    const completedAt = new Date().toISOString();
    const errorMsg = err instanceof Error ? err.message : 'Agent execution failed.';
    const record: AgentRunRecord = {
      id: makeId('arun'),
      batchId,
      agentId: agent.id,
      agentName: agent.name,
      agentRole: agent.role,
      taskPrompt,
      status: 'failed',
      output: '',
      tone: toneDecision.tone,
      toneReason: toneDecision.reason,
      traces,
      durationMs: Math.max(1, Date.now() - startedMs),
      error: errorMsg,
      startedAt,
      completedAt,
    };
    recordAgentRun(record);
    return record;
  }
}
