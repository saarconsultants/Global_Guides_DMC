import { notFound, redirect } from 'next/navigation';
import { after } from 'next/server';
import type { Metadata } from 'next';
import { customerMeta } from '@/lib/customer-meta';
import { getProposalByToken, publicItinerary, recordProposalView, latestVersionToken, proposalMoney, responseState } from '@/lib/db/share';
import { proposalValidUntil } from '@/lib/db/proposals';
import { itineraryPriceBreakdown } from '@/lib/itinerary/price';
import { DEFAULT_TAX_NOTE } from '@/lib/tax';
import { formatDateIST, formatTripDate } from '@/lib/format';
import { formatWeekdayDate, formatDayMonth } from '@/lib/utils';
import { statusLabel } from '@/lib/labels';
import { Check, Bed, FileText, Plane, Star, Clock } from 'lucide-react';
import { ResponseButtons } from './response-buttons';
import { ProposalPayment } from '@/components/payments/proposal-payment';
import { ImageWithFallback } from '@/components/common/image-with-fallback';
import { AcceptButton, StickyAcceptBar } from './accept-cta';
import { allocate, visaDetail, visaTitle, vehicleLabel, stayFreeUntil, customerDayText, hotelOfDay, perHead, isIndicativeHotel, isIndicativeTransfer, isIndicativeActivity, INDICATIVE_LABEL } from '@/lib/itinerary/display';
import { isCustomerVisit, textOn, readableBrand } from '../public-page';
import type { Day, Transfer } from '@/lib/itinerary/types';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const p = await getProposalByToken(token);
  if (!p) return customerMeta({ title: 'Page not available', description: '' });
  if (p.agency.status === 'SUSPENDED') return customerMeta({ title: 'Page not available', description: '' });
  // Link previews (WhatsApp etc.) show the trip and the agency: never the price, never the platform.
  let cities: string[] = [];
  try { cities = (JSON.parse(p.destinations) as Array<{ cityName: string }>).map((d) => d.cityName); } catch { /* old row */ }
  const title = `Your ${cities.length ? cities.join(', ') : 'trip'} proposal from ${p.agency.name}`;
  const description = `${p.agency.name} has prepared a trip plan for you. Open it to see the day-by-day plan and respond.`;
  let image: string | undefined;
  try { image = (JSON.parse(p.destinations) as Array<{ stay?: { hotel?: { thumb?: string } } }>).map((d) => d.stay?.hotel?.thumb).find((u) => !!u && /^https:\/\//i.test(u)); } catch { /* no photo */ }
  const base = customerMeta({ title, description, agency: p.agency });
  return {
    ...base,
    openGraph: { ...base.openGraph, type: 'website', ...(image ? { images: [{ url: image }] } : {}) },
    twitter: { card: image ? 'summary_large_image' : 'summary', title, description },
  };
}

export default async function ProposalPublicPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const p = await getProposalByToken(token);
  if (!p) notFound();
  // Suspended agency: the same neutral 404 as an unknown link (app/p/not-found.tsx).
  if (p.agency.status === 'SUSPENDED') notFound();
  // A revised proposal: the customer's old link opens the latest version.
  if (p.status === 'SUPERSEDED') {
    const latest = await latestVersionToken(p);
    if (latest && latest !== token) redirect(`/p/${latest}`);
  }
  // Record a real customer's view after the response is sent (never the agent's own preview or a link-preview robot).
  if (await isCustomerVisit(p.agencyId)) after(() => recordProposalView(token));
  const it = publicItinerary(p);
  const { fmt } = await proposalMoney(p);
  const state = responseState(p);
  const accepted = state === 'accepted';
  const booked = p.status === 'BOOKED';
  const declined = state === 'declined';
  const expired = state === 'expired';
  const validUntil = proposalValidUntil(p, p.agency.quoteValidityDays);

  const cities = it.destinations.map((d) => d.cityName);
  const nights = it.destinations.reduce((s, d) => s + d.nights, 0);
  const stayedNights = it.destinations.reduce((s, d) => s + (d.stay ? d.nights : 0), 0);
  // Destination photo collage for the hero — hotel photos first, then activity
  // photos. Rendered only when we have at least 2 (a lone photo looks sparse);
  // with 0–1 the hero is a plain ink band.
  const heroPhotos = Array.from(new Set(
    [
      ...it.destinations.map((d) => d.stay?.hotel.thumb),
      ...it.days.flatMap((day) => [day.morning?.thumb, day.afternoon?.thumb, day.evening?.thumb]),
    ].filter((u): u is string => !!u && /^https?:\/\//i.test(u)),
  )).slice(0, 3);
  // White-label brand, with text colours that stay readable on light brand colours.
  const primary = readableBrand(p.agency.primaryColor, '#0369A1');
  const accent  = readableBrand(p.agency.accentColor, '#C9A24A');
  const onPrimary = textOn(primary);
  const open = state === 'open';

  // Price breakdown in the customer's selling price: each component's share of the price before tax,
  // applied from the server's own line totals. Never the net cost of a line.
  const gst = Number(p.gstPaise), tcs = Number(p.tcsPaise);
  const sellBeforeTax = Math.max(0, it.pricePaise - gst - tcs);
  const lines = itineraryPriceBreakdown(it, { visaFeePaise: p.agency.visaFeePaise });
  const stayNet = it.destinations.map((d) => (d.stay ? d.stay.hotel.pricePerNightPaise * d.nights : 0));
  const flightNet = [it.flights?.totalPaise ?? 0, it.flights?.return?.totalPaise ?? 0];
  let transferCount = 0; let activityCount = 0;
  for (const day of it.days) {
    transferCount += day.inclusions.filter((inc) => inc.kind === 'transfer').length;
    activityCount += (['morning', 'afternoon', 'evening'] as const).filter((slot) => day[slot]).length;
  }
  const includedVisas = it.visa.filter((v) => v.included);
  const [staySell, flightSell, transferSell, activitySell, visaSell, ownSell] =
    allocate([lines.stays, lines.flights, lines.transfers, lines.activities, lines.visa, lines.own], sellBeforeTax) as [number, number, number, number, number, number];
  const staySellEach = allocate(stayNet, staySell);
  const [outboundSell, returnSell] = allocate(flightNet, flightSell) as [number, number];
  // Sample (indicative) prices: the same rule as the builder and the PDF (lib/itinerary/display).
  const sampleStay = it.destinations.map((d) => !!d.stay && isIndicativeHotel(d.stay.hotel));
  const allTransfers = it.days.flatMap((d) => d.inclusions.flatMap((inc) => (inc.kind === 'transfer' ? [inc.transfer] : [])));
  const allActivities = it.days.flatMap((d) => [d.morning, d.afternoon, d.evening].filter((a) => !!a));
  const sampleTransfers = allTransfers.some(isIndicativeTransfer);
  const sampleActivities = allActivities.some(isIndicativeActivity);
  const anySample = sampleStay.some(Boolean) || sampleTransfers || sampleActivities;
  let taxRates: { gstPct?: number; tcsPct?: number } = {};
  try { taxRates = p.taxJson ? JSON.parse(p.taxJson) : {}; } catch { /* old row */ }
  const breakdown = [
    { label: `Hotels · ${stayedNights} night${stayedNights !== 1 ? 's' : ''}`, paise: staySell, indicative: sampleStay.some(Boolean) },
    { label: it.flights?.return ? 'Return flights' : 'Flights', paise: flightSell, indicative: false },
    { label: `Transfers · ${transferCount}`, paise: transferSell, indicative: sampleTransfers },
    { label: `Activities · ${activityCount}`, paise: activitySell, indicative: sampleActivities },
    { label: 'Other services', paise: ownSell, indicative: false },
    { label: 'Visa assistance', paise: visaSell, indicative: false },
    { label: `GST${taxRates.gstPct ? ` (${taxRates.gstPct}%)` : ''}`, paise: gst, indicative: false },
    { label: `TCS${taxRates.tcsPct ? ` (${taxRates.tcsPct}%)` : ''}`, paise: tcs, indicative: false },
  ].filter((r) => r.paise > 0);
  const supportEmail = p.agency.supportEmail ?? p.agency.email;
  const supportPhone = p.agency.supportPhone;
  const dayGroups = groupFreeDays(it.days);

  return (
    <div className="font-sans">
      {/* Hero: a flat ink band under the agency's own name. */}
      <header className="relative overflow-hidden text-white bg-ink">
        <div className="relative mx-auto max-w-3xl px-4 sm:px-6 pt-8 pb-24 lg:pt-14 lg:pb-28">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <AgencyMark name={p.agency.name} logoUrl={p.agency.logoUrl} />
              <div className="min-w-0">
                <p className="text-sm font-bold leading-tight break-words">{p.agency.name}</p>
                {p.agency.tagline && <p className="text-xs text-white/70 leading-tight mt-0.5">{p.agency.tagline}</p>}
              </div>
            </div>
            <span className="shrink-0 whitespace-nowrap font-mono text-[12px] font-bold tracking-[0.06em] bg-white/10 border border-white/20 rounded-[6px] px-2 py-1">{p.code}</span>
          </div>
          <h1 className="mt-8 text-[34px] lg:text-[48px] font-extrabold leading-[1.02] tracking-[-0.02em] [text-wrap:balance]">
            Your {cities.length === 1 ? cities[0] : `${cities.slice(0, -1).join(', ')} & ${cities.at(-1)}`} trip
          </h1>
          <p className="mt-3 text-[16px] text-white/80 max-w-[60ch]">Your trip proposal from {p.agency.name}. {open ? 'Look through the plan below, then accept it or ask for changes.' : 'Look through the plan below.'}</p>
          {heroPhotos.length >= 2 && (
            <div className="relative mt-8 grid grid-cols-3 gap-3">
              {heroPhotos.map((src) => (
                <div key={src} className="h-24 sm:h-28 lg:h-36 rounded-lg overflow-hidden ring-1 ring-white/20 bg-white/5">
                  <ImageWithFallback src={src} alt="" className="w-full h-full object-cover" />
                </div>
              ))}
            </div>
          )}
        </div>
      </header>

      {/* The pass, overlapping the brand band. */}
      <div className="relative mx-auto max-w-3xl px-4 sm:px-6 -mt-16">
        <div className="rounded-lg bg-surface shadow-md overflow-hidden flex flex-col sm:flex-row">
          <div className="flex-1 grid grid-cols-2 gap-4 p-5 min-w-0">
            <div><div className="label">Destinations</div><div className="mt-1 text-[15px] font-bold text-ink truncate">{cities.length}</div><div className="text-[12px] text-[rgb(var(--text-secondary))] truncate">{cities.join(' · ')}</div></div>
            <div><div className="label">Nights</div><div className="mt-1 font-mono text-[22px] font-bold text-ink leading-none tnum">{nights}</div></div>
            <div><div className="label">Depart</div><div className="mt-1 font-mono text-[14px] font-bold text-ink tnum whitespace-nowrap">{formatTripDate(p.travelDate)}</div></div>
            <div><div className="label">Travellers</div><div className="mt-1 text-[15px] font-bold text-ink tnum">{(() => { try { const r = JSON.parse(p.travelers).rooms as Array<{ adults: number; children: number }>; const a = r.reduce((s, x) => s + x.adults, 0); const c = r.reduce((s, x) => s + (x.children ?? 0), 0); return `${a} adult${a !== 1 ? 's' : ''}${c ? `, ${c} ${c === 1 ? 'child' : 'children'}` : ''}`; } catch { return '—'; } })()}</div></div>
          </div>
          <div className="sm:w-0 border-t-2 sm:border-t-0 sm:border-l-2 border-dashed border-border" />
          <div className="sm:w-[220px] px-5 py-4 flex flex-col justify-center" style={{ background: primary, color: onPrimary }}>
            <div className="label !text-current">Trip total</div>
            <div className="money text-[24px] leading-none mt-1">{fmt(it.pricePaise)}</div>
            <div className="text-[12px] mt-1">{perHead(it.intake.rooms, it.pricePaise).label.toLowerCase()} <span className="money">{fmt(perHead(it.intake.rooms, it.pricePaise).paise)}</span></div>
            {open && <AcceptButton className="mt-3 w-full" style={{ background: onPrimary, color: primary }} />}
            {accepted && <p className="mt-3 text-[12.5px] font-bold inline-flex items-center gap-1.5"><Check className="w-4 h-4" aria-hidden />{booked ? 'Booked' : 'Accepted'}</p>}
            {expired && <p className="mt-3 text-[12.5px] font-bold inline-flex items-center gap-1.5"><Clock className="w-4 h-4" aria-hidden />Quote expired</p>}
          </div>
        </div>
      </div>

      {expired && (
        <div className="mx-auto max-w-3xl px-4 sm:px-6 mt-6">
          <p role="status" className="rounded-md border border-amber-300 bg-amber-50 text-amber-900 px-4 py-3 text-sm font-semibold">
            This quote has expired. Ask {p.agency.name} for a fresh quote.
          </p>
        </div>
      )}

      <div className={`mx-auto max-w-3xl px-4 sm:px-6 py-10 space-y-12 ${open ? 'pb-28 sm:pb-10' : ''}`}>
        {/* Trip Summary at-a-glance */}
        <section>
          <h2 className="text-[22px] font-extrabold tracking-[-0.01em] text-ink mb-4">At a glance</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            {it.destinations.map((d, si) => (
              <div key={`${si}-${d.cityCode}`} className="rounded-lg bg-surface border border-border-subtle p-4 overflow-hidden">
                {d.stay?.hotel.thumb && /^https?:\/\//i.test(d.stay.hotel.thumb) && (
                  <div className="h-20 -mx-4 -mt-4 mb-3 overflow-hidden">
                    <ImageWithFallback src={d.stay.hotel.thumb} alt={d.stay.hotel.name} className="w-full h-full object-cover" />
                  </div>
                )}
                <p className="label">{d.nights} night{d.nights !== 1 ? 's' : ''} in</p>
                <p className="text-lg font-bold text-ink">{d.cityName}</p>
                {d.stay && <p className="text-sm text-[rgb(var(--text-secondary))] mt-1 inline-flex items-center gap-1.5"><span className="inline-flex items-center gap-0.5 text-amber-700" role="img" aria-label={`${d.stay.hotel.stars} star`}>{Array.from({ length: d.stay.hotel.stars }).map((_, i) => <Star key={i} className="w-3 h-3 fill-amber-700" />)}</span>{d.stay.hotel.name}</p>}
                {!d.stay && <p className="text-sm text-[rgb(var(--text-secondary))] mt-1">Hotel to be confirmed by your travel consultant</p>}
              </div>
            ))}
          </div>
        </section>

        {/* Day by day */}
        <section>
          <h2 className="text-[22px] font-extrabold tracking-[-0.01em] text-ink mb-4">Day by day</h2>
          <ol className="relative border-l-2 pl-6 space-y-6" style={{ borderColor: `${primary}2e` }}>
            {dayGroups.map((g) => {
              if (g.length > 1) {
                const first = g[0]!; const last = g[g.length - 1]!;
                const hotel = hotelOfDay(it, first);
                return (
                  <li key={first.dayNo} className="relative">
                    <span className="absolute -left-[33px] top-1 w-6 h-6 rounded-full text-[10px] font-bold inline-flex items-center justify-center shadow-sm tnum" style={{ background: primary, color: onPrimary }}>{first.dayNo}</span>
                    <p className="font-mono text-[11.5px] font-bold tracking-[0.06em] text-[rgb(var(--text-secondary))] tnum">{formatDayMonth(first.date)} → {formatDayMonth(last.date)}</p>
                    <p className="text-lg font-bold text-ink mt-0.5">Days {first.dayNo}–{last.dayNo} · Free days at leisure in {first.cityName}</p>
                    <p className="text-[16px] text-[rgb(var(--text-primary))] mt-1.5 leading-relaxed max-w-[65ch]">{g.length} days to explore {first.cityName} at your own pace. Ask us to add tours or experiences on any of these days.</p>
                    {hotel && (
                      <div className="mt-3 inline-flex items-center gap-1.5 text-xs bg-surface-2 px-2.5 py-1 rounded-md text-navy-700">
                        <Bed className="w-3.5 h-3.5" /> Overnight at {hotel.name}
                      </div>
                    )}
                  </li>
                );
              }
              const day = g[0]!;
              const hotel = hotelOfDay(it, day);
              return (
                <li key={day.dayNo} className="relative">
                  <span className="absolute -left-[33px] top-1 w-6 h-6 rounded-full text-xs font-bold inline-flex items-center justify-center shadow-sm tnum" style={{ background: primary, color: onPrimary }}>{day.dayNo}</span>
                  <p className="font-mono text-[11.5px] font-bold tracking-[0.06em] text-[rgb(var(--text-secondary))] tnum">{formatWeekdayDate(day.date)}</p>
                  <p className="text-lg font-bold text-ink mt-0.5">{heading(day)}</p>
                  <p className="text-[16px] text-[rgb(var(--text-primary))] mt-1.5 leading-relaxed max-w-[65ch]">{customerDayText(day, hotel)}</p>
                  {(day.morning || day.afternoon || day.evening) && (
                    <div className="mt-3 grid sm:grid-cols-3 gap-2">
                      {(['morning','afternoon','evening'] as const).map((s) => {
                        const a = day[s]; if (!a) return null;
                        return (
                          <div key={s} className="rounded-md bg-surface border border-border-subtle p-3">
                            <p className="label">{s}</p>
                            <p className="text-sm font-medium text-ink mt-0.5">{a.leamigo?.startTime && <span className="font-mono mr-1">{a.leamigo.startTime}</span>}{a.name}</p>
                            {isIndicativeActivity(a) && <IndicativeTag />}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {day.inclusions.length > 0 && (
                    <ul className="mt-3 space-y-1.5">
                      {day.inclusions.map((inc, i) => (inc.kind === 'transfer' ? (
                        <li key={i} className="text-sm flex items-start gap-2"><Check className="w-4 h-4 text-success-500 mt-0.5 flex-shrink-0" /><span className="text-[rgb(var(--text-primary))]">{transferLine(inc.transfer)}{isIndicativeTransfer(inc.transfer) && <> <IndicativeTag /></>}</span></li>
                      ) : inc.kind === 'own' ? (
                        <li key={i} className="text-sm flex items-start gap-2"><Check className="w-4 h-4 text-success-500 mt-0.5 flex-shrink-0" /><span className="text-[rgb(var(--text-primary))]">{inc.item.name}</span></li>
                      ) : null))}
                    </ul>
                  )}
                  {day.overnightAtHotelId && hotel && (
                    <div className="mt-3 inline-flex items-center gap-1.5 text-xs bg-surface-2 px-2.5 py-1 rounded-md text-navy-700">
                      <Bed className="w-3.5 h-3.5" /> Overnight at {hotel.name}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>

        {/* Flights */}
        {it.flights && (
          <section>
            <h2 className="text-[22px] font-extrabold tracking-[-0.01em] text-ink mb-4 flex items-center gap-2"><Plane className="w-5 h-5" style={{ color: primary }} />How you'll fly</h2>
            <FlightLegCard label="Outbound" leg={it.flights} sellPaise={outboundSell} cabin={it.flights.cabin} fmt={fmt} />
            {it.flights.return && (
              <div className="mt-3">
                <FlightLegCard label="Return" leg={it.flights.return} sellPaise={it.flights.return.bundled ? null : returnSell} cabin={it.flights.return.cabin ?? it.flights.cabin} fmt={fmt} />
              </div>
            )}
          </section>
        )}

        {/* Hotels detail */}
        {it.destinations.some((d) => d.stay) && <section>
          <h2 className="text-[22px] font-extrabold tracking-[-0.01em] text-ink mb-4 flex items-center gap-2"><Bed className="w-5 h-5" style={{ color: primary }} />Where you'll stay</h2>
          <div className="space-y-3">
            {it.destinations.map((d, di) => d.stay && (
              <div key={`${di}-${d.cityCode}`} className="rounded-lg bg-surface border border-border-subtle p-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2">
                      <span className="inline-flex items-center gap-0.5 text-amber-700" role="img" aria-label={`${d.stay.hotel.stars} star`}>{Array.from({ length: d.stay.hotel.stars }).map((_, i) => <Star key={i} className="w-3.5 h-3.5 fill-amber-700" />)}</span>
                      <p className="font-bold text-ink">{d.stay.hotel.name}</p>
                    </div>
                    <p className="text-xs text-[rgb(var(--text-secondary))]">{d.stay.hotel.address}</p>
                    <p className="text-sm text-[rgb(var(--text-primary))] mt-2">{d.stay.hotel.room.name} · {d.stay.hotel.mealPlan}</p>
                    {d.stay.hotel.refundable && <p className="text-xs text-success-600 mt-1">{(() => { const until = stayFreeUntil(d.stay.hotel); return until ? `Free cancellation until ${until} (hotel local time)` : 'Free cancellation available. Ask us for the deadline.'; })()}</p>}
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-[rgb(var(--text-secondary))]">{d.nights} night{d.nights !== 1 ? 's' : ''}</p>
                    <p className="money text-ink">{fmt(staySellEach[di] ?? 0)}</p>
                    {sampleStay[di] && <IndicativeTag />}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>}

        {/* Visa: information, priced only when the agency charges a visa fee. Travel insurance is not sold. */}
        {includedVisas.length > 0 && (
          <section>
            <h2 className="text-[22px] font-extrabold tracking-[-0.01em] text-ink mb-4">Visa</h2>
            <div className="space-y-2">
              {includedVisas.map((v) => (
                <div key={v.countryCode} className="rounded-md bg-surface border border-border-subtle p-3 flex items-start justify-between gap-3 text-sm">
                  <div className="flex gap-2 min-w-0"><FileText className="w-4 h-4 mt-0.5 shrink-0" style={{ color: primary }} aria-hidden /><span><span className="block font-bold text-ink">{visaTitle(v.country)}</span><span className="block text-[rgb(var(--text-secondary))]">{visaDetail(v.description)}</span></span></div>
                  <span className="shrink-0 font-semibold text-[rgb(var(--text-secondary))]">{visaSell > 0 ? 'Included' : 'Ask us for details'}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* What the price covers, in the customer's selling price. */}
        {breakdown.length > 0 && (
          <section>
            <h2 className="text-[22px] font-extrabold tracking-[-0.01em] text-ink mb-4">What&apos;s included in the price</h2>
            <div className="rounded-lg bg-surface border border-border-subtle overflow-hidden">
              <ul className="divide-y divide-border-subtle text-sm">
                {breakdown.map((r) => (
                  <li key={r.label} className="flex items-center justify-between gap-3 px-4 py-3">
                    <span className="text-ink font-semibold">{r.label}{r.indicative && <> <IndicativeTag /></>}</span>
                    <span className="money text-ink">{fmt(r.paise)}</span>
                  </li>
                ))}
              </ul>
              <div className="flex items-center justify-between gap-3 px-4 py-3 bg-surface-2 border-t border-border-subtle">
                <span className="label">Trip total</span>
                <span className="money text-[18px] text-ink">{fmt(it.pricePaise)}</span>
              </div>
            </div>
            <div className="mt-2 space-y-1 text-xs text-[rgb(var(--text-secondary))]">
              {gst + tcs === 0 && <p>{DEFAULT_TAX_NOTE}</p>}
              <p>{expired ? 'This quote was valid until' : 'Prices valid until'} <span className="font-mono">{formatDateIST(validUntil)}</span>. Hotel rooms and other services are confirmed when your agent books them.</p>
              {anySample && <p>Lines marked Indicative price are estimates. {p.agency.name} will confirm the final price before booking.</p>}
            </div>
          </section>
        )}

        {/* The agency's own terms, from its settings. Only what it filled in. */}
        {[['Payment terms', p.agency.paymentTermsText], ['Cancellation policy', p.agency.cancellationText], ['Terms and conditions', p.agency.termsText]]
          .filter((x): x is [string, string] => !!x[1]?.trim())
          .map(([title, text]) => (
            <section key={title}>
              <h2 className="text-[18px] font-extrabold tracking-[-0.01em] text-ink mb-2">{title}</h2>
              <p className="text-sm text-[rgb(var(--text-primary))] leading-relaxed whitespace-pre-line max-w-[70ch]">{text}</p>
            </section>
          ))}

        {/* Price + actions */}
        {/* --on: the panel's text colour as r g b, for the response controls' tints. */}
        <section id="respond" className="rounded-lg p-6 lg:p-8 scroll-mt-24" style={{ background: primary, color: onPrimary, ['--on' as string]: onPrimary === '#ffffff' ? '255 255 255' : '8 20 40' }}>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="label !text-current">Your trip total</p>
              <p className="mt-1 money text-[40px] leading-none">{fmt(it.pricePaise)}</p>
              <p className="text-sm mt-0.5">{perHead(it.intake.rooms, it.pricePaise).label}: <span className="money">{fmt(perHead(it.intake.rooms, it.pricePaise).paise)}</span></p>
            </div>
            <div className="text-right text-xs">
              <p>Prepared by</p>
              <p className="font-semibold">{p.agency.name}</p>
            </div>
          </div>
          {booked ? (
            <div role="status" className="mt-6 rounded-md bg-black/10 ring-1 ring-inset ring-black/10 px-4 py-3 text-sm inline-flex items-center gap-2">
              <Check className="w-4 h-4" aria-hidden /> Your trip is booked. {p.agency.name} will send your travel documents.
            </div>
          ) : accepted ? (
            <div role="status" className="mt-6 rounded-md bg-black/10 ring-1 ring-inset ring-black/10 px-4 py-3 text-sm inline-flex items-center gap-2">
              <Check className="w-4 h-4" aria-hidden /> You&apos;ve accepted this proposal. {p.agency.name} will be in touch.
            </div>
          ) : declined ? (
            <div role="status" className="mt-6 rounded-md bg-black/10 ring-1 ring-inset ring-black/10 px-4 py-3 text-sm">
              You&apos;ve declined this proposal. {p.agency.name} can send a revised one if you want changes.
            </div>
          ) : state === 'superseded' ? (
            <div role="status" className="mt-6 rounded-md bg-black/10 ring-1 ring-inset ring-black/10 px-4 py-3 text-sm">
              This version was replaced by a newer one. Ask {p.agency.name} for the latest link.
            </div>
          ) : (
            <ResponseButtons token={token} accent={accent} accentText={textOn(accent)} canAccept={!expired} />
          )}
          {/* Customer online payment, under the response buttons. */}
          {accepted && <ProposalPayment token={token} accent={accent} />}
        </section>

        <footer className="text-center text-xs text-[rgb(var(--text-secondary))] pt-6">
          <p className="mb-2"><a className="underline hover:no-underline font-semibold text-ink" href={`/p/${token}/pdf`}>Download this proposal as a PDF</a></p>
          {(supportEmail || supportPhone || p.agency.website) && (
            <p>Questions? Contact <span className="font-semibold">{p.agency.name}</span>{supportEmail && <> · <a className="underline hover:no-underline text-ink" href={`mailto:${supportEmail}`}>{supportEmail}</a></>}{supportPhone && <> · <a className="underline hover:no-underline text-ink" href={`tel:${supportPhone}`}>{supportPhone}</a></>}{!supportEmail && !supportPhone && p.agency.website && <> · <a className="underline hover:no-underline text-ink" href={/^https?:\/\//i.test(p.agency.website) ? p.agency.website : `https://${p.agency.website}`} target="_blank" rel="noreferrer">{p.agency.website}</a></>}.</p>
          )}
          <p className="mt-2">Proposal <span className="font-mono whitespace-nowrap">{p.code}</span> · Quoted <span className="font-mono">{formatDateIST(p.createdAt)}</span></p>
          {p.agency.footerText && <p className="mt-3 text-[10px] tracking-wider uppercase text-[rgb(var(--text-tertiary))]">{p.agency.footerText}</p>}
        </footer>
      </div>
      {open && <StickyAcceptBar total={fmt(it.pricePaise)} primary={primary} onPrimary={onPrimary} />}
    </div>
  );
}

/** Agency logo on a white plate; initials when there is no logo or it fails to load. */
function AgencyMark({ name, logoUrl }: { name: string; logoUrl?: string | null }) {
  const initials = (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
  const fallback = <div className="h-10 w-10 shrink-0 rounded-md bg-white text-ink flex items-center justify-center text-sm font-extrabold">{initials}</div>;
  if (!logoUrl) return fallback;
  return (
    <div className="h-10 shrink-0 rounded-md bg-white px-1.5 flex items-center">
      <ImageWithFallback src={logoUrl} alt={name} className="h-8 w-auto max-w-[120px] object-contain" fallback={<span className="text-sm font-extrabold text-ink px-1">{initials}</span>} />
    </div>
  );
}

/** Consecutive free days in the same city (no activities, no transfers) fold into one row. */
function groupFreeDays(days: Day[]): Day[][] {
  const isFree = (d: Day) => d.type === 'stay' && !d.morning && !d.afternoon && !d.evening && !d.inclusions.some((i) => i.kind === 'transfer' || i.kind === 'own');
  const out: Day[][] = [];
  for (const d of days) {
    const prev = out[out.length - 1];
    const last = prev?.[prev.length - 1];
    if (prev && last && isFree(d) && isFree(last) && last.cityCode === d.cityCode) prev.push(d);
    else out.push([d]);
  }
  return out;
}
/** Small label on any line priced from sample inventory. */
function IndicativeTag() {
  return <span className="inline-block align-middle rounded-sm bg-amber-50 text-amber-900 border border-amber-200 px-1.5 py-px text-[10.5px] font-bold uppercase tracking-[0.04em]">{INDICATIVE_LABEL}</span>;
}

function heading(d: any) {
  if (d.type === 'arrival')   return `Arrival in ${d.cityName}`;
  if (d.type === 'departure') return `Departure from ${d.cityName}`;
  if (d.type === 'transit')   return `${d.fromCityName} → ${d.cityName}`;
  return `Day in ${d.cityName}`;
}
function transferLine(t: Transfer) {
  if (t.kind === 'rental') return `Car with driver from ${t.fromName} (${t.toName})`;
  const cls = vehicleLabel(t.vehicle);
  const label = cls ? `${cls} transfer` : 'Transfer';
  if (t.kind === 'arrival')   return `${t.fromName} → Hotel (${label})`;
  if (t.kind === 'departure') return `Hotel → ${t.toName} (${label})`;
  return `${t.fromName} → ${t.toName} (${label})`;
}

function FlightLegCard({ label, leg, sellPaise, cabin, fmt }: { label: string; leg: { segments: Array<{ airlineCode: string; airlineName: string; flightNumber: string; fromIATA: string; toIATA: string; departureAt: string; arrivalAt: string }>; totalPaise: number }; sellPaise: number | null; cabin: string; fmt: (p: number | bigint) => string }) {
  return (
    <div className="rounded-lg bg-surface border border-border-subtle p-4">
      <p className="label mb-2">{label}</p>
      <div className="flex items-start justify-between gap-4 mb-3">
        <div>
          <p className="font-bold text-ink">{leg.segments[0]!.airlineName}</p>
          <p className="text-xs text-[rgb(var(--text-secondary))] font-mono">{leg.segments.map((s) => `${s.airlineCode} ${s.flightNumber}`).join(' · ')}</p>
          {cabin && <p className="text-xs text-[rgb(var(--text-secondary))]">{statusLabel(cabin)}</p>}
        </div>
        <div className="text-right">
          <p className="text-xs text-[rgb(var(--text-secondary))]">Total</p>
          {sellPaise === null ? <p className="text-xs text-[rgb(var(--text-secondary))]">Included in the return fare</p> : <p className="money text-ink">{fmt(sellPaise)}</p>}
        </div>
      </div>
      <ol className="space-y-2.5">
        {leg.segments.map((s, i) => {
          const depD = formatDayMonth(s.departureAt);
          return (
            <li key={i} className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-sm bg-surface-2 rounded-md px-3 py-2">
              <div>
                <p className="font-bold text-ink font-mono tnum">{s.departureAt.slice(11, 16)}</p>
                <p className="text-xs font-semibold">{s.fromIATA}</p>
                <p className="text-[10px] font-mono text-[rgb(var(--text-secondary))]">{depD}</p>
              </div>
              <div className="text-center text-xs text-[rgb(var(--text-tertiary))]">→</div>
              <div className="text-right">
                <p className="font-bold text-ink font-mono tnum">{s.arrivalAt.slice(11, 16)}</p>
                <p className="text-xs font-semibold">{s.toIATA}</p>
                <p className="text-[10px] font-mono text-[rgb(var(--text-secondary))]">{formatDayMonth(s.arrivalAt)}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
