// Simple GST tax invoice. Rendered only from the stored Invoice.snapshotJson, so a re-download
// always prints exactly what was issued. Amounts in INR (an Indian tax document).

import './fonts';
import { Document, Page, View, Text, StyleSheet, Image } from '@react-pdf/renderer';
import { formatMoneyCode } from '@/lib/money';
import { formatDateIST, formatTripDate } from '@/lib/format';
import { inkFor, isRasterLogo, pdfText } from './common';

export interface InvoiceParty { name: string; gstin?: string | null; pan?: string | null; address?: string | null; stateCode?: string | null; email?: string | null; phone?: string | null }

export interface InvoiceSnapshot {
  number: string;
  issuedAt: string;                       // ISO
  seller: InvoiceParty & { tradeName: string; website?: string | null };
  buyer: InvoiceParty;
  proposalCode: string;
  bookingCode?: string | null;
  tripName: string;
  travelDate: string;                     // YYYY-MM-DD
  travellers: string;
  description: string;
  sellPaise: number;                      // value of the package before tax
  gstBasis: 'TOTAL' | 'MARKUP';
  taxablePaise: number;                   // what GST is charged on
  gstPct: number;
  gstPaise: number;
  cgstPaise: number; sgstPaise: number; igstPaise: number;
  tcsPct: number;
  tcsPaise: number;
  totalPaise: number;
  placeOfSupply?: string | null;          // state code
  paymentTermsText?: string | null;
  primaryColor?: string | null;
}

const inr = (p: number) => formatMoneyCode(p, 'INR', 1);

export function buildInvoicePdf(snap: InvoiceSnapshot, logoUrl?: string | null) {
  const ink = inkFor(snap.primaryColor || '#630909');
  const s = StyleSheet.create({
    page: { padding: 40, paddingBottom: 56, fontFamily: 'Helvetica', fontSize: 9.5, color: '#0F172A' },
    head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: `2 solid ${ink}`, paddingBottom: 12 },
    logo: { height: 30, maxWidth: 150, objectFit: 'contain', objectPosition: 'left', alignSelf: 'flex-start', marginBottom: 6 },
    seller: { flex: 1, marginRight: 16 },
    name: { fontSize: 13, fontFamily: 'Helvetica-Bold', color: ink },
    line: { fontSize: 8.5, color: '#475569', marginTop: 2, lineHeight: 1.4 },
    titleBox: { alignItems: 'flex-end' },
    title: { fontSize: 16, fontFamily: 'Helvetica-Bold', color: '#0F172A' },
    meta: { fontSize: 9, color: '#334155', marginTop: 3, textAlign: 'right' },
    parties: { flexDirection: 'row', marginTop: 16 },
    party: { flex: 1, border: '1 solid #E2E8F0', borderRadius: 4, padding: 10, marginRight: 8 },
    label: { fontSize: 7, color: '#64748B', letterSpacing: 1, textTransform: 'uppercase', fontFamily: 'Helvetica-Bold', marginBottom: 4 },
    bold: { fontFamily: 'Helvetica-Bold' },
    table: { marginTop: 18, border: '1 solid #E2E8F0', borderRadius: 4 },
    tr: { flexDirection: 'row', borderBottom: '1 solid #EEF2F6', paddingVertical: 7, paddingHorizontal: 10 },
    th: { backgroundColor: '#F8FAFC' },
    cDesc: { flex: 1, marginRight: 10 },
    cAmt: { width: 120, textAlign: 'right' },
    total: { flexDirection: 'row', paddingVertical: 9, paddingHorizontal: 10 },
    note: { fontSize: 8.5, color: '#475569', marginTop: 14, lineHeight: 1.5 },
    footer: { position: 'absolute', bottom: 20, left: 40, right: 40, fontSize: 7.5, color: '#94A3B8', borderTop: '1 solid #E2E8F0', paddingTop: 5, flexDirection: 'row', justifyContent: 'space-between' },
  });
  const party = (p: InvoiceParty) => [p.address, p.gstin && `GSTIN ${p.gstin}`, p.pan && `PAN ${p.pan}`, p.stateCode && `State code ${p.stateCode}`, [p.email, p.phone].filter(Boolean).join(' · ')].filter(Boolean) as string[];
  const rows: Array<[string, number]> = [[snap.description, snap.sellPaise]];
  // On the MARKUP basis GST is charged on the service charge only: say so on each GST line.
  const on = snap.gstBasis === 'MARKUP' ? ` on service charge of ${inr(snap.taxablePaise)}` : '';
  if (snap.cgstPaise) rows.push([`CGST (${snap.gstPct / 2}%${on})`, snap.cgstPaise]);
  if (snap.sgstPaise) rows.push([`SGST (${snap.gstPct / 2}%${on})`, snap.sgstPaise]);
  if (snap.igstPaise) rows.push([`IGST (${snap.gstPct}%${on})`, snap.igstPaise]);
  if (snap.tcsPaise) rows.push([`TCS (${snap.tcsPct}%)`, snap.tcsPaise]);

  return (
    <Document author={snap.seller.tradeName} title={`Tax invoice ${snap.number}`} language="en-IN">
      <Page size="A4" style={s.page}>
        <View style={s.head}>
          <View style={s.seller}>
            {isRasterLogo(logoUrl) ? <Image src={logoUrl!} style={s.logo} /> : null}
            <Text style={s.name}>{pdfText(snap.seller.name)}</Text>
            {snap.seller.name !== snap.seller.tradeName ? <Text style={s.line}>Trading as {pdfText(snap.seller.tradeName)}</Text> : null}
            {party(snap.seller).map((l, i) => <Text key={i} style={s.line}>{pdfText(l)}</Text>)}
            {snap.seller.website ? <Text style={s.line}>{snap.seller.website}</Text> : null}
          </View>
          <View style={s.titleBox}>
            <Text style={s.title}>TAX INVOICE</Text>
            <Text style={s.meta}>Invoice no. <Text style={s.bold}>{snap.number}</Text></Text>
            <Text style={s.meta}>Date {formatDateIST(snap.issuedAt)}</Text>
            {snap.placeOfSupply ? <Text style={s.meta}>Place of supply: state code {snap.placeOfSupply}</Text> : null}
          </View>
        </View>

        <View style={s.parties}>
          <View style={s.party}>
            <Text style={s.label}>Billed to</Text>
            <Text style={s.bold}>{pdfText(snap.buyer.name)}</Text>
            {party(snap.buyer).map((l, i) => <Text key={i} style={s.line}>{pdfText(l)}</Text>)}
          </View>
          <View style={[s.party, { marginRight: 0 }]}>
            <Text style={s.label}>Trip</Text>
            <Text style={s.bold}>{pdfText(snap.tripName)}</Text>
            <Text style={s.line}>Travel from {formatTripDate(snap.travelDate)} · {snap.travellers}</Text>
            <Text style={s.line}>Proposal {snap.proposalCode}{snap.bookingCode ? ` · Booking ${snap.bookingCode}` : ''}</Text>
          </View>
        </View>

        <View style={s.table}>
          <View style={[s.tr, s.th]}><Text style={[s.cDesc, s.bold]}>Description</Text><Text style={[s.cAmt, s.bold]}>Amount</Text></View>
          {rows.map(([d, a], i) => <View key={i} style={s.tr}><Text style={s.cDesc}>{pdfText(d)}</Text><Text style={s.cAmt}>{inr(a)}</Text></View>)}
          <View style={s.total}><Text style={[s.cDesc, s.bold, { fontSize: 11 }]}>Total</Text><Text style={[s.cAmt, s.bold, { fontSize: 11 }]}>{inr(snap.totalPaise)}</Text></View>
        </View>

        {snap.paymentTermsText ? <Text style={s.note}>Payment terms: {pdfText(snap.paymentTermsText)}</Text> : null}
        <View style={{ marginTop: 36, alignItems: 'flex-end' }} wrap={false}>
          <Text style={s.line}>For {pdfText(snap.seller.name)}</Text>
          <Text style={[s.line, { marginTop: 28 }]}>Authorised signatory</Text>
        </View>

        <View style={s.footer} fixed>
          <Text>{pdfText(snap.seller.name)}{snap.seller.gstin ? ` · GSTIN ${snap.seller.gstin}` : ''}</Text>
          <Text render={({ pageNumber, totalPages }) => `${snap.number} · ${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
