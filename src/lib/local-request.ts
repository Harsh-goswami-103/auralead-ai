/**
 * Strict localhost-only request checks (framework-free).
 * Used to scope passwordless local practice mode (DEMO) and local test sending strictly
 * to direct browser requests from this machine. Requests arriving through a reverse proxy or
 * tunnel (forwarding headers present, or non-localhost Host/Origin) are rejected.
 */

type HeaderReader = Pick<Headers, 'get'>;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const PROXY_HEADERS = ['x-real-ip', 'forwarded', 'cf-connecting-ip'] as const;

function hostnameOfHostHeader(raw: string | null): { hostname: string; port: string } | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || /[\s/@\\]/.test(trimmed)) return null;
  try {
    const parsed = new URL(`http://${trimmed}`);
    return { hostname: parsed.hostname.toLowerCase(), port: parsed.port };
  } catch {
    return null;
  }
}

function isLocalHostname(hostname: string): boolean {
  return LOCAL_HOSTS.has(hostname.toLowerCase());
}

/** True only for a direct, unproxied loopback request to localhost / 127.0.0.1 / [::1]. */
export function isDirectLocalhostRequest(headers: HeaderReader, appOrigin: string): boolean {
  for (const name of PROXY_HEADERS) {
    const val = headers.get(name);
    if (val !== null && val.trim() !== '') return false;
  }

  // Next.js 16 populates x-forwarded-for with socket.remoteAddress and x-forwarded-host with Host;
  // accept them ONLY when every forwarded IP is loopback and the forwarded host is localhost.
  const xff = headers.get('x-forwarded-for');
  if (xff !== null && xff.trim() !== '') {
    const ips = xff.split(',').map((part) => part.trim().toLowerCase()).filter(Boolean);
    if (ips.length === 0 || ips.some((ip) => !LOOPBACK_IPS.has(ip))) return false;
  }
  const xfHost = headers.get('x-forwarded-host');
  if (xfHost !== null && xfHost.trim() !== '') {
    const parsedXfHost = hostnameOfHostHeader(xfHost);
    if (!parsedXfHost || !isLocalHostname(parsedXfHost.hostname)) return false;
  }

  const host = hostnameOfHostHeader(headers.get('host'));
  if (!host || !isLocalHostname(host.hostname)) return false;

  try {
    const configured = new URL(appOrigin);
    if (!isLocalHostname(configured.hostname)) return false;
  } catch {
    return false;
  }
  return true;
}

/**
 * Origin check for mutating localhost-only requests: prevents a third-party site open in the same
 * browser from posting to http://localhost:3000/api/demo/promo. Accepts only Origin (or Referer
 * when Origin is absent) on localhost matching the Host header's port.
 */
export function isSameLocalhostOrigin(headers: HeaderReader, appOrigin: string): boolean {
  if (!isDirectLocalhostRequest(headers, appOrigin)) return false;
  const host = hostnameOfHostHeader(headers.get('host'));
  if (!host) return false;
  const originHeader = headers.get('origin');
  const refererHeader = headers.get('referer');
  const presented = originHeader !== null ? originHeader : refererHeader;
  if (!presented || presented.trim() === '' || presented.trim() === 'null') return false;
  try {
    const url = new URL(presented);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    if (!isLocalHostname(url.hostname)) return false;
    const expectedPort = host.port || (url.protocol === 'https:' ? '443' : '80');
    const actualPort = url.port || (url.protocol === 'https:' ? '443' : '80');
    return actualPort === expectedPort;
  } catch {
    return false;
  }
}

/** Restricts redirect targets after passwordless local entry to same-origin dashboard paths. */
export function safeDashboardPath(candidate: string | null | undefined, fallback: string): string {
  if (!candidate) return fallback;
  const trimmed = candidate.trim();
  if (!trimmed.startsWith('/dashboard/')) return fallback;
  if (trimmed.startsWith('//') || trimmed.includes('\\') || /[\u0000-\u001f]/.test(trimmed)) return fallback;
  return trimmed;
}
