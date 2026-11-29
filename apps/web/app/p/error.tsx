'use client';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { AlertTriangle } from 'lucide-react';

/** Error screen for customer pages (/p, /widget): white-label, no dashboard link, no bug report. */
export default function CustomerError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error('[CustomerError]', error); }, [error]);
  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center px-6">
      <div role="alert" className="text-center max-w-md">
        <div className="mx-auto inline-flex items-center justify-center w-12 h-12 rounded-md bg-danger-100 text-danger-500 mb-5">
          <AlertTriangle className="w-6 h-6" aria-hidden />
        </div>
        <h1 className="text-[24px] font-extrabold tracking-[-0.02em] leading-[1.1] text-ink">This page could not load.</h1>
        <p className="mt-2 text-sm text-[rgb(var(--text-secondary))]">Please try again, or contact your travel agent.</p>
        <div className="mt-6"><Button onClick={reset}>Try again</Button></div>
      </div>
    </div>
  );
}
