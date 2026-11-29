import type { Metadata } from 'next';
import { Pass, PassMain, PassStub, Perforation } from '@/components/ui/pass';
import { LinkIcon } from 'lucide-react';

export const metadata: Metadata = { title: { absolute: 'Page not available' }, description: '', applicationName: '', icons: { icon: 'data:,', apple: 'data:,' }, robots: { index: false, follow: false } };

/**
 * Shown (with HTTP 404) to a customer who opens a /p/... link (proposal or hotel options) or a
 * /widget/... link that is unknown, expired or withdrawn, or whose agency is suspended (DECISIONS: same neutral wording). Customer-facing and
 * white-label: no agent-app links, no platform branding — just what happened
 * and who to ask.
 */
export default function CustomerLinkNotFound() {
  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center px-4 py-12">
      <Pass className="w-full max-w-xl">
        <PassMain className="p-5 lg:p-6">
          <span aria-hidden className="inline-flex items-center justify-center w-10 h-10 rounded-md bg-navy-50 text-navy-500 mb-4">
            <LinkIcon className="w-5 h-5" />
          </span>
          <h1 className="text-[24px] sm:text-[28px] font-extrabold tracking-[-0.02em] leading-[1.1] text-ink">This page is not available</h1>
          <p className="mt-2 text-[14.5px] leading-relaxed text-[rgb(var(--text-secondary))]">
            Please contact your travel agent for help, or ask them to send you a fresh link.
          </p>
        </PassMain>
        <Perforation />
        <PassStub tone="paper" className="lg:w-[160px] items-center">
          <span aria-hidden className="barcode h-8 w-20 text-navy-200" />
        </PassStub>
      </Pass>
    </div>
  );
}
