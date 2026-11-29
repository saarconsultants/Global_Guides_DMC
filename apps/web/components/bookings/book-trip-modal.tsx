'use client';
// Book a proposal. For live Hotelbeds hotels this is the certified flow:
//   1. Check  — live price + cancellation terms + hotel remarks (/api/bookings/prepare)
//   2. Review — agent sees any price change, deadlines and remarks
//   3. Guests — first + last name for every guest in every room
//   4. Confirm — /api/bookings/confirm books each hotel (60s, never retried)
// Leamigo transfers ride the same flow: re-priced + prebooked at step 1, the
// lead passenger's contact collected at step 3, booked at step 4.
// The review step shows the exact wallet charge from the server (walletDebitPaise), the lines the
// agency arranges itself (flights, visas: not charged), and a TEST BOOKING banner on test suppliers.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog } from '@/components/ui/dialog';
import { Button, ButtonLink } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { formatINR } from '@/lib/utils';
import { CheckCircle2, Wallet, AlertTriangle, Briefcase, Loader2, Info } from 'lucide-react';
import { COUNTRIES } from '@/lib/countries';
import { supplierDateTime } from '@/lib/bookings/dates';
import { formatTripDate } from '@/lib/format';
import { TEST_BOOKING_LABEL } from '@/lib/labels';

interface Props {
  proposalId: string;
  code: string;
  tripName: string;
  customerName?: string | null;
  netCostPaise: number;   // canonical INR paise (supplier net, debited from wallet)
  balancePaise: number;   // agency wallet balance, INR paise
  creditLimitPaise?: number; // how far below zero the wallet may go
  accepted: boolean;      // has the customer accepted the proposal?
  variant?: 'button' | 'link';
}

interface Policy { from: string; amountPaise: number }
interface Rate { roomName: string; board: string; promotions?: string[]; rooms: number; adults: number; childAges: number[]; cancellationPolicies: Policy[]; rateComments?: string }
interface Hotel { supplier?: 'UNIFYSTAYS'; unify?: { requirements: Array<{ code: string; scope: string; required: boolean }> }; hotelId: string; hotelName: string; cityName: string; address: string; checkIn: string; checkOut: string; rates: Rate[]; netPaise: number; quotedPaise: number; priceChangePct: number; sameRoomAndBoard: boolean }
interface Issue { cityName: string; hotelName: string; reason: string }
interface TQ { product?: 'transfer' | 'rental' | 'activity'; key: string; fromName: string; toName: string; pickupDate: string; pickupTime: string; vehicleName: string; provider: string; netPaise: number; quotedPaise: number; priceChangePct: number; sameVehicle: boolean; cancellationText: string; kind: string }
interface Contact { salutation: 'Mr' | 'Mrs' | 'Ms' | 'Miss' | 'Dr'; firstName: string; lastName: string; email: string; phone: string; flightNumber: string }
interface Prep { hotels: Hotel[]; transfers: TQ[]; problems: Issue[]; token?: string; expiresAt?: string; tolerancePct: number; rooms: Array<{ adults: number; children?: number }>; leadName: string | null; leadEmail?: string | null; leadPhone?: string | null; blocked?: boolean; debitPaise: number; balancePaise: number; creditLimitPaise: number; notCharged: string[]; test: string | null; arrivalFlightNumber?: string | null }
interface Guest { name: string; surname: string; title: string; dob?: string; passportNo?: string; passportExpiry?: string; passportCountry?: string }
const blank = (over: Partial<Guest> = {}): Guest => ({ name: '', surname: '', title: '', ...over });
// Extra details some hotel suppliers ask for. NATIONALITY shares the passport-country field.
const EXTRA = [
  { code: 'DATE_OF_BIRTH', field: 'dob', label: 'Date of birth', type: 'date' },
  { code: 'PASSPORT_NUMBER', field: 'passportNo', label: 'Passport number', type: 'text' },
  { code: 'PASSPORT_EXPIRY', field: 'passportExpiry', label: 'Passport expiry', type: 'date' },
  { code: 'PASSPORT_COUNTRY', field: 'passportCountry', label: 'Passport country', type: 'country' },
] as const;
interface Booked { supplier?: string; product?: string; hotelName?: string; fromName?: string; toName?: string; status: string; reference?: string; error?: string; cancellation?: { refundPaise: number } }

type Step = 'check' | 'review' | 'guests' | 'booking' | 'done';

/** "3:07 pm" in India time. */
const heldUntil = (s: string) => new Date(s).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

export function BookTripModal({ proposalId, code, tripName, customerName, netCostPaise, balancePaise, creditLimitPaise = 0, accepted, variant = 'button' }: Props) {
  const money = formatINR;   // wallet amounts are rupees, whatever the selling currency
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>('check');
  const [prep, setPrep] = useState<Prep | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [acceptRise, setAcceptRise] = useState(false);
  const [guests, setGuests] = useState<{ adults: Guest[]; children: Guest[] }[]>([]);
  const [contact, setContact] = useState<Contact>({ salutation: 'Mr', firstName: '', lastName: '', email: '', phone: '', flightNumber: '' });
  const [result, setResult] = useState<{ status: string; hotels: Booked[]; isTest?: boolean; paidPaise?: number; refundedPaise?: number } | null>(null);

  const hasHotels = (prep?.hotels.length ?? 0) > 0;
  const hasTransfers = (prep?.transfers?.length ?? 0) > 0;
  // Unifystays sends the lead guest's email and phone to the hotel, so it needs the contact step too.
  const needsContact = hasTransfers || (prep?.hotels ?? []).some((h) => h.supplier === 'UNIFYSTAYS');
  const live = hasHotels || hasTransfers;
  // The server works out the charge (same helper as the booking itself); the props are only a fallback.
  const debit = prep?.debitPaise ?? netCostPaise;
  const balance = prep?.balancePaise ?? balancePaise;
  const credit = prep?.creditLimitPaise ?? creditLimitPaise;
  const enough = balance + credit >= debit;
  const onCredit = Math.min(debit, Math.max(0, debit - Math.max(0, balance)));
  const rises = [...(prep?.hotels ?? []).map((h) => ({ name: h.hotelName, pct: h.priceChangePct })), ...(prep?.transfers ?? []).map((t) => ({ name: `${t.fromName} → ${t.toName}`, pct: t.priceChangePct }))].filter((x) => x.pct > (prep?.tolerancePct ?? 2));

  /** Check live prices (again). Guest names and contact already typed are kept; `keepError` stays on screen above the fresh prices. */
  async function begin(keepError?: string) {
    setOpen(true); setStep('check'); setError(null); setPrep(null); setAcceptRise(false); setResult(null);
    try {
      const r = await fetch('/api/bookings/prepare', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ proposalId }) });
      const j = await r.json().catch(() => ({ ok: false, error: r.status === 401 ? 'Your session has ended. Sign in again.' : 'Could not check prices.' }));
      if (!j.ok) { setError(j.error ?? 'Could not check prices.'); return; }
      setPrep({ ...j, transfers: j.transfers ?? [], notCharged: j.notCharged ?? [] });
      const lead = (j.leadName ?? customerName ?? '').trim().split(/\s+/);
      // The lead's phone is used only when it already has a country code; otherwise the agent confirms one.
      const leadPhone = String(j.leadPhone ?? '').replace(/[\s-]/g, '');
      setContact((c) => ({ ...c, firstName: c.firstName || lead[0] || '', lastName: c.lastName || lead.slice(1).join(' '), email: c.email || j.leadEmail || '', phone: c.phone || (leadPhone.startsWith('+') ? leadPhone : ''), flightNumber: c.flightNumber || j.arrivalFlightNumber || '' }));
      setGuests((prev) => (j.rooms as Prep['rooms']).map((room, i) => ({
        adults: Array.from({ length: room.adults }, (_, k) => prev[i]?.adults[k] ?? (i === 0 && k === 0 && lead[0] ? blank({ name: lead[0], surname: lead.slice(1).join(' ') }) : blank())),
        children: Array.from({ length: room.children ?? 0 }, (_, k) => prev[i]?.children[k] ?? blank()),
      })));
      setError(keepError ?? null);
      setStep('review');
    } catch { setError('Network error while checking prices. Try again.'); }
  }

  function setGuest(room: number, kind: 'adults' | 'children', idx: number, field: keyof Guest, v: string) {
    setGuests((g) => g.map((r, i) => i !== room ? r : { ...r, [kind]: r[kind].map((p, k) => k !== idx ? p : { ...p, [field]: v }) }));
    // The lead guest and the lead passenger are the same person: keep their title in step.
    if (room === 0 && kind === 'adults' && idx === 0 && field === 'title' && v) setContact((c) => ({ ...c, salutation: v as Contact['salutation'] }));
  }
  const contactOk = !!(contact.firstName.trim() && contact.lastName.trim() && /^\S+@\S+\.\S+$/.test(contact.email) && /^\+\d{8,15}$/.test(contact.phone.replace(/[\s-]/g, '')));
  // Which extra fields a guest must fill: only what a hotel's supplier requires, for the guests it requires it of.
  const reqs = (prep?.hotels ?? []).flatMap((h) => h.unify?.requirements ?? []).filter((q) => q.required);
  const extrasFor = (kind: 'adults' | 'children', isLead: boolean) => EXTRA.filter((x) => reqs.some((q) =>
    (q.code === x.code || (x.code === 'PASSPORT_COUNTRY' && q.code === 'NATIONALITY')) &&
    (q.scope === 'ALL_GUESTS' || (q.scope === 'LEAD_GUEST' && isLead) || (q.scope === 'ADULT' && kind === 'adults') || ((q.scope === 'CHILD' || q.scope === 'INFANT') && kind === 'children'))));
  const guestOk = (p: Guest, kind: 'adults' | 'children', isLead: boolean) => !!(p.name.trim() && p.surname.trim() && p.title && extrasFor(kind, isLead).every((x) => (p[x.field] ?? '').trim()));
  const guestsOk = (!hasHotels || guests.every((room, ri) => room.adults.every((p, i) => guestOk(p, 'adults', ri === 0 && i === 0)) && room.children.every((p) => guestOk(p, 'children', false)))) && (!needsContact || contactOk);

  async function confirm() {
    // The held prices ran out while guests were typed in: fetch fresh ones (names are kept).
    if (prep?.expiresAt && Date.parse(prep.expiresAt) < Date.now()) { begin('The price check ran out. Here are fresh prices: check them, then book.'); return; }
    setStep('booking'); setError(null);
    try {
      const r = await fetch('/api/bookings/confirm', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ proposalId, quoteToken: prep?.token, guests: hasHotels ? { rooms: guests } : undefined, contact: needsContact ? contact : undefined, acceptPriceChange: acceptRise }) });
      const j = await r.json().catch(() => ({ ok: false, error: r.status === 401 ? 'Your session has ended. Sign in again, then check Bookings before retrying.' : 'Unexpected answer from the server. Check Bookings before retrying.' }));
      if (j.ok) {
        const hotels: Booked[] = j.hotels ?? [];
        setResult({ status: j.status, hotels, isTest: j.isTest, paidPaise: j.paidPaise, refundedPaise: j.refundedPaise }); setStep('done');
        const failed = hotels.filter((h) => h.status === 'FAILED');
        if (failed.length) toast.warning('Partly booked', `${failed.length} item${failed.length === 1 ? '' : 's'} could not be booked.${j.refundedPaise > 0 ? ` ${money(j.refundedPaise)} has been returned to your wallet.` : ''}`);
        else if (j.status === 'CONFIRMED') toast.success(j.isTest ? 'Test booking confirmed' : 'Booking confirmed', j.isTest ? `${code} is a test booking. Nothing was charged.` : `${code} is booked. Wallet debited ${money(j.paidPaise ?? debit)}.`);
        else toast.warning('Booked, waiting for a supplier', `${code} is saved and paid. An item is still confirming: check it in Bookings before sending vouchers.`);
        router.refresh();
      } else if (j.code === 'quote' || j.code === 'supplier_failed') {
        // The held prices are used up: check again so the next try books fresh ones.
        begin(j.error ?? 'Could not book.');
      } else {
        setError(j.error ?? 'Could not book.');
        setResult(j.hotels ? { status: 'FAILED', hotels: j.hotels } : null);
        setStep(j.code === 'guests' ? 'guests' : 'review');
      }
    } catch { setError('Network error. Check Bookings before retrying: the hotel may already be booked.'); setStep('review'); }
  }

  const close = () => { if (step !== 'booking') setOpen(false); };

  return (
    <>
      {variant === 'link' ? (
        <button onClick={() => begin()} className="inline-flex items-center gap-1 min-h-6 hit-area text-xs font-semibold text-crimson-700 hover:underline" title="Convert to booking">
          <Briefcase className="w-3 h-3" />Book
        </button>
      ) : (
        <Button size="sm" onClick={() => begin()} className="gap-1.5"><Briefcase className="w-4 h-4" />Book</Button>
      )}

      <Dialog open={open} onClose={close} title={`Book ${code}`} size={live && step !== 'done' ? 'lg' : 'sm'}>
        <div className="space-y-4">
          {prep?.test && step !== 'done' && <TestBanner text={prep.test} />}
          {error && (
            <div role="alert" className="rounded-md border border-danger-500/30 bg-danger-100 text-danger-500 px-3 py-2 text-xs inline-flex items-start gap-2 w-full">
              <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />{error}
            </div>
          )}

          {step === 'check' && !error && (
            <div role="status" className="py-8 flex flex-col items-center gap-3 text-sm text-[rgb(var(--text-secondary))]">
              <Loader2 className="w-6 h-6 animate-spin text-crimson-700" />Checking live hotel prices and cancellation terms…
            </div>
          )}
          {step === 'check' && error && <div className="flex justify-end"><Button onClick={() => begin()}>Try again</Button></div>}

          {step === 'review' && prep && (
            <>
              <p className="text-sm text-[rgb(var(--text-secondary))]">
                <span className="font-medium text-ink">{tripName}</span>{customerName ? <> for <span className="font-medium text-ink">{customerName}</span></> : null}
              </p>
              {!accepted && <Note tone="warn">The customer hasn't accepted this proposal yet.</Note>}

              {prep.hotels.map((h) => (
                <div key={h.hotelId} className="rounded-md border border-border-subtle p-3 space-y-2 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-ink">{h.hotelName}</p>
                      <p className="text-xs text-[rgb(var(--text-secondary))]">{h.cityName} · <span className="tnum">{formatTripDate(h.checkIn)} → {formatTripDate(h.checkOut)}</span></p>
                    </div>
                    <div className="text-right">
                      <p className="money font-bold text-ink">{money(h.netPaise)}</p>
                      {Math.abs(h.priceChangePct) >= 0.5 && (
                        <p className={`text-xs ${h.priceChangePct > 0 ? 'text-danger-500' : 'text-success-600'}`}>
                          {h.priceChangePct > 0 ? '+' : ''}{h.priceChangePct.toFixed(1)}% vs quoted {money(h.quotedPaise)}
                        </p>
                      )}
                    </div>
                  </div>
                  {!h.sameRoomAndBoard && <Note tone="warn">The quoted room or board is no longer available — this is the closest match.</Note>}
                  {h.rates.map((r, i) => (
                    <div key={i} className="border-t border-border-subtle pt-2 space-y-1">
                      <p className="text-ink">{r.rooms} × {r.roomName} · {r.board}</p>
                      {r.promotions && r.promotions.length > 0 && <p className="text-xs text-crimson-700">{r.promotions.join(' · ')}</p>}
                      <p className="text-xs text-[rgb(var(--text-secondary))]">
                        {r.cancellationPolicies.length === 0 ? 'Non-refundable — no refund if cancelled.' :
                          r.cancellationPolicies.map((c, k) => <span key={k} className="block">From {supplierDateTime(c.from)} (hotel local time): cancellation fee {money(c.amountPaise)}</span>)}
                      </p>
                      {r.rateComments && <p className="text-xs bg-surface-2 rounded p-2 whitespace-pre-line"><span className="font-semibold">Hotel remarks: </span>{r.rateComments}</p>}
                    </div>
                  ))}
                </div>
              ))}

              {prep.transfers.map((t) => (
                <div key={t.key} className="rounded-md border border-border-subtle p-3 space-y-1 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-ink">{t.product === 'activity' ? t.fromName : t.product === 'rental' ? `Car with driver · ${t.fromName}` : `${t.fromName} → ${t.toName}`}</p>
                      <p className="text-xs text-[rgb(var(--text-secondary))]"><span className="tnum">{formatTripDate(t.pickupDate)}{t.pickupTime ? ` ${t.pickupTime}` : ''}</span> · {t.vehicleName}{t.product === 'rental' ? ` · ${t.toName}` : t.product === 'activity' && t.toName ? ` · ${t.toName}` : ''}{t.product !== 'activity' && t.provider ? ` · ${t.provider}` : ''}</p>
                    </div>
                    <div className="text-right">
                      <p className="money font-bold text-ink">{money(t.netPaise)}</p>
                      {Math.abs(t.priceChangePct) >= 0.5 && (
                        <p className={`text-xs ${t.priceChangePct > 0 ? 'text-danger-500' : 'text-success-600'}`}>{t.priceChangePct > 0 ? '+' : ''}{t.priceChangePct.toFixed(1)}% vs quoted {money(t.quotedPaise)}</p>
                      )}
                    </div>
                  </div>
                  {!t.sameVehicle && <Note tone="warn">The quoted vehicle is no longer offered — this is the closest match.</Note>}
                  <p className="text-xs text-[rgb(var(--text-secondary))]">Cancellation: {t.cancellationText}</p>
                </div>
              ))}

              {prep.notCharged.length > 0 && (
                <Note tone="info">Arranged by your agency, not charged here: {prep.notCharged.join(', ')}.</Note>
              )}
              {prep.problems.map((p, i) => <Note key={i} tone="warn">{p.hotelName} ({p.cityName}): {p.reason}</Note>)}

              {prep.problems.length === 0 && (<>
              <div className="rounded-md border border-border-subtle divide-y divide-border-subtle text-sm">
                <Row label={prep.test ? 'Charged to wallet (test booking)' : 'Total debited from wallet'} value={money(debit)} bold />
                <Row label="Wallet balance" value={money(balance)} />
                <Row label="Balance after booking" value={money(balance - debit)} danger={!enough} />
                {credit > 0 && <Row label="Credit limit" value={money(credit)} />}
              </div>
              {prep.expiresAt && <p className="text-xs text-[rgb(var(--text-secondary))]">Prices held until {heldUntil(prep.expiresAt)} (India time). After that, booking checks them again.</p>}
              {enough && onCredit > 0 && <Note tone="info">{money(onCredit)} of this booking goes on your credit limit. Recharge your wallet to settle it.</Note>}
              </>)}

              {rises.length > 0 && (
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" checked={acceptRise} onChange={(e) => setAcceptRise(e.target.checked)} className="mt-1" />
                  I accept the higher supplier price for {rises.map((x) => x.name).join(', ')}.
                </label>
              )}
              {!enough && prep.problems.length === 0 && <Note tone="warn"><Wallet className="w-4 h-4 inline mr-1" />{credit > 0 ? 'This is more than your wallet balance and credit limit together.' : 'Insufficient wallet balance.'} Recharge, then try again.</Note>}

              <div className="flex items-center justify-end gap-2 pt-1">
                <Button variant="ghost" onClick={close}>Cancel</Button>
                {prep.blocked ? null
                  : prep.problems.length > 0 ? <Button onClick={() => begin()}>Check again</Button>
                  : !enough ? <ButtonLink href="/statement" variant="secondary">View wallet</ButtonLink>
                  : <Button disabled={rises.length > 0 && !acceptRise} onClick={() => (live ? setStep('guests') : confirm())}>
                      {live ? (hasHotels ? 'Continue to guest names' : 'Continue to passenger contact') : 'Confirm & book'}
                    </Button>}
              </div>
            </>
          )}

          {step === 'guests' && prep && (
            <>
              {hasHotels && <p className="text-sm text-[rgb(var(--text-secondary))]">Names exactly as on passports. The hotel receives these.{reqs.some((q) => /PASSPORT|DATE_OF_BIRTH|NATIONALITY/.test(q.code)) ? ' This hotel’s supplier also needs the passport details below; they are sent to the supplier and not kept here.' : ''}</p>}
              <div className="space-y-3 max-h-[50vh] overflow-y-auto">
                {needsContact && (
                  <div className="rounded-md border border-border-subtle p-3 space-y-2">
                    <p className="label">Lead passenger — for drivers and activity suppliers</p>
                    <div className="grid grid-cols-[90px_1fr_1fr] gap-2">
                      <select className="control" aria-label="Lead passenger title" value={contact.salutation} onChange={(e) => setContact({ ...contact, salutation: e.target.value as Contact['salutation'] })}>
                        {['Mr', 'Mrs', 'Ms', 'Miss', 'Dr'].map((x) => <option key={x}>{x}</option>)}
                      </select>
                      <input className="control" aria-label="Lead passenger first name" placeholder="First name" value={contact.firstName} onChange={(e) => setContact({ ...contact, firstName: e.target.value })} />
                      <input className="control" aria-label="Lead passenger last name" placeholder="Last name" value={contact.lastName} onChange={(e) => setContact({ ...contact, lastName: e.target.value })} />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input className="control" type="email" autoComplete="email" spellCheck={false} inputMode="email" aria-label="Lead passenger email" placeholder="Email" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} />
                      <input className="control" type="tel" autoComplete="tel" inputMode="tel" aria-label="Lead passenger mobile" placeholder="Mobile, e.g. +919876543210" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} />
                    </div>
                    {prep.transfers.some((t) => t.kind === 'arrival' || t.kind === 'departure') && (
                      <input className="control w-full" aria-label="Arrival flight number" placeholder="Flight number (optional, helps the driver track delays)" value={contact.flightNumber} onChange={(e) => setContact({ ...contact, flightNumber: e.target.value })} />
                    )}
                  </div>
                )}
                {hasHotels && guests.map((room, ri) => (
                  <div key={ri} className="rounded-md border border-border-subtle p-3 space-y-2">
                    <p className="label">Room {ri + 1}</p>
                    {(['adults', 'children'] as const).map((kind) => room[kind].map((g, gi) => {
                      const who = `Room ${ri + 1}, ${kind === 'adults' ? 'adult' : 'child'} ${gi + 1}`;
                      const extras = extrasFor(kind, ri === 0 && kind === 'adults' && gi === 0);
                      return (
                        <div key={kind + gi} className="space-y-2">
                          <p className="text-xs text-[rgb(var(--text-secondary))]">{kind === 'adults' ? 'Adult' : 'Child'} {gi + 1}{ri === 0 && kind === 'adults' && gi === 0 ? ' (lead)' : ''}</p>
                          <div className="grid grid-cols-[92px_1fr_1fr] gap-2">
                            <select className="control" aria-label={`${who} title`} value={g.title} onChange={(e) => setGuest(ri, kind, gi, 'title', e.target.value)}>
                              <option value="">Title</option>
                              {(kind === 'adults' ? ['Mr', 'Mrs', 'Ms', 'Miss'] : ['Master', 'Miss']).map((x) => <option key={x}>{x}</option>)}
                            </select>
                            <input className="control" aria-label={`${who} first name`} placeholder="First name" value={g.name} onChange={(e) => setGuest(ri, kind, gi, 'name', e.target.value)} />
                            <input className="control" aria-label={`${who} last name`} placeholder="Last name" value={g.surname} onChange={(e) => setGuest(ri, kind, gi, 'surname', e.target.value)} />
                          </div>
                          {extras.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {extras.map((x) => (
                                <label key={x.code} className="block text-xs text-[rgb(var(--text-secondary))]">{x.label}
                                  {x.type === 'country' ? (
                                    <select className="control w-full mt-1" aria-label={`${who} ${x.label.toLowerCase()}`} value={g[x.field] ?? ''} onChange={(e) => setGuest(ri, kind, gi, x.field, e.target.value)}>
                                      <option value="">Choose a country</option>
                                      {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                                    </select>
                                  ) : (
                                    <input className="control w-full mt-1" type={x.type} aria-label={`${who} ${x.label.toLowerCase()}`} autoComplete="off" spellCheck={false} value={g[x.field] ?? ''} onChange={(e) => setGuest(ri, kind, gi, x.field, e.target.value)} />
                                  )}
                                </label>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    }))}
                  </div>
                ))}
              </div>
              <Note tone="info">Confirming books these hotels, transfers and activities with the suppliers and {prep.test ? 'charges nothing (test booking)' : `debits ${money(debit)} from your wallet`}. Cancellation fees apply as shown on the previous step.</Note>
              {prep.expiresAt && <p className="text-xs text-[rgb(var(--text-secondary))]">Prices held until {heldUntil(prep.expiresAt)} (India time).</p>}
              {!guestsOk && <p className="text-xs text-amber-700">Fill in every name and title{needsContact ? ', plus the lead passenger’s email and mobile with country code' : ''} to book.</p>}
              <div className="flex items-center justify-between gap-2 pt-1">
                <Button variant="ghost" onClick={() => setStep('review')}>Back</Button>
                <Button disabled={!guestsOk} onClick={confirm} className="gap-1.5"><CheckCircle2 className="w-4 h-4" />Confirm & book</Button>
              </div>
            </>
          )}

          {step === 'booking' && (
            <div role="status" className="py-8 flex flex-col items-center gap-3 text-sm text-[rgb(var(--text-secondary))]">
              <Loader2 className="w-6 h-6 animate-spin text-crimson-700" />
              Confirming with the suppliers. This can take up to a minute: don&apos;t close this window.
            </div>
          )}

          {step === 'done' && result && (
            <>
              {result.isTest && <TestBanner text={TEST_BOOKING_LABEL} />}
              <div role="status" className={`rounded-md px-3 py-3 text-sm ${result.status === 'CONFIRMED' && !result.hotels.some((h) => h.status === 'FAILED') ? 'bg-success-100 text-success-600' : 'bg-amber-50 text-amber-900'}`}>
                {result.hotels.some((h) => h.status === 'PENDING')
                  ? `${code} is booked. Some items are waiting for the supplier: check them in Bookings before sending vouchers. Do not book them again.`
                  : result.hotels.some((h) => h.status === 'FAILED')
                  ? `${code} is partly booked. The items marked below could not be booked${(result.refundedPaise ?? 0) > 0 ? ` and ${money(result.refundedPaise!)} has been returned to your wallet` : ''}.`
                  : `${code} is confirmed.`}
              </div>
              {result.hotels.length > 0 && (
                <div className="rounded-md border border-border-subtle divide-y divide-border-subtle text-sm">
                  {result.hotels.map((h, i) => (
                    <div key={i} className="flex items-center justify-between px-3 py-2 gap-3">
                      <span className="text-ink">{h.hotelName ?? (h.product === 'activity' ? h.fromName : h.product === 'rental' ? `Car with driver · ${h.fromName}` : `${h.fromName} → ${h.toName}`)}</span>
                      {h.status === 'CONFIRMED' ? <span className="font-mono text-xs text-success-600">{h.reference}</span> : h.status === 'PENDING' ? <span className="text-xs text-amber-700">{h.error ?? 'Waiting for the supplier to confirm'}</span> : <span className="text-xs text-danger-500">Not booked: {h.error ?? 'the supplier refused it'}{(h.cancellation?.refundPaise ?? 0) > 0 ? ` ${money(h.cancellation!.refundPaise)} returned to your wallet.` : ''}</span>}
                    </div>
                  ))}
                </div>
              )}
              <div className="flex justify-end"><Button onClick={() => { setOpen(false); router.push('/bookings'); }}>Go to bookings</Button></div>
            </>
          )}
        </div>
      </Dialog>
    </>
  );
}

/** Shown on every screen of a booking made on a supplier test system. */
function TestBanner({ text }: { text: string }) {
  return <p role="note" className="rounded-md border-2 border-dashed border-warning-500 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-900 text-center">{text}</p>;
}

function Note({ tone, children }: { tone: 'warn' | 'info'; children: React.ReactNode }) {
  return (
    <div className={`rounded-md border px-3 py-2 text-xs inline-flex items-start gap-2 w-full ${tone === 'warn' ? 'border-warning-500/30 bg-amber-50 text-amber-700' : 'border-border-subtle bg-surface-2 text-[rgb(var(--text-secondary))]'}`}>
      {tone === 'warn' ? <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" /> : <Info className="w-4 h-4 flex-shrink-0 mt-0.5" />}<span>{children}</span>
    </div>
  );
}

function Row({ label, value, bold, danger }: { label: string; value: string; bold?: boolean; danger?: boolean }) {
  return (
    <div className="flex items-center justify-between px-3 py-2">
      <span className="text-[rgb(var(--text-secondary))]">{label}</span>
      <span className={`money ${bold ? 'font-bold text-ink' : danger ? 'text-danger-500' : 'text-ink'}`}>{value}</span>
    </div>
  );
}
