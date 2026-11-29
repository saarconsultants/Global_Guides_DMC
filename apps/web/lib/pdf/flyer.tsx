// One-page branded flyer for a published template, in the agency's brand.
// Price = the template's starting price with the agency's markup, in the agency's display currency,
// worded with the template's price note. Rendered with @react-pdf/renderer on the server.

import './fonts';
import { Document, Page, View, Text, StyleSheet, Image, Link } from '@react-pdf/renderer';
import { formatMoneyCode } from '@/lib/money';
import { regionLabel } from '@/lib/labels';
import { INK, onColor, inkFor, isRasterLogo, pdfText } from './common';
import type { PdfAgency } from './proposal';

export interface FlyerInput {
  agency: PdfAgency;
  template: {
    title: string;
    blurb: string;
    region: string;
    category: string;
    totalNights: number;
    destinations: { cityCode: string; cityName: string; nights: number }[];
    priceNote: string;
  };
  /** Starting price per person with the agency markup, INR paise; null or 0 hides the price box. */
  pricePaise: number | null;
  currency?: string;
  rate?: number;
  /** Hero photo as a data URL (PNG/JPEG), or null. */
  hero?: string | null;
  /** Day-by-day highlights from the template's day plan, e.g. "Day 2 · Paris - Louvre Museum". */
  days?: string[];
}

const MAX_CITIES = 8;   // keeps the flyer on one page
const MAX_DAYS = { withPhoto: 5, noPhoto: 11 };
const MAX_BLURB = 280;  // printed length; the admin form caps it too
/** A long title or blurb, or many cities, leaves less room for the day plan on the one page. */
const crowded = (t: { title: string; blurb: string; destinations: unknown[] }) => t.blurb.length > 200 || t.title.length > 60 || t.destinations.length > 6;

const styles = (primary: string, accent: string) => {
  const onBand = onColor(primary);
  // Accent text on the band only when it reads (light accent on a dark band).
  const bandAccent = onBand === '#FFFFFF' && onColor(accent) === INK ? accent : onBand;
  const ink = inkFor(primary);
  return StyleSheet.create({
    page: { padding: 0, fontFamily: 'Helvetica', color: '#0F172A' },
    hero: { backgroundColor: primary, color: onBand, padding: 36, paddingBottom: 26 },
    logoPlate: { alignSelf: 'flex-start', backgroundColor: '#FFFFFF', borderRadius: 6, paddingVertical: 5, paddingHorizontal: 8, marginBottom: 14 },
    logo: { height: 30, maxWidth: 150, objectFit: 'contain' },
    wordmark: { fontSize: 15, fontFamily: 'Helvetica-Bold', color: onBand, marginBottom: 14 },
    eyebrow: { color: bandAccent, fontSize: 9, letterSpacing: 2, textTransform: 'uppercase', fontFamily: 'Helvetica-Bold' },
    title: { fontSize: 30, fontFamily: 'Helvetica-Bold', marginTop: 8, lineHeight: 1.12, color: onBand },
    italic: { fontStyle: 'italic', color: bandAccent, marginTop: 4, fontSize: 12 },
    tagsRow: { flexDirection: 'row', gap: 6, marginTop: 16 },
    tag: { fontSize: 8, paddingVertical: 3, paddingHorizontal: 8, borderRadius: 99, color: onColor(accent), backgroundColor: accent, fontFamily: 'Helvetica-Bold' },
    photo: { width: '100%', height: 210, objectFit: 'cover' },
    body: { padding: 36, paddingTop: 22, flexGrow: 1 },
    sectionLabel: { color: ink, fontSize: 8, letterSpacing: 1.5, textTransform: 'uppercase', fontFamily: 'Helvetica-Bold', marginBottom: 6 },
    blurb: { fontSize: 12, lineHeight: 1.55, color: '#1F2937', marginBottom: 18 },
    citiesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 18 },
    cityChip: { borderLeft: `3 solid ${primary}`, paddingLeft: 8, paddingVertical: 4, paddingRight: 12 },
    cityName: { fontSize: 13, fontFamily: 'Helvetica-Bold', color: '#0F172A' },
    cityMeta: { fontSize: 9, color: '#64748B', marginTop: 1 },
    dayLine: { fontSize: 9.5, color: '#334155', marginBottom: 3, lineHeight: 1.35 },
    dayNo: { fontFamily: 'Helvetica-Bold', color: ink },
    priceBox: { marginTop: 'auto', padding: 18, borderRadius: 10, backgroundColor: '#F8FAFC', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    priceLabel: { fontSize: 8, color: '#64748B', textTransform: 'uppercase', letterSpacing: 1, fontFamily: 'Helvetica-Bold' },
    price: { fontSize: 26, color: ink, fontFamily: 'Helvetica-Bold', marginTop: 2 },
    small: { fontSize: 9, color: '#64748B', marginTop: 2 },
    ctaCol: { alignItems: 'flex-end', marginLeft: 12, maxWidth: 220 },
    cta: { backgroundColor: primary, color: onBand, paddingVertical: 10, paddingHorizontal: 18, borderRadius: 6, fontSize: 11, fontFamily: 'Helvetica-Bold', textDecoration: 'none' },
    ctaSub: { fontSize: 8.5, color: '#475569', marginTop: 5, textAlign: 'right' },
    footer: { padding: 24, paddingTop: 14, paddingBottom: 18, backgroundColor: '#0F172A', color: '#E5E9F0', fontSize: 9, lineHeight: 1.5 },
    footerName: { color: '#FFFFFF', fontSize: 12, fontFamily: 'Helvetica-Bold', marginBottom: 4 },
  });
};

// Convenience builder so route handlers (route.ts) don't need JSX
export function buildFlyer(input: FlyerInput) {
  return <FlyerPdf {...input} />;
}

export function FlyerPdf({ agency, template, pricePaise, currency = 'INR', rate = 1, hero, days = [] }: FlyerInput) {
  const primary = agency.primaryColor || '#630909';
  const accent = agency.accentColor || '#FFBA06';
  const s = styles(primary, accent);
  const tight = crowded(template);
  const cities = template.destinations.slice(0, tight ? 6 : MAX_CITIES);
  const more = template.destinations.length - cities.length;
  const phone = agency.supportPhone?.replace(/[^\d+]/g, '') ?? '';
  const cta = phone.replace(/\D/g, '').length >= 8 ? `https://wa.me/${phone.replace(/\D/g, '')}` : agency.supportEmail ? `mailto:${agency.supportEmail}?subject=${encodeURIComponent(template.title)}` : null;
  const maxDays = tight ? (hero ? 0 : 5) : hero ? MAX_DAYS.withPhoto : MAX_DAYS.noPhoto;
  const blurb = template.blurb.length > MAX_BLURB ? `${template.blurb.slice(0, MAX_BLURB - 1).trimEnd()}…` : template.blurb;
  const shownDays = days.slice(0, maxDays);
  const category = template.category.charAt(0) + template.category.slice(1).toLowerCase();

  return (
    <Document author={agency.name} title={`${template.title} · ${agency.name}`} language="en-IN">
      <Page size="A4" style={s.page}>
        <View style={s.hero}>
          {isRasterLogo(agency.logoUrl)
            ? <View style={s.logoPlate}><Image src={agency.logoUrl!} style={s.logo} /></View>
            : <Text style={s.wordmark}>{agency.name}</Text>}
          <Text style={s.eyebrow}>Curated trip</Text>
          <Text style={template.title.length > 60 ? [s.title, { fontSize: 23 }] : s.title}>{pdfText(template.title)}</Text>
          {agency.tagline ? <Text style={s.italic}>{agency.tagline}</Text> : null}
          <View style={s.tagsRow}>
            <Text style={s.tag}>{regionLabel(template.region)}</Text>
            <Text style={s.tag}>{category}</Text>
            <Text style={s.tag}>{template.totalNights} night{template.totalNights !== 1 ? 's' : ''}</Text>
          </View>
        </View>
        {hero ? <Image src={hero} style={tight ? [s.photo, { height: 140 }] : s.photo} /> : null}

        <View style={s.body}>
          <Text style={s.sectionLabel}>Why this trip</Text>
          <Text style={s.blurb}>{pdfText(blurb)}</Text>

          <Text style={s.sectionLabel}>Where you&apos;ll go</Text>
          <View style={s.citiesRow}>
            {cities.map((d, i) => (
              <View key={i} style={s.cityChip}>
                <Text style={s.cityName}>{d.cityName}</Text>
                <Text style={s.cityMeta}>{d.nights} night{d.nights !== 1 ? 's' : ''}</Text>
              </View>
            ))}
            {more > 0 && <View style={s.cityChip}><Text style={s.cityName}>+{more} more</Text></View>}
          </View>

          {shownDays.length > 0 && (
            <View style={{ marginBottom: 16 }}>
              <Text style={s.sectionLabel}>Day by day</Text>
              {shownDays.map((d, i) => {
                const [no, ...rest] = d.split(' · ');
                return <Text key={i} style={s.dayLine}><Text style={s.dayNo}>{no}</Text>{rest.length ? ` · ${pdfText(rest.join(' · '))}` : ''}</Text>;
              })}
              {days.length > shownDays.length && <Text style={s.dayLine}>…and {days.length - shownDays.length} more day{days.length - shownDays.length !== 1 ? 's' : ''}</Text>}
            </View>
          )}

          <View style={s.priceBox} wrap={false}>
            {pricePaise && pricePaise > 0 ? (
              <View style={{ flex: 1 }}>
                <Text style={s.priceLabel}>Starting from</Text>
                <Text style={s.price}>{formatMoneyCode(pricePaise, currency, rate)}</Text>
                <Text style={s.small}>{pdfText(template.priceNote)}</Text>
                <Text style={s.small}>Indicative price, confirmed when you book.</Text>
              </View>
            ) : (
              <View style={{ flex: 1 }}><Text style={s.blurb}>Ask us for a price for your dates.</Text></View>
            )}
            <View style={s.ctaCol}>
              {cta ? <Link src={cta} style={s.cta}>Talk to us today</Link> : <Text style={s.cta}>Talk to us today</Text>}
              {(agency.supportPhone || agency.supportEmail) && <Text style={s.ctaSub}>{agency.supportPhone ?? agency.supportEmail}</Text>}
            </View>
          </View>
        </View>

        <View style={s.footer} wrap={false}>
          <Text style={s.footerName}>{agency.name}</Text>
          {agency.supportEmail || agency.supportPhone || agency.website ? (
            <Text>{[agency.supportEmail, agency.supportPhone, agency.website].filter(Boolean).join('  ·  ')}</Text>
          ) : null}
          {agency.footerText ? <Text style={{ marginTop: 4 }}>{pdfText(agency.footerText)}</Text> : null}
        </View>
      </Page>
    </Document>
  );
}
