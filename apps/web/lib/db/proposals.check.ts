// Self-check for proposal rules: tax, validity, customer responses, day text, commission basis, brand contrast.
// Needs the local database (it creates and then deletes its own test rows).
// Run from apps/web: ../../node_modules/.bin/tsx lib/db/proposals.check.ts
import assert from 'node:assert';
import { db } from './client';
import { agencyTaxSettings, isOverseasTrip, quoteValidUntil, proposalValidUntil, genCode, tripChanged } from './proposals';
import { responseState, recordProposalAcceptance, recordProposalDecline, recordProposalChangeRequest, latestVersionToken } from './share';
import { commissionBasis } from './commissions';
import { customerDayText, stayFreeUntil, vehicleLabel } from '@/lib/itinerary/display';
import { textOn, contrastRatio, readableBrand } from '@/app/p/public-page';

const DAY = 86_400_000;
delete process.env.RESEND_API_KEY;   // the response checks notify staff: never email real people from a self-check

(async () => {
  // ── Tax: only with a GSTIN and a non-zero rate ──
  assert.equal(agencyTaxSettings({ gstin: null, gstPct: 5, gstBasis: 'TOTAL', tcsPct: 0 }), null);
  assert.equal(agencyTaxSettings({ gstin: '27ABCDE1234F1Z5', gstPct: 0, gstBasis: 'TOTAL', tcsPct: 0 }), null);
  assert.deepEqual(agencyTaxSettings({ gstin: '27ABCDE1234F1Z5', gstPct: 5, gstBasis: 'MARKUP', tcsPct: 0 }), { gstPct: 5, gstBasis: 'MARKUP', tcsPct: 0 });
  const dom = { destinations: [{ cityCode: 'GOI', cityName: 'Goa', nights: 2 }], intake: { destinations: [{ cityCode: 'GOI', cityName: 'Goa', countryCode: 'IN', nights: 2 }] } } as any;
  const abroad = { destinations: [{ cityCode: 'GOI', cityName: 'Goa', nights: 2 }, { cityCode: 'PAR', cityName: 'Paris', nights: 2 }], intake: { destinations: [] } } as any;
  assert.equal(isOverseasTrip(dom), false);
  assert.equal(isOverseasTrip(abroad), true);

  // ── Validity ──
  const t0 = new Date('2026-11-01T10:00:00Z');
  assert.equal(quoteValidUntil(7, t0).toISOString(), '2026-11-08T10:00:00.000Z');
  assert.equal(quoteValidUntil(0, t0).getTime() - t0.getTime(), DAY);   // at least a day
  assert.equal(proposalValidUntil({ validUntil: null, createdAt: t0 }, 3).toISOString(), '2026-11-04T10:00:00.000Z');
  const stored = new Date('2026-12-01T00:00:00Z');
  assert.equal(proposalValidUntil({ validUntil: stored, createdAt: t0 }, 3), stored);
  assert.match(genCode(), /^GG-\d{6}$/);

  // ── Response state ──
  const future = new Date(Date.now() + 30 * DAY);
  const base = { status: 'SENT', validUntil: new Date(Date.now() + DAY), createdAt: new Date(), travelDate: future, agency: { status: 'ACTIVE', quoteValidityDays: 7 } };
  assert.equal(responseState(base), 'open');
  assert.equal(responseState({ ...base, validUntil: new Date(Date.now() - 1000) }), 'expired');
  assert.equal(responseState({ ...base, travelDate: new Date('2020-01-01') }), 'expired');
  assert.equal(responseState({ ...base, status: 'SUPERSEDED' }), 'superseded');
  assert.equal(responseState({ ...base, status: 'BOOKED' }), 'accepted');
  assert.equal(responseState({ ...base, status: 'DECLINED' }), 'declined');
  assert.equal(responseState({ ...base, agency: { status: 'SUSPENDED', quoteValidityDays: 7 } }), 'unavailable');

  // ── Customer day text never promises what the trip does not include ──
  const arrival = { type: 'arrival', cityName: 'Paris', narrative: 'Take the stress out of arrival with a private transfer from Paris CDG to your hotel.' };
  assert.equal(customerDayText({ ...arrival, inclusions: [{ kind: 'transfer', transfer: { vehicle: 'PRIVATE' } }] }), arrival.narrative);
  assert.match(customerDayText({ ...arrival, inclusions: [{ kind: 'transfer', transfer: { vehicle: 'SHARED' } }] }), /shared transfer/);
  assert.equal(customerDayText({ ...arrival, inclusions: [{ kind: 'transfer', transfer: {} }] }), arrival.narrative);   // unknown class: unchanged
  assert.equal(customerDayText({ ...arrival, inclusions: [] }), 'Arrive in Paris and check in at your hotel.');
  const dep = { type: 'departure', cityName: 'Paris', narrative: 'After breakfast you will be transferred to Paris CDG to catch your return flight back home.' };
  assert.equal(customerDayText({ ...dep, inclusions: [{ kind: 'transfer', transfer: { vehicle: 'PRIVATE' } }] }, { mealPlan: 'Breakfast Included' }), dep.narrative);
  assert.match(customerDayText({ ...dep, inclusions: [{ kind: 'transfer', transfer: { vehicle: 'PRIVATE' } }] }, { mealPlan: 'Room Only' }), /^Today you will be transferred/);
  assert.equal(customerDayText({ ...dep, inclusions: [] }, { mealPlan: 'Room Only' }), 'Check out of your hotel in time for your return flight home.');
  assert.match(customerDayText({ type: 'stay', narrative: 'x Use morning, afternoon and evening slots y', cityName: 'Rome' }), /free day in Rome/);
  assert.equal(vehicleLabel('SHARED'), 'Shared');

  // ── Free cancellation deadline comes from the chosen rate, never "until check-in" ──
  const h = { rateKey: 'R2', room: { name: 'Double' }, mealPlan: 'RO', roomOptions: [
    { roomName: 'Double', board: 'RO', rateKey: 'R1', cancellationPolicies: [{ from: '2099-01-02T23:59:00+01:00' }] },
    { roomName: 'Double', board: 'RO', rateKey: 'R2', cancellationPolicies: [{ from: '2099-03-05T12:00:00+01:00' }, { from: '2099-03-01T23:59:00+01:00' }] },
  ] };
  assert.equal(stayFreeUntil(h), '01 Mar, 23:59');
  assert.equal(stayFreeUntil({ ...h, rateKey: 'R1' }, Date.parse('2099-06-01')), null);   // deadline passed
  assert.equal(stayFreeUntil({ ...h, roomOptions: [] }), null);

  // ── Commission basis ──
  const pr = { netCostPaise: 100_000n, markupPaise: 15_000n };
  assert.equal(commissionBasis(40_000n, 'NET', pr), 40_000n);
  assert.equal(commissionBasis(40_000n, 'MARKUP', pr), 6_000n);
  assert.equal(commissionBasis(40_000n, 'TOTAL', pr), 46_000n);
  assert.equal(commissionBasis(40_000n, 'TOTAL', { netCostPaise: 0n, markupPaise: 0n }), 0n);

  // ── Brand text colour ──
  assert.equal(textOn('#0369A1'), '#ffffff');
  assert.equal(textOn('#FFE066'), '#081428');
  assert.equal(textOn('nonsense'), '#ffffff');
  assert.ok(Math.abs(contrastRatio('#FFFFFF', '#000000') - 21) < 0.01);
  assert.equal(readableBrand('#0369A1', '#000000'), '#0369A1');            // already readable: unchanged
  assert.equal(readableBrand('#FFE066', '#000000'), '#FFE066');            // light: ink text reads fine
  assert.equal(readableBrand('not-a-colour', '#0369A1'), '#0369A1');
  for (const mid of ['#E07A00', '#3BA55C', '#8A8A8A', '#FF4D4D']) {        // mid tones get darkened until text reads
    const c = readableBrand(mid, '#000000');
    assert.ok(contrastRatio(c, textOn(c)) >= 4.5, `${mid} -> ${c}`);
  }

  // ── Re-saving an accepted quote reopens it only when the trip or price changed ──
  const row = { pricePaise: 100n, travelers: '{"rooms":[{"adults":2}]}', destinations: '[1]', days: '[2]', flights: null, visa: '[]', insurance: '{}', nationality: 'IN', travelDate: new Date('2026-12-10T00:00:00Z') };
  const same = { name: 'x', travelDate: new Date('2026-12-10'), nationality: 'IN', travelers: '{"rooms":[{"adults":2}],"leavingFromName":"Pune"}', destinations: '[1]', days: '[2]', flights: null, visa: '[]', insurance: '{}' };
  assert.equal(tripChanged(row, same, 100n), false);                      // new intake fields alone are not a change
  assert.equal(tripChanged(row, same, 101n), true);
  assert.equal(tripChanged(row, { ...same, days: '[3]' }, 100n), true);
  assert.equal(tripChanged(row, { ...same, travelers: '{"rooms":[{"adults":3}]}' }, 100n), true);
  assert.equal(tripChanged(row, { ...same, travelDate: new Date('2026-12-11') }, 100n), true);

  // ── Customer responses against the database ──
  const agency = await db.agency.findFirst({ where: { status: 'ACTIVE' }, select: { id: true } });
  assert.ok(agency, 'needs a seeded agency');
  const tag = `selfcheck-${Date.now()}`;
  const mk = (status: string, extra: Record<string, unknown> = {}) => db.proposal.create({ data: {
    code: genCode(), agencyId: agency.id, name: tag, travelDate: future, nationality: 'IN', travelers: '{"rooms":[{"adults":2,"children":0}]}',
    destinations: '[]', days: '[]', visa: '[]', insurance: '{}', pricePaise: 100_000n, pricePerAdultPaise: 50_000n,
    shareToken: `${tag}-${Math.random().toString(36).slice(2)}`, status, validUntil: new Date(Date.now() + DAY), ...extra,
  } });
  try {
    const open = await mk('SENT');
    assert.equal(await recordProposalAcceptance(open.shareToken), true);
    assert.equal((await db.proposal.findUnique({ where: { id: open.id } }))!.status, 'ACCEPTED');
    assert.equal(await recordProposalAcceptance(open.shareToken), true);   // idempotent
    assert.equal(await recordProposalDecline(open.shareToken), 'closed');  // accepted cannot be declined by the customer

    const expired = await mk('VIEWED', { validUntil: new Date(Date.now() - DAY) });
    assert.equal(await recordProposalAcceptance(expired.shareToken), 'expired');
    assert.equal(await recordProposalChangeRequest(expired.shareToken, 'New dates please'), true);   // asking for a fresh quote is fine

    const latest = await mk('DRAFT');
    const old = await mk('SUPERSEDED', { supersededById: latest.id });
    const oldest = await mk('SUPERSEDED', { supersededById: old.id });
    assert.equal(await recordProposalAcceptance(old.shareToken), 'closed');
    assert.equal((await db.proposal.findUnique({ where: { id: old.id } }))!.status, 'SUPERSEDED');
    assert.equal(await latestVersionToken(oldest), latest.shareToken);

    const declined = await mk('SENT');
    assert.equal(await recordProposalDecline(declined.shareToken, 'Dates changed'), true);
    const d = (await db.proposal.findUnique({ where: { id: declined.id } }))!;
    assert.equal(d.status, 'DECLINED'); assert.equal(d.declineReason, 'Dates changed'); assert.ok(d.declinedAt);
    assert.equal(await recordProposalAcceptance(declined.shareToken), 'closed');

    assert.equal(await recordProposalAcceptance('no-such-token'), 'not_found');

    // A change request on a proposal with no lead keeps the whole message on a new lead.
    const noLead = await mk('SENT');
    const longMsg = 'Please change the hotel. '.repeat(40);
    assert.equal(await recordProposalChangeRequest(noLead.shareToken, longMsg), true);
    const withLead = (await db.proposal.findUnique({ where: { id: noLead.id }, select: { leadId: true } }))!;
    assert.ok(withLead.leadId);
    const note = await db.leadNote.findFirst({ where: { leadId: withLead.leadId! } });
    assert.ok(note?.body.endsWith(longMsg));
    assert.equal(await recordProposalChangeRequest(noLead.shareToken, 'And one more thing'), true);
    assert.equal((await db.proposal.findUnique({ where: { id: noLead.id }, select: { leadId: true } }))!.leadId, withLead.leadId);   // same lead reused
  } finally {
    const rows = await db.proposal.findMany({ where: { name: tag }, select: { code: true, leadId: true } });
    const leadIds = rows.map((r) => r.leadId).filter((x): x is string => !!x);
    await db.notification.deleteMany({ where: { agencyId: agency.id, OR: rows.map((r) => ({ title: { contains: r.code } })) } });
    await db.emailLog.deleteMany({ where: { OR: rows.map((r) => ({ subject: { contains: r.code } })) } });
    await db.proposal.deleteMany({ where: { name: tag } });
    if (leadIds.length) await db.lead.deleteMany({ where: { id: { in: leadIds } } });
    await db.$disconnect();
  }
  console.log('proposals self-check passed');
})().catch((e) => { console.error(e); process.exit(1); });
