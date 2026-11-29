// Pre-fetch an itinerary's remote photos (hotels + activities) server-side and
// inline them as base64 data URLs BEFORE handing the itinerary to @react-pdf.
//
// Why: @react-pdf fetches <Image src> URLs during render. On serverless that's
// flaky — a slow/failed fetch leaves an ugly empty box (or, worse, can hang the
// function). By embedding the bytes ourselves we (a) make rendering reliable and
// fetch-free, and (b) DROP any image we can't fetch, so a failure becomes "no
// photo" (clean) instead of an empty bordered box.

import type { Itinerary } from '@/lib/itinerary/types';
import { isSafeImageUrl, safeFetch } from '@/lib/safe-url';

/** `ownOrigin`: the URL is on our own origin (bundled /brand/ files), so the public-host guard is skipped. */
export async function toDataUrl(url: string, timeoutMs: number, ownOrigin = false): Promise<string | null> {
  try {
    const init = { signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' as const };
    const res = ownOrigin ? await fetch(url, init) : await safeFetch(url, init);
    if (!res?.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > 3_000_000) return null; // skip empty / oversized
    // react-pdf draws PNG and JPEG only. Trust the bytes, not the name or header (some ".jpg" files are WebP).
    const ct = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff ? 'image/jpeg'
      : buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) ? 'image/png' : null;
    if (ct) return `data:${ct};base64,${buf.toString('base64')}`;
    if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') {
      const jpeg = await webpToJpeg(buf);
      return jpeg ? `data:image/jpeg;base64,${jpeg.toString('base64')}` : null;
    }
    return null;
  } catch {
    return null; // timeout / network / abort → drop the image
  }
}

// shortcut: sharp ships with Next (optional dependency), not with this app; when it is missing,
// WebP photos are simply left out. Add sharp to apps/web/package.json if WebP must always print.
async function webpToJpeg(buf: Buffer): Promise<Buffer | null> {
  try {
    const sharp = (await import('sharp')).default;
    return await sharp(buf).resize({ width: 1400, withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
  } catch {
    return null;
  }
}

export async function embedItineraryImages(
  it: Itinerary,
  opts?: { perImageMs?: number; max?: number },
): Promise<Itinerary> {
  const perImageMs = opts?.perImageMs ?? 3000;
  const max = opts?.max ?? 12;

  const urls = new Set<string>();
  // Only public hosts: the thumb comes from the browser-saved itinerary, and the server must never
  // fetch an address inside its own network.
  const add = (t?: string) => { if (t && isSafeImageUrl(t)) urls.add(t); };
  for (const d of it.destinations) add(d.stay?.hotel.thumb);
  // Activities render emoji markers (not photos), so only hotel images need embedding.

  const list = Array.from(urls).slice(0, max);
  const fetched = await Promise.all(list.map(async (u) => [u, await toDataUrl(u, perImageMs)] as const));
  const map = new Map(fetched);
  // data URL if fetched OK, else undefined → component renders no photo (clean fallback)
  const repl = (t?: string): string | undefined => (t ? map.get(t) ?? undefined : undefined) ?? undefined;

  return {
    ...it,
    destinations: it.destinations.map((d) =>
      d.stay ? { ...d, stay: { ...d.stay, hotel: { ...d.stay.hotel, thumb: repl(d.stay.hotel.thumb) } } } : d,
    ),
  };
}
