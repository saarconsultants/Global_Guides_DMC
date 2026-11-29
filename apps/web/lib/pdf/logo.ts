// Resolve an agency logo URL into something @react-pdf's <Image> can actually
// embed. PDFs CANNOT render SVG, so:
//   - bundled brand SVGs (/brand/*.svg) → swap to their PNG sibling (we ship PNGs)
//   - any other SVG URL → return null (the PDF falls back to a text wordmark)
//   - raster URLs / data URLs → absolutize and pass through
//   - a pasted link to a private or local address → null (the server never fetches it)
import { isIP } from 'node:net';
import { toDataUrl } from './embed-images';

/** True only for http(s) links to a public host name (not an IP literal, localhost or an internal name). */
export function isPublicHttpUrl(raw: string): boolean {
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || isIP(host) !== 0 || host === 'localhost' || !host.includes('.')) return false;
  return !/\.(local|internal|localhost|lan|home|corp)$/.test(host);
}

export function pdfLogoUrl(raw: string | null | undefined, origin: string): string | null {
  if (!raw) return null;
  let url = raw.trim();
  if (/\.svg(\?|$)/i.test(url) || url.startsWith('data:image/svg')) {
    if (url.startsWith('/brand/')) url = url.replace(/\.svg(\?.*)?$/i, '.png');
    else return null; // external SVG we can't rasterize → wordmark fallback
  }
  if (url.startsWith('data:image/')) return url;
  if (url.startsWith('/')) return `${origin}${url}`;
  return isPublicHttpUrl(url) ? url : null;
}

/** The logo as an embedded data URL (fetched once, 3s cap), so the render itself never waits on the network. */
export async function pdfLogoData(raw: string | null | undefined, origin: string): Promise<string | null> {
  const url = pdfLogoUrl(raw, origin);
  if (!url || url.startsWith('data:')) return url;
  const data = await toDataUrl(url, 3000);
  return data && /^data:image\/(png|jpe?g)/i.test(data) ? data : null;
}
