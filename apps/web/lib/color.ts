// Readable text on a brand colour. Pure (browser + server). Same rule as lib/pdf/proposal.tsx's onColor.

export const INK = '#10182B';

/** Dark ink on a light background, white on a dark one. An invalid hex counts as light. */
export function onColor(hex: string): string {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (!m) return INK;
  const n = parseInt(m[1]!, 16);
  const luma = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return luma > 150 ? INK : '#FFFFFF';
}

/** True when white text would be hard to read on this colour. */
export const isLightColor = (hex: string) => onColor(hex) !== '#FFFFFF';
