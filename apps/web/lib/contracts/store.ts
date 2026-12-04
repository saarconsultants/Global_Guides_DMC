// Server-only: live offline contracts (Admin › Contracts) as hotels in search, and the price check at booking.
// One hotel card per resort; its rooms are every room × meal plan × transfer across the resort's
// live contracts that the guest's nationality may book. Prices are the contract's net USD in rupees.

import { db } from '@/lib/db/client';
import { inrRatesFor } from '@gg/leamigo';
import { childAgesFor } from '@gg/hotelbeds';
import { todayIST } from '@/lib/format';
import type { Hotel, Room, StarRating } from '@/lib/itinerary/types';
import { contractSchema, type Contract } from './schema';
import { priceStay, type StayOption } from './price';
import { marketAllows } from './markets';

export const CONTRACT_PREFIX = 'CR-';
export const ON_REQUEST = 'Contract rate · On request: the resort confirms within 48 hours';

export const resortSlug = (name: string) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

type Live = { id: string; cityCode: string; contract: Contract };
let cache: { at: number; rows: Live[] } | null = null;

/** LIVE contracts still in date. Cached for a minute; Admin changes call forgetContracts(). */
export async function liveContracts(): Promise<Live[]> {
  if (cache && Date.now() - cache.at < 60_000) return cache.rows;
  const rows = await db.rateContract.findMany({ where: { status: 'LIVE', stayTo: { gte: todayIST() } }, select: { id: true, cityCode: true, data: true } });
  const out: Live[] = [];
  for (const r of rows) {
    const p = contractSchema.safeParse(JSON.parse(r.data));
    if (p.success) out.push({ id: r.id, cityCode: r.cityCode, contract: p.data });
    else console.error('[contracts] unreadable live contract', r.id);
  }
  cache = { at: Date.now(), rows: out };
  return out;
}
export const forgetContracts = () => { cache = null; };

const partyOf = (rooms: Room[]) => rooms.map((r) => ({ adults: r.adults, childAges: childAgesFor(r) }));
const boardOf = (o: StayOption) => (o.transfer ? `${o.mealLabel} · ${o.transfer}` : o.mealLabel);
export const rateKeyOf = (contractId: string, o: StayOption) => [contractId, o.roomCode, o.mealPlan, o.transfer ?? ''].join('|');

/** Contract resorts for a city and stay, priced. Empty when there are none or rupee rates can't load. */
export async function searchContractHotels(input: { cityCode: string; checkIn: string; checkOut: string; rooms: Room[]; nationality?: string }): Promise<Hotel[]> {
  const live = (await liveContracts()).filter((l) => l.cityCode === input.cityCode && marketAllows(l.contract.markets, input.nationality));
  if (!live.length) return [];
  const fx = await inrRatesFor();
  const toPaise = (usd: number) => fx(Math.round(usd * 100), 'USD');
  const today = todayIST();
  const byResort = new Map<string, { c: Contract; options: NonNullable<Hotel['roomOptions']> }>();
  for (const l of live) {
    const r = priceStay(l.contract, { checkIn: input.checkIn, checkOut: input.checkOut, rooms: partyOf(input.rooms), today });
    if (!r.ok) continue;
    const slug = resortSlug(l.contract.resort.name);
    const entry = byResort.get(slug) ?? { c: l.contract, options: [] };
    for (const o of r.options) {
      const total = toPaise(o.totalUsd);
      if (total === null) return []; // no USD rate: show nothing rather than a wrong price
      entry.options.push({
        roomName: o.roomName, board: boardOf(o), refundable: false, totalPaise: total, pricePerNightPaise: Math.round(total / o.nights),
        rateKey: rateKeyOf(l.id, o), promotions: [{ name: ON_REQUEST }, ...(o.offer ? [{ name: o.offer }] : [])],
      });
    }
    byResort.set(slug, entry);
  }
  const hotels: Hotel[] = [];
  for (const [slug, { c, options }] of byResort) {
    // Same room and board from two contracts (e.g. India and All Market): keep the cheaper.
    const best = new Map<string, (typeof options)[number]>();
    for (const o of options) { const k = `${o.roomName}|${o.board}`; if (!best.has(k) || best.get(k)!.totalPaise > o.totalPaise) best.set(k, o); }
    const sorted = [...best.values()].sort((a, b) => a.totalPaise - b.totalPaise);
    const top = sorted[0]!;
    hotels.push({
      id: `${CONTRACT_PREFIX}${slug}`, name: c.resort.name, stars: Math.min(5, Math.max(3, c.resort.stars ?? 5)) as StarRating,
      address: [c.resort.location, 'Maldives'].filter(Boolean).join(', '), cityCode: input.cityCode,
      refundable: false, mealPlan: top.board, pricePerNightPaise: top.pricePerNightPaise,
      room: { name: top.roomName, bedConfig: '' }, rateKey: top.rateKey, roomOptions: sorted,
    });
  }
  return hotels.sort((a, b) => a.pricePerNightPaise - b.pricePerNightPaise);
}

/** Re-price one chosen contract rate for booking. */
export async function priceContractRate(rateKey: string, q: { checkIn: string; checkOut: string; rooms: Room[]; nationality?: string }):
  Promise<{ ok: true; id: string; contract: Contract; option: StayOption; totalPaise: number } | { ok: false; reason: string }> {
  const [id, room, plan, transfer = ''] = rateKey.split('|');
  const l = (await liveContracts()).find((x) => x.id === id);
  if (!l) return { ok: false, reason: 'This contract rate is no longer offered. Choose the room again.' };
  if (!marketAllows(l.contract.markets, q.nationality)) return { ok: false, reason: 'This rate is not offered for the guest’s nationality. Choose the room again.' };
  const r = priceStay(l.contract, { checkIn: q.checkIn, checkOut: q.checkOut, rooms: partyOf(q.rooms), today: todayIST() });
  if (!r.ok) return { ok: false, reason: r.reason };
  const option = r.options.find((o) => o.roomCode === room && o.mealPlan === plan && (o.transfer ?? '') === transfer);
  if (!option) return { ok: false, reason: 'This room is no longer offered for these dates. Choose the room again.' };
  const totalPaise = (await inrRatesFor())(Math.round(option.totalUsd * 100), 'USD');
  if (totalPaise === null) return { ok: false, reason: 'Currency rates could not load. Try again in a minute.' };
  return { ok: true, id: l.id, contract: l.contract, option, totalPaise };
}
