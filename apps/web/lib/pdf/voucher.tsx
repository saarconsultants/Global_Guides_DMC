// Branded booking voucher for one booking. It tells the truth about the booking:
//  - the badge and closing note follow the booking and its supplier items (confirmed, partly
//    confirmed, awaiting confirmation, in progress, cancelled);
//  - only supplier-CONFIRMED items appear as confirmations; failed, cancelled and pending ones are
//    listed as such; services with no supplier booking are listed under "Arranged by <agency>"
//    with a line saying this voucher does not confirm them; flights are "to be ticketed";
//  - a cancelled booking prints a cancellation notice with no services;
//  - test bookings carry a TEST banner.
// Same @react-pdf conventions as proposal.tsx: no money on this document, ISO-safe text (pdfText),
// raster logo on a white plate with a text wordmark fallback.

import './fonts';
import { Document, Page, View, Text, StyleSheet, Image, Link } from '@react-pdf/renderer';
import { formatDateIST, formatTripDate } from '@/lib/format';
import { describeRules, type LeadContact, type SupplierTransferBooking } from '@/lib/bookings/leamigo';
import type { Itinerary } from '@/lib/itinerary/types';
import type { GuestsInput, SupplierHotelBooking } from '@/lib/bookings/hotelbeds';
import type { SupplierUnifyBooking } from '@/lib/bookings/unifystays';
import type { SupplierContractBooking } from '@/lib/bookings/contract';
import { onColor, inkFor, isRasterLogo, pdfText, printableName, vehicleLabel } from './common';
import type { PdfAgency } from './proposal';
import { TEST_BOOKING_LABEL } from '@/lib/labels';

export type VoucherSupplierItem = SupplierHotelBooking | SupplierUnifyBooking | SupplierTransferBooking | SupplierContractBooking;

/** Live details read from the supplier when the voucher was made (best effort, may be missing). */
export interface VoucherLiveDetails {
  voucherCodes?: string[]; meetingPoints?: string[]; voucherUrl?: string;
  driver?: { name?: string; phone?: string; vehicle?: string; plate?: string };
  travelDate?: string; travelTime?: string;
}

export interface VoucherPdfInput {
  agency: PdfAgency & { emergencyPhone?: string | null };
  code: string;
  bookedAt: string;       // ISO
  status: string;         // Booking.status: PENDING | CONFIRMED | CANCELLED
  isTest?: boolean;
  customerName?: string | null;
  pnrs?: string | null;
  guests?: GuestsInput | null;
  contact?: LeadContact | null;
  itinerary: Itinerary;
  supplierItems?: VoucherSupplierItem[];
  live?: Record<string, VoucherLiveDetails>;   // by supplier reference
}

const fmtDate = (s: string) => {
  const d = formatTripDate(s);
  const day = new Date(`${s.slice(0, 10)}T00:00:00Z`);
  return isNaN(day.getTime()) ? d : `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][day.getUTCDay()]} ${d}`;
};
const STATUS_WORD: Record<string, string> = { PENDING: 'Awaiting confirmation', FAILED: 'Not booked', CANCELLED: 'Cancelled' };

const styles = (primary: string, accent: string) => {
  const ink = inkFor(primary);
  return StyleSheet.create({
    page: { paddingTop: 0, paddingBottom: 50, paddingHorizontal: 0, fontFamily: 'Helvetica', color: '#0F172A', fontSize: 10 },
    hero: { backgroundColor: primary, color: onColor(primary), padding: 32 },
    logoPlate: { alignSelf: 'flex-start', backgroundColor: '#FFFFFF', borderRadius: 6, paddingVertical: 5, paddingHorizontal: 8, marginBottom: 12 },
    logo: { height: 28, maxWidth: 150, objectFit: 'contain' },
    wordmark: { fontSize: 15, fontFamily: 'Helvetica-Bold', color: onColor(primary), marginBottom: 12 },
    badge: { alignSelf: 'flex-start', backgroundColor: accent, color: onColor(accent), fontSize: 8, fontFamily: 'Helvetica-Bold', letterSpacing: 1, textTransform: 'uppercase', paddingVertical: 3, paddingHorizontal: 8, borderRadius: 3, marginBottom: 8 },
    badgeOff: { alignSelf: 'flex-start', backgroundColor: '#FFFFFF', color: '#B91C1C', fontSize: 8, fontFamily: 'Helvetica-Bold', letterSpacing: 1, textTransform: 'uppercase', paddingVertical: 3, paddingHorizontal: 8, borderRadius: 3, marginBottom: 8 },
    title: { fontSize: 24, fontFamily: 'Helvetica-Bold', color: onColor(primary) },
    heroMeta: { fontSize: 10, color: onColor(primary), opacity: 0.8, marginTop: 8 },
    body: { padding: 32, paddingTop: 22 },
    testBanner: { backgroundColor: '#FEF2F2', border: '1.5 solid #B91C1C', borderRadius: 6, padding: 10, marginBottom: 14 },
    testText: { color: '#B91C1C', fontFamily: 'Helvetica-Bold', fontSize: 11, textAlign: 'center' },
    statusBox: { backgroundColor: '#FFFBEB', border: '1 solid #F59E0B', borderRadius: 6, padding: 10, marginBottom: 14 },
    statusText: { fontSize: 9.5, color: '#78350F', lineHeight: 1.45 },
    refRow: { flexDirection: 'row', marginBottom: 18 },
    refBox: { flex: 1, border: '1 solid #E2E8F0', borderRadius: 6, padding: 10, marginRight: 8 },
    refLast: { marginRight: 0 },
    refLabel: { fontSize: 7, color: '#64748B', textTransform: 'uppercase', letterSpacing: 1, fontFamily: 'Helvetica-Bold' },
    refValue: { fontSize: 11, fontFamily: 'Helvetica-Bold', color: ink, marginTop: 3 },
    section: { marginBottom: 14 },
    sectionLabel: { color: ink, fontSize: 9, letterSpacing: 1.2, textTransform: 'uppercase', fontFamily: 'Helvetica-Bold', marginBottom: 6, borderBottom: `1 solid ${accent}`, paddingBottom: 3 },
    card: { backgroundColor: '#F8FAFC', borderRadius: 6, padding: 10, marginBottom: 6, border: '1 solid #EEF2F6' },
    row: { flexDirection: 'row', justifyContent: 'space-between' },
    rowMain: { fontFamily: 'Helvetica-Bold', flex: 1, marginRight: 10 },
    rowRef: { fontFamily: 'Helvetica-Bold', color: ink, flexShrink: 0, maxWidth: 190, textAlign: 'right' },
    bold: { fontFamily: 'Helvetica-Bold' },
    muted: { color: '#64748B', fontSize: 9, marginTop: 2, lineHeight: 1.35 },
    note: { fontSize: 8.5, color: '#64748B', marginTop: 4, lineHeight: 1.5 },
    contact: { marginTop: 12, borderRadius: 6, border: `1 solid ${accent}`, padding: 10 },
    footer: { position: 'absolute', bottom: 16, left: 32, right: 32, fontSize: 8, color: '#94A3B8', borderTop: '1 solid #E2E8F0', paddingTop: 5, flexDirection: 'row', justifyContent: 'space-between' },
  });
};

export function buildVoucherPdf(input: VoucherPdfInput) {
  return <VoucherPdf {...input} />;
}

function VoucherPdf({ agency, code, bookedAt, status, isTest, customerName, pnrs, guests, contact, itinerary: it, supplierItems, live = {} }: VoucherPdfInput) {
  const items = supplierItems ?? [];
  const ok = <T extends VoucherSupplierItem>(x: T) => x.status === 'CONFIRMED';
  const hb = items.filter((h): h is SupplierHotelBooking => h.supplier === 'HOTELBEDS' && ok(h) && !!h.booking);
  const us = items.filter((h): h is SupplierUnifyBooking => h.supplier === 'UNIFYSTAYS' && ok(h));
  const lm = items.filter((h): h is SupplierTransferBooking => h.supplier === 'LEAMIGO' && ok(h));
  const cr = items.filter((h): h is SupplierContractBooking => h.supplier === 'CONTRACT' && ok(h));
  const open = items.filter((h) => h.status === 'PENDING');
  const dead = items.filter((h) => h.status === 'FAILED' || h.status === 'CANCELLED');
  const cancelled = status === 'CANCELLED';

  const primary = agency.primaryColor || '#630909';
  const accent = agency.accentColor || '#FFBA06';
  const s = styles(primary, accent);
  const ink = inkFor(primary);
  const cities = it.destinations.map((d) => d.cityName);
  const nights = it.destinations.reduce((sum, d) => sum + d.nights, 0);
  const title = cities.length === 1 ? cities[0]! : `${cities.slice(0, -1).join(', ')} & ${cities.at(-1)}`;
  const adults = it.intake.rooms.reduce((sum, r) => sum + r.adults, 0);
  const children = it.intake.rooms.reduce((sum, r) => sum + (r.children ?? 0), 0);
  const childAges = it.intake.rooms.flatMap((r) => r.childAges ?? []);
  // guestsJson/contactJson are written by the booking flow: read them defensively.
  const contactName = contact ? [contact.firstName, contact.lastName].filter((x) => typeof x === 'string' && x.trim()).join(' ') : '';
  const name = printableName(contactName) || printableName(customerName);
  const emergency = agency.emergencyPhone || agency.supportPhone;

  // Services with a supplier row are shown only through that row (confirmed card or status list).
  const trackedHotels = new Set(items.filter((x) => x.supplier !== 'LEAMIGO').map((x) => (x as SupplierHotelBooking).hotelId));
  const trackedKeys = new Set(items.filter((x): x is SupplierTransferBooking => x.supplier === 'LEAMIGO').map((x) => x.key));
  const deadKeys = new Set(items.filter((x): x is SupplierTransferBooking => x.supplier === 'LEAMIGO' && x.status !== 'CONFIRMED').map((x) => x.key));
  const dayLine = (d: (typeof it.days)[number]) => {
    const acts = (['morning', 'afternoon', 'evening'] as const).filter((sl) => d[sl] && !deadKeys.has(`${d.dayNo}:${sl}`)).map((sl) => d[sl]!.name);
    return (
      <Text key={d.dayNo} style={{ fontSize: 9.5, marginBottom: 2.5 }}>
        <Text style={s.bold}>Day {d.dayNo}</Text> · {fmtDate(d.date)} - {d.type === 'arrival' ? `Arrive ${d.cityName}` : d.type === 'departure' ? `Depart ${d.cityName}` : d.cityName}
        {acts.length ? ` · ${pdfText(acts.join(' · '))}` : ''}
      </Text>
    );
  };
  const agencyStays = it.destinations.filter((d) => d.stay && !trackedHotels.has(d.stay.hotel.id));
  const agencyTransfers = it.days.flatMap((d) => (d.inclusions ?? []).flatMap((inc, i) => (inc.kind === 'transfer' && !trackedKeys.has(`${d.dayNo}:${i}`) ? [{ date: d.date, t: inc.transfer }] : [])));
  const agencyActivities = it.days.flatMap((d) => [...(['morning', 'afternoon', 'evening'] as const).flatMap((sl) => (d[sl] && !trackedKeys.has(`${d.dayNo}:${sl}`) ? [{ date: d.date, name: d[sl]!.name }] : [])), ...(d.inclusions ?? []).flatMap((i) => (i.kind === 'own' ? [{ date: d.date, name: i.item.name }] : []))]);
  const hasAgencyItems = agencyStays.length + agencyTransfers.length + agencyActivities.length > 0 || !!it.flights;
  const confirmedCount = hb.length + us.length + lm.length + cr.length;
  // "Arranged by" cards, each kept whole on one page.
  const agencyCards = [
    ...agencyStays.map((d, i) => (
      <View key={`st${i}`} style={s.card} wrap={false}>
        <View style={s.row}>
          <Text style={s.rowMain}>{pdfText(d.stay!.hotel.name)}</Text>
          <Text style={[s.muted, { flexShrink: 0 }]}>{d.nights} night{d.nights !== 1 ? 's' : ''}</Text>
        </View>
        <Text style={s.muted}>Check-in {fmtDate(d.stay!.checkIn)}  ·  Check-out {fmtDate(d.stay!.checkOut)}  ·  {it.intake.rooms.length} room{it.intake.rooms.length !== 1 ? 's' : ''}</Text>
        <Text style={s.muted}>{[d.stay!.hotel.address, d.stay!.hotel.room.name, d.stay!.hotel.mealPlan].filter(Boolean).map((x) => pdfText(x)).join(' · ')}</Text>
      </View>
    )),
    ...(it.flights ? [
      <View key="fl" style={s.card} wrap={false}>
        <Text style={s.bold}>Flights (to be ticketed by {agency.name})</Text>
        {[...it.flights.segments, ...(it.flights.return?.segments ?? [])].map((seg, i) => (
          <Text key={i} style={s.muted}>{fmtDate(seg.departureAt)} · {seg.airlineName} {seg.airlineCode} {seg.flightNumber} · {seg.fromIATA} {seg.departureAt.slice(11, 16)} to {seg.toIATA} {seg.arrivalAt.slice(11, 16)}{seg.arrivalAt.slice(0, 10) !== seg.departureAt.slice(0, 10) ? ` (arrives ${fmtDate(seg.arrivalAt)})` : ''}</Text>
        ))}
      </View>,
    ] : []),
    ...(agencyTransfers.length > 0 || agencyActivities.length > 0 ? [
      <View key="ta" style={s.card} wrap={false}>
        {agencyTransfers.map(({ date, t }, i) => (
          <Text key={`t${i}`} style={s.muted}>{fmtDate(date)} · {pdfText(t.kind === 'rental' ? `Car with driver from ${t.fromName}` : `${t.fromName} to ${t.toName}`)}{t.vehicle ? ` · ${vehicleLabel(t.vehicle)}` : ''}</Text>
        ))}
        {agencyActivities.map((a, i) => <Text key={`a${i}`} style={s.muted}>{fmtDate(a.date)} · {pdfText(a.name)}</Text>)}
      </View>,
    ] : []),
  ];

  // A test booking is never shown as confirmed: it is not a real reservation (DECISIONS).
  const badge = cancelled ? 'Booking cancelled'
    : isTest ? 'Test booking'
    : open.length ? 'Awaiting confirmation'
    : dead.length ? (confirmedCount ? 'Partly confirmed' : 'Not confirmed')
    : status === 'CONFIRMED' ? 'Booking confirmed'
    : 'Booking in progress';
  const statusNote = cancelled ? 'This booking has been cancelled. This document is not valid for travel.'
    : open.length ? 'Some services are still waiting for the supplier to confirm. Only services listed under a confirmation heading, with a reference, are confirmed.'
    : dead.length ? 'Some services could not be booked or were cancelled; they are listed under "Not confirmed". Everything else listed with a reference is confirmed.'
    : status !== 'CONFIRMED' ? 'This booking is still being processed. Only services listed with a reference are confirmed.'
    : '';

  const itemLabel = (x: VoucherSupplierItem) => x.supplier === 'LEAMIGO'
    ? (x.product === 'activity' ? x.fromName : x.product === 'rental' ? `Car with driver · ${x.toName}` : `${x.fromName} to ${x.toName}`)
    : `${x.hotelName} · ${fmtDate(x.checkIn)} to ${fmtDate(x.checkOut)}`;

  const full = (g?: { name?: string; surname?: string }) => [g?.name, g?.surname].filter((x) => typeof x === 'string' && x.trim()).join(' ');
  const travellerLines = (Array.isArray(guests?.rooms) ? guests.rooms : []).map((r, i) => {
    const names = [...(r?.adults ?? []).map((g) => full(g)), ...(r?.children ?? []).map((g) => (full(g) ? `${full(g)} (child)` : ''))].filter(Boolean);
    return names.length ? `Room ${i + 1}: ${names.join(', ')}` : '';
  }).filter(Boolean);

  const policies = [
    agency.cancellationText && { title: 'Cancellation policy', text: agency.cancellationText },
    agency.termsText && { title: 'Terms', text: agency.termsText },
  ].filter(Boolean) as Array<{ title: string; text: string }>;
  const issuerDetails = [agency.gstin && `GSTIN ${agency.gstin}`, agency.address?.replace(/\s*\n\s*/g, ', '), agency.website].filter(Boolean) as string[];
  const issuer = issuerDetails.length ? [agency.legalName || agency.name, ...issuerDetails] : [];

  return (
    <Document author={agency.name} title={`${isTest ? 'TEST ' : ''}Voucher ${code}`} language="en-IN">
      <Page size="A4" style={s.page}>
        <View style={s.hero}>
          {isRasterLogo(agency.logoUrl)
            ? <View style={s.logoPlate}><Image src={agency.logoUrl!} style={s.logo} /></View>
            : <Text style={s.wordmark}>{agency.name}</Text>}
          <Text style={cancelled ? s.badgeOff : s.badge}>{badge}</Text>
          <Text style={s.title}>{title}</Text>
          {name ? <Text style={s.heroMeta}>{cancelled ? 'Booking for' : 'Booked for'} {name}</Text> : null}
        </View>

        <View style={s.body}>
          {isTest && <View style={s.testBanner}><Text style={s.testText}>{TEST_BOOKING_LABEL}</Text></View>}
          {statusNote ? <View style={s.statusBox}><Text style={s.statusText}>{statusNote}</Text></View> : null}

          <View style={s.refRow}>
            <View style={s.refBox}><Text style={s.refLabel}>Booking ref</Text><Text style={s.refValue}>{code}</Text></View>
            <View style={s.refBox}><Text style={s.refLabel}>Booked on</Text><Text style={s.refValue}>{formatDateIST(bookedAt)}</Text></View>
            <View style={s.refBox}><Text style={s.refLabel}>Travel from</Text><Text style={s.refValue}>{formatTripDate(it.intake.departureDate)}</Text></View>
            <View style={[s.refBox, s.refLast]}><Text style={s.refLabel}>Trip</Text><Text style={s.refValue}>{nights ? `${nights}N · ` : ''}{adults} adult{adults !== 1 ? 's' : ''}{children ? ` + ${children} child${children !== 1 ? 'ren' : ''}` : ''}</Text></View>
          </View>

          {!cancelled && (travellerLines.length > 0 || childAges.length > 0 || contactName) && (
            <View style={s.section} wrap={false}>
              <Text style={s.sectionLabel}>Travellers</Text>
              {travellerLines.map((l, i) => <Text key={i} style={s.muted}>{pdfText(l)}</Text>)}
              {childAges.length > 0 && <Text style={s.muted}>Children&apos;s ages: {childAges.join(', ')}</Text>}
              {contactName && <Text style={s.muted}>Lead traveller contact: {pdfText(contactName)}{typeof contact?.phone === 'string' && contact.phone ? ` · ${contact.phone}` : ''}</Text>}
            </View>
          )}

          {!cancelled && hb.length > 0 && (
            <View style={s.section}>
              <Text style={s.sectionLabel} minPresenceAhead={80}>Hotel confirmations</Text>
              {hb.map((h) => {
                const b = h.booking!;
                const kids = b.hotel.rooms.flatMap((r) => r.paxes.filter((p) => p.type === 'CH'));
                return (
                  <View key={h.reference} style={s.card} wrap={false}>
                    <View style={s.row}>
                      <Text style={s.rowMain}>{pdfText(b.hotel.name)}{b.hotel.categoryName ? `  ·  ${b.hotel.categoryName.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())}` : ''}</Text>
                      <Text style={s.rowRef}>Ref {b.reference}</Text>
                    </View>
                    <Text style={s.muted}>{pdfText(h.address)}{b.hotel.destinationName ? ` · ${b.hotel.destinationName}` : ''}{h.hotelPhone ? ` · Tel ${h.hotelPhone}` : ''}</Text>
                    <Text style={s.muted}>Check-in {fmtDate(b.hotel.checkIn)}  ·  Check-out {fmtDate(b.hotel.checkOut)}  ·  Agency ref {code}</Text>
                    <Text style={s.muted}>Lead guest: {b.holder.name} {b.holder.surname}</Text>
                    {b.hotel.rooms.map((r, i) => (
                      <Text key={i} style={s.muted}>
                        Room {i + 1}: {pdfText(r.name)} · {r.rates[0]?.boardName ?? ''} · {r.paxes.filter((p) => p.name).map((p) => `${p.name} ${p.surname ?? ''}`.trim() + (p.type === 'CH' && p.age !== undefined ? ` (child, ${p.age})` : '')).join(', ')}
                      </Text>
                    ))}
                    {kids.length > 0 && <Text style={s.muted}>Children&apos;s ages: {kids.map((c) => c.age).join(', ')}</Text>}
                    {[...new Set([...b.hotel.rooms.flatMap((r) => r.rates.map((x) => x.rateComments).filter(Boolean)), ...(h.rateComments ?? [])])].map((c, i) => (
                      <Text key={`c${i}`} style={[s.note, { color: '#334155' }]}>Hotel conditions: {pdfText(String(c))}</Text>
                    ))}
                    {/* Hotelbeds certification wording (voucher requirement): keep as is. */}
                    <Text style={[s.note, { color: '#334155' }]}>
                      Payable through {b.hotel.supplier?.name ?? 'Hotelbeds'}, acting as agent for the service operating company, details of which can be provided upon request. VAT: {b.hotel.supplier?.vatNumber ?? '-'} Reference: {b.reference}
                    </Text>
                  </View>
                );
              })}
            </View>
          )}

          {!cancelled && us.length > 0 && (
            <View style={s.section}>
              <Text style={s.sectionLabel} minPresenceAhead={80}>{hb.length ? 'More hotel confirmations' : 'Hotel confirmations'}</Text>
              {us.map((h) => (
                <View key={h.reference} style={s.card} wrap={false}>
                  <View style={s.row}>
                    <Text style={s.rowMain}>{pdfText(h.hotelName)}</Text>
                    <Text style={s.rowRef}>Hotel conf. {h.hotelConfirmationNumber ?? 'to follow'}</Text>
                  </View>
                  <Text style={s.muted}>{pdfText(h.address)}{h.hotelPhone ? ` · Tel ${h.hotelPhone}` : ''}</Text>
                  <Text style={s.muted}>Check-in {fmtDate(h.checkIn)}  ·  Check-out {fmtDate(h.checkOut)}  ·  Agency ref {code}  ·  Booking {h.reference}</Text>
                  <Text style={s.muted}>Lead guest: {pdfText(h.leadGuest)}</Text>
                  <Text style={s.muted}>{pdfText(h.roomName)} · {h.board}</Text>
                  <Text style={s.muted}>Guests: {pdfText(h.guests.join(', '))}</Text>
                  {h.conditions && <Text style={[s.note, { color: '#334155' }]}>Hotel conditions: {pdfText(h.conditions)}</Text>}
                </View>
              ))}
            </View>
          )}

          {!cancelled && cr.length > 0 && (
            <View style={s.section}>
              <Text style={s.sectionLabel} minPresenceAhead={80}>{hb.length || us.length ? 'More resort confirmations' : 'Resort confirmations'}</Text>
              {cr.map((h) => (
                <View key={`${h.hotelId}${h.checkIn}`} style={s.card} wrap={false}>
                  <View style={s.row}>
                    <Text style={s.rowMain}>{pdfText(h.hotelName)}</Text>
                    <Text style={s.rowRef}>Resort conf. {h.reference ?? 'to follow'}</Text>
                  </View>
                  <Text style={s.muted}>{pdfText(h.address)}</Text>
                  <Text style={s.muted}>Check-in {fmtDate(h.checkIn)}  ·  Check-out {fmtDate(h.checkOut)}  ·  Agency ref {code}</Text>
                  <Text style={s.muted}>{pdfText(h.roomName)} · {pdfText(h.board)}</Text>
                  {h.guests.length > 0 && <Text style={s.muted}>Guests: {pdfText(h.guests.join(', '))}</Text>}
                </View>
              ))}
            </View>
          )}

          {!cancelled && lm.length > 0 && (
            <View style={s.section}>
              <Text style={s.sectionLabel} minPresenceAhead={80}>Transfers, cars &amp; activities</Text>
              {lm.map((t) => {
                const lv = (t.reference && live[t.reference]) || {};
                const date = lv.travelDate ?? t.pickupDate;
                const time = lv.travelTime ?? t.pickupTime;
                const product = t.product ?? 'transfer';
                return (
                  <View key={t.reference ?? t.key} style={s.card} wrap={false}>
                    <View style={s.row}>
                      <Text style={s.rowMain}>{pdfText(itemLabel(t))}</Text>
                      {t.reference ? <Text style={s.rowRef}>Ref {t.reference}</Text> : null}
                    </View>
                    <Text style={s.muted}>{product === 'activity' ? `Date ${fmtDate(date)}${time ? ` at ${time}` : ''}  ·  ${pdfText(t.vehicleName)}${t.toName ? `  ·  ${pdfText(t.toName)}` : ''}` : `Pickup ${fmtDate(date)} at ${time}${product === 'rental' ? ` from ${pdfText(t.fromName)}` : ''}  ·  ${pdfText(t.vehicleName)}`}  ·  Agency ref {code}</Text>
                    {product !== 'activity' && t.provider ? <Text style={s.muted}>Operated by {pdfText(t.provider)}</Text> : null}
                    {lv.meetingPoints?.length ? <Text style={s.muted}>Meeting point: {pdfText(lv.meetingPoints.join('; '))}</Text> : null}
                    {lv.driver && (lv.driver.name || lv.driver.phone) ? <Text style={s.muted}>Driver: {[lv.driver.name, lv.driver.phone, lv.driver.vehicle, lv.driver.plate].filter(Boolean).join(' · ')}</Text> : null}
                    {lv.voucherCodes?.length ? <Text style={s.muted}>Ticket code{lv.voucherCodes.length > 1 ? 's' : ''}: {lv.voucherCodes.join(', ')}</Text> : null}
                    {lv.voucherUrl && /^https:\/\//i.test(lv.voucherUrl) ? <Link src={lv.voucherUrl} style={[s.muted, { color: ink }]}>Open the supplier ticket</Link> : null}
                    {product === 'activity' && !lv.voucherCodes?.length && !lv.voucherUrl ? <Text style={s.muted}>Your ticket comes from {agency.name}.</Text> : null}
                    {t.supplierContact && (t.supplierContact.contact247 || t.supplierContact.emergency) && (
                      <Text style={s.muted}>24/7 driver desk: {t.supplierContact.contact247 ?? t.supplierContact.emergency}{t.supplierContact.email ? ` · ${t.supplierContact.email}` : ''}</Text>
                    )}
                    {t.cancellationRules ? <Text style={s.muted}>Cancellation: {describeRules(t.cancellationRules, product === 'activity' ? 'the activity' : 'pickup')}</Text> : null}
                  </View>
                );
              })}
            </View>
          )}

          {!cancelled && (open.length > 0 || dead.length > 0) && (
            <View style={s.section} wrap={false}>
              <Text style={s.sectionLabel}>Not confirmed</Text>
              {[...open, ...dead].map((x, i) => (
                <View key={i} style={s.row}>
                  <Text style={[s.muted, { flex: 1, marginRight: 10 }]}>{pdfText(itemLabel(x))}</Text>
                  <Text style={[s.muted, s.bold]}>{STATUS_WORD[x.status] ?? x.status}</Text>
                </View>
              ))}
            </View>
          )}

          {!cancelled && hasAgencyItems && (
            <View style={s.section}>
              {/* The heading travels with its first card (minPresenceAhead alone left it orphaned). */}
              <View wrap={false}>
                <Text style={s.sectionLabel}>Arranged by {agency.name}</Text>
                <Text style={[s.note, { marginTop: 0, marginBottom: 6 }]}>
                  This voucher does not confirm these services. {agency.name} confirms them directly{pnrs ? ` (references: ${pdfText(pnrs)})` : ' and will send you the confirmations'}.
                </Text>
                {agencyCards[0]}
              </View>
              {agencyCards.slice(1)}
            </View>
          )}

          {!cancelled && it.days.length > 0 && (
            <View style={s.section}>
              {/* The label keeps its first two days on the same page (minPresenceAhead alone left it orphaned). */}
              <View wrap={false}>
                <Text style={s.sectionLabel}>Day by day</Text>
                {it.days.slice(0, 2).map(dayLine)}
              </View>
              {it.days.slice(2).map(dayLine)}
            </View>
          )}

          {!cancelled && policies.map((p) => (
            <View key={p.title} style={s.section}>
              <Text style={s.sectionLabel} minPresenceAhead={40}>{p.title}</Text>
              <Text style={[s.note, { marginTop: 0, color: '#334155' }]}>{pdfText(p.text)}</Text>
            </View>
          ))}

          {!cancelled && (
            <Text style={s.note}>
              {isTest
                ? 'This is a test booking. It is not valid for travel.'
                : open.length || dead.length || status !== 'CONFIRMED'
                ? `Travel only on the services confirmed above. ${agency.name} will update you on the rest.`
                : `This voucher confirms the services listed with a reference. Please carry a copy while travelling.`}
            </Text>
          )}

          <View style={s.contact} wrap={false}>
            <Text style={[s.bold, { color: ink, fontSize: 10 }]}>Need help with your booking?</Text>
            <Text style={{ fontSize: 9, color: '#475569', marginTop: 3 }}>
              {emergency ? `24-hour contact: ${emergency}  ·  ` : ''}{agency.name}{agency.supportEmail ? `  ·  ${agency.supportEmail}` : ''}{agency.supportPhone && agency.supportPhone !== emergency ? `  ·  ${agency.supportPhone}` : ''}
            </Text>
            {issuer.length > 0 && <Text style={{ fontSize: 8, color: '#64748B', marginTop: 4 }}>{pdfText(issuer.join('  ·  '))}</Text>}
          </View>
        </View>

        <View style={s.footer} fixed>
          <Text style={{ flex: 1, marginRight: 10 }}>{isTest ? 'TEST · ' : ''}{agency.footerText ? pdfText(agency.footerText) : `${agency.name} · Voucher ${code}`}</Text>
          <Text render={({ pageNumber, totalPages }) => `${code} · ${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

