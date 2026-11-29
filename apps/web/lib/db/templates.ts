import { statusLabel } from '@/lib/labels';

// Columns needed to render an itinerary-template card. Template rows also carry
// the full day-by-day / visa / insurance JSON snapshots (daysJson, visaJson,
// insuranceJson) which are only needed when cloning — list pages must not pull them.
export const TEMPLATE_CARD_SELECT = {
  id: true,
  code: true,
  title: true,
  hero: true,
  blurb: true,
  destinations: true,
  totalNights: true,
  category: true,
  region: true,
  startingPricePaise: true,
  published: true,
  createdAt: true,
} as const;

export const TEMPLATE_REGIONS = ['EUROPE', 'SE_ASIA', 'MIDDLE_EAST', 'INDIAN_SUB', 'OCEANIA', 'AFRICA', 'AMERICAS'];
export const TEMPLATE_CATEGORIES = ['LEISURE', 'HONEYMOON', 'FAMILY', 'LUXURY', 'ADVENTURE', 'GROUP'];
export const REGION_LABELS: Record<string, string> = {
  EUROPE: 'Europe', SE_ASIA: 'South-East Asia', MIDDLE_EAST: 'Middle East', INDIAN_SUB: 'Indian subcontinent',
  OCEANIA: 'Oceania', AFRICA: 'Africa', AMERICAS: 'Americas',
};
export const regionLabel = (r: string) => REGION_LABELS[r] ?? statusLabel(r);

export interface TemplateDestination { cityCode?: string; cityName?: string; countryCode?: string; nights?: number }

/** Template destinations are stored as JSON text; a bad row reads as no destinations instead of crashing the page. */
export function parseTemplateDestinations(raw: string | null | undefined): TemplateDestination[] {
  try {
    const v = JSON.parse(raw ?? '[]');
    return Array.isArray(v) ? v.filter((d) => d && typeof d === 'object') : [];
  } catch {
    return [];
  }
}
