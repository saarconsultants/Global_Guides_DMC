// Branded itinerary PDF — faithful white-label copy of the owner's reference
// proposal design (Pickyourtrail). Heavy geometric sans (Archivo), light
// brand-tinted cover with a personalised uppercase title + outlined count chips
// + price-forward block, city-grouped itinerary with date pills, airy
// page-per-section layout (Hotels / Flights & transfers / Visa / How to Book), and a
// dark trust bar on every page. The agency's primary/accent colours drive the
// whole scheme.
//
// @react-pdf constraints handled here:
//  - Helvetica lacks ₹/→/✓ etc — money uses ISO codes, text goes through pdfText().
//  - <Image> cannot render SVG — non-raster logos fall back to a text wordmark.
//  - No emoji and nothing fetched while rendering: icons are vectors (icons.tsx), photos and the
//    logo arrive as data URLs. Only the Archivo font is fetched, and the route has a fonts-off fallback.
//  - Prices: only the customer price (never a supplier net figure), tax from the stored quote.

import './fonts';
import { Document, Page, View, Text, StyleSheet, Image, Link } from '@react-pdf/renderer';
import { formatMoneyCode } from '@/lib/money';
import { formatDateIST, formatTripDate } from '@/lib/format';
import { customerDayText, hotelOfDay, perHead, visaDetail, visaTitle } from '@/lib/itinerary/display';
import { DEFAULT_TAX_NOTE } from '@/lib/tax';
import type { Itinerary, Day, Transfer } from '@/lib/itinerary/types';
import { INK, onColor, inkFor, isRasterLogo, pdfText, coverFirstName, vehicleLabel, transferKindLabel, cabinLabel, indicative } from './common';
import { PdfIcon, type PdfIconName } from './icons';

// Hotel star rating is always gold (independent of the agency accent colour).
const STAR_GOLD = '#F5B301';
const MUTE = '#64748B';
const BODY = '#475569';

export interface PdfAgency {
  name: string;
  tagline?: string | null;
  logoUrl?: string | null;
  primaryColor?: string | null;
  accentColor?: string | null;
  supportEmail?: string | null;
  supportPhone?: string | null;
  footerText?: string | null;
  legalName?: string | null;
  gstin?: string | null;
  address?: string | null;
  website?: string | null;
  termsText?: string | null;
  cancellationText?: string | null;
  paymentTermsText?: string | null;
}

/** Tax as stored on the quote: GST/TCS are already inside the total when set. */
export interface ProposalTax { gstPaise: number; tcsPaise: number; gstPct?: number; tcsPct?: number; breakdown: boolean }

export interface ProposalPdfInput {
  agency: PdfAgency;
  code: string;
  version?: number;
  customerName?: string | null;
  currency?: string;   // display currency locked on the quote (default INR)
  rate?: number;       // INR→currency multiplier
  rateLocked?: boolean; // true when the rate was fixed when the quote was saved
  images?: boolean;    // render embedded hotel photos (default true; route disables on fallback)
  fonts?: boolean;     // use the Archivo display font (route falls back to built-ins)
  shareUrl?: string;   // public customer link
  quotedAt: string;    // ISO, when the quote was made
  validUntil: string;  // ISO, quote expiry
  tax: ProposalTax;
  itinerary: Itinerary;
}

// Calendar dates (no time-zone shift): "07 OCT 2026", pill "WED 07 OCT".
const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const pillDay = (s: string) => {
  const d = new Date(`${s.slice(0, 10)}T00:00:00Z`);
  return isNaN(d.getTime()) ? s : `${WEEKDAYS[d.getUTCDay()]} ${formatTripDate(s).slice(0, 6)}`;
};
const calDate = (s: string) => formatTripDate(s);

// ── City-grouped itinerary (reference layout) ──────────────────────────────
interface DayBlock { date: string; dayNo: number; lines: Array<{ when: string; text: string; indicative?: boolean }> }
interface CityGroup { city: string; blocks: DayBlock[]; bridge?: string }
interface TransferItem { date: string; t: Transfer }

const DAY_WHEN: Record<string, string> = { arrival: 'Arrival', transit: 'Travel', departure: 'Departure' };

function groupByCity(days: Day[], hotelFor: (day: Day) => { mealPlan?: string } | undefined = () => undefined): { groups: CityGroup[]; transfers: TransferItem[] } {
  const groups: CityGroup[] = [];
  const transfers: TransferItem[] = [];
  for (const day of days) {
    const dayTransfers = (day.inclusions ?? []).flatMap((i) => (i.kind === 'transfer' ? [i.transfer] : []));
    for (const t of dayTransfers) transfers.push({ date: day.date, t });
    // A transit day's inter-city transfer reads as the bridge after the previous city.
    if (day.type === 'transit' && groups.length > 0 && dayTransfers.length > 0) {
      const t = dayTransfers[0]!;
      groups[groups.length - 1]!.bridge = pdfText(`${t.fromName} to ${t.toName}`);
    }
    let g = groups[groups.length - 1];
    if (!g || g.city !== day.cityName) {
      g = { city: day.cityName, blocks: [] };
      groups.push(g);
    }
    const lines: DayBlock['lines'] = [];
    for (const slot of ['morning', 'afternoon', 'evening'] as const) {
      const a = day[slot];
      if (a) lines.push({ when: slot[0]!.toUpperCase() + slot.slice(1), text: pdfText(a.leamigo?.startTime ? `${a.leamigo.startTime} · ${a.name}` : a.name), indicative: indicative.activity(a) });
    }
    for (const i of day.inclusions ?? []) if (i.kind === 'own') lines.push({ when: 'Included', text: pdfText(i.item.name) });
    if (lines.length === 0) {
      const t = dayTransfers[0];
      // Corrected day text: no private-transfer or breakfast promise the trip no longer includes.
      const text = day.type === 'stay' ? 'At leisure' : ((day.narrative && customerDayText(day, hotelFor(day))) || (t ? `${t.fromName} to ${t.toName}` : 'At leisure'));
      lines.push({ when: DAY_WHEN[day.type] ?? 'Full day', text: pdfText(text) });
    }
    g.blocks.push({ date: day.date, dayNo: day.dayNo, lines });
  }
  return { groups, transfers };
}

const styles = (primary: string, accent: string, fonts: boolean) => {
  const heavy = fonts
    ? ({ fontFamily: 'Archivo', fontWeight: 800 as const })
    : ({ fontFamily: 'Helvetica-Bold' });
  const semi = fonts
    ? ({ fontFamily: 'Archivo', fontWeight: 600 as const })
    : ({ fontFamily: 'Helvetica-Bold' });
  const ink = inkFor(primary);   // brand colour as text on white, when it is dark enough to read
  return StyleSheet.create({
    // ── Cover ──
    coverPage: { padding: 0, fontFamily: 'Helvetica' },
    cover: { backgroundColor: `${primary}1A`, width: '100%', height: '100%', paddingTop: 46, paddingBottom: 60, paddingHorizontal: 44, alignItems: 'center' },
    logoImg: { height: 34, maxWidth: 220, objectFit: 'contain' },
    wordmark: { ...heavy, color: ink, fontSize: 15, textAlign: 'center', maxWidth: 420 },
    coverTagline: { fontSize: 8, color: MUTE, marginTop: 4, textAlign: 'center', maxWidth: 420 },
    coverTitle: { ...heavy, fontSize: 26, color: INK, textAlign: 'center', marginTop: 36, lineHeight: 1.22, maxWidth: 480, textTransform: 'uppercase' },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: 24, maxWidth: 470 },
    chip: { flexDirection: 'row', alignItems: 'center', border: '1.2 solid #2A3245', borderRadius: 18, paddingVertical: 6, paddingHorizontal: 13, marginHorizontal: 4, marginBottom: 8 },
    chipText: { ...semi, fontSize: 9.5, color: INK, marginLeft: 6 },
    metaRow: { flexDirection: 'row', marginTop: 26, width: 420, justifyContent: 'space-between' },
    metaCol: { alignItems: 'center', maxWidth: 150 },
    metaLabel: { fontSize: 9.5, color: BODY },
    metaValue: { ...heavy, fontSize: 13, color: INK, marginTop: 5, textAlign: 'center' },
    travellingLabel: { fontSize: 9.5, color: BODY, marginTop: 24 },
    travellingValue: { ...heavy, fontSize: 13, color: INK, marginTop: 5, textAlign: 'center', maxWidth: 460 },
    dashRule: { borderBottom: '1.2 dashed #B9C3D0', width: '100%', marginTop: 28, marginBottom: 24 },
    priceRow: { flexDirection: 'row', width: '100%', justifyContent: 'space-between' },
    priceCol: { flex: 1, marginRight: 16 },
    priceLabel: { fontSize: 9.5, color: '#334155' },
    priceHighlight: { backgroundColor: accent, alignSelf: 'flex-start', paddingVertical: 4, paddingHorizontal: 9, marginTop: 7, borderRadius: 3 },
    priceText: { ...heavy, fontSize: 25, color: onColor(accent) },
    blackTag: { marginTop: 9, backgroundColor: '#0B0F1A', alignSelf: 'flex-start', borderRadius: 4, paddingVertical: 5, paddingHorizontal: 9, color: '#FFFFFF', fontSize: 8.5, textDecoration: 'none', ...semi },
    priceSub: { fontSize: 8, color: MUTE, marginTop: 8, lineHeight: 1.4 },
    curatedBy: { alignItems: 'flex-end', maxWidth: 240 },
    curatedLabel: { fontSize: 9.5, color: BODY },
    curatedName: { ...heavy, fontSize: 12, color: ink, marginTop: 4, textAlign: 'right' },
    curatedLine: { fontSize: 9.5, color: '#334155', marginTop: 4, textAlign: 'right' },
    coverPhoto: { width: '100%', height: 170, borderRadius: 12, objectFit: 'cover', marginTop: 24 },

    // ── Content ──
    page: { paddingTop: 44, paddingBottom: 60, paddingHorizontal: 48, fontFamily: 'Helvetica', fontSize: 10, color: INK },
    h1: { ...heavy, fontSize: 17, color: ink, marginBottom: 6 },
    h2: { ...semi, fontSize: 11, color: INK, marginTop: 14, marginBottom: 4 },
    cityHead: { ...heavy, fontSize: 12.5, color: INK, marginTop: 14 },
    section: { marginBottom: 24 },

    // itinerary timeline
    dayRow: { flexDirection: 'row', marginTop: 10 },
    pillCol: { width: 76, alignItems: 'flex-start' },
    datePill: { backgroundColor: `${primary}1F`, borderRadius: 10, paddingVertical: 3.5, paddingHorizontal: 7 },
    datePillText: { ...semi, fontSize: 7.5, color: ink },
    connector: { width: 1, flexGrow: 1, backgroundColor: '#E5E9F0', marginLeft: 33, marginTop: 4 },
    dayLines: { flex: 1, paddingLeft: 6 },
    lineText: { fontSize: 9.5, lineHeight: 1.55, marginBottom: 3 },
    lineWhen: { ...semi, color: ink },
    lineBody: { color: BODY },
    lineFlag: { color: MUTE, fontSize: 8 },
    bridgeRow: { flexDirection: 'row', alignItems: 'center', marginTop: 10 },
    bridgePill: { backgroundColor: `${primary}1F`, borderRadius: 10, paddingVertical: 3.5, paddingHorizontal: 9, marginRight: 10 },
    bridgeText: { ...semi, fontSize: 9.5, color: INK, flex: 1 },

    // hotels
    hotelRow: { flexDirection: 'row', marginTop: 14, paddingBottom: 14, borderBottom: '1 solid #EEF2F6' },
    hotelInfo: { flex: 1, paddingRight: 12 },
    hotelKicker: { fontSize: 7.5, letterSpacing: 1.2, color: '#94A3B8', fontFamily: 'Helvetica-Bold', textTransform: 'uppercase' },
    hotelName: { ...heavy, fontSize: 12, color: INK, flexShrink: 1 },
    hotelMeta: { fontSize: 9, color: BODY, marginTop: 4 },
    iconLine: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
    iconText: { fontSize: 9, color: BODY, marginLeft: 5, flex: 1 },
    hotelPhoto: { width: 100, height: 74, borderRadius: 10, overflow: 'hidden' },
    hotelImg: { width: '100%', height: '100%', objectFit: 'cover' },
    flag: { alignSelf: 'flex-start', marginTop: 5, borderRadius: 8, backgroundColor: '#F1F5F9', paddingVertical: 2, paddingHorizontal: 7, fontSize: 7, color: MUTE, fontFamily: 'Helvetica-Bold', letterSpacing: 0.4 },
    ctaBanner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: `${primary}10`, borderRadius: 10, padding: 14, marginTop: 18 },
    ctaTitle: { ...semi, fontSize: 10, color: INK },
    ctaSub: { fontSize: 8.5, color: BODY, marginTop: 3 },
    ctaBtn: { backgroundColor: primary, borderRadius: 6, paddingVertical: 8, paddingHorizontal: 14, color: onColor(primary), fontSize: 9.5, textDecoration: 'none', ...semi },

    // transfers + flights
    xferBlock: { marginTop: 14, paddingBottom: 14, borderBottom: '1 solid #EEF2F6' },
    xferHead: { flexDirection: 'row', alignItems: 'center' },
    xferIcon: { width: 30, height: 30, borderRadius: 15, backgroundColor: `${primary}1A`, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
    xferTitle: { ...heavy, fontSize: 11.5, color: INK },
    xferSub: { fontSize: 9, color: BODY, marginTop: 3 },
    segLine: { fontSize: 9, color: BODY, marginTop: 3, marginLeft: 40 },

    // visa
    docName: { ...semi, fontSize: 10.5, color: INK, marginLeft: 6 },
    docText: { fontSize: 9.5, color: BODY, lineHeight: 1.5, marginTop: 3, marginLeft: 18 },

    // included / terms
    twoCol: { flexDirection: 'row' },
    col: { flex: 1, paddingRight: 12 },
    bulletRow: { flexDirection: 'row', marginTop: 4, paddingRight: 8 },
    bulletDot: { width: 3, height: 3, borderRadius: 1.5, backgroundColor: BODY, marginTop: 5, marginRight: 7 },
    bulletText: { fontSize: 9.5, color: BODY, lineHeight: 1.5, flex: 1 },
    termsText: { fontSize: 9, color: BODY, lineHeight: 1.5 },

    // how to book
    payRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 9, borderBottom: '1 solid #EEF2F6' },
    payLabel: { fontSize: 10, color: '#334155', flex: 1, marginRight: 10 },
    payValue: { ...semi, fontSize: 10.5, color: INK },
    payTotalLabel: { ...heavy, fontSize: 11, color: INK, flex: 1, marginRight: 10 },
    payTotalValue: { ...heavy, fontSize: 12, color: INK },
    btnRow: { flexDirection: 'row', marginTop: 18 },
    btnOutline: { border: `1.2 solid ${ink}`, borderRadius: 6, paddingVertical: 9, paddingHorizontal: 16, color: ink, fontSize: 10, textDecoration: 'none', marginRight: 10, ...semi },
    btnSolid: { backgroundColor: primary, borderRadius: 6, paddingVertical: 9, paddingHorizontal: 16, color: onColor(primary), fontSize: 10, textDecoration: 'none', ...semi },
    note: { fontSize: 8.5, color: MUTE, marginTop: 12, lineHeight: 1.5 },
    issuer: { fontSize: 8, color: MUTE, marginTop: 14, lineHeight: 1.5, borderTop: '1 solid #EEF2F6', paddingTop: 8 },

    // dark trust footer (fixed, every page)
    footerBar: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 28, backgroundColor: primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24 },
    footerCenter: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 28, backgroundColor: primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
    footerText: { fontSize: 8, color: onColor(primary) },
    footerDim: { fontSize: 8, color: onColor(primary), opacity: 0.55, marginHorizontal: 9 },
    footerBold: { fontSize: 8, color: onColor(primary), fontFamily: 'Helvetica-Bold' },
  });
};

export function buildProposalPdf(input: ProposalPdfInput) {
  return <ProposalPdf {...input} />;
}

function Bullets({ s, items }: { s: any; items: string[] }) {
  return <>{items.map((t, i) => <View key={i} style={s.bulletRow}><View style={s.bulletDot} /><Text style={s.bulletText}>{t}</Text></View>)}</>;
}

function ProposalPdf({ agency, code, version, customerName, currency = 'INR', rate = 1, rateLocked, images = true, fonts = true, shareUrl, quotedAt, validUntil, tax, itinerary: it }: ProposalPdfInput) {
  const primary = agency.primaryColor || '#630909';
  const accent = agency.accentColor || '#FFBA06';
  const money = (paise: number | bigint) => formatMoneyCode(paise, currency, rate);
  const s = styles(primary, accent, fonts);
  const iconInk = inkFor(primary);

  const cities = it.destinations.map((d) => d.cityName);
  const nights = it.destinations.reduce((sum, d) => sum + d.nights, 0);
  const placeTitle = cities.length === 1 ? cities[0]! : `${cities.slice(0, -1).join(', ')} & ${cities.at(-1)}`;
  const adults = it.intake.rooms.reduce((sum, r) => sum + r.adults, 0);
  const children = it.intake.rooms.reduce((sum, r) => sum + (r.children ?? 0), 0);
  const rooms = it.intake.rooms.length;
  const firstName = coverFirstName(customerName);
  // A trip saved without day plans still has nights: count its days from them.
  const dayCount = it.days.length || nights + 1;
  const coverTitle = `${firstName ? `${firstName}'s` : 'Your'} ${dayCount} day trip to ${placeTitle}`;
  const pax = `${adults} adult${adults !== 1 ? 's' : ''}${children ? ` + ${children} child${children !== 1 ? 'ren' : ''}` : ''}`;

  const activityCount = it.days.reduce((n, d) => n + (['morning', 'afternoon', 'evening'] as const).filter((slot) => d[slot]).length, 0);
  const hotelStays = it.destinations.filter((d) => d.stay);
  const hotelCount = hotelStays.length;
  const includedVisas = it.visa.filter((v) => v.included);
  const otherVisas = it.visa.filter((v) => !v.included);
  const status = String(it.status ?? '').toLowerCase();
  const expired = new Date(validUntil).getTime() < Date.now();
  const canAccept = !!shareUrl && ['draft', 'saved', 'sent', 'viewed'].includes(status) && !expired;

  const { groups, transfers } = groupByCity(it.days, (day) => hotelOfDay(it, day));
  const anyIndicative = hotelStays.some((d) => indicative.hotel(d.stay!.hotel)) || transfers.some((x) => indicative.transfer(x.t)) || groups.some((g) => g.blocks.some((b) => b.lines.some((l) => l.indicative)));

  const chips: Array<{ icon: PdfIconName; text: string }> = [];
  if (it.flights) chips.push({ icon: 'plane', text: `${it.flights.return ? 'Round-trip' : 'One-way'} flights` });
  if (hotelCount > 0) chips.push({ icon: 'bed', text: `${hotelCount} Hotel${hotelCount !== 1 ? 's' : ''}` });
  if (activityCount > 0) chips.push({ icon: 'ticket', text: `${activityCount} Activit${activityCount !== 1 ? 'ies' : 'y'}` });
  if (transfers.length > 0) chips.push({ icon: 'car', text: `${transfers.length} Transfer${transfers.length !== 1 ? 's' : ''}` });
  if (includedVisas.length) chips.push({ icon: 'passport', text: 'Visa' });

  // Per adult is only meaningful without children; with children show the average per traveller.
  // Same per-head figure as the builder and customer page, worked out from the total so it always matches.
  const head = perHead(it.intake.rooms, it.pricePaise);
  const perPerson = { label: head.label, value: head.paise };

  const taxIncluded = tax.gstPaise > 0 || tax.tcsPaise > 0;
  const taxNames = [tax.gstPaise > 0 && 'GST', tax.tcsPaise > 0 && 'TCS'].filter(Boolean).join(' and ');
  const taxLine = taxIncluded ? `Includes ${taxNames}` : 'Taxes as applicable';
  const fxNote = currency !== 'INR'
    ? `Prices in ${currency}, converted from Indian rupees at 1 INR = ${Number(rate.toPrecision(4))} ${currency}${rateLocked ? ` (rate fixed on ${formatDateIST(quotedAt)})` : ` (today's rate, ${formatDateIST(new Date())})`}.`
    : '';

  const footerLeftText = agency.footerText ?? agency.tagline ?? `Crafted by ${agency.name}`;
  const trust = [agency.tagline ?? `Crafted by ${agency.name}`, agency.supportEmail ?? agency.supportPhone, `${code}${version && version > 1 ? ` · v${version}` : ''}`].filter(Boolean) as string[];
  // The footer bar is one line: drop the tagline, then the contact, but always keep the proposal code.
  while (trust.length > 1 && trust.join('').length > 100) trust.shift();

  const coverPhoto = images ? hotelStays.map((d) => d.stay!.hotel.thumb).find((t) => t?.startsWith('data:image/')) : undefined;

  const included: string[] = [];
  if (hotelCount) included.push(`Hotel stays: ${nights} night${nights !== 1 ? 's' : ''} in ${hotelCount} hotel${hotelCount !== 1 ? 's' : ''}, with the meals listed for each hotel`);
  if (it.flights) included.push(`Flights listed above (ticketed by ${agency.name} after you confirm)`);
  if (transfers.length) included.push(`${transfers.length} transfer${transfers.length !== 1 ? 's' : ''} as listed`);
  if (activityCount) included.push(`${activityCount} activit${activityCount !== 1 ? 'ies' : 'y'} as listed in the day plan`);
  if (includedVisas.length) included.push(`Visa: ${includedVisas.map((v) => v.country).join(', ')} (see Visa)`);
  const excluded: string[] = [];
  if (!it.flights) excluded.push('Flights');
  if (otherVisas.length) excluded.push(`Visas for ${otherVisas.map((v) => v.country).join(', ')}`);
  excluded.push('Anything not listed under What’s included');
  const terms = [
    agency.paymentTermsText && { title: 'Payment terms', text: agency.paymentTermsText },
    agency.cancellationText && { title: 'Cancellation policy', text: agency.cancellationText },
    agency.termsText && { title: 'Terms and conditions', text: agency.termsText },
  ].filter(Boolean) as Array<{ title: string; text: string }>;
  const issuer = [agency.legalName && agency.legalName !== agency.name ? agency.legalName : null, agency.gstin && `GSTIN ${agency.gstin}`, agency.address?.replace(/\s*\n\s*/g, ', '), agency.website].filter(Boolean) as string[];

  return (
    <Document author={agency.name} title={`${coverTitle} · ${code}`} language="en-IN">
      {/* ── COVER ── */}
      <Page size="A4" style={s.coverPage}>
        <View style={s.cover}>
          {isRasterLogo(agency.logoUrl)
            ? <Image src={agency.logoUrl!} style={s.logoImg} />
            : <Text style={s.wordmark}>{agency.name}</Text>}
          {agency.tagline ? <Text style={s.coverTagline}>{agency.tagline}</Text> : null}

          <Text style={s.coverTitle}>{coverTitle}</Text>

          {chips.length > 0 && (
            <View style={s.chipRow}>
              {chips.map((c) => <View key={c.text} style={s.chip}><PdfIcon name={c.icon} size={10} /><Text style={s.chipText}>{c.text}</Text></View>)}
            </View>
          )}

          <View style={s.metaRow}>
            <View style={s.metaCol}><Text style={s.metaLabel}>Travellers</Text><Text style={s.metaValue}>{adults} Adult{adults !== 1 ? 's' : ''}{children ? ` · ${children} Child${children !== 1 ? 'ren' : ''}` : ''}</Text></View>
            <View style={s.metaCol}><Text style={s.metaLabel}>Duration</Text><Text style={s.metaValue}>{nights ? `${nights} Night${nights !== 1 ? 's' : ''}` : 'Day trip'}</Text></View>
            <View style={s.metaCol}><Text style={s.metaLabel}>Departure</Text><Text style={s.metaValue}>{calDate(it.intake.departureDate)}</Text></View>
          </View>

          <Text style={s.travellingLabel}>Travelling to</Text>
          <Text style={s.travellingValue}>{cities.join(', ')}</Text>

          <View style={s.dashRule} />

          <View style={s.priceRow}>
            <View style={s.priceCol}>
              <Text style={s.priceLabel}>Total for {pax} · {taxLine}</Text>
              <View style={s.priceHighlight}><Text style={s.priceText}>{money(it.pricePaise)}</Text></View>
              {canAccept ? <Link src={shareUrl!} style={s.blackTag}>Tap to view &amp; accept this trip online »</Link>
                : shareUrl ? <Link src={shareUrl} style={s.blackTag}>View this trip online »</Link> : null}
              <Text style={s.priceSub}>
                {perPerson.label}: {money(perPerson.value)} · Quoted {formatDateIST(quotedAt)} · {expired ? `Expired ${formatDateIST(validUntil)}` : `Valid until ${formatDateIST(validUntil)}`}
                {anyIndicative ? ' · Includes indicative prices' : ''}
              </Text>
            </View>
            <View style={s.curatedBy}>
              <Text style={s.curatedLabel}>Itinerary curated by</Text>
              <Text style={s.curatedName}>{agency.name}</Text>
              {agency.supportPhone ? <Text style={s.curatedLine}>{agency.supportPhone}</Text> : null}
              {/* An email cannot wrap: shrink a long one so it stays inside the page. */}
              {agency.supportEmail ? <Text style={[s.curatedLine, agency.supportEmail.length > 34 ? { fontSize: Math.max(6.5, 9.5 * 34 / agency.supportEmail.length) } : {}]}>{agency.supportEmail}</Text> : null}
            </View>
          </View>
          {coverPhoto ? <Image src={coverPhoto} style={s.coverPhoto} /> : null}
        </View>
        <View style={s.footerCenter}>
          {trust.map((t, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center' }}>
              {i > 0 && <Text style={s.footerDim}>•</Text>}
              <Text style={s.footerText}>{t}</Text>
            </View>
          ))}
        </View>
      </Page>

      {/* ── CONTENT ── */}
      <Page size="A4" style={s.page}>
        {/* Itinerary — city-grouped, date-pill timeline */}
        {groups.length > 0 && (
          <View style={s.section}>
            {groups.map((g, gi) => (
              <View key={`${g.city}-${gi}`}>
                {g.blocks.map((b, bi) => (
                  <View key={`${b.date}-${b.dayNo}`} wrap={false}>
                    {gi === 0 && bi === 0 && <Text style={s.h1}>Itinerary</Text>}
                    {bi === 0 && <Text style={s.cityHead}>{g.city}</Text>}
                    <View style={s.dayRow}>
                      <View style={s.pillCol}>
                        <View style={s.datePill}><Text style={s.datePillText}>{pillDay(b.date)}</Text></View>
                        {bi < g.blocks.length - 1 && <View style={s.connector} />}
                      </View>
                      <View style={s.dayLines}>
                        {b.lines.map((l, li) => (
                          <Text key={li} style={s.lineText}>
                            <Text style={s.lineWhen}>{li === 0 ? `Day ${b.dayNo} · ` : ''}{l.when}</Text>
                            <Text style={s.lineBody}> - {l.text}</Text>
                            {l.indicative ? <Text style={s.lineFlag}>  (indicative price)</Text> : null}
                          </Text>
                        ))}
                      </View>
                    </View>
                  </View>
                ))}
                {g.bridge && (
                  <View style={s.bridgeRow} wrap={false}>
                    <View style={s.bridgePill}><PdfIcon name="car" size={10} color={iconInk} /></View>
                    <Text style={s.bridgeText}>{g.bridge}</Text>
                  </View>
                )}
              </View>
            ))}
          </View>
        )}

        {/* Hotels — open rows, no per-hotel prices (price lives on cover + How to Book) */}
        {hotelCount > 0 && (
          <View style={s.section}>
            {hotelStays.map((d, i) => {
              const h = d.stay!.hotel;
              const hThumb = images && h.thumb?.startsWith('data:image/') ? h.thumb : null;
              const opt = h.roomOptions?.find((o) => o.rateKey && o.rateKey === h.rateKey);
              const freeUntil = [...(opt?.cancellationPolicies ?? [])].map((c) => c.from).sort()[0];
              const last = i === hotelStays.length - 1;
              return (
                <View key={`${d.cityCode}-${i}`} wrap={false}>
                  {i === 0 && <Text style={s.h1}>Hotels</Text>}
                  <View style={s.hotelRow}>
                    <View style={s.hotelInfo}>
                      {/* Stars sit on the kicker line: next to a long wrapped name they collide with it. */}
                      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Text style={s.hotelKicker}>{d.nights}N STAY IN {d.cityName.toUpperCase()}</Text>
                        {h.stars > 0 && (
                          <View style={{ flexDirection: 'row', marginLeft: 8 }}>
                            {Array.from({ length: h.stars }).map((_, k) => (
                              <View key={k} style={{ width: 5, height: 5, borderRadius: 2.5, backgroundColor: STAR_GOLD, marginRight: 2 }} />
                            ))}
                          </View>
                        )}
                      </View>
                      <Text style={[s.hotelName, { marginTop: 5 }]}>{pdfText(h.name)}</Text>
                      {h.address ? <Text style={s.hotelMeta}>{pdfText(h.address)}</Text> : null}
                      <Text style={s.hotelMeta}>{rooms > 1 ? `${rooms} × ` : ''}{pdfText(h.room.name)} · {calDate(d.stay!.checkIn)} to {calDate(d.stay!.checkOut)}</Text>
                      <View style={s.iconLine}>
                        <PdfIcon name="meal" size={9} color={BODY} />
                        <Text style={s.iconText}>{h.mealPlan}{h.refundable ? (freeUntil ? `   ·   Free cancellation until ${calDate(freeUntil)}` : '   ·   Refundable') : '   ·   Non-refundable'}</Text>
                      </View>
                      {indicative.hotel(h) ? <Text style={s.flag}>INDICATIVE PRICE</Text> : null}
                    </View>
                    {hThumb ? <View style={s.hotelPhoto}><Image src={hThumb} style={s.hotelImg} /></View> : null}
                  </View>
                  {last && (
                    <View style={s.ctaBanner}>
                      <View style={{ flex: 1, marginRight: 10 }}>
                        <Text style={s.ctaTitle}>Hotel prices change often</Text>
                        <Text style={s.ctaSub}>Rooms and prices are confirmed only when {agency.name} books them.</Text>
                      </View>
                      {canAccept ? <Link src={shareUrl!} style={s.ctaBtn}>View trip</Link> : null}
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        )}

        {/* Flights (quoted, ticketed by the agency) + ground transfers */}
        {(it.flights || transfers.length > 0) && (
          <View style={s.section}>
            <Text style={s.h1} minPresenceAhead={90}>{it.flights ? 'Flights & transfers' : 'Transfers'}</Text>
            {it.flights && <FlightBlock s={s} iconInk={iconInk} leg={it.flights} label="Outbound flight" agencyName={agency.name} />}
            {it.flights?.return && <FlightBlock s={s} iconInk={iconInk} leg={it.flights.return} label="Return flight" agencyName={agency.name} />}
            {transfers.map(({ date, t }, i) => (
              <View key={i} style={s.xferBlock} wrap={false}>
                <View style={s.xferHead}>
                  <View style={s.xferIcon}><PdfIcon name="car" size={13} color={iconInk} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.xferTitle}>{pdfText(t.kind === 'rental' ? `Car with driver from ${t.fromName} (${t.toName})` : `${t.fromName} to ${t.toName}`)}</Text>
                    <Text style={s.xferSub}>{calDate(date)}{t.vehicle ? `  •  ${vehicleLabel(t.vehicle)}` : ''}{t.kind && t.kind !== 'rental' ? `  •  ${transferKindLabel(t.kind)}` : ''}</Text>
                    {indicative.transfer(t) ? <Text style={s.flag}>INDICATIVE PRICE</Text> : null}
                  </View>
                </View>
              </View>
            ))}
          </View>
        )}

        {/* Visa — only what is included (information; no fee unless the agency set one) */}
        {includedVisas.length > 0 && (
          <View style={s.section}>
            <Text style={s.h1} minPresenceAhead={60}>Visa</Text>
            {includedVisas.map((v) => (
              <View key={v.countryCode} wrap={false} style={{ marginTop: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}><PdfIcon name="passport" size={12} color={iconInk} /><Text style={s.docName}>{visaTitle(v.country)}</Text></View>
                <Text style={s.docText}>{visaDetail(v.description)}</Text>
              </View>
            ))}
          </View>
        )}

        {/* What's included / not included */}
        <View style={s.section} wrap={false}>
          <Text style={s.h1}>What&apos;s included</Text>
          <View style={s.twoCol}>
            <View style={s.col}><Bullets s={s} items={included.length ? included : ['The services listed in this itinerary']} /></View>
            <View style={s.col}>
              <Text style={[s.h2, { marginTop: 0 }]}>Not included</Text>
              <Bullets s={s} items={excluded} />
            </View>
          </View>
        </View>

        {terms.map((t) => (
          <View key={t.title} style={{ marginBottom: 14 }}>
            <Text style={s.h2} minPresenceAhead={40}>{t.title}</Text>
            <Text style={s.termsText}>{pdfText(t.text)}</Text>
          </View>
        ))}

        {/* How to Book — short, so it always moves to the next page as a whole */}
        <View style={s.section} wrap={false}>
          <Text style={s.h1}>How to book</Text>
          {taxIncluded && tax.breakdown && (
            <>
              <View style={s.payRow}><Text style={s.payLabel}>Price before tax</Text><Text style={s.payValue}>{money(it.pricePaise - tax.gstPaise - tax.tcsPaise)}</Text></View>
              {tax.gstPaise > 0 && <View style={s.payRow}><Text style={s.payLabel}>GST{tax.gstPct ? ` (${tax.gstPct}%)` : ''}</Text><Text style={s.payValue}>{money(tax.gstPaise)}</Text></View>}
              {tax.tcsPaise > 0 && <View style={s.payRow}><Text style={s.payLabel}>TCS{tax.tcsPct ? ` (${tax.tcsPct}%)` : ''}</Text><Text style={s.payValue}>{money(tax.tcsPaise)}</Text></View>}
            </>
          )}
          <View style={s.payRow}><Text style={s.payTotalLabel}>Total ({pax})</Text><Text style={s.payTotalValue}>{money(it.pricePaise)}</Text></View>
          <View style={[s.payRow, { borderBottom: 'none' }]}><Text style={s.payLabel}>{perPerson.label}</Text><Text style={s.payValue}>{money(perPerson.value)}</Text></View>
          <View style={s.btnRow}>
            {agency.supportEmail ? <Link src={`mailto:${agency.supportEmail}?subject=${encodeURIComponent(`Trip ${code}`)}`} style={s.btnOutline}>Talk to us</Link> : null}
            {canAccept ? <Link src={shareUrl!} style={s.btnSolid}>View &amp; accept online</Link> : null}
          </View>
          <Text style={s.note}>
            {expired ? `This quote expired on ${formatDateIST(validUntil)}. Ask ${agency.name} for a fresh quote.` : `This quote is valid until ${formatDateIST(validUntil)}.`}
            {canAccept ? ' Accept online to tell us to go ahead; prices are confirmed at the time of booking.' : ''}
            {taxIncluded ? (tax.breakdown ? '' : ` The total includes ${taxNames}.`) : ` ${DEFAULT_TAX_NOTE}`}
            {anyIndicative ? ' Lines marked indicative price are estimates and will be confirmed before booking.' : ''}
            {fxNote ? ` ${fxNote}` : ''}
            {agency.supportPhone ? ` Questions? Call ${agency.supportPhone}.` : ''}
          </Text>
          {issuer.length > 0 && <Text style={s.issuer}>{issuer.join('  ·  ')}</Text>}
        </View>

        <View style={s.footerBar} fixed>
          <Text style={[s.footerText, { opacity: 0.9, flex: 1, marginRight: 12 }]}>{footerLeftText.length > 90 ? `${footerLeftText.slice(0, 89)}…` : footerLeftText}</Text>
          {/* Cover is uncounted — content pages read Page 1..N of N. */}
          <Text style={s.footerBold} render={({ pageNumber, totalPages }) => `Page ${pageNumber - 1} of ${totalPages - 1}`} />
        </View>
      </Page>
    </Document>
  );
}

type Leg = NonNullable<Itinerary['flights']>;
function FlightBlock({ s, iconInk, leg, label, agencyName }: { s: any; iconInk: string; leg: Pick<Leg, 'segments' | 'cabin'>; label: string; agencyName: string }) {
  const first = leg.segments[0];
  const last = leg.segments[leg.segments.length - 1];
  if (!first || !last) return null;
  const stops = leg.segments.length - 1;
  const via = stops > 0 ? `via ${leg.segments.slice(0, -1).map((x) => x.toIATA).join(', ')}` : 'Direct flight';
  return (
    <View style={s.xferBlock} wrap={false}>
      <View style={s.xferHead}>
        <View style={s.xferIcon}><PdfIcon name="plane" size={13} color={iconInk} /></View>
        <View style={{ flex: 1 }}>
          <Text style={s.xferTitle}>{first.fromIATA} to {last.toIATA}</Text>
          <Text style={s.xferSub}>{label}  •  {calDate(first.departureAt)}  •  {first.airlineName}  •  {via}{leg.cabin ? `  •  ${cabinLabel(leg.cabin)}` : ''}</Text>
        </View>
      </View>
      {leg.segments.map((seg, i) => (
        <Text key={i} style={s.segLine}>
          {seg.airlineCode} {seg.flightNumber}  ·  {seg.fromIATA} {seg.departureAt.slice(11, 16)} to {seg.toIATA} {seg.arrivalAt.slice(11, 16)}  ·  {pillDay(seg.departureAt)}{seg.arrivalAt.slice(0, 10) !== seg.departureAt.slice(0, 10) ? ` (arrives ${pillDay(seg.arrivalAt)})` : ''}
        </Text>
      ))}
      <Text style={[s.segLine, { color: MUTE }]}>To be ticketed by {agencyName} after you confirm.</Text>
    </View>
  );
}
