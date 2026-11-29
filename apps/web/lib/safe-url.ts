// Server-side fetches of addresses that users type (an agency logo link, a hotel photo) must not reach
// machines inside our own network. Pure: safe to import anywhere.

/**
 * True for an http(s) link to a public host name. Refuses localhost, IP literals and internal suffixes.
 * shortcut: host-name check only (a public name that resolves to a private IP still passes); add a DNS
 * lookup plus private-range check if hosting moves off Vercel's isolated functions.
 */
export function isSafeImageUrl(u: string): boolean {
  let url: URL;
  try { url = new URL(u); } catch { return false; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.')) return false;                                   // localhost, intranet names
  // IP literals in any spelling (127.0.0.1, 127.1, 0x7f.1, [::1]); no real top-level domain is all digits.
  if (host.startsWith('[') || host.includes(':') || /^[\d.]+$/.test(host) || /^(0x[0-9a-f]*|\d+)(\.(0x[0-9a-f]*|\d+))*$/i.test(host)) return false;
  return !/\.(local|localhost|internal|lan|home|corp|intranet)$/.test(host);
}

/** fetch() that follows at most `hops` redirects, each to a safe address. */
export async function safeFetch(url: string, init: RequestInit & { signal?: AbortSignal }, hops = 2): Promise<Response | null> {
  let current = url;
  for (let i = 0; i <= hops; i++) {
    if (!isSafeImageUrl(current)) return null;
    const res = await fetch(current, { ...init, redirect: 'manual' });
    if (res.status < 300 || res.status >= 400) return res;
    const loc = res.headers.get('location');
    if (!loc) return null;
    current = new URL(loc, current).toString();
  }
  return null;
}
