'use server';
// Admin › Contracts: import offline supplier contracts (JSON converted from the PDFs), check them,
// make them live in search, take them offline, delete them. Every change is in the admin audit log.
// Rates are confidential: they live only in the database, never in the repository.

import { revalidatePath } from 'next/cache';
import { db } from '@/lib/db/client';
import { requireSuperAdmin } from '@/lib/auth/ctx';
import { adminAudit } from '@/lib/db/audit';
import { contractSchema } from '@/lib/contracts/schema';
import { forgetContracts } from '@/lib/contracts/store';
import { priceStay, type StayOption } from '@/lib/contracts/price';
import { todayIST } from '@/lib/format';

export type ContractResult = { ok: true; message: string } | { ok: false; error: string };

async function admin() {
  const actor = await requireSuperAdmin();
  if (actor.impersonating) throw new Error('Stop viewing as an agency first.');
  return actor;
}

/** One converted contract file. Same resort, markets, title and end date as an existing one: replaced, back to Draft. */
export async function importContractAction(fileName: string, text: string): Promise<ContractResult> {
  let actor;
  try { actor = await admin(); } catch (e: any) { return { ok: false, error: e.message }; }
  if (text.length > 900_000) return { ok: false, error: `${fileName}: file too large.` };
  let json: unknown;
  try { json = JSON.parse(text); } catch { return { ok: false, error: `${fileName}: not valid JSON.` }; }
  const p = contractSchema.safeParse(json);
  if (!p.success) return { ok: false, error: `${fileName}: ${p.error.issues.slice(0, 3).map((i) => `${i.path.join('.') || 'file'} ${i.message}`).join('; ')}` };
  const c = p.data;
  const row = {
    resortName: c.resort.name, supplier: c.supplier, title: c.title ?? null, markets: c.markets.join(','),
    stayFrom: c.stayWindow.from, stayTo: c.stayWindow.to, bookTo: c.bookingWindow.to ?? null,
    status: 'DRAFT', data: JSON.stringify(c), sourceFiles: c.sourceFiles.join(', '), flagCount: c.reviewFlags.length,
    checkedById: null, checkedAt: null,
  };
  const same = await db.rateContract.findFirst({ where: { resortName: row.resortName, markets: row.markets, stayTo: row.stayTo, title: row.title }, select: { id: true } });
  const saved = same ? await db.rateContract.update({ where: { id: same.id }, data: row }) : await db.rateContract.create({ data: row });
  await adminAudit(actor, { action: same ? 'contract.reimport' : 'contract.import', reason: `${c.resort.name} · ${row.markets} · to ${row.stayTo}`, meta: { id: saved.id, file: fileName } });
  forgetContracts();
  revalidatePath('/admin/contracts');
  return { ok: true, message: `${c.resort.name} (${row.markets}) ${same ? 'replaced' : 'added'} as Draft.` };
}

export async function setContractStatusAction(id: string, status: 'LIVE' | 'OFF'): Promise<ContractResult> {
  let actor;
  try { actor = await admin(); } catch (e: any) { return { ok: false, error: e.message }; }
  const c = await db.rateContract.findUnique({ where: { id }, select: { resortName: true, markets: true, stayTo: true } });
  if (!c) return { ok: false, error: 'Contract not found.' };
  if (status === 'LIVE' && c.stayTo < todayIST()) return { ok: false, error: 'This contract has ended.' };
  await db.rateContract.update({ where: { id }, data: { status, ...(status === 'LIVE' ? { checkedById: actor.userId, checkedAt: new Date() } : {}) } });
  await adminAudit(actor, { action: status === 'LIVE' ? 'contract.live' : 'contract.off', reason: `${c.resortName} · ${c.markets}`, meta: { id } });
  forgetContracts();
  revalidatePath('/admin/contracts');
  revalidatePath(`/admin/contracts/${id}`);
  return { ok: true, message: status === 'LIVE' ? 'Live: agents can now find and book it.' : 'Offline: hidden from search.' };
}

export async function deleteContractAction(id: string): Promise<ContractResult> {
  let actor;
  try { actor = await admin(); } catch (e: any) { return { ok: false, error: e.message }; }
  const c = await db.rateContract.findUnique({ where: { id }, select: { resortName: true, markets: true } });
  if (!c) return { ok: false, error: 'Contract not found.' };
  await db.rateContract.delete({ where: { id } });
  await adminAudit(actor, { action: 'contract.delete', reason: `${c.resortName} · ${c.markets}`, meta: { id } });
  forgetContracts();
  revalidatePath('/admin/contracts');
  return { ok: true, message: 'Deleted.' };
}

/** Price tester on the review page (works on Drafts too). */
export async function testContractPriceAction(id: string, input: { checkIn: string; checkOut: string; adults: number; childAges: number[]; rooms: number; today?: string }):
  Promise<{ ok: true; options: StayOption[] } | { ok: false; error: string }> {
  try { await admin(); } catch (e: any) { return { ok: false, error: e.message }; }
  const row = await db.rateContract.findUnique({ where: { id }, select: { data: true } });
  if (!row) return { ok: false, error: 'Contract not found.' };
  const c = contractSchema.parse(JSON.parse(row.data));
  const one = { adults: Math.min(9, Math.max(1, input.adults | 0)), childAges: input.childAges.slice(0, 4).map((a) => Math.min(17, Math.max(0, a | 0))) };
  const r = priceStay(c, { checkIn: input.checkIn, checkOut: input.checkOut, rooms: Array.from({ length: Math.min(4, Math.max(1, input.rooms | 0)) }, () => one), today: input.today || todayIST() });
  return r.ok ? { ok: true, options: r.options.slice(0, 40) } : { ok: false, error: r.reason };
}

export type { StayOption };
