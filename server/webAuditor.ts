import { validateSafeExternalUrl } from '../shared/rules';
import {
  analyzeWebPostureSnapshot,
  extractRobotsSensitivePaths,
  type WebPostureReport,
  type WebPostureSnapshot,
} from '../shared/webPostureAudit';
import { assertSafePublicHost } from './safeFetch';

const MAX_AUDIT_HTML_BYTES = 256 * 1024;
const MAX_WELLKNOWN_BYTES = 32 * 1024;
const AUDIT_TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 3;

async function readCappedText(res: Response, maxBytes: number): Promise<{ text: string; truncated: boolean }> {
  if (!res.body) {
    const arr = new Uint8Array(await res.arrayBuffer());
    const sliced = arr.byteLength > maxBytes ? arr.subarray(0, maxBytes) : arr;
    return {
      text: new TextDecoder('utf-8', { fatal: false }).decode(sliced),
      truncated: arr.byteLength > maxBytes,
    };
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (!value) continue;
    if (total + value.byteLength > maxBytes) {
      const allow = maxBytes - total;
      if (allow > 0) chunks.push(value.subarray(0, allow));
      total = maxBytes;
      truncated = true;
      await reader.cancel().catch(() => {});
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }
  const buf = Buffer.concat(
    chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)),
    total
  );
  return {
    text: buf.toString('utf8'),
    truncated,
  };
}

function getSetCookies(headers: Headers): string[] {
  const maybeMulti = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof maybeMulti.getSetCookie === 'function') {
    return maybeMulti.getSetCookie();
  }
  const single = headers.get('set-cookie');
  return single ? [single] : [];
}

async function passiveGetText(
  rawUrl: string,
  maxBytes: number,
  signal: AbortSignal
): Promise<{ ok: boolean; status: number; text: string }> {
  try {
    const check = validateSafeExternalUrl(rawUrl);
    if (!check.ok) return { ok: false, status: 0, text: '' };
    await assertSafePublicHost(check.url);
    const res = await fetch(check.url.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal,
      headers: {
        'User-Agent': 'Dhiyami-PassivePostureAudit/1.0 (Defensive)',
        Accept: 'text/plain,text/*;q=0.8,*/*;q=0.5',
      },
    });
    if (!res.ok) return { ok: false, status: res.status, text: '' };
    const { text } = await readCappedText(res, maxBytes);
    return { ok: true, status: res.status, text };
  } catch {
    return { ok: false, status: 0, text: '' };
  }
}

/**
 * Performs a strictly passive, SSRF-protected HTTP GET posture inspection of a single authorized URL.
 * Blocks private/loopback/link-local/metadata IPs on every redirect hop.
 * Never sends attack payloads, never fuzzes routes, never submits forms.
 */
export async function runPassiveWebsiteAudit(params: {
  url: string;
  checkWellKnown?: boolean;
}): Promise<WebPostureReport> {
  const startedMs = Date.now();
  const initialRaw = params.url.trim();
  const normalizedRaw = /^[a-z][a-z0-9+.-]*:\/\//i.test(initialRaw)
    ? initialRaw
    : `https://${initialRaw}`;

  const redirectChain: string[] = [];
  let currentUrl = normalizedRaw;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AUDIT_TIMEOUT_MS);

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const check = validateSafeExternalUrl(currentUrl);
      if (!check.ok) {
        throw new Error(check.error);
      }
      await assertSafePublicHost(check.url);

      const res = await fetch(check.url.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Dhiyami-PassivePostureAudit/1.0 (Defensive)',
          Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.8,*/*;q=0.5',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) {
          throw new Error(`Target returned HTTP ${res.status} redirect without Location header.`);
        }
        if (hop === MAX_REDIRECTS) {
          throw new Error('Too many redirects while performing passive audit.');
        }
        redirectChain.push(check.url.toString());
        currentUrl = new URL(location, check.url).toString();
        continue;
      }

      const headersObj: Record<string, string> = {};
      res.headers.forEach((value, key) => {
        if (key.toLowerCase() !== 'set-cookie') {
          headersObj[key] = value;
        }
      });
      const setCookieHeaders = getSetCookies(res.headers);
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const { text: bodyHtml, truncated } = await readCappedText(res, MAX_AUDIT_HTML_BYTES);

      let securityTxt: WebPostureSnapshot['securityTxt'];
      let robotsTxt: WebPostureSnapshot['robotsTxt'];

      if (params.checkWellKnown !== false) {
        const origin = check.url.origin;
        const [secRes, robRes] = await Promise.all([
          passiveGetText(`${origin}/.well-known/security.txt`, MAX_WELLKNOWN_BYTES, controller.signal),
          passiveGetText(`${origin}/robots.txt`, MAX_WELLKNOWN_BYTES, controller.signal),
        ]);

        if (secRes.ok && secRes.text.trim()) {
          const expiresMatch = secRes.text.match(/^expires:\s*(.+)$/im);
          const expiresVal = expiresMatch?.[1]?.trim() || null;
          let expired = false;
          if (expiresVal) {
            const parsedTs = Date.parse(expiresVal);
            if (!Number.isNaN(parsedTs) && parsedTs < Date.now()) expired = true;
          }
          securityTxt = {
            found: true,
            status: secRes.status,
            hasContact: /^contact:\s*.+/im.test(secRes.text),
            expires: expiresVal,
            expired,
            snippet: secRes.text.trim().slice(0, 300),
          };
        } else {
          securityTxt = { found: false, status: secRes.status || undefined };
        }

        if (robRes.ok && robRes.text.trim()) {
          robotsTxt = {
            found: true,
            status: robRes.status,
            sensitivePaths: extractRobotsSensitivePaths(robRes.text),
            snippet: robRes.text.trim().slice(0, 300),
          };
        } else {
          robotsTxt = { found: false, status: robRes.status || undefined, sensitivePaths: [] };
        }
      }

      const snapshot: WebPostureSnapshot = {
        requestedUrl: normalizedRaw,
        finalUrl: check.url.toString(),
        statusCode: res.status,
        redirectChain,
        contentType,
        headers: headersObj,
        setCookieHeaders,
        bodyHtml,
        bodyTruncated: truncated,
        securityTxt,
        robotsTxt,
        durationMs: Math.max(1, Date.now() - startedMs),
        checkedAt: new Date().toISOString(),
      };

      return analyzeWebPostureSnapshot(snapshot);
    }

    throw new Error('Could not complete passive website inspection.');
  } finally {
    clearTimeout(timer);
  }
}
