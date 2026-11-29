'use client';
// Error screen for customer pages: white-label, no dashboard link, no platform bug report.
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { AlertTriangle } from 'lucide-react';

export default function CustomerPageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error('[customer page]', error); }, [error]);
  return (
    <div className="min-h-[80vh] flex items-center justify-center px-6">
      <div role="alert" className="text-center max-w-md">
        <div aria-hidden className="mx-auto inline-flex items-center justify-center w-12 h-12 rounded-md bg-danger-100 text-danger-500 mb-5">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <h1 className="text-[24px] font-extrabold tracking-[-0.02em] leading-[1.1] text-ink">Something went wrong loading this page</h1>
        <p className="mt-2 text-sm text-[rgb(var(--text-secondary))]">Please try again, or ask your travel agent to send the link again.</p>
        <div className="mt-6 flex justify-center">
          <Button onClick={reset}>Try again</Button>
        </div>
      </div>
    </div>
  );
}
