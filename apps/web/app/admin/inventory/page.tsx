import { requireSuperAdmin } from '@/lib/auth/ctx';
import { Card, CardContent } from '@/components/ui/card';
import { Pill } from '@/components/ui/pill';
import { inventoryStatus } from '@/lib/inventory-status';
import { Plane, Hotel, Car, MapPin, CheckCircle2, AlertTriangle } from 'lucide-react';
import { InventoryProbe } from '@/components/admin/inventory-probe';
import { AdminPage, Disclosure } from '@/components/admin/admin-ui';
import { PageHeader } from '@/components/ui/page-header';
import { supplierBookingMode, flightsEnabled, type Supplier } from '@/lib/flags';

export const dynamic = 'force-dynamic';

const SUPPLIER: Record<string, Supplier> = { flights: 'TRIPJACK', hotels: 'HOTELBEDS', transfers: 'HOTELBEDS', activities: 'HOTELBEDS', unifystays: 'UNIFYSTAYS', leamigo: 'LEAMIGO' };
const ICONS: Record<string, any> = { flights: Plane, hotels: Hotel, unifystays: Hotel, transfers: Car, leamigo: Car, activities: MapPin };

/** Two suppliers provide transfers (and two hotels), so the card title names the supplier. */
function cardTitle(key: string, label: string, provider: string) {
  if (key === 'transfers' || key === 'leamigo' || key === 'hotels' || key === 'unifystays') return `${label} · ${provider.replace(/\s*\(.*\)$/, '')}`;
  return label;
}

/** Owner-only setup help: which keys each supplier needs. */
const SETUP: { name: string; keys: string[] }[] = [
  { name: 'Flights · Tripjack', keys: ['TRIPJACK_PROXY_TOKEN (or TRIPJACK_API_KEY)'] },
  { name: 'Hotels · Hotelbeds', keys: ['HOTELBEDS_HOTELS_API_KEY', 'HOTELBEDS_HOTELS_API_SECRET'] },
  { name: 'Transfers · Hotelbeds', keys: ['HOTELBEDS_TRANSFERS_API_KEY', 'HOTELBEDS_TRANSFERS_API_SECRET'] },
  { name: 'Activities · Hotelbeds', keys: ['HOTELBEDS_ACTIVITIES_API_KEY', 'HOTELBEDS_ACTIVITIES_API_SECRET'] },
  { name: 'Transfers, cars and activities · Leamigo', keys: ['LEAMIGO_API_KEY', 'LEAMIGO_BASE_URL (optional, defaults to the test server)'] },
  { name: 'Wallet top-up · Razorpay', keys: ['NEXT_PUBLIC_RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET (webhook URL: /api/public/razorpay-webhook, event payment.captured)'] },
  { name: 'Hotels · Unifystays', keys: ['UNIFYSTAYS_API_KEY', 'UNIFYSTAYS_BASE_URL (optional, defaults to the sandbox; production is https://api.unifystays.com)'] },
];

export const metadata = { title: 'Inventory' };

export default async function AdminInventoryPage() {
  await requireSuperAdmin();
  const apis = inventoryStatus();
  // Deliberately switched-off suppliers are not "missing": count only the ones meant to be on.
  const wanted = apis.filter((a) => !a.off);
  const liveCount = wanted.filter((a) => a.live).length;
  const allLive = liveCount === wanted.length;
  const offCount = wanted.length - liveCount;
  const testCount = wanted.filter((a) => a.test).length;

  return (
    <AdminPage>
      <PageHeader
        title="Inventory APIs"
        description="The suppliers behind the itinerary builder. Use “Check now” on a card to test the connection right now."
        actions={<Pill variant={allLive ? 'success' : 'neutral'}>{liveCount} of {wanted.length} connected</Pill>}
      />

      {allLive ? (
        <div className="rounded-md border border-success-500/30 bg-success-100 text-success-600 px-4 py-3 text-sm flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden /> All {wanted.length} suppliers that are switched on are connected.
        </div>
      ) : (
        <div className="rounded-md border border-amber-300/60 bg-amber-100 text-amber-900 px-4 py-3 text-sm flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />
          {offCount} supplier{offCount !== 1 ? 's are' : ' is'} not connected yet. Agents see sample rates for {offCount !== 1 ? 'those' : 'it'} until connected.
        </div>
      )}
      {testCount > 0 && (
        <div className="rounded-md border border-amber-300/60 bg-amber-100 text-amber-900 px-4 py-3 text-sm flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />
          {testCount} supplier{testCount !== 1 ? 's point' : ' points'} at a test server. Prices from {testCount !== 1 ? 'them' : 'it'} are not real, and live bookings are refused on the live site (or made as test bookings when BOOKINGS_ALLOW_TEST_SUPPLIERS=1).
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {apis.map((a) => {
          const Icon = ICONS[a.key] ?? Plane;
          const supplier = SUPPLIER[a.key];
          const test = !!a.test;   // from inventoryStatus: keys point at the supplier's test server (Tripjack via the proxy is never test)
          const blocked = test && supplierBookingMode(supplier!) === 'BLOCKED';
          const flightsOff = a.key === 'flights' && !flightsEnabled();
          return (
            <Card key={a.key}>
              <CardContent className="pt-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-5 shrink-0 inline-flex justify-center ${a.live ? 'text-success-500' : 'text-[rgb(var(--text-tertiary))]'}`}>
                      <Icon className="w-5 h-5" aria-hidden />
                    </div>
                    <div className="min-w-0">
                      <p className="font-bold text-ink">{cardTitle(a.key, a.label, a.provider)}</p>
                      <p className="text-xs text-[rgb(var(--text-secondary))]">{a.provider}</p>
                    </div>
                  </div>
                  {a.off && !a.live ? <Pill variant="neutral">Turned off</Pill>
                    : <Pill variant={a.live && !test && !flightsOff ? 'success' : 'warning'}>{!a.live ? 'Not connected' : flightsOff ? 'Hidden' : test ? 'Test mode' : 'Live'}</Pill>}
                </div>
                <p className="text-sm text-[rgb(var(--text-secondary))] mt-3">
                  {a.live || a.off ? a.note : 'Using sample rates until connected.'}
                </p>
                {test && (
                  <p className="text-[13px] text-amber-900 mt-1">
                    Connected to the supplier&apos;s test server. {blocked ? 'Bookings with this supplier are blocked on the live site.' : 'Bookings are made as test bookings: no wallet charge, not a real reservation.'}
                  </p>
                )}
                {flightsOff && <p className="text-[13px] text-amber-900 mt-1">Flights are switched off for agents (FLIGHTS_ENABLED is not 1).</p>}
                <InventoryProbe apiKey={a.key} live={a.live} />
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardContent className="pt-5 text-[13px] text-[rgb(var(--text-secondary))] space-y-2">
          <p className="text-ink font-bold text-[15px]">How the status works</p>
          <p className="leading-relaxed">
            &ldquo;Live&rdquo; means the supplier&apos;s keys are in place and point at its real server, not that the supplier is answering right now. &ldquo;Test mode&rdquo; means the keys point at the supplier&apos;s test server. &ldquo;Check now&rdquo; always makes a fresh call and shows whether it responded.
          </p>
          <Disclosure summary="Setup details">
            <div className="space-y-3">
              <p>To connect a supplier, ask your developer to add its keys to the live site&apos;s settings and publish a new build.</p>
              <ul className="space-y-2">
                {SETUP.map((s) => (
                  <li key={s.name}>
                    <p className="font-semibold text-ink">{s.name}</p>
                    <p className="font-mono text-[11.5px] break-all">{s.keys.join(' · ')}</p>
                  </li>
                ))}
              </ul>
              <p>The Leamigo card&apos;s &ldquo;Check now&rdquo; also lists the countries its operators cover.</p>
            </div>
          </Disclosure>
        </CardContent>
      </Card>
    </AdminPage>
  );
}
