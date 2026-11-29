// Template choices, shared by the admin template form (browser) and saveTemplateRedirectAction (server).
import { statusLabel } from '@/lib/labels';

export const REGIONS = ['EUROPE', 'SE_ASIA', 'MIDDLE_EAST', 'INDIAN_SUB', 'OCEANIA', 'AFRICA', 'AMERICAS'];
export const CATEGORIES = ['LEISURE', 'HONEYMOON', 'FAMILY', 'LUXURY', 'ADVENTURE', 'GROUP'];
export const DEFAULT_PRICE_NOTE = 'per person, twin sharing, excluding flights';

const REGION_LABELS: Record<string, string> = {
  EUROPE: 'Europe', SE_ASIA: 'South-East Asia', MIDDLE_EAST: 'Middle East', INDIAN_SUB: 'Indian subcontinent',
  OCEANIA: 'Oceania', AFRICA: 'Africa', AMERICAS: 'Americas',
};
export const regionLabel = (r: string) => REGION_LABELS[r] ?? statusLabel(r);
