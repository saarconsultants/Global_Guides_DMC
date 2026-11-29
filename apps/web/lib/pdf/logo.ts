// Resolve an agency logo into something @react-pdf's <Image> can actually draw.
// @react-pdf/image draws only PNG, JPEG and SVG; anything else (WebP, GIF, a dead link) draws
// nothing at all, so those return null and the PDF prints the agency name as a text wordmark.
//   - bundled brand SVGs (/brand/*.svg) → swap to their PNG sibling (we ship PNGs)
//   - any other SVG URL → null (an external SVG is not fetched)
//   - raster URLs / data URLs → absolutize and pass through

import { isSafeImageUrl, safeFetch } from '@/lib/safe-url';

/** A data URL @react-pdf can draw. */
export const PDF_LOGO_DATA_RE = /^data:image\/(png|jpe?g|svg\+xml);base64,/i;

export function pdfLogoUrl(raw: string | null | undefined, origin: string): string | null {
  if (!raw) return null;
  if (raw.startsWith('data:')) return PDF_LOGO_DATA_RE.test(raw) ? raw : null;
  let url = raw;
  if (/\.svg$/i.test(url)) {
    if (url.startsWith('/brand/')) url = url.replace(/\.svg$/i, '.png');
    else return null; // external SVG we can't rasterize → wordmark fallback
  }
  if (/\.(webp|gif|avif|bmp|ico|heic)(\?|$)/i.test(url)) return null;
  return url.startsWith('/') ? `${origin}${url}` : url;
}

/**
 * pdfLogoUrl, then a web link is fetched now (3 s, at most 2 MB) and embedded, so a dead or
 * mislabelled link falls back to the wordmark instead of leaving the brand slot blank.
 */
export async function resolvePdfLogo(raw: string | null | undefined, origin: string): Promise<string | null> {
  const url = pdfLogoUrl(raw, origin);
  if (!url || url.startsWith('data:')) return url;
  // Our own origin (bundled /brand/ files) is trusted; any other link must be a public host.
  if (!url.startsWith(origin + '/') && !isSafeImageUrl(url)) return null;
  try {
    const res = url.startsWith(origin + '/')
      ? await fetch(url, { signal: AbortSignal.timeout(3000), cache: 'no-store' })
      : await safeFetch(url, { signal: AbortSignal.timeout(3000), cache: 'no-store' });
    if (!res?.ok) return null;
    const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > 2_000_000) return null;
    const dataUrl = `data:${type};base64,${buf.toString('base64')}`;
    return PDF_LOGO_DATA_RE.test(dataUrl) ? dataUrl : null;
  } catch {
    return null;
  }
}
