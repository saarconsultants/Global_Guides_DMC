import { SUPPORT_EMAIL, SUPPORT_PHONE_LABEL } from '@/lib/contact';
import { Card, CardContent } from '@/components/ui/card';
import { Pill } from '@/components/ui/pill';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { Button, ButtonLink } from '@/components/ui/button';
import { getWalletBalance, getCreditLimit, walletStatement, walletTxnsThisMonth, istDay, STATEMENT_PAGE_ROWS } from '@/lib/db/wallet';
import { formatDateTimeIST, todayIST } from '@/lib/format';
import { formatINR } from '@/lib/utils';
import { statusLabel } from '@/lib/labels';
import { Wallet, Download, Receipt } from 'lucide-react';
import { RechargeButton } from '@/components/wallet/recharge-button';
import { requireAgency } from '@/lib/auth/ctx';
import { can, denyReason } from '@/lib/auth/permissions';
import { razorpayEnabled, walletBankDetails } from '@/lib/flags';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Wallet & statement' };

export default async function StatementPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const actor = await requireAgency();
  if (!can(actor.role, 'wallet.view')) {
    return (
      <div className="shell py-8 lg:py-10 space-y-6">
        <PageHeader title="Wallet & statement" />
        <EmptyState icon={<Wallet className="w-7 h-7" />} title="Wallet is for the owner and ops" body="Only the agency owner and ops can see the wallet and statement. Ask them if you need a figure." />
      </div>
    );
  }
  // The wallet is kept in rupees: show it in rupees whatever display currency the agency sells in.
  const fmt = formatINR;
  const sp = await searchParams;
  const from = istDay(sp.from) ? sp.from : undefined, to = istDay(sp.to) ? sp.to : undefined;
  const [balance, creditLimit, st, thisMonth] = await Promise.all([getWalletBalance(), getCreditLimit(), walletStatement({ from: istDay(from), to: istDay(to, true) }), walletTxnsThisMonth()]);
  const txns = st.rows;
  const range = new URLSearchParams({ ...(from && { from }), ...(to && { to }) }).toString();
  const bank = walletBankDetails();
  const canTopUp = denyReason(actor, 'wallet.topup') === null;
  const online = canTopUp && razorpayEnabled();

  return (
    <div className="shell py-8 lg:py-10 space-y-6">
      <PageHeader
        title="Wallet & statement"
        description="Wallet ledger and booking-level debits. Top up to enable instant bookings."
        actions={
          <>
            <ButtonLink href={`/api/export/statement${range ? `?${range}` : ''}`} external variant="secondary" className="gap-1.5"><Download className="w-4 h-4" />Export CSV</ButtonLink>
            {canTopUp && <RechargeButton info={{ bank, online, canTopUp }} />}
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3 items-start">
        <div className="lg:col-span-2 rounded-lg bg-ink text-white shadow-sm overflow-hidden flex flex-col lg:flex-row">
          <div className="flex-1 px-6 py-6">
            <p className="label text-white/70 inline-flex items-center gap-1.5"><Wallet className="w-3 h-3" /> Wallet balance</p>
            <p className="mt-2 money text-[36px] sm:text-[44px] leading-none break-words">{fmt(balance)}</p>
            {creditLimit > 0n && (
              <p className="text-[13px] text-white/85 mt-3">
                Credit limit <span className="money">{fmt(creditLimit)}</span> · you can book up to <span className="money">{fmt(balance + creditLimit > 0n ? balance + creditLimit : 0n)}</span>
                {balance < 0n && <> · <span className="font-bold text-amber-300">{fmt(-balance)} due</span></>}
              </p>
            )}
            <p className="text-[13px] text-white/70 mt-3 max-w-md">Bookings are paid from this balance. {canTopUp ? `Top up ${online ? 'online or by bank transfer' : 'by NEFT/IMPS bank transfer'}.` : 'The agency owner tops it up.'}</p>
          </div>
          {bank ? (
            <div className="lg:w-[220px] border-t lg:border-t-0 lg:border-l border-dashed border-white/25 px-6 py-5 flex flex-col justify-center gap-1">
              <p className="label text-white/60">Bank transfer to</p>
              <p className="font-mono text-[13px] font-bold tnum">{bank.accountNumber}</p>
              <p className="text-[12px] text-white/70"><span className="font-mono tnum">{bank.ifsc}</span> · {bank.bankName}</p>
              <p className="text-[12px] text-white/70">{bank.accountName}</p>
            </div>
          ) : (
            <div className="lg:w-[220px] border-t lg:border-t-0 lg:border-l border-dashed border-white/25 px-6 py-5 flex flex-col justify-center gap-1">
              <p className="label text-white/60">Bank transfer</p>
              <p className="text-[12px] text-white/80">Ask Global Guides for bank details: WhatsApp <span className="whitespace-nowrap">{SUPPORT_PHONE_LABEL}</span> or {SUPPORT_EMAIL}.</p>
            </div>
          )}
        </div>
        <Card>
          <CardContent className="pt-6">
            <p className="label">This month</p>
            <p className="mt-2 text-[30px] font-extrabold text-ink tnum leading-none">{thisMonth}</p>
            <p className="text-sm text-[rgb(var(--text-secondary))] mt-0.5">transactions</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="pt-5 space-y-4">
          <form method="get" action="/statement" className="flex flex-wrap items-end gap-3 text-sm">
            <label className="block"><span className="label block mb-1">From</span><input type="date" name="from" defaultValue={from} max={todayIST()} className="control" /></label>
            <label className="block"><span className="label block mb-1">To</span><input type="date" name="to" defaultValue={to} max={todayIST()} className="control" /></label>
            <Button type="submit" variant="secondary">Show</Button>
            {range && <ButtonLink href="/statement" variant="ghost">All dates</ButtonLink>}
          </form>
          {range && (
            <p className="text-sm text-[rgb(var(--text-secondary))] tnum">
              {st.openingPaise !== null && <>Opening balance <span className="money text-ink">{fmt(st.openingPaise)}</span> · </>}Closing balance <span className="money text-ink">{fmt(st.closingPaise)}</span>
            </p>
          )}
          {!st.complete && <p role="note" className="text-sm text-[rgb(var(--text-secondary))]">Showing the latest {STATEMENT_PAGE_ROWS} movements for these dates. Narrow the dates, or export the CSV for the full list.</p>}
          {txns.length === 0 ? (
            <EmptyState
              icon={<Receipt className="w-7 h-7" />}
              title={range ? 'No movements in these dates' : 'No transactions yet'}
              body={range ? 'Choose other dates, or show all dates.' : 'Confirm a booking to see a debit, or top up to see a credit. Every wallet movement is listed here.'}
            />
          ) : (
            <>
            {/* Phones: one compact row per movement, amount and balance always in view. */}
            <ul className="sm:hidden divide-y divide-border-subtle" aria-label="Transactions">
              {txns.map((t) => (
                <li key={t.id} className="py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="font-mono text-xs text-[rgb(var(--text-secondary))]">{formatDateTimeIST(t.createdAt)}</p>
                    <p className="flex items-center gap-2 min-w-0"><Pill variant={t.type === 'DEBIT' ? 'danger' : t.type === 'REFUND' ? 'warning' : 'success'}>{statusLabel(t.type)}</Pill>{t.ref && <span className="font-mono text-xs truncate">{t.ref}</span>}</p>
                    {t.note && <p className="text-[13px] text-[rgb(var(--text-secondary))] line-clamp-2">{t.note}</p>}
                  </div>
                  <div className="text-right shrink-0">
                    <p className={`money whitespace-nowrap ${t.type === 'DEBIT' ? 'text-danger-500' : 'text-success-500'}`}>{t.type === 'DEBIT' ? '−' : '+'}{fmt(t.amountPaise)}</p>
                    <p className="text-xs text-[rgb(var(--text-secondary))] whitespace-nowrap mt-0.5">Bal <span className="money">{fmt(t.balanceAfterPaise)}</span></p>
                  </div>
                </li>
              ))}
            </ul>
            <div className="hidden sm:block overflow-x-auto" tabIndex={0} role="region" aria-label="Transactions">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left label border-b border-border">
                    <th className="py-3 pr-4 font-semibold">Date</th>
                    <th className="py-3 pr-4 font-semibold">Type</th>
                    <th className="py-3 pr-4 font-semibold">Reference</th>
                    <th className="py-3 pr-4 font-semibold">Note</th>
                    <th className="py-3 pr-4 font-semibold text-right">Amount</th>
                    <th className="py-3 pr-4 font-semibold text-right">Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {txns.map((t) => (
                    <tr key={t.id} className="border-b border-border-subtle hover:bg-surface-2 transition-colors">
                      <td className="py-3 pr-4 font-mono text-[12.5px] whitespace-nowrap">{formatDateTimeIST(t.createdAt)}</td>
                      <td className="py-3 pr-4"><Pill variant={t.type === 'DEBIT' ? 'danger' : t.type === 'REFUND' ? 'warning' : 'success'}>{statusLabel(t.type)}</Pill></td>
                      <td className="py-3 pr-4 font-mono text-xs">{t.ref ?? '—'}</td>
                      <td className="py-3 pr-4 text-[rgb(var(--text-secondary))]">{t.note ?? '—'}</td>
                      <td className={`py-3 pr-4 money text-right whitespace-nowrap ${t.type === 'DEBIT' ? 'text-danger-500' : 'text-success-500'}`}>
                        {t.type === 'DEBIT' ? '−' : '+'}{fmt(t.amountPaise)}
                      </td>
                      <td className="py-3 pr-4 money text-right whitespace-nowrap">{fmt(t.balanceAfterPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
