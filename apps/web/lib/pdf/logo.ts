// Resolve an agency logo into something @react-pdf's <Image> can actually draw.
// @react-pdf/image draws only PNG, JPEG and SVG; anything else (WebP, GIF, a dead link) draws
// nothing at all, so those return null and the PDF prints the agency name as a text wordmark.
//   - bundled brand SVGs (/brand/*.svg) → swap to their PNG sibling (we ship PNGs)
//   - any other SVG URL → null (an external SVG is not fetched)
//   - raster URLs / data URLs → absolutize and pass through
//   - a pasted link to a private or local address → null (the server never fetches it)

import { isSafeImageUrl } from '@/lib/safe-url';
import { toDataUrl } from './embed-images';

/** A data URL @react-pdf can draw. */
export const PDF_LOGO_DATA_RE = /^data:image\/(png|jpe?g|svg\+xml);base64,/i;

export function pdfLogoUrl(raw: string | null | undefined, origin: string): string | null {
  if (!raw) return null;
  let url = raw.trim();
  if (url.startsWith('data:')) return PDF_LOGO_DATA_RE.test(url) ? url : null;
  if (/\.svg(\?|$)/i.test(url)) {
    if (url.startsWith('/brand/')) url = url.replace(/\.svg(\?.*)?$/i, '.png');
    else return null; // external SVG we can't rasterize → wordmark fallback
  }
  if (/\.(webp|gif|avif|bmp|ico|heic)(\?|$)/i.test(url)) return null;
  if (url.startsWith('/')) return `${origin}${url}`;
  return isSafeImageUrl(url) ? url : null;
}

/**
 * pdfLogoUrl, then a web link is fetched now (3 s, at most 3 MB) and embedded as PNG/JPEG, so a dead or
 * mislabelled link falls back to the wordmark instead of leaving the brand slot blank.
 */
export async function resolvePdfLogo(raw: string | null | undefined, origin: string): Promise<string | null> {
  const url = pdfLogoUrl(raw, origin);
  if (!url || url.startsWith('data:')) return url;
  // Our own origin (bundled /brand/ files) is trusted; any other link goes through safeFetch.
  return toDataUrl(url, 3000, url.startsWith(origin + '/'));
}
