// POST /api/ai-trip → full AI-architected itinerary (route → fetch → select → assemble), streamed as
// NDJSON: {type:'stage',stage,detail} … then {type:'done',…} or {type:'error',error}.
// A route handler (not a server action) so it gets a 60s budget; lib/ai/trip-architect keeps every
// step inside it. Builds are rate-limited per agent and per agency (each costs AI credit and supplier calls).

import { NextResponse } from 'next/server';
import { routePermission } from '@/lib/auth/permissions';
import { hit } from '@/lib/rate-limit';
import { aiEnabled, aiKeyError } from '@/lib/ai/openrouter';
import { architectTrip, type ArchitectInput } from '@/lib/ai/trip-architect';
import { requestedCityCodes } from '@/lib/ai/suggest-itinerary';
import { todayIST } from '@/lib/format';
import { scaleItinerary } from '@/lib/itinerary/sell-view';
import { counsellorSellPcts } from '@/lib/search/sell-markups';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_CITIES = 8;
const PER_AGENT = { limit: 6, windowSec: 600 };        // builds per agent per 10 minutes
const PER_AGENCY = { limit: 100, windowSec: 86_400 };  // builds per agency per day

export async function POST(req: Request) {
  const actor = await routePermission('trip.build');
  if (actor instanceof Response) return actor;
  // No AI key is not fatal: the architect falls back to the typed city order and default hotels.
  if (!aiEnabled()) console.warn('[ai-trip]', aiKeyError());

  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: 'Bad request.' }, { status: 400 }); }

  const destinationsText = String(body?.destinationsText ?? '').trim().slice(0, 300);
  const totalNights = parseInt(String(body?.totalNights ?? ''), 10);
  const departureDate = String(body?.departureDate ?? '').trim();
  const adults = Math.min(9, Math.max(1, parseInt(String(body?.adults ?? '2'), 10) || 2));
  const children = Math.min(6, Math.max(0, parseInt(String(body?.children ?? '0'), 10) || 0));
  if (!destinationsText) return NextResponse.json({ ok: false, error: 'Enter at least one destination.' }, { status: 400 });
  if (requestedCityCodes(destinationsText).length > MAX_CITIES) return NextResponse.json({ ok: false, error: `Plan up to ${MAX_CITIES} cities in one trip.` }, { status: 400 });
  if (!Number.isFinite(totalNights) || totalNights < 2 || totalNights > 21) return NextResponse.json({ ok: false, error: 'Nights must be between 2 and 21.' }, { status: 400 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(departureDate) || departureDate <= todayIST()) {
    return NextResponse.json({ ok: false, error: 'Pick a departure date from tomorrow onwards.' }, { status: 400 });
  }
  const roomsRaw = parseInt(String(body?.rooms ?? ''), 10);
  const rooms = Number.isFinite(roomsRaw) ? Math.min(Math.min(5, adults), Math.max(1, roomsRaw)) : Math.min(5, Math.ceil(adults / 2));
  const agesIn: unknown[] = Array.isArray(body?.childAges) ? body.childAges : [];
  const childAges = Array.from({ length: children }, (_, i) => {
    const n = parseInt(String(agesIn[i] ?? ''), 10);
    return Number.isFinite(n) ? Math.min(17, Math.max(0, n)) : 8;
  });

  const tooMany = "You have built several trips in a short time. Please wait a few minutes and try again.";
  if (!(await hit(`ai:user:${actor.userId}`, PER_AGENT.limit, PER_AGENT.windowSec)).ok) return NextResponse.json({ ok: false, error: tooMany }, { status: 429 });
  if (!(await hit(`ai:agency:${actor.agencyId}`, PER_AGENCY.limit, PER_AGENCY.windowSec)).ok) {
    return NextResponse.json({ ok: false, error: 'Your agency has reached today\'s limit for AI trip builds. Build the trip manually, or try again tomorrow.' }, { status: 429 });
  }

  const input: ArchitectInput = {
    destinationsText,
    totalNights,
    departureDate,
    adults,
    children,
    rooms,
    childAges,
    originIATA: typeof body?.originIATA === 'string' && /^[A-Za-z]{3}$/.test(body.originIATA) ? body.originIATA.toUpperCase() : undefined,
    cabin: ['ECONOMY', 'PREMIUM_ECONOMY', 'BUSINESS', 'FIRST'].includes(body?.cabin) ? body.cabin : 'ECONOMY',
    budget: ['standard', 'premium', 'luxury'].includes(body?.budget) ? body.budget : undefined,
    notes: typeof body?.notes === 'string' ? body.notes.slice(0, 500) : undefined,
  };

  // Cancel (agent pressed Cancel or closed the tab) stops the pipeline between stages and cuts AI calls.
  // Best effort: supplier calls already in flight finish on their own.
  const cancel = new AbortController();
  req.signal.addEventListener('abort', () => cancel.abort(), { once: true });
  const enc = new TextEncoder();
  const t0 = Date.now();
  const stream = new ReadableStream({
    async start(ctrl) {
      const send = (o: unknown) => { try { ctrl.enqueue(enc.encode(JSON.stringify(o) + '\n')); } catch { /* closed */ } };
      try {
        const result = await architectTrip(input, (p) => send({ type: 'stage', ...p }), cancel.signal);
        console.info('[ai-trip] built agency=%s user=%s cities=%d ms=%d ai=%s', actor.agencyId, actor.userId, result.itinerary.destinations.length, Date.now() - t0, result.aiUsed);
        const { aiUsed: _ai, ...out } = result;
        // Counsellors get customer-level prices only (lib/itinerary/sell-view).
        const pcts = await counsellorSellPcts(actor);
        if (pcts) out.itinerary = scaleItinerary(out.itinerary, pcts, 'up');
        send({ type: 'done', ...out });
      } catch (e: any) {
        if (cancel.signal.aborted) { console.info('[ai-trip] cancelled agency=%s user=%s ms=%d', actor.agencyId, actor.userId, Date.now() - t0); return; }
        console.error('[ai-trip]', e);
        send({ type: 'error', error: friendly(e) });
      } finally {
        try { ctrl.close(); } catch { /* closed */ }
      }
    },
    cancel() { cancel.abort(); },
  });
  return new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' } });
}

/** Agent-facing message: validation-style errors pass through, everything else is generic. */
function friendly(e: any): string {
  const m = String(e?.message ?? '');
  if (/recognise those destinations|unsupported cities|couldn.t find a hotel|^Pick between|^Each city needs|^Each room needs|listed twice in a row/i.test(m)) return m;
  return "We couldn't build this trip just now. Please try again in a minute.";
}
