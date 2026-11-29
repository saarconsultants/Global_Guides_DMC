import type { Metadata } from 'next';

/**
 * Metadata for customer pages (/p, /widget): agency-branded and white-label. The title is absolute
 * (no platform suffix), and the app name, description, link-preview card and tab icon replace the
 * platform's. Only an http(s) logo is used for the icon and preview image: an uploaded logo is a data:
 * URI, which chat apps cannot fetch and which would bloat every page head.
 */
export function customerMeta({ title, description, agency }: { title: string; description: string; agency?: { name: string; logoUrl?: string | null } | null }): Metadata {
  const logo = agency?.logoUrl && /^https?:\/\//i.test(agency.logoUrl) ? agency.logoUrl : null;
  return {
    title: { absolute: title },
    description,
    applicationName: agency?.name ?? '',
    robots: { index: false, follow: false },
    openGraph: { title, description, siteName: agency?.name, images: logo ? [logo] : [] },
    icons: { icon: logo ?? 'data:,', apple: logo ?? 'data:,' },
  };
}
