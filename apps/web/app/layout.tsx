import './globals.css';
import type { Metadata } from 'next';
import { Archivo, B612_Mono } from 'next/font/google';
import { TopNav } from '@/components/layout/top-nav';
import { Toaster } from '@/components/ui/toast';
import { BugReportButton } from '@/components/feedback/bug-report-button';
import { ScrollCalm } from '@/components/layout/scroll-calm';
import { getActor } from '@/lib/auth/ctx';
import { formatINR } from '@/lib/utils';
import { can } from '@/lib/auth/permissions';
import { flightsEnabled } from '@/lib/flags';
import { getDisplayRate } from '@/lib/fx-display';
import { CurrencyProvider } from '@/components/providers/currency-provider';
import { exitImpersonationAction } from '@/app/actions/impersonation';
import { Eye } from 'lucide-react';
import { countUnread, listNotifications } from '@/lib/db/notifications';
import { preconnect } from 'react-dom';

// Boarding-pass world: Archivo carries every UI voice (labels, body, display);
// B612 Mono — the Airbus cockpit face — sets codes, PNRs, dates and money.
const archivo = Archivo({ subsets: ['latin'], weight: ['400', '500', '600', '700', '800'], variable: '--font-sans', display: 'swap' });
const b612 = B612_Mono({ subsets: ['latin'], weight: ['400', '700'], variable: '--font-mono', display: 'swap' });

// Customer pages (/p, /widget) set an absolute, agency-branded title of their own.
export const metadata: Metadata = {
  title: { default: 'Global Guides DMC', template: '%s · Global Guides' },
  description: 'B2B travel agent platform — itinerary builder, leads, proposals, bookings',
  applicationName: 'Global Guides',
  robots: { index: false, follow: false },
};

export const viewport = { themeColor: '#FFFFFF', colorScheme: 'light' as const };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const actor = await getActor();
  if (actor) {
    // Supplier photo hosts: open the connection early so hotel and tour images start sooner.
    // Staff only: customer pages must not name the supplier in their headers.
    preconnect('https://photos.hotelbeds.com');
    preconnect('https://images.pexels.com');
  }
  let walletLabel = '₹0';
  let currency = 'INR';
  let rate = 1;
  let notif: { unread: number; items: any[] } | undefined = undefined;
  if (actor?.agencyId) {
    // Wallet + currency come with the (request-cached) actor lookup; FX rate and
    // the bell run in parallel instead of after one another.
    currency = actor.agency?.currency ?? 'INR';
    // The bell degrades to empty rather than taking the whole page down if its query fails.
    const [r, unread, items] = await Promise.all([
      getDisplayRate(currency),
      countUnread(actor.agencyId, actor.userId).catch(() => 0),
      listNotifications(actor.agencyId, actor.userId, 15).catch(() => []),
    ]);
    rate = r;
    // The wallet is kept in rupees, whatever currency the agency sells in. Roles without wallet.view never get the balance.
    walletLabel = can(actor.role, 'wallet.view') ? formatINR(actor.agency?.walletPaise ?? 0n) : '';
    notif = { unread, items: items.map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, href: n.href, readAt: n.readAt?.toISOString() ?? null, createdAt: n.createdAt.toISOString() })) };
  }

  const nav = (
    <TopNav
      walletLabel={walletLabel}
      actor={actor ? { name: actor.name ?? actor.email, role: actor.role, agencyName: actor.agency?.name ?? 'Platform', logoUrl: actor.agency?.logoUrl ?? null } : null}
      perms={{
        wallet: can(actor?.role, 'wallet.view'),
        topup: can(actor?.role, 'wallet.topup'),
        settings: can(actor?.role, 'settings.branding'),
        team: can(actor?.role, 'team.manage'),
        sales: can(actor?.role, 'performance.viewAll'),
      }}
      flightsOn={flightsEnabled()}
      notif={notif}
    />
  );

  return (
    <html lang="en" data-scroll-behavior="smooth" className={`${archivo.variable} ${b612.variable}`}>
      <body>
        <CurrencyProvider currency={currency} rate={rate}>
          <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:z-[100] focus:top-2 focus:left-2 focus:inline-flex focus:items-center focus:min-h-[44px] focus:rounded-md focus:bg-crimson-900 focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-white focus:shadow-lg">Skip to content</a>
          {actor?.impersonating ? (
            // Banner and nav stick together, so the look-only notice and Exit never scroll away.
            <div className="sticky top-0 z-30">
              <div role="status" className="bg-amber-500 text-crimson-900">
                <div className="shell min-h-9 py-1.5 flex items-center justify-between gap-3 text-sm">
                  <span className="inline-flex items-center gap-1.5 font-medium min-w-0"><Eye className="w-4 h-4 shrink-0" aria-hidden /><span className="truncate">Look-only view of <strong>{actor.agency?.name}</strong>. You can see everything; changes are blocked.</span></span>
                  <form action={exitImpersonationAction} className="shrink-0"><button className="min-h-8 px-3 rounded-md bg-crimson-900 text-white text-xs font-bold hover:bg-crimson-700">Exit to admin</button></form>
                </div>
              </div>
              {nav}
            </div>
          ) : nav}
          <main id="main-content">{children}</main>
          {actor && <BugReportButton />}
          <ScrollCalm />
        </CurrencyProvider>
        <Toaster />
      </body>
    </html>
  );
}
