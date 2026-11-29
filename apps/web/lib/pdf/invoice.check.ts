// Self-check for tax-invoice issuance against the LOCAL database: numbering is atomic, one invoice
// per proposal (also under concurrent clicks), re-download returns the same invoice, and the
// GSTIN/rate, status, look-only and counsellor rules hold. Creates a throwaway agency and removes it.
// Run: cd apps/web && ../../node_modules/.bin/tsx lib/pdf/invoice.check.ts
import assert from 'node:assert/strict';
import { db } from '@/lib/db/client';
import { getOrIssueInvoice, renderInvoicePdf, PdfError } from './documents';

const tag = `chk${Date.now().toString(36)}`;
const status = async (p: Promise<unknown>) => { try { await p; return 200; } catch (e) { if (e instanceof PdfError) return e.status; throw e; } };

(async () => {
  if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? '')) throw new Error('Refusing to run: DATABASE_URL is not a local database.');
  const agency = await db.agency.create({ data: { code: `T${tag}`, slug: tag, name: 'Invoice Check Travels', gstin: '27ABCDE1234F1Z5', gstPct: 5, tcsPct: 5, invoicePrefix: 'TST-' } });
  const mk = (s: string) => db.proposal.create({ data: {
    code: `${tag}-${s}`, agencyId: agency.id, name: 'Paris 5N', travelDate: new Date('2026-12-10'), nationality: 'IN',
    travelers: JSON.stringify({ rooms: [{ adults: 2, children: 0 }] }), destinations: JSON.stringify([{ cityCode: 'PAR', cityName: 'Paris', nights: 5 }]),
    days: '[]', visa: '[]', insurance: '{}', pricePaise: 100000n, pricePerAdultPaise: 50000n, netCostPaise: 80000n,
    shareToken: `${tag}-${s}`, status: s === 'draft' ? 'DRAFT' : 'ACCEPTED', ownerUserId: null,
  } });
  try {
    const [p1, p2, draft] = [await mk('a'), await mk('b'), await mk('draft')];
    const owner = { role: 'AGENCY_OWNER', userId: 'u-owner', agencyId: agency.id, impersonating: false } as any;
    const book = (proposalId: string, data: { status?: string; isTest?: boolean } = {}) => db.booking.create({ data: { agencyId: agency.id, proposalId, status: 'CONFIRMED', ...data } });

    // Accepted but not booked, only a cancelled booking, or only a TEST booking: no invoice, no number used.
    assert.equal(await status(getOrIssueInvoice(owner, p1.id)), 409);
    const cancelled = await book(p1.id, { status: 'CANCELLED' });
    assert.equal(await status(getOrIssueInvoice(owner, p1.id)), 409);
    const test = await book(p1.id, { isTest: true });
    assert.equal(await status(getOrIssueInvoice(owner, p1.id)), 409);
    assert.equal((await db.agency.findUniqueOrThrow({ where: { id: agency.id } })).invoiceSeq, 0);
    await db.booking.deleteMany({ where: { id: { in: [cancelled.id, test.id] } } });
    await book(p1.id); await book(p2.id); await book(draft.id);

    // Three clicks at once: one invoice, one number used.
    const many = await Promise.all([getOrIssueInvoice(owner, p1.id), getOrIssueInvoice(owner, p1.id), getOrIssueInvoice(owner, p1.id)]);
    assert.equal(new Set(many.map((i) => i.id)).size, 1);
    assert.equal(many[0]!.number, 'TST-0001');
    assert.equal((await db.agency.findUniqueOrThrow({ where: { id: agency.id } })).invoiceSeq, 1);
    assert.equal(await db.invoice.count({ where: { proposalId: p1.id } }), 1);
    assert.equal(many[0]!.totalPaise, 110250n);   // 5% GST + 5% TCS on top of a pre-tax quote

    // Re-download: same invoice, even after the agency changes its rates.
    await db.agency.update({ where: { id: agency.id }, data: { gstPct: 18 } });
    const again = await getOrIssueInvoice(owner, p1.id);
    assert.equal(again.id, many[0]!.id);
    assert.equal(again.snapshotJson, many[0]!.snapshotJson);

    assert.equal((await getOrIssueInvoice(owner, p2.id)).number, 'TST-0002');
    assert.equal(await status(getOrIssueInvoice(owner, draft.id)), 409);                                   // not accepted yet
    assert.equal(await status(getOrIssueInvoice({ ...owner, impersonating: true }, p1.id)), 200);         // viewing an issued one is fine
    await db.proposal.update({ where: { id: draft.id }, data: { status: 'BOOKED' } });
    assert.equal(await status(getOrIssueInvoice({ ...owner, impersonating: true }, draft.id)), 403);      // issuing is a write
    assert.equal(await status(getOrIssueInvoice({ ...owner, role: 'COUNSELLOR', userId: 'u-other' }, p1.id)), 404); // not their proposal
    await db.agency.update({ where: { id: agency.id }, data: { gstPct: 0 } });
    assert.equal(await status(getOrIssueInvoice(owner, draft.id)), 409);                                   // tax invoices off

    const file = await renderInvoicePdf(again, agency, 'http://localhost:3105');
    assert.equal(file.buffer.subarray(0, 4).toString(), '%PDF');
    assert.equal(file.filename, 'Invoice-TST-0001.pdf');
    console.log('invoice issuance checks passed');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    const ps = await db.proposal.findMany({ where: { agencyId: agency.id }, select: { id: true } });
    await db.invoice.deleteMany({ where: { agencyId: agency.id } });
    await db.booking.deleteMany({ where: { agencyId: agency.id } });
    await db.idempotencyKey.deleteMany({ where: { key: { in: ps.map((p) => `invoice:${p.id}`) } } });
    await db.proposal.deleteMany({ where: { agencyId: agency.id } });
    await db.agency.delete({ where: { id: agency.id } });
    process.exit(process.exitCode ?? 0);
  }
})().catch((e) => { console.error(e); process.exit(1); });
