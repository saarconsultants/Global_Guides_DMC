// Readable text on a brand colour. Pure (browser + server). The one rule for the settings preview,
// the customer pages (app/p/public-page.tsx) and the PDFs (lib/pdf/common.ts re-exports these).

export const INK = '#10182B';

/** WCAG relative luminance of a #rrggbb colour (0 black … 1 white); null for anything else. */
export function luminance(hex: string): number | null {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

/** WCAG contrast ratio of two #rrggbb colours (1 to 21); an invalid colour counts as white. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a) ?? 1, lb = luminance(b) ?? 1;
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** White or ink text, whichever contrasts better on this background. An invalid hex counts as light. */
export function onColor(hex: string): string {
  if (luminance(hex) === null) return INK;
  return contrastRatio(hex, '#FFFFFF') >= contrastRatio(hex, INK) ? '#FFFFFF' : INK;
}

/** True when white text would be hard to read on this colour. */
export const isLightColor = (hex: string) => onColor(hex) !== '#FFFFFF';
