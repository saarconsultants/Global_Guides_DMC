// Public page: hotel options an agent shared for the customer to choose from.
import { notFound } from 'next/navigation';
import { after } from 'next/server';
import type { Metadata } from 'next';
import { cache } from 'react';
import { customerMeta } from '@/lib/customer-meta';
import { Star, Check } from 'lucide-react';
import { db } from '@/lib/db/client';
import { displayMoneyFor } from '@/lib/money-server';
import { formatDateRange, waNumber } from '@/lib/utils';
import { formatDateIST, todayIST } from '@/lib/format';
import { DEFAULT_TAX_NOTE } from '@/lib/tax';
import { agencyTaxSettings, quoteValidUntil } from '@/lib/db/proposals';
import { emitNotification } from '@/lib/db/notifications';
import { ImageWithFallback } from '@/components/common/image-with-fallback';
import { isCustomerVisit, textOn, readableBrand } from '../../public-page';
import type { SharedHotel } from '@/lib/hotels/share';
import { INDICATIVE_LABEL } from '@/lib/itinerary/display';

export const dynamic = 'force-dynamic';

// One query per request, shared by the page and its metadata.
const getShare = cache((token: string) => db.hotelShare.findUnique({
  where: { token },
  include: { agency: { select: { id: true, name: true, status: true, tagline: true, logoUrl: true, primaryColor: true, supportEmail: true, supportPhone: true, email: true, footerText: true, currency: true, quoteValidityDays: true, gstin: true, gstPct: true, gstBasis: true, tcsPct: true } } },
}));

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const share = await getShare((await params).token);
  if (!share) return customerMeta({ title: 'Page not available', description: '' });
  if (share.agency.status === 'SUSPENDED') return customerMeta({ title: 'Page not available', description: '' });
  return customerMeta({
    title: `Hotel options for your ${share.cityName} stay from ${share.agency.name}`,
    description: `${share.agency.name} has picked hotels for you to compare. Open the link and tell them which one you prefer.`,
    agency: share.agency,
  });
}

/** First real customer view: stamp it and tell the agent who shared it (bell only, once). */
async function recordShareView(token: string, agencyId: string, createdById: string | null, cityName: string) {
  try {
    const r = await db.hotelShare.updateMany({ where: { token, viewedAt: null }, data: { viewedAt: new Date() } });
    if (r.count === 0) return;
    await emitNotification({ agencyId, userId: createdById, kind: 'PROPOSAL_VIEWED', title: `Hotel options for ${cityName} opened`, body: 'Your customer opened the hotel options you shared.', href: '/proposals#shared-hotels' });
  } catch (e) { console.error('[hotel share view]', e); }
}

export default async function HotelOptionsPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const share = await getShare(token);
  if (!share) notFound();
  // Suspended agency: the same neutral 404 as an unknown link (app/p/not-found.tsx).
  if (share.agency.status === 'SUSPENDED') notFound();
  if (!share.viewedAt && (await isCustomerVisit(share.agencyId))) after(() => recordShareView(token, share.agencyId, share.createdById, share.cityName));
  // Only what the customer needs: never the agent-only sample flag's wording, supplier or net price.
  const hotels = JSON.parse(share.hotels) as SharedHotel[];
  const { fmt } = await displayMoneyFor(share.fxRate ? share.currency : share.agency.currency, share.fxRate);
  const nights = Math.max(1, Math.round((Date.parse(share.checkOut) - Date.parse(share.checkIn)) / 86_400_000));
  const primary = readableBrand(share.agency.primaryColor, '#0369A1');
  const onPrimary = textOn(primary);
  const phone = (share.agency.supportPhone ?? '').replace(/\D/g, '');
  const mail = share.agency.supportEmail ?? share.agency.email;
  const validUntil = quoteValidUntil(share.agency.quoteValidityDays, share.createdAt);
  // Past its validity, or the check-in day has come: the prices can no longer be had.
  const expired = validUntil < new Date() || share.checkIn <= todayIST();
  const taxOn = !!agencyTaxSettings(share.agency);
  // Opens WhatsApp (or email) to the agency with the message filled in.
  const contact = (text: string, subject: string) => {
    // An Indian number saved without its country code still has to open the right chat.
    if (phone) return `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`;
    return mail ? `mailto:${mail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}` : null;
  };
  const prefer = (h: SharedHotel, i: number) => contact(`Hi, for ${share.cityName} (${formatDateRange(share.checkIn, share.checkOut)}) I prefer option ${i + 1}: ${h.name}.`, `Hotel choice for ${share.cityName}`);
  const refresh = contact(`Hi, the hotel options for ${share.cityName} (${formatDateRange(share.checkIn, share.checkOut)}) have expired. Could you send fresh prices?`, `Fresh hotel prices for ${share.cityName}`);
  const cheapest = Math.min(...hotels.map((h) => h.totalPaise));

  return (
    <div className="font-sans min-h-screen bg-surface-2">
      <header className="bg-ink text-white">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 pt-8 pb-10">
          <div className="flex items-center gap-3">
            {share.agency.logoUrl && (
              <div className="h-10 shrink-0 rounded-md bg-white px-1.5 flex items-center">
                <ImageWithFallback src={share.agency.logoUrl} alt="" className="h-8 w-auto max-w-[120px] object-contain" fallback={<span />} />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-bold">{share.agency.name}</p>
              {share.agency.tagline && <p className="text-xs text-white/70 mt-0.5">{share.agency.tagline}</p>}
            </div>
          </div>
          <h1 className="mt-6 text-[30px] lg:text-[40px] font-extrabold leading-[1.05] tracking-[-0.02em] [text-wrap:balance]">Hotel options for your {share.cityName} stay</h1>
          <p className="mt-3 text-[15px] text-white/80">
            <span className="font-mono font-bold tnum">{formatDateRange(share.checkIn, share.checkOut)}</span> · {nights} night{nights !== 1 ? 's' : ''} · {share.guests}
          </p>
          <p className="mt-2 text-[14px] text-white/70">{expired ? 'These prices have expired.' : phone || mail ? 'Compare them below and tell us which one you prefer.' : `Compare them below and tell ${share.agency.name} which one you prefer.`}</p>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6">
        {expired && (
          <div role="status" className="mb-5 rounded-md border border-amber-300 bg-amber-50 text-amber-900 px-4 py-3 text-sm font-semibold flex flex-wrap items-center justify-between gap-3">
            <span>These prices have expired. Ask {share.agency.name} for fresh prices.</span>
            {refresh && <a href={refresh} target="_blank" rel="noreferrer" className="inline-flex items-center min-h-11 rounded-md px-4 text-sm font-bold" style={{ background: primary, color: onPrimary }}>Ask for fresh prices</a>}
          </div>
        )}
        <ul className={`grid gap-4 sm:grid-cols-2 ${hotels.length >= 4 ? 'lg:grid-cols-4' : hotels.length === 3 ? 'lg:grid-cols-3' : ''}`}>
          {hotels.map((h, i) => {
            const href = prefer(h, i);
            return (
              <li key={i} className="flex flex-col rounded-lg bg-surface border border-border-subtle shadow-sm overflow-hidden">
                <div className="h-44 bg-ink">
                  <ImageWithFallback src={h.thumb} alt={h.name} className="w-full h-44 object-cover" fallback={<div className="w-full h-44 flex items-center justify-center text-white/60 text-sm">No photo</div>} />
                </div>
                <div className="p-4 flex-1 flex flex-col">
                  <p className="label">Option {i + 1}{h.totalPaise === cheapest && hotels.some((x) => x.totalPaise !== cheapest) ? ' · lowest price' : ''}</p>
                  <h2 className="mt-1 text-[17px] font-bold text-ink leading-snug">{h.name}</h2>
                  {h.stars > 0 && (
                    <p className="mt-1 inline-flex items-center gap-0.5 text-amber-700" role="img" aria-label={`${h.stars} star hotel`}>
                      {Array.from({ length: h.stars }).map((_, k) => <Star key={k} className="w-3.5 h-3.5 fill-amber-700" />)}
                    </p>
                  )}
                  {h.address && <p className="mt-1 text-[13px] text-[rgb(var(--text-secondary))]">{h.address}</p>}
                  <dl className="mt-3 space-y-2 text-[13px]">
                    {h.room && <div><dt className="label">Room</dt><dd className="font-semibold text-ink">{h.room}</dd></div>}
                    {h.board && <div><dt className="label">Meals</dt><dd className="font-semibold text-ink">{h.board}</dd></div>}
                    <div><dt className="label">Cancellation</dt><dd className={`font-semibold ${h.refundable ? 'text-success-600' : 'text-ink'}`}>{h.refundable ? <span className="inline-flex items-center gap-1"><Check className="w-3.5 h-3.5" />Free cancellation available</span> : 'Non-refundable'}</dd></div>
                  </dl>
                  <div className="mt-auto pt-4">
                    <p className="money text-[22px] text-ink leading-none">{fmt(h.totalPaise)}</p>
                    <p className="text-[12px] text-[rgb(var(--text-secondary))] mt-1 tnum">for {nights} night{nights !== 1 ? 's' : ''} · {fmt(h.perNightPaise)} per night</p>
                    {h.sample && <p className="mt-1.5"><span className="inline-block rounded-sm bg-amber-50 text-amber-900 border border-amber-200 px-1.5 py-px text-[10.5px] font-bold uppercase tracking-[0.04em]">{INDICATIVE_LABEL}</span></p>}
                    {href && !expired && (
                      <a href={href} target="_blank" rel="noreferrer" className="mt-3 inline-flex w-full items-center justify-center min-h-11 rounded-md px-4 text-sm font-bold" style={{ background: primary, color: onPrimary }}>I prefer this one</a>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        <footer className="text-center text-xs text-[rgb(var(--text-secondary))] pt-8 pb-4">
          <p>Prices as of <span className="font-mono">{formatDateIST(share.createdAt)}</span>, for the whole stay, {expired ? 'were valid until' : 'valid until'} <span className="font-mono">{formatDateIST(validUntil)}</span>. Rooms and prices are confirmed when you book.</p>
          <p className="mt-1">{taxOn ? 'GST and TCS, where they apply, are added to your final quote.' : DEFAULT_TAX_NOTE}</p>
          {hotels.some((h) => h.sample) && <p className="mt-1">Options marked Indicative price are estimates. {share.agency.name} will confirm the final price.</p>}
          <p className="mt-2">Questions? Contact <span className="font-semibold">{share.agency.name}</span>{mail && <> · <a className="underline" href={`mailto:${mail}`}>{mail}</a></>}{share.agency.supportPhone && <> · <a className="underline" href={`tel:${share.agency.supportPhone}`}>{share.agency.supportPhone}</a></>}</p>
          {share.agency.footerText && <p className="mt-3 text-[10px] tracking-wider uppercase text-[rgb(var(--text-tertiary))]">{share.agency.footerText}</p>}
        </footer>
      </div>
    </div>
  );
}
