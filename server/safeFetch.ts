import dns from 'node:dns/promises';
import net from 'node:net';
import { isPdfMagicBytes, isPdfUrl } from '../shared/playbooks';
import { isPrivateOrReservedIpv4, validateSafeExternalUrl } from '../shared/rules';

function parseMappedIpv4(rest: string): string | null {
  if (net.isIPv4(rest)) return rest;
  const parts = rest.split(':');
  if (parts.length === 2 && /^[0-9a-f]{1,4}$/.test(parts[0]) && /^[0-9a-f]{1,4}$/.test(parts[1])) {
    const hi = parseInt(parts[0], 16);
    const lo = parseInt(parts[1], 16);
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  }
  return null;
}

function isPrivateIpv6(addr: string): boolean {
  const low = addr.toLowerCase();
  if (low === '::1' || low === '::') return true;
  if (low.startsWith('fc') || low.startsWith('fd') || low.startsWith('fe80:')) return true;
  if (low.startsWith('::ffff:')) {
    const v4 = parseMappedIpv4(low.slice(7));
    if (v4) return isPrivateOrReservedIpv4(v4);
    return true;
  }
  if (low.startsWith('64:ff9b::')) {
    const v4 = parseMappedIpv4(low.slice(9));
    if (v4) return isPrivateOrReservedIpv4(v4);
    return true;
  }
  return false;
}

export async function assertSafePublicHost(url: URL): Promise<void> {
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIPv4(hostname)) {
    if (isPrivateOrReservedIpv4(hostname)) {
      throw new Error('Blocked private or reserved IPv4 address.');
    }
    return;
  }
  if (net.isIPv6(hostname)) {
    if (isPrivateIpv6(hostname)) {
      throw new Error('Blocked private or loopback IPv6 address.');
    }
    return;
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new Error(`Could not resolve host "${hostname}".`);
  }
  if (!records.length) {
    throw new Error(`No DNS records found for "${hostname}".`);
  }
  for (const rec of records) {
    if (rec.family === 4 && isPrivateOrReservedIpv4(rec.address)) {
      throw new Error(`Host "${hostname}" resolved to a private or reserved IPv4 address.`);
    }
    if (rec.family === 6 && isPrivateIpv6(rec.address)) {
      throw new Error(`Host "${hostname}" resolved to a private or reserved IPv6 address.`);
    }
  }
}

export interface SafeFetchedResource {
  finalUrl: string;
  status: number;
  headers: Record<string, string>;
  contentType: string;
  buffer: Buffer;
  isPdf: boolean;
  truncated: boolean;
}

/**
 * Fetches a public HTTP/HTTPS document or PDF safely with DNS validation,
 * per-hop redirect SSRF checks, byte caps, and timeout protection.
 */
export async function safeFetchExternalResource(
  rawUrl: string,
  options: { maxBytes?: number; timeoutMs?: number; maxRedirects?: number } = {}
): Promise<SafeFetchedResource> {
  const maxBytes = options.maxBytes ?? 8 * 1024 * 1024;
  const timeoutMs = options.timeoutMs ?? 12_000;
  const maxRedirects = options.maxRedirects ?? 3;

  let currentUrl = rawUrl.trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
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
          'User-Agent': 'Dhiyami-LearningReader/1.1',
          Accept: 'application/pdf,text/html,text/plain,text/markdown,application/json;q=0.9,*/*;q=0.5',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) {
          throw new Error(`Remote server returned HTTP ${res.status} redirect without a Location header.`);
        }
        if (hop === maxRedirects) {
          throw new Error('Too many redirects while fetching that URL.');
        }
        currentUrl = new URL(location, check.url).toString();
        continue;
      }

      if (!res.ok) {
        throw new Error(`Remote URL returned HTTP ${res.status}.`);
      }

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const contentLength = Number(res.headers.get('content-length') || 0);
      if (contentLength > maxBytes) {
        throw new Error(`Remote file is too large (${Math.round(contentLength / (1024 * 1024))} MB). Max allowed is ${Math.round(maxBytes / (1024 * 1024))} MB.`);
      }

      const chunks: Uint8Array[] = [];
      let total = 0;
      let truncated = false;

      if (res.body) {
        const reader = res.body.getReader();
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
      } else {
        const arr = new Uint8Array(await res.arrayBuffer());
        if (arr.byteLength > maxBytes) {
          chunks.push(arr.subarray(0, maxBytes));
          total = maxBytes;
          truncated = true;
        } else {
          chunks.push(arr);
          total = arr.byteLength;
        }
      }

      const buffer = Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)), total);
      const isPdf =
        contentType.includes('application/pdf') ||
        isPdfUrl(check.url.toString()) ||
        isPdfMagicBytes(new Uint8Array(buffer.buffer, buffer.byteOffset, Math.min(8, buffer.byteLength)));

      const headers: Record<string, string> = {};
      res.headers.forEach((value: string, key: string) => {
        headers[key.toLowerCase()] = value;
      });

      return {
        finalUrl: check.url.toString(),
        status: res.status,
        headers,
        contentType,
        buffer,
        isPdf,
        truncated,
      };
    }

    throw new Error('Could not resolve URL redirects.');
  } finally {
    clearTimeout(timer);
  }
}
