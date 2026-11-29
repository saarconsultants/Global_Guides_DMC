// GET /api/activity-cities?q= — cities in the supplier's full directory (~157k, "LM-<id>") matching
// what the agent typed, minus our own catalogue cities (those are listed by the search form itself).

import { NextResponse } from 'next/server';
import { matchesCity, searchLeamigoCityDirectory } from '@gg/leamigo';
import { getActor } from '@/lib/auth/ctx';
import { CITIES } from '@/lib/cities';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: Request) {
  if (!(await getActor())) return NextResponse.json({ ok: false, error: 'Please sign in.' }, { status: 401 });
  // The catalogue list ships with the page (lib/cities); this only searches the supplier's directory.
  const q = new URL(req.url).searchParams.get('q')?.trim();
  if (!q) return NextResponse.json({ ok: false, error: 'Type a city name.' }, { status: 400 });
  const rows = await searchLeamigoCityDirectory(q).catch(() => []);
  const cities = rows
    .filter((r) => !CITIES.some((k) => matchesCity(r, k.name, k.countryCode)))
    .map((r) => ({ code: `LM-${r.id}`, name: r.name, country: r.country.split(',')[0]! }));
  return NextResponse.json({ ok: true, cities });
}
