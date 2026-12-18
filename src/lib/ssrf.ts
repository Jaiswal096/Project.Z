import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/ssrf.ts is strictly server-only.');
}

function isPrivateOrBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true; // "this network", RFC1918, loopback
  if (a === 169 && b === 254) return true; // link-local / cloud IMDS
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT (RFC6598)
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateOrBlockedIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase().split('%')[0];
  if (normalized === '::' || normalized === '::1') return true;
  if (normalized.startsWith('::ffff:')) {
    const mapped = normalized.slice('::ffff:'.length);
    if (isIP(mapped) === 4) return isPrivateOrBlockedIpv4(mapped);
  }
  const firstHextet = normalized.split(':')[0] ?? '';
  const val = Number.parseInt(firstHextet || '0', 16);
  // fc00::/7 (ULA) or fe80::/10 (link-local) or ff00::/8 (multicast)
  if ((val & 0xfe00) === 0xfc00) return true;
  if ((val & 0xffc0) === 0xfe80) return true;
  if ((val & 0xff00) === 0xff00) return true;
  return false;
}

export function isPrivateOrBlockedIp(ip: string): boolean {
  const cleaned = ip.trim().replace(/^\[|\]$/g, '');
  const version = isIP(cleaned);
  if (version === 4) return isPrivateOrBlockedIpv4(cleaned);
  if (version === 6) return isPrivateOrBlockedIpv6(cleaned);
  return true;
}

export function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return true;
  }
  if (isIP(host) !== 0) {
    return isPrivateOrBlockedIp(host);
  }
  return false;
}

export async function assertPublicDnsResolution(url: URL): Promise<boolean> {
  if (isPrivateOrBlockedHost(url.hostname)) return false;
  if (isIP(url.hostname.replace(/^\[|\]$/g, '')) !== 0) return true;

  try {
    const records = await Promise.race([
      lookup(url.hostname, { all: true }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('DNS timeout')), 3000))
    ]);
    if (records.length === 0) return false;
    return records.every((rec) => !isPrivateOrBlockedIp(rec.address));
  } catch {
    return false;
  }
}

export async function validateSafeWebhookUrl(
  rawUrl: string
): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500) {
    return { ok: false, error: 'Provide a valid HTTPS webhook URL (under 500 characters).' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid webhook URL syntax.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only HTTPS webhook URLs are permitted.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Webhook URLs with embedded credentials are not allowed.' };
  }
  if (!(await assertPublicDnsResolution(parsed))) {
    return {
      ok: false,
      error: 'Webhook target blocked: localhost and private/link-local IP ranges are disallowed.'
    };
  }

  return { ok: true, url: parsed };
}

export async function safeOutboundFetch(
  initialUrl: URL,
  options: {
    init?: Omit<RequestInit, 'redirect'>;
    allowedProtocols?: Array<'http:' | 'https:'>;
    requiredHostname?: string;
    maxRedirects?: number;
  } = {}
): Promise<Response | null> {
  const allowedProtocols = new Set(options.allowedProtocols ?? ['https:']);
  const maxRedirects = options.maxRedirects ?? 3;
  let current = initialUrl;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    if (!allowedProtocols.has(current.protocol as 'http:' | 'https:')) return null;
    if (options.requiredHostname && current.hostname !== options.requiredHostname) return null;
    if (!(await assertPublicDnsResolution(current))) return null;

    const resp = await fetch(current.toString(), {
      ...options.init,
      redirect: 'manual'
    });

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location || hop === maxRedirects) return null;
      try {
        current = new URL(location, current);
      } catch {
        return null;
      }
      continue;
    }

    return resp;
  }

  return null;
}
