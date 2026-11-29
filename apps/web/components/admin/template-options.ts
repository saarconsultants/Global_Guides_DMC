// Template choices, shared by the admin template form (browser) and saveTemplateRedirectAction (server).
// The lists live in lib/db/templates (no database import there, so the browser can use them too).
export { TEMPLATE_REGIONS as REGIONS, TEMPLATE_CATEGORIES as CATEGORIES, regionLabel } from '@/lib/db/templates';

export const DEFAULT_PRICE_NOTE = 'per person, twin sharing, excluding flights';
