// Shared bits of the customer-facing pages (/p/<token>, /p/hotels/<token>, /widget/<slug>). Server-only.
import { headers } from 'next/headers';
import { getActor } from '@/lib/auth/ctx';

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

const INK = '#081428';

/** WCAG relative luminance of #rrggbb (null when not a colour). */
function luminance(hex: string): number | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1]!.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** WCAG contrast ratio of two #rrggbb colours (1 to 21). */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a) ?? 1, lb = luminance(b) ?? 1;
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Black or white text, whichever reads better on a brand colour (#rrggbb). */
export function textOn(hex: string): string {
  if (luminance(hex) === null) return '#ffffff';
  return contrastRatio(hex, '#ffffff') >= contrastRatio(hex, INK) ? '#ffffff' : INK;
}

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

/** Neutral page for a link whose agency is suspended: white-label, no app links, no reason given. */
export function NotAvailable() {
  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-lg bg-surface border border-border-subtle p-6 text-center">
        <h1 className="text-[22px] font-extrabold tracking-[-0.01em] text-ink">This page is not available</h1>
        <p className="mt-2 text-[14.5px] leading-relaxed text-[rgb(var(--text-secondary))]">Please contact your travel agent for help.</p>
      </div>
    </div>
  );
}
