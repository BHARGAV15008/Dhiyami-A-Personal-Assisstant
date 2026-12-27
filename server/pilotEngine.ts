import { buildLocalPilotPlan, isRiskyPilotAction, type PilotActionKind, type PilotPlan, type PilotStep } from '../shared/pilot';
import { getGeminiClient, isGeminiConfigured } from './gemini';

const VALID_ACTIONS = new Set<PilotActionKind>([
  'move',
  'air_click',
  'air_double_click',
  'air_right_click',
  'type_text',
  'hotkey',
  'scroll_up',
  'scroll_down',
  'open_url',
  'wait',
]);

const PILOT_PLAN_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [
              'move',
              'air_click',
              'air_double_click',
              'air_right_click',
              'type_text',
              'hotkey',
              'scroll_up',
              'scroll_down',
              'open_url',
              'wait',
            ],
          },
          label: { type: 'string' },
          url: { type: 'string' },
          text: { type: 'string' },
          nx: { type: 'number' },
          ny: { type: 'number' },
          bridgeAction: { type: 'string' },
          ms: { type: 'number' },
        },
        required: ['action', 'label'],
      },
    },
  },
  required: ['summary', 'steps'],
};

/**
 * Plans an OpenUltron-style Pilot sequence using fast Gemini Flash-Lite when available,
 * or deterministic <5ms local planning for instant commands.
 */
export async function planPilotGoal(goal: string): Promise<PilotPlan> {
  const clean = goal.trim();
  if (!clean) return buildLocalPilotPlan('');

  // Fast-path obvious deterministic commands in <5ms without waiting on an LLM
  const local = buildLocalPilotPlan(clean);
  if (local.steps.length > 0 && local.steps[0].action !== 'wait') {
    return local;
  }

  if (!isGeminiConfigured()) {
    return local;
  }

  try {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input: `Plan a concise, safe 1-to-5 step desktop Pilot sequence for this user request: "${clean}"`,
      system_instruction: [
        'You are Dhiyami Pilot (inspired by OpenUltron Pilot Mode).',
        'Break the user goal into concrete OS/browser steps using only the allowed actions.',
        'For opening websites, use action "open_url" with "url".',
        'For typing text, use action "type_text" with "text".',
        'For copy/cut/paste/undo/select-all/window-switch, use action "hotkey" with "bridgeAction" set to edit_copy, edit_cut, edit_paste, edit_undo, edit_select_all, or window_switch.',
        'Never invent dangerous shell commands. Keep steps minimal and fast.',
      ].join('\n'),
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: PILOT_PLAN_SCHEMA,
      },
      generation_config: { thinking_level: 'minimal' },
      store: false,
    });

    const textOut = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(textOut) as {
      summary?: string;
      steps?: Array<Record<string, unknown>>;
    };
    const rawSteps = Array.isArray(parsed.steps) ? parsed.steps.slice(0, 6) : [];
    const steps: PilotStep[] = rawSteps
      .filter((s) => VALID_ACTIONS.has(s.action as PilotActionKind))
      .map((s, idx) => {
        const action = s.action as PilotActionKind;
        const label = String(s.label ?? action).slice(0, 120);
        const args: Record<string, unknown> = {};
        if (typeof s.url === 'string' && s.url.trim()) args.url = s.url.trim();
        if (typeof s.text === 'string' && s.text.trim()) args.text = s.text;
        if (typeof s.nx === 'number') args.nx = s.nx;
        if (typeof s.ny === 'number') args.ny = s.ny;
        if (typeof s.bridgeAction === 'string') args.action = s.bridgeAction;
        if (typeof s.ms === 'number') args.ms = s.ms;
        return {
          id: `pilot-step-${idx + 1}`,
          action,
          label,
          args,
          risky: isRiskyPilotAction(label, action, args),
          status: 'pending',
        };
      });

    if (steps.length === 0) return local;
    return {
      goal: clean,
      summary: String(parsed.summary || local.summary),
      steps,
      requiresConfirmation: steps.some((s) => s.risky),
      source: 'ai',
    };
  } catch {
    return local;
  }
}
