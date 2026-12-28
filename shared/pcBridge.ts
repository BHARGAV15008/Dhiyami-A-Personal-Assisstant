export const BRIDGE_TOKEN_STORAGE_KEY = 'dhiyami_bridge_token';
export const BRIDGE_ACTION_URL = 'http://127.0.0.1:47821/action';
/** Same-origin proxy: the Dhiyami server holds the pairing token, not the browser. */
export const BRIDGE_PROXY_URL = '/api/pc/bridge/action';

export function normalizeBridgeToken(raw: string): string {
  return raw.trim().replace(/\s+/g, '');
}

export function buildBridgeHeaders(token?: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const clean = token ? normalizeBridgeToken(token) : '';
  if (clean) {
    headers['X-Dhiyami-Token'] = clean;
  }
  return headers;
}

export function isQuotaErrorMessage(message: string): boolean {
  const low = message.toLowerCase();
  return (
    /\b429\b/.test(low) ||
    low.includes('resource_exhausted') ||
    low.includes('quota') ||
    low.includes('rate limit') ||
    low.includes('too many requests')
  );
}

/**
 * Exponential cooldown after consecutive failures:
 * - Quota/429 errors: 15m -> 30m -> 60m -> 120m (cap)
 * - Other transient errors: 2m -> 4m -> 8m -> 16m -> 30m (cap)
 */
export function computeAutoLearnCooldownMs(
  consecutiveFailures: number,
  isQuotaError: boolean
): number {
  const exp = Math.max(0, Math.min(4, Math.floor(consecutiveFailures) - 1));
  if (isQuotaError) {
    return Math.min(120, 15 * Math.pow(2, exp)) * 60_000;
  }
  return Math.min(30, 2 * Math.pow(2, exp)) * 60_000;
}
