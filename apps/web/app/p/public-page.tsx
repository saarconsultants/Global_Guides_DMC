// Shared bits of the customer-facing pages (/p/<token>, /p/hotels/<token>, /widget/<slug>). Server-only.
import { headers } from 'next/headers';
import { getActor } from '@/lib/auth/ctx';
import { contrastRatio, luminance, onColor } from '@/lib/color';

// Link-preview fetchers (WhatsApp, Slack, ...), crawlers and scripts: they open links, customers don't.
const ROBOT = /bot|crawl|spider|slurp|preview|whatsapp|facebookexternalhit|facebot|telegram|twitter|linkedin|discord|skype|embedly|vkshare|pinterest|quora|google-?inspection|headless|curl|wget|python|node-fetch|axios|go-http|okhttp|java\//i;

/** True only for a real customer visit: not the agency's own staff (or a platform admin), not a robot, not a prefetch. */
export async function isCustomerVisit(agencyId: string): Promise<boolean> {
  const [actor, h] = await Promise.all([getActor(), headers()]);
  if (actor && (actor.role === 'SUPER_ADMIN' || actor.agencyId === agencyId)) return false;
  if (h.get('next-router-prefetch') || /prefetch|prerender/i.test(h.get('sec-purpose') ?? h.get('purpose') ?? '')) return false;
  const ua = h.get('user-agent') ?? '';
  return !!ua && !ROBOT.test(ua);
}

export { contrastRatio } from '@/lib/color';

/** Black or white text, whichever reads better on a brand colour (#rrggbb); white for a non-colour. */
export const textOn = (hex: string) => (luminance(hex) === null ? '#FFFFFF' : onColor(hex));

/** A brand colour, or the fallback when the stored value is not a #rrggbb colour. */
export function brandHex(hex: string | null | undefined, fallback: string): string {
  return hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex : fallback;
}

/**
 * The brand colour as used behind text on customer pages: unchanged when white or ink text on it
 * reaches 4.5:1 (WCAG AA), else darkened step by step until white text does. Mid-tone brand colours
 * (orange, mid green) would otherwise leave the trip total and Accept button hard to read.
 */
export function readableBrand(hex: string | null | undefined, fallback: string): string {
  let c = brandHex(hex, fallback);
  for (let i = 0; i < 30 && contrastRatio(c, textOn(c)) < 4.5; i++) {
    c = '#' + [1, 3, 5].map((k) => Math.round(parseInt(c.slice(k, k + 2), 16) * 0.92).toString(16).padStart(2, '0')).join('');
  }
  return c;
}

