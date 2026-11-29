// A widget address with no agency behind it: the same white-label page as a broken customer link.
import type { Metadata } from 'next';
import CustomerLinkNotFound from '../p/not-found';

export const metadata: Metadata = { title: { absolute: 'Page not available' }, robots: { index: false, follow: false } };
export default CustomerLinkNotFound;
