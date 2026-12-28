/**
 * Instant zero-latency commands, memory, and multi-step routines adapted from OpenUltron.
 * Executes locally in <50ms without waiting for a cloud AI call.
 */
import { getPersona, saveCompanionPrefs, type PersonaId } from './companion';
import {
  ALL_SECURITY_AGENTS,
  ALL_SECURITY_TOOLS,
  CATALOG_COUNTS,
  TOOL_BY_ID,
  type CatalogAgent,
  type CatalogTool,
} from '../data/securityCatalog';
import {
  countFindings,
  loadScanReports,
  runLocalStaticScan,
  saveScanReports,
  scoreFindings,
  type ScanReport,
} from './securityScanner';

export interface VoiceRoutine {
  id: string;
  trigger: string;
  steps: string[];
}

export interface InstantCommandContext {
  navigate: (path: string) => void;
  setTheme: (theme: 'light' | 'dark' | 'system') => void;
}

export interface InstantCommandResult {
  handled: true;
  reply: string;
}

const MEMORY_KEY = 'dhiyami-quick-memory';
const ROUTINES_KEY = 'dhiyami-voice-routines';
const SECRET_PATTERN = /\b(passwords?|passcode|pin|otp|cvv|card number|secret key|api key)\b|(?:\d[ -]?){12,}/i;

export function loadQuickMemories(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(MEMORY_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveQuickMemories(items: string[]): void {
  try {
    localStorage.setItem(MEMORY_KEY, JSON.stringify(items.slice(-50)));
  } catch {
    /* ignore */
  }
}

export function getQuickMemoryPromptNote(): string {
  const items = loadQuickMemories();
  return items.length
    ? `User facts to remember naturally when relevant: ${items.join('; ')}.`
    : '';
}

export function loadRoutines(): VoiceRoutine[] {
  try {
    const raw = JSON.parse(localStorage.getItem(ROUTINES_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (r): r is VoiceRoutine =>
        typeof r?.id === 'string' &&
        typeof r?.trigger === 'string' &&
        Array.isArray(r?.steps),
    );
  } catch {
    return [];
  }
}

export function saveRoutines(items: VoiceRoutine[]): void {
  try {
    localStorage.setItem(ROUTINES_KEY, JSON.stringify(items.slice(0, 30)));
  } catch {
    /* ignore */
  }
}

const normalize = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/^(?:(?:hey|ok|okay|hi)\s+)?(?:dhiyami|ultron|maya|aria|luna)[\s,.!:-]*/i, '')
    .replace(/^(?:please|can you|could you)\s+/i, '')
    .replace(/[.!?]+$/, '')
    .trim();

function evalSafeArithmetic(expr: string): number | null {
  const cleaned = expr
    .replace(/\bpercent\s+of\b/gi, '/100*')
    .replace(/%\s*of\b/gi, '/100*')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/\s+/g, '');
  if (!/^[0-9+\-*/().]+$/.test(cleaned) || cleaned.length > 64) return null;
  try {
    // Tokenized safe recursive-descent evaluation (no eval / new Function)
    let pos = 0;
    const peek = () => cleaned[pos];
    const parseExpr = (): number => {
      let v = parseTerm();
      while (peek() === '+' || peek() === '-') {
        const op = cleaned[pos++];
        const r = parseTerm();
        v = op === '+' ? v + r : v - r;
      }
      return v;
    };
    const parseTerm = (): number => {
      let v = parseFactor();
      while (peek() === '*' || peek() === '/') {
        const op = cleaned[pos++];
        const r = parseFactor();
        v = op === '*' ? v * r : v / r;
      }
      return v;
    };
    const parseFactor = (): number => {
      if (peek() === '+') { pos++; return parseFactor(); }
      if (peek() === '-') { pos++; return -parseFactor(); }
      if (peek() === '(') {
        pos++;
        const v = parseExpr();
        if (cleaned[pos++] !== ')') throw new Error('paren');
        return v;
      }
      const start = pos;
      while (pos < cleaned.length && /[0-9.]/.test(cleaned[pos])) pos++;
      if (start === pos) throw new Error('num');
      return Number(cleaned.slice(start, pos));
    };
    const result = parseExpr();
    if (pos !== cleaned.length || !Number.isFinite(result)) return null;
    return Number(result.toFixed(6));
  } catch {
    return null;
  }
}

const ROUTE_MAP: Array<[RegExp, string, string]> = [
  [/\b(?:chat|home)\b/, '/', 'Chat'],
  [/\b(?:companion|voices?|girlfriend|friend|partner|personas?)\b/, '/companion', 'Companion & Voices'],
  [/\b(?:dhiyami voice|voice hud|orb|hud)\b/, '/dhiyami', 'Voice HUD'],
  [/\b(?:gestures?|hands?)\b/, '/gestures', 'Gestures'],
  [/\b(?:auth|biometric|face id)\b/, '/auth', 'Biometric Auth'],
  [/\b(?:ops|operations?)\b/, '/ops', 'Operations Center'],
  [/\b(?:unified|studio)\b/, '/unified', 'Unified Studio'],
  [/\b(?:dashboard|overview|telemetry|stats)\b/, '/dashboard', 'Dashboard'],
  [/\b(?:data sources?|connectors?)\b/, '/data-sources', 'Data Sources'],
  [/\b(?:security\s*hub|security|scanner|audit|cyber)\b/, '/security-hub', 'Security & AI Hub'],
  [/\b(?:production|health|reliability|flags|backups?|latency|p95)\b/, '/production', 'Production Hub'],
  [/\b(?:agents?)\b/, '/agents', 'Agents'],
  [/\b(?:logs?)\b/, '/logs', 'Logs'],
  [/\b(?:settings?|preferences?)\b/, '/settings', 'Settings'],
];

const PERSONA_SWITCHES: Array<[RegExp, PersonaId]> = [
  [/\b(?:girlfriend|aria)\s*(?:mode|voice|persona)?\b/, 'girlfriend'],
  [/\b(?:romantic|partner|luna)\s*(?:mode|voice|persona)?\b/, 'romantic'],
  [/\b(?:friend|bestie|maya)\s*(?:mode|voice|persona)?\b/, 'friend'],
  [/\b(?:assistant|dhiyami|normal|default)\s*(?:mode|voice|persona)\b/, 'assistant'],
];

/**
 * Attempts to execute a user utterance locally.
 * Returns null if the message should be sent to Gemini.
 */
export function tryInstantCommand(
  raw: string,
  ctx: InstantCommandContext,
  depth = 0,
): InstantCommandResult | null {
  const text = normalize(raw);
  if (!text) return null;

  // 1. Check custom user routines first (bounded depth prevents cycles)
  if (depth < 2) {
    const routines = loadRoutines();
    const matched = routines.find((r) => normalize(r.trigger) === text);
    if (matched) {
      const replies: string[] = [];
      for (const step of matched.steps) {
        const res = tryInstantCommand(step, ctx, depth + 1);
        if (res) replies.push(res.reply);
      }
      return {
        handled: true,
        reply: replies.length ? replies.join(' ') : `Ran routine "${matched.trigger}".`,
      };
    }
  }

  // 2. Define routine: "when I say <trigger>, <step1> and <step2>"
  const rDef = text.match(/^(?:when(?:ever)? i say|routine)\s+([^,;]+)[,;]\s*(.+)$/i);
  if (rDef) {
    const trigger = rDef[1].trim();
    const steps = rDef[2]
      .split(/\s*(?:,|;|\band\b|\bthen\b)\s*/i)
      .map((s) => s.trim())
      .filter(Boolean);
    if (trigger && steps.length) {
      const next = [
        ...loadRoutines().filter((r) => normalize(r.trigger) !== normalize(trigger)),
        { id: `rt-${Date.now().toString(36)}`, trigger, steps },
      ];
      saveRoutines(next);
      return {
        handled: true,
        reply: `Saved routine "${trigger}" with ${steps.length} step${steps.length > 1 ? 's' : ''}.`,
      };
    }
  }

  // 3. Time & Date
  if (/^(?:what(?:'s| is) the )?(?:time|current time)(?: now)?$/.test(text)) {
    return {
      handled: true,
      reply: `It's ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`,
    };
  }
  if (/^(?:what(?:'s| is) (?:the date|today'?s date)|what day is it)$/.test(text)) {
    return {
      handled: true,
      reply: `Today is ${new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}.`,
    };
  }

  // 4. Safe calculator
  const calc = text.match(
    /^(?:what(?:'s| is)|calculate|compute)\s+([0-9.\s+\-*/()×÷%]+(?:(?:percent|%)\s*of\s+[0-9.]+)?)$/,
  );
  if (calc) {
    const val = evalSafeArithmetic(calc[1]);
    if (val !== null) {
      return { handled: true, reply: `${calc[1].trim()} = ${val}` };
    }
  }

  // 5. Quick memory (OpenUltron-style with secret guard)
  const memAdd = text.match(/^remember (?:that |this[: ]+)?(.{3,200})$/);
  if (memAdd && !/^(?:me|when|how|what|who|where)\b/.test(memAdd[1])) {
    if (SECRET_PATTERN.test(memAdd[1])) {
      return { handled: true, reply: "I don't store passwords, codes, API keys, or card numbers." };
    }
    const items = loadQuickMemories().filter((m) => m.toLowerCase() !== memAdd[1].toLowerCase());
    saveQuickMemories([...items, memAdd[1]]);
    return { handled: true, reply: `Got it — I'll remember: ${memAdd[1]}.` };
  }
  if (/^(?:what do you remember|list memories|my memories)$/.test(text)) {
    const items = loadQuickMemories();
    return {
      handled: true,
      reply: items.length
        ? `I remember: ${items.join('; ')}.`
        : "You haven't asked me to remember anything yet.",
    };
  }
  if (/^delete all (?:my )?memories$/.test(text)) {
    saveQuickMemories([]);
    return { handled: true, reply: "Done — I cleared all saved quick memories." };
  }
  const memForget = text.match(/^forget (?:that |about )?(.{3,100})$/);
  if (memForget) {
    const items = loadQuickMemories();
    const target = memForget[1].toLowerCase();
    const next = items.filter((m) => !m.toLowerCase().includes(target));
    if (next.length < items.length) {
      saveQuickMemories(next);
      return { handled: true, reply: `Forgotten notes matching "${memForget[1]}".` };
    }
  }

  // 6. Theme toggle
  if (/^(?:enable |switch to |turn on )?dark (?:mode|theme)$/.test(text)) {
    ctx.setTheme('dark');
    return { handled: true, reply: 'Dark mode enabled.' };
  }
  if (/^(?:enable |switch to |turn on )?light (?:mode|theme)$/.test(text)) {
    ctx.setTheme('light');
    return { handled: true, reply: 'Light mode enabled.' };
  }

  // 7. Companion persona switching
  if (/^(?:switch to |be my |enable |act like (?:a |my )?)/.test(text)) {
    for (const [re, pid] of PERSONA_SWITCHES) {
      if (re.test(text)) {
        const persona = getPersona(pid);
        saveCompanionPrefs({
          personaId: pid,
          voiceStyleId: persona.defaultVoiceStyle,
          pitch: persona.defaultPitch,
          rate: persona.defaultRate,
        });
        return { handled: true, reply: persona.greeting };
      }
    }
  }

  // 8. Security & AI Hub commands (direct access to all 136 agents & 164 tools)
  if (/^(?:how many|count)\s+(?:agents?|tools?)/.test(text)) {
    return {
      handled: true,
      reply: `You have ${CATALOG_COUNTS.cyberAgents} Cybersecurity agents (${CATALOG_COUNTS.cyberAgentGroups} groups), ${CATALOG_COUNTS.aimlAgents} AI/ML agents (${CATALOG_COUNTS.aimlAgentGroups} groups), ${CATALOG_COUNTS.cyberTools} Cybersecurity tools (${CATALOG_COUNTS.cyberToolGroups} groups), and ${CATALOG_COUNTS.aimlTools} AI/ML tools (${CATALOG_COUNTS.aimlToolGroups} groups).`,
    };
  }

  const findAgents = text.match(/^(?:list|show|find|search)\s+(?:(cyber|cybersecurity|security|ai|ml|ai\/ml)\s+)?agents?(?:\s+(?:for|about|in)\s+(.+))?$/i);
  if (findAgents) {
    const domRaw = (findAgents[1] || '').toLowerCase();
    const query = (findAgents[2] || '').trim().toLowerCase();
    const domainFilter = domRaw.startsWith('ai') || domRaw === 'ml' ? 'aiml' : domRaw ? 'cyber' : null;
    const pool = ALL_SECURITY_AGENTS.filter(
      (a) =>
        (!domainFilter || a.domain === domainFilter) &&
        (!query ||
          a.name.toLowerCase().includes(query) ||
          a.category.toLowerCase().includes(query) ||
          a.role.toLowerCase().includes(query) ||
          a.description.toLowerCase().includes(query) ||
          a.focusAreas.some((f) => f.toLowerCase().includes(query))),
    );
    if (!pool.length) {
      return { handled: true, reply: `No agents matched "${query}". Say "open security hub" to browse all ${ALL_SECURITY_AGENTS.length} agents.` };
    }
    const preview = pool.slice(0, 8).map((a) => `**${a.name}** (${a.category})`).join(', ');
    return {
      handled: true,
      reply: `Found **${pool.length}** matching agent${pool.length > 1 ? 's' : ''}: ${preview}${pool.length > 8 ? `, and ${pool.length - 8} more` : ''}. Try: *"use ${pool[0].name} to scan: <code>"*`,
    };
  }

  const findTools = text.match(/^(?:list|show|find|search)\s+(?:(cyber|cybersecurity|security|ai|ml|ai\/ml)\s+)?tools?(?:\s+(?:for|about|in)\s+(.+))?$/i);
  if (findTools) {
    const domRaw = (findTools[1] || '').toLowerCase();
    const query = (findTools[2] || '').trim().toLowerCase();
    const domainFilter = domRaw.startsWith('ai') || domRaw === 'ml' ? 'aiml' : domRaw ? 'cyber' : null;
    const pool = ALL_SECURITY_TOOLS.filter(
      (t) =>
        (!domainFilter || t.domain === domainFilter) &&
        (!query ||
          t.name.toLowerCase().includes(query) ||
          t.category.toLowerCase().includes(query) ||
          t.purpose.toLowerCase().includes(query) ||
          t.tags.some((tag) => tag.toLowerCase().includes(query))),
    );
    if (!pool.length) {
      return { handled: true, reply: `No tools matched "${query}". Say "open security hub" to browse all ${ALL_SECURITY_TOOLS.length} tools.` };
    }
    const preview = pool.slice(0, 8).map((t) => `**${t.name}** (${t.category})`).join(', ');
    return {
      handled: true,
      reply: `Found **${pool.length}** matching tool${pool.length > 1 ? 's' : ''}: ${preview}${pool.length > 8 ? `, and ${pool.length - 8} more` : ''}. Try: *"run ${pool[0].name} on: <code>"*`,
    };
  }

  if (/^(?:show |open |get )?(?:last|latest|recent)\s+(?:scan|audit)(?:\s+report)?$/.test(text)) {
    const latest = loadScanReports()[0];
    if (!latest) {
      return { handled: true, reply: 'No scan reports yet. Try: *"scan: const k = \'sk-test1234567890\'"*' };
    }
    if (/^open\b/.test(text)) ctx.navigate('/security-hub');
    const top = latest.findings.slice(0, 3).map((f) => `[${f.severity.toUpperCase()}] ${f.title}`).join('; ');
    return {
      handled: true,
      reply: `Latest report (**${latest.targetName}** by ${latest.agentName}): **${latest.score}/100 (Grade ${latest.grade})** — Critical ${latest.counts.critical}, High ${latest.counts.high}, Medium ${latest.counts.medium}, Low ${latest.counts.low}.${top ? ` Top findings: ${top}.` : ''}`,
    };
  }

  // Bare website URL command: route to Security & AI Hub for explicit permission & passive posture check
  const rawTrimmed = raw.trim();
  const bareUrlCmd = rawTrimmed.match(/^(?:(?:hey|ok|okay|hi)\s+)?(?:dhiyami|ultron|maya|aria|luna)?[\s,.!-]*(?:scan|audit|check)\s+(?:website|site|url)?\s*[:\s]\s*(https?:\/\/\S+)\s*$/i);
  if (bareUrlCmd) {
    ctx.navigate('/security-hub');
    return {
      handled: true,
      reply: `Opened **Security & AI Hub → Live Scanner**. Switch to **Passive Website Check (URL)**, paste \`${bareUrlCmd[1]}\`, confirm ownership/permission, and run the passive header & posture check. (No intrusive tests or exploit payloads are sent.)`,
    };
  }

  // Run an agent or tool scan directly from Chat or Voice:
  // Examples:
  //   "use SAST Code Auditor to scan: <code>"
  //   "run Secret Leak Detector on: <code>"
  //   "scan: <code>"
  const cmdScanMatch =
    rawTrimmed.match(/^(?:(?:hey|ok|okay|hi)\s+)?(?:dhiyami|ultron|maya|aria|luna)?[\s,.!-]*(?:use|run|ask)\s+([^:\n]+?)\s+(?:to\s+(?:scan|audit|check|analyze)|on)\s*[:\n]\s*([\s\S]+)$/i) ||
    rawTrimmed.match(/^(?:(?:hey|ok|okay|hi)\s+)?(?:dhiyami|ultron|maya|aria|luna)?[\s,.!-]*(?:scan|audit)\s*(?:code|config|logs?|this)?\s*[:\n]\s*([\s\S]+)$/i);
  if (cmdScanMatch) {
    const hasNamed = cmdScanMatch.length === 3;
    const requestedName = hasNamed ? cmdScanMatch[1].trim().toLowerCase() : '';
    const payload = (hasNamed ? cmdScanMatch[2] : cmdScanMatch[1]).trim();
    if (payload.length >= 4) {
      const matchedAgent: CatalogAgent | undefined = requestedName
        ? ALL_SECURITY_AGENTS.find(
            (a) =>
              a.name.toLowerCase().includes(requestedName) ||
              requestedName.includes(a.name.toLowerCase()),
          )
        : undefined;
      const matchedTool: CatalogTool | undefined =
        !matchedAgent && requestedName
          ? ALL_SECURITY_TOOLS.find(
              (t) =>
                t.name.toLowerCase().includes(requestedName) ||
                requestedName.includes(t.name.toLowerCase()),
            )
          : undefined;
      const agent = matchedAgent || ALL_SECURITY_AGENTS[0];
      const toolNames = matchedTool
        ? [matchedTool.name]
        : agent.recommendedToolIds.map((id) => TOOL_BY_ID[id]?.name).filter(Boolean) as string[];

      const findings = runLocalStaticScan(payload);
      const { score, grade } = scoreFindings(findings);
      const counts = countFindings(findings);
      const report: ScanReport = {
        id: `rpt-${Date.now().toString(36)}`,
        createdAt: Date.now(),
        targetName: matchedTool ? `${matchedTool.name} command` : `${agent.name} command`,
        agentId: agent.id,
        agentName: matchedTool ? matchedTool.name : agent.name,
        domain: matchedTool ? matchedTool.domain : agent.domain,
        toolsUsed: toolNames,
        engine: 'static',
        score,
        grade,
        summary: findings.length
          ? `Command scan via ${matchedTool ? matchedTool.name : agent.name} found ${findings.length} defensive issue${findings.length > 1 ? 's' : ''}.`
          : `Command scan via ${matchedTool ? matchedTool.name : agent.name} found no known risky patterns.`,
        findings,
        counts,
        recommendations: findings.length
          ? Array.from(new Set(findings.slice(0, 4).map((f) => f.remediation)))
          : ['No static risks detected. Open Security & AI Hub for a deep AI review.'],
      };
      const existing = loadScanReports();
      saveScanReports([report, ...existing].slice(0, 40));

      const detailLines = findings
        .slice(0, 4)
        .map((f) => `• **[${f.severity.toUpperCase()}]** ${f.title}${f.line ? ` (line ${f.line})` : ''} — ${f.remediation}`)
        .join('\n');
      return {
        handled: true,
        reply: `Ran **${matchedTool ? matchedTool.name : agent.name}** → **${score}/100 (Grade ${grade})**\nCritical: ${counts.critical} · High: ${counts.high} · Medium: ${counts.medium} · Low: ${counts.low}${detailLines ? `\n\n${detailLines}` : '\n\nNo risky static patterns detected.'}\n\nSaved to **Security & AI Hub → Reports** (say *"open security hub"* to view or export Markdown/JSON).`,
      };
    }
  }

  // 9. Navigation
  if (/^(?:open|go to|show|navigate to)\s+/.test(text)) {
    for (const [re, path, label] of ROUTE_MAP) {
      if (re.test(text)) {
        ctx.navigate(path);
        return { handled: true, reply: `Opening ${label}.` };
      }
    }
  }

  return null;
}

/**
 * Returns defensive role/tool context if the user's chat prompt mentions
 * any catalog agent or tool by name, so Gemini applies its exact checklist.
 */
export function getCatalogPromptContext(userText: string): string {
  const lower = userText.toLowerCase();
  const matchedAgents = ALL_SECURITY_AGENTS.filter((a) => lower.includes(a.name.toLowerCase())).slice(0, 2);
  const matchedTools = ALL_SECURITY_TOOLS.filter((t) => lower.includes(t.name.toLowerCase())).slice(0, 3);
  const parts: string[] = [];
  for (const a of matchedAgents) {
    parts.push(
      `Adopt defensive agent role "${a.name}" (${a.role}, ${a.category}): ${a.description} Focus on: ${a.focusAreas.join(', ')}.`,
    );
  }
  for (const t of matchedTools) {
    parts.push(
      `Apply defensive tool "${t.name}" (${t.category}): ${t.purpose} Checks: ${t.checks.join('; ')}. Remediation hint: ${t.workflowHint}.`,
    );
  }
  return parts.join(' ');
}
