// GET /api/export/statement?from=YYYY-MM-DD&to=YYYY-MM-DD — the wallet statement as CSV (India days).
// No dates = the whole history. Every row in the range (no cap), opening and closing balance, and the
// balance after each movement, so the file reconciles with the wallet. Owner and ops (wallet.view).
import { NextResponse } from 'next/server';
import { routePermission } from '@/lib/auth/permissions';
import { walletStatement, istDay } from '@/lib/db/wallet';
import { csvFromRows } from '@/lib/csv';
import { todayIST } from '@/lib/format';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const rupees = (paise: bigint) => Number(paise) / 100;
const istDateTime = (d: Date) => new Date(d.getTime() + 19_800_000).toISOString().slice(0, 16).replace('T', ' ');

export async function GET(req: Request) {
  const actor = await routePermission('wallet.view');
  if (actor instanceof Response) return actor;
  const sp = new URL(req.url).searchParams;
  const fromText = sp.get('from') ?? undefined, toText = sp.get('to') ?? undefined;
  const st = await walletStatement({ from: istDay(fromText), to: istDay(toText, true), take: null });

  const headers = ['Date (IST)', 'Type', 'Reference', 'Note', 'Amount (INR)', 'Balance (INR)'];
  const rows: unknown[][] = [
    ['', '', '', 'Opening balance', '', rupees(st.openingPaise ?? 0n)],
    ...[...st.rows].reverse().map((t) => [
      istDateTime(t.createdAt), t.type, t.ref ?? '', t.note ?? '',
      (t.type === 'DEBIT' ? -1 : 1) * rupees(t.amountPaise), rupees(t.balanceAfterPaise),
    ]),
    ['', '', '', 'Closing balance', '', rupees(st.closingPaise)],
  ];
  const range = istDay(fromText) || istDay(toText, true) ? `-${fromText ?? 'start'}-to-${toText ?? todayIST()}` : `-${todayIST()}`;

  return new NextResponse(csvFromRows(headers, rows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="account-statement-${actor.agency?.code ?? 'agency'}${range}.csv"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
