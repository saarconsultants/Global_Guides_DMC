'use client';
import './globals.css';

/**
 * Last-resort screen when the root layout itself fails (e.g. the database is unreachable). It replaces
 * the whole document, so it renders its own <html>. It may be a customer: no dashboard link, no branding.
 */
export default function RootError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body className="bg-canvas">
        <title>Something went wrong</title>
        <main className="min-h-screen flex items-center justify-center px-6">
          <div role="alert" className="text-center max-w-md bg-surface rounded-lg border border-border-subtle shadow-sm px-8 py-10">
            <h1 className="text-[24px] font-extrabold tracking-[-0.02em] leading-[1.1] text-ink">Something went wrong.</h1>
            <p className="mt-2 text-sm text-[rgb(var(--text-secondary))]">The page could not load. Please try again in a moment.</p>
            <button
              type="button"
              onClick={reset}
              className="mt-6 inline-flex items-center justify-center h-11 px-5 rounded-md bg-crimson-700 text-white text-sm font-bold hover:bg-crimson-900 transition-colors"
            >
              Try again
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
