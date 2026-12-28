import {
  countCyclesToday,
  pickNextIdleTopic,
  shouldRunIdleCycle,
} from '../shared/learning';
import { computeAutoLearnCooldownMs, isQuotaErrorMessage } from '../shared/pcBridge';
import type { AutoLearnCycleRecord, AutoLearnStatus } from '../shared/types';
import { isGeminiConfigured } from './gemini';
import {
  learnFromAiSynthesis,
  learnFromInternet,
  proposeSelfEvolution,
} from './learningEngine';
import {
  addAutoLearnCycle,
  addExecutionLog,
  getDb,
  makeId,
  updateLearningSettings,
} from './store';

let lastActivityMs = Date.now();
let isRunningCycle = false;
let schedulerHandle: NodeJS.Timeout | null = null;
let consecutiveFailures = 0;
let cooldownUntilMs = 0;
let cooldownReason: string | undefined;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s.`));
    }, ms);
    if (typeof timer.unref === 'function') timer.unref();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Records operator/assistant activity so free-time auto-learning waits politely
 * until Dhiyami is genuinely idle before running background research cycles.
 */
export function touchUserActivity() {
  lastActivityMs = Date.now();
}

export function getAutoLearnStatus(): AutoLearnStatus {
  const db = getDb();
  const nowMs = Date.now();
  const settings = db.learningSettings;
  const history = db.autoLearnHistory ?? [];

  const cyclesToday = countCyclesToday(history, nowMs);
  const lastCycleAt = history[0]?.completedAt;
  const lastCycleMs = lastCycleAt ? Date.parse(lastCycleAt) : undefined;
  const completedHistoryCount = history.filter((h) => h.status === 'completed').length;
  const recentTopics = history.slice(0, 6).map((h) => h.topic);

  const planned = pickNextIdleTopic({
    queuedTopics: settings.autoLearnTopics ?? [],
    existingKnowledge: db.knowledge ?? [],
    completedHistoryCount,
    recentTopics,
  });

  const decision = shouldRunIdleCycle({
    enabled: settings.autoLearnWhenIdle,
    isRunning: isRunningCycle,
    geminiConfigured: isGeminiConfigured(),
    lastActivityMs,
    lastCycleMs: lastCycleMs && Number.isFinite(lastCycleMs) ? lastCycleMs : undefined,
    idleMinutes: settings.idleMinutes,
    intervalMinutes: settings.intervalMinutes,
    cyclesToday,
    maxDailyCycles: settings.maxDailyCycles,
    nowMs,
  });

  const inCooldown = cooldownUntilMs > nowMs;
  const effectiveNextEligible = inCooldown
    ? new Date(cooldownUntilMs).toISOString()
    : decision.nextEligibleAt;

  return {
    isRunning: isRunningCycle,
    enabled: settings.autoLearnWhenIdle,
    cyclesToday,
    maxDailyCycles: settings.maxDailyCycles,
    remainingToday: Math.max(0, settings.maxDailyCycles - cyclesToday),
    idleSeconds: Math.max(0, Math.floor((nowMs - lastActivityMs) / 1000)),
    idleThresholdSeconds: Math.max(1, settings.idleMinutes) * 60,
    lastActivityAt: new Date(lastActivityMs).toISOString(),
    lastCycleAt,
    nextEligibleAt: effectiveNextEligible,
    nextPlannedTopic: planned.topic,
    nextPlannedDomain: planned.domain,
    nextPlannedMode: planned.mode,
    nextFromQueue: planned.fromQueue,
    cooldownUntil: inCooldown ? new Date(cooldownUntilMs).toISOString() : undefined,
    cooldownReason: inCooldown ? cooldownReason : undefined,
  };
}

/**
 * Executes one autonomous self-learning cycle (internet research or AI synthesis),
 * persists the result into Dhiyami's Knowledge Base, and optionally drafts a
 * reviewable self-evolution proposal.
 */
export async function runIdleLearnCycle(options: { manual?: boolean } = {}): Promise<{
  skipped?: boolean;
  reason?: string;
  record?: AutoLearnCycleRecord;
}> {
  const db = getDb();
  const settings = db.learningSettings;
  const history = db.autoLearnHistory ?? [];
  const nowMs = Date.now();

  if (isRunningCycle) {
    return { skipped: true, reason: 'An auto-learning cycle is already running.' };
  }
  if (!isGeminiConfigured()) {
    return { skipped: true, reason: 'GEMINI_API_KEY is not configured.' };
  }

  if (!options.manual) {
    if (cooldownUntilMs > nowMs) {
      return {
        skipped: true,
        reason: cooldownReason || `Paused in cooldown until ${new Date(cooldownUntilMs).toISOString()}.`,
      };
    }
    const cyclesToday = countCyclesToday(history, nowMs);
    const lastCycleAt = history[0]?.completedAt;
    const lastCycleMs = lastCycleAt ? Date.parse(lastCycleAt) : undefined;
    const gate = shouldRunIdleCycle({
      enabled: settings.autoLearnWhenIdle,
      isRunning: isRunningCycle,
      geminiConfigured: true,
      lastActivityMs,
      lastCycleMs: lastCycleMs && Number.isFinite(lastCycleMs) ? lastCycleMs : undefined,
      idleMinutes: settings.idleMinutes,
      intervalMinutes: settings.intervalMinutes,
      cyclesToday,
      maxDailyCycles: settings.maxDailyCycles,
      nowMs,
    });
    if (!gate.run) {
      return { skipped: true, reason: gate.reason };
    }
  }

  isRunningCycle = true;
  const startedMs = Date.now();
  const completedHistoryCount = history.filter((h) => h.status === 'completed').length;
  const recentTopics = history.slice(0, 6).map((h) => h.topic);
  const picked = pickNextIdleTopic({
    queuedTopics: settings.autoLearnTopics ?? [],
    existingKnowledge: db.knowledge ?? [],
    completedHistoryCount,
    recentTopics,
  });

  try {
    const studyPromise =
      picked.mode === 'web'
        ? learnFromInternet({ query: picked.topic, domain: picked.domain, indexToKb: true }).then((r) => r.entry)
        : learnFromAiSynthesis({ topic: picked.topic, domain: picked.domain });
    const entry = await withTimeout(
      studyPromise,
      45_000,
      picked.mode === 'web' ? 'Internet self-study' : 'AI synthesis self-study'
    );

    // Consume topic from operator queue after successful learning
    if (picked.fromQueue) {
      const remainingQueue = (db.learningSettings.autoLearnTopics ?? []).slice(1);
      updateLearningSettings({ autoLearnTopics: remainingQueue });
    }

    // Periodically draft a core-directive upgrade proposal for human review
    let evolutionId: string | undefined;
    const nextCompletedCount = completedHistoryCount + 1;
    const hasPendingCore = (db.evolutions ?? []).some(
      (e) => e.status === 'pending' && e.targetType === 'core_directive'
    );
    if (settings.autoProposeUpgrades && !hasPendingCore && nextCompletedCount % 3 === 0) {
      try {
        const proposal = await withTimeout(
          proposeSelfEvolution({
            targetType: 'core_directive',
            focusGoal: `Integrate recent autonomous study insight: ${entry.title}`,
          }),
          30_000,
          'Evolution proposal draft'
        );
        evolutionId = proposal.id;
      } catch {
        // Keep the learned knowledge even if optional upgrade drafting fails
      }
    }

    const durationMs = Math.max(1, Date.now() - startedMs);
    const record: AutoLearnCycleRecord = {
      id: makeId('alearn'),
      topic: picked.topic,
      domain: picked.domain,
      mode: picked.mode,
      status: 'completed',
      fromQueue: picked.fromQueue,
      knowledgeId: entry.id,
      knowledgeTitle: entry.title,
      evolutionId,
      durationMs,
      completedAt: new Date().toISOString(),
    };
    addAutoLearnCycle(record);

    addExecutionLog({
      source: 'assistant',
      toolName: picked.mode === 'web' ? 'self_learn_idle_web' : 'self_learn_idle_ai',
      status: 'ok',
      durationMs,
      summary: `Free-time auto-learn (${picked.mode}): ${entry.title}`,
      args: { topic: picked.topic, domain: picked.domain, manual: Boolean(options.manual) },
      result: { knowledgeId: entry.id, evolutionId },
    });

    consecutiveFailures = 0;
    cooldownUntilMs = 0;
    cooldownReason = undefined;
    return { record };
  } catch (err) {
    const durationMs = Math.max(1, Date.now() - startedMs);
    const errorMsg = err instanceof Error ? err.message : 'Auto-learning cycle failed.';
    consecutiveFailures += 1;
    const isQuota = isQuotaErrorMessage(errorMsg);
    const cooldownMs = computeAutoLearnCooldownMs(consecutiveFailures, isQuota);
    cooldownUntilMs = Date.now() + cooldownMs;
    const cooldownMins = Math.round(cooldownMs / 60_000);
    cooldownReason = isQuota
      ? `API quota reached (429). Auto-paused for ${cooldownMins}m.`
      : `Temporary error. Backing off for ${cooldownMins}m.`;

    const record: AutoLearnCycleRecord = {
      id: makeId('alearn'),
      topic: picked.topic,
      domain: picked.domain,
      mode: picked.mode,
      status: 'failed',
      fromQueue: picked.fromQueue,
      durationMs,
      error: errorMsg,
      completedAt: new Date().toISOString(),
    };
    addAutoLearnCycle(record);

    addExecutionLog({
      source: 'assistant',
      toolName: 'self_learn_idle',
      status: 'error',
      durationMs,
      summary: `Free-time auto-learn paused (${cooldownMins}m backoff): ${errorMsg}`,
      args: { topic: picked.topic, domain: picked.domain, isQuota, cooldownMins },
      error: errorMsg,
    });

    return { record };
  } finally {
    isRunningCycle = false;
  }
}

/**
 * Starts the lightweight background idle auto-learning scheduler (checks every 60s).
 * Safe against overlapping runs and cleanly unref'd on process exit.
 */
export function startIdleLearnScheduler() {
  if (schedulerHandle) return;
  schedulerHandle = setInterval(() => {
    void runIdleLearnCycle({ manual: false }).catch(() => {
      // Errors are captured inside autoLearnHistory and execution logs
    });
  }, 60_000);
  if (typeof schedulerHandle.unref === 'function') {
    schedulerHandle.unref();
  }
}

export function stopIdleLearnScheduler() {
  if (!schedulerHandle) return;
  clearInterval(schedulerHandle);
  schedulerHandle = null;
}
