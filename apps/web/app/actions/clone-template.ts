'use server';
import { db } from '@/lib/db/client';
import { requirePermission } from '@/lib/auth/permissions';
import { redirect } from 'next/navigation';

/**
 * "Use this package": open the New trip form with the package's cities and nights filled in, so the
 * agent sets the real dates, travellers and home city, and the trip is priced and saved like any other
 * (lib/db/proposals.ts saveProposal). Only published packages can be used.
 */
export async function cloneAndRedirectAction(templateId: string) {
  await requirePermission('trip.build');
  const tpl = await db.itineraryTemplate.findFirst({ where: { id: templateId, published: true }, select: { id: true, destinations: true, category: true } });
  if (!tpl) redirect('/suggested');
  let dests: Array<{ cityCode?: string; nights?: number }> = [];
  try { dests = JSON.parse(tpl.destinations); } catch { /* unreadable package: open an empty form */ }
  const rows = (Array.isArray(dests) ? dests : []).filter((d) => typeof d?.cityCode === 'string' && d.cityCode);
  const q = new URLSearchParams({
    dest: rows.map((d) => d.cityCode).join(','),
    nights: rows.map((d) => (Number.isInteger(d.nights) && d.nights! > 0 ? d.nights : 2)).join(','),
  });
  q.set('tpl', tpl.id);   // its day-by-day text is used when the trip is built
  if (tpl.category === 'LUXURY') q.set('stars', '5');
  else if (tpl.category === 'FAMILY') q.set('stars', '4');
  redirect(`/itinerary/new?${q}`);
}
