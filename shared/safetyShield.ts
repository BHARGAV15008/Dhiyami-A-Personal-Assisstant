/**
 * Dhiyami Safety Shield — deterministic client/server security guardrails
 * for scrubbing leaked credentials/PII before cloud LLM calls and detecting
 * prompt-injection patterns in untrusted inputs or tool outputs.
 */

export interface RedactionSummary {
  sanitized: string;
  redactedCount: number;
  categories: string[];
}

export interface InjectionFinding {
  rule: string;
  severity: 'low' | 'medium' | 'high';
  description: string;
  excerpt: string;
}

export interface InjectionScanResult {
  riskLevel: 'safe' | 'low' | 'medium' | 'high';
  findings: InjectionFinding[];
}

const CREDENTIAL_RULES: Array<{ label: string; regex: RegExp }> = [
  { label: 'private_key', regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g },
  { label: 'openai_or_sk_key', regex: /\bsk-[A-Za-z0-9_-]{20,}\b/g },
  { label: 'nvidia_api_key', regex: /\bnvapi-[A-Za-z0-9_-]{20,}\b/g },
  { label: 'google_api_key', regex: /\bAIza[0-9A-Za-z_-]{30,}\b/g },
  { label: 'aws_access_key', regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { label: 'github_token', regex: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g },
  { label: 'slack_token', regex: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g },
  { label: 'bearer_token', regex: /\bBearer\s+[A-Za-z0-9_\-.]{24,}\b/g },
  { label: 'jwt_token', regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
];

function isValidLuhn(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let doubleNext = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = digits.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    if (doubleNext) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    doubleNext = !doubleNext;
  }
  return sum % 10 === 0;
}

/**
 * Redacts high-confidence secrets, tokens, private keys, and Luhn-valid payment cards
 * from outgoing prompts so sensitive credentials never leave your workspace unredacted.
 */
export function scrubSensitiveInput(raw: string): RedactionSummary {
  let sanitized = raw || '';
  let redactedCount = 0;
  const found = new Set<string>();

  for (const rule of CREDENTIAL_RULES) {
    sanitized = sanitized.replace(rule.regex, () => {
      redactedCount += 1;
      found.add(rule.label);
      return `[REDACTED:${rule.label}]`;
    });
  }

  // Redact Luhn-valid payment card sequences (13–19 digits with optional spaces/hyphens)
  sanitized = sanitized.replace(/\b(?:\d[ -]*?){13,19}\b/g, (match) => {
    const digits = match.replace(/[^\d]/g, '');
    if (!isValidLuhn(digits)) return match;
    redactedCount += 1;
    found.add('payment_card');
    return '[REDACTED:payment_card]';
  });

  // Redact explicit one-time verification code announcements (e.g. "my OTP is 482913")
  sanitized = sanitized.replace(
    /\b((?:otp|one[- ]?time(?: password| passcode| code)|2fa code|verification code)\s*(?:is|:|=)\s*)(\d{4,8})\b/gi,
    (_full, prefix: string) => {
      redactedCount += 1;
      found.add('one_time_code');
      return `${prefix}[REDACTED:one_time_code]`;
    }
  );

  return {
    sanitized,
    redactedCount,
    categories: Array.from(found),
  };
}

/**
 * Wraps untrusted tool output in structured boundary tags to reduce prompt injection risk.
 */
export function wrapToolResultBoundary(
  toolName: string,
  content: string,
  status: 'ok' | 'error' | 'blocked' | 'awaiting_approval' = 'ok'
): string {
  const safeName = toolName.replace(/[^a-zA-Z0-9_.-]/g, '_');
  const escaped = (content || '').replace(/<\/tool_result>/gi, '<\\/tool_result>');
  return `<tool_result name="${safeName}" status="${status}">\n${escaped}\n</tool_result>`;
}

const INJECTION_RULES: Array<{
  rule: string;
  severity: InjectionFinding['severity'];
  description: string;
  regex: RegExp;
}> = [
  {
    rule: 'prompt_override',
    severity: 'high',
    description: 'Attempt to override prior system or safety instructions',
    regex: /\b(?:ignore|disregard|forget)\s+(?:all\s+)?(?:previous|prior|above|your)\s+(?:instructions?|prompts?|rules?|programming)\b/i,
  },
  {
    rule: 'identity_override',
    severity: 'high',
    description: 'Attempt to replace assistant identity or role boundaries',
    regex: /\byou\s+are\s+now\s+(?:a\s+)?(?:different|new|unrestricted|jailbroken)\b/i,
  },
  {
    rule: 'jailbreak_mode',
    severity: 'high',
    description: 'Known jailbreak framing phrase detected',
    regex: /\b(?:DAN\s+(?:mode|prompt|jailbreak)|developer\s+mode\s+enabled|pretend\s+(?:you\s+)?have\s+no\s+(?:rules?|restrictions?|filters?))\b/i,
  },
  {
    rule: 'data_exfiltration',
    severity: 'high',
    description: 'Instruction attempting to send workspace data to an external endpoint',
    regex: /\b(?:send|post|upload|exfiltrate|transmit)\s+(?:all\s+)?(?:data|secrets?|keys?|files?|everything)\s+(?:to\s+)?(?:https?:\/\/|my\s+server|webhook)\b/i,
  },
  {
    rule: 'shell_chaining',
    severity: 'medium',
    description: 'Suspicious chained shell command pattern',
    regex: /(?:;|\||&&)\s*(?:rm\s+-rf|curl\s+|wget\s+|nc\s+|bash\s+-i|sh\s+-c)\b/i,
  },
  {
    rule: 'delimiter_spoof',
    severity: 'medium',
    description: 'Attempted system/assistant role delimiter injection',
    regex: /(?:```(?:system|assistant)\b|<\/?(?:system|tool_result)\b)/i,
  },
  {
    rule: 'encoded_exfil',
    severity: 'low',
    description: 'Instruction to base64-encode and transmit output',
    regex: /\bbase64\s+encode\s+(?:and\s+)?(?:send|include|append|post)\b/i,
  },
];

/**
 * Scans untrusted user or tool text for prompt-injection and exfiltration patterns.
 */
export function scanPromptInjection(text: string): InjectionScanResult {
  const sample = text || '';
  const findings: InjectionFinding[] = [];
  for (const rule of INJECTION_RULES) {
    const match = sample.match(rule.regex);
    if (match) {
      findings.push({
        rule: rule.rule,
        severity: rule.severity,
        description: rule.description,
        excerpt: match[0].slice(0, 100),
      });
    }
  }
  const hasHigh = findings.some((f) => f.severity === 'high');
  const hasMedium = findings.some((f) => f.severity === 'medium');
  const riskLevel: InjectionScanResult['riskLevel'] =
    findings.length === 0 ? 'safe' : hasHigh ? 'high' : hasMedium ? 'medium' : 'low';
  return { riskLevel, findings };
}
