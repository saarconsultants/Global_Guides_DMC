// Error capture. Every error goes to the runtime console (Vercel keeps it in the deployment logs).
//
// Alerts that need a person (a failed or half-finished booking, a cancellation not recorded) are
// emailed to the platform inbox with notifyPlatform() from lib/email/notify.ts at those places,
// not from here: emailing every uncaught error would spend the email allowance sign-in codes need.
// A hosted error tracker (Sentry) is not set up; adding one means installing it properly
// (static import in instrumentation.ts), not a hidden dynamic import.

type Ctx = Record<string, unknown>;

function fmt(ctx?: Ctx): string {
  if (!ctx || Object.keys(ctx).length === 0) return '';
  try { return ' ' + JSON.stringify(ctx); } catch { return ''; }
}

/** Report a caught error. Safe to call from anywhere; never throws. */
export async function captureException(error: unknown, ctx?: Ctx): Promise<void> {
  const err = error instanceof Error ? error : new Error(typeof error === 'string' ? error : 'Unknown error');
  // eslint-disable-next-line no-console
  console.error(`[capture] ${err.message}${fmt(ctx)}`, err.stack ?? '');
}

/** One safe line about an error for logs and alerts: name, code and the first line of the message.
 *  Database errors can echo the data they were writing (guest names) further down, so never more. */
export function errSummary(e: unknown): string {
  const x = e as { name?: string; code?: string; message?: string } | null;
  const first = String(x?.message ?? e ?? '').split('\n').find((l) => l.trim()) ?? '';
  return [x?.name, x?.code, first.slice(0, 200)].filter(Boolean).join(' · ');
}
