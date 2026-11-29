// POST /api/activity-times { activityId, optionId, ticketId, quantity, date }
// Start times for a Leamigo activity that needs one, priced for the party.
// `times` is empty when the supplier takes any start time (`anyTime: true`).

import { NextResponse } from 'next/server';
import { getActor } from '@/lib/auth/ctx';
import { activityAvailability, inrRatesFor, isLive } from '@gg/leamigo';
import { upBy } from '@/lib/itinerary/sell-view';
import { counsellorSellPcts } from '@/lib/search/sell-markups';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  // The proxy only checks that a cookie exists; this re-checks the user (removed staff, suspended agency).
  const actor = await getActor();
  if (!actor) return NextResponse.json({ ok: false, error: 'Your session has ended. Please sign in again.' }, { status: 401 });
  const b = await req.json().catch(() => null);
  const activityId = Number(b?.activityId), optionId = Number(b?.optionId), quantity = Math.max(1, Number(b?.quantity) || 1);
  if (!activityId || !optionId || !/^\d{4}-\d{2}-\d{2}$/.test(b?.date ?? '')) return NextResponse.json({ ok: false, error: 'Missing activity or date.' }, { status: 400 });
  if (!isLive()) return NextResponse.json({ ok: false, error: 'Live activities are not connected.' });
  try {
    const [av, rates, pcts] = await Promise.all([activityAvailability(activityId, optionId, b.date), inrRatesFor(), counsellorSellPcts(actor)]);
    // Counsellors get customer-level prices only (lib/itinerary/sell-view): applied per ticket line, like the trip's own prices.
    const fx = pcts ? (minor: number, cur: string) => { const p = rates(minor, cur); return p === null ? null : upBy(pcts.ACTIVITY)(p); } : rates;
    if (!av.available) return NextResponse.json({ ok: true, available: false, times: [], anyTime: false });
    const times = av.timeslots.map((t) => {
      const tk = t.tickets.find((k) => k.id === String(b.ticketId)) ?? (t.tickets.length === 1 ? t.tickets[0] : undefined);
      const unitMinor = tk?.priceMinor ?? t.priceMinor;
      const cur = tk?.currency ?? t.currency;
      // Adults and children on different tickets: add up each line's own price.
      const lines: Array<{ ticketId: string; quantity: number }> = Array.isArray(b.lines) ? b.lines : [];
      const lineTotal = lines.length > 1
        ? lines.reduce<number | null>((sum, l) => {
            const k = t.tickets.find((x) => x.id === String(l.ticketId));
            const p = k?.priceMinor !== undefined && k.currency ? fx(Math.round(k.priceMinor * l.quantity), k.currency) : null;
            return sum === null || p === null ? null : sum + p;
          }, 0)
        : undefined;
      const pricePaise = lineTotal !== undefined ? lineTotal : unitMinor !== undefined && cur ? fx(Math.round(unitMinor * quantity), cur) : null;
      return {
        start: t.start, end: t.end,
        available: t.available && (t.capacity === null || t.capacity >= quantity),
        seatsLeft: t.capacity,
        ticketId: tk?.id ?? null,
        pricePaise,
      };
    });
    // Name, email and phone are answered at booking; anything else the agent should know about.
    const questions = av.requiredFields.filter((f) => f.required && !/name|e-?mail|phone|mobile/i.test(`${f.id} ${f.name}`)).map((f) => f.name);
    // Every slot too small for the party (or closed) reads as sold out, so the picker explains it.
    return NextResponse.json({ ok: true, available: times.length === 0 || times.some((t) => t.available), times, anyTime: times.length === 0, capacity: av.capacity, questions });
  } catch (e: any) {
    console.error('[activity-times]', e?.message);
    return NextResponse.json({ ok: false, error: "Start times couldn't load. Try again in a minute." });
  }
}
