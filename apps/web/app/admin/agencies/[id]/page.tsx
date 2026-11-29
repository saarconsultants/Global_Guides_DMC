import { db } from '@/lib/db/client';
import { requireSuperAdmin, getActor } from '@/lib/auth/ctx';
import { Card, CardContent } from '@/components/ui/card';
import { Pill } from '@/components/ui/pill';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { formatINR, formatDateShort } from '@/lib/utils';
import { StatCard } from '@/components/ui/stat-card';
import { notFound } from 'next/navigation';
import { setAgencyStatusAction, updateAgencyMarkupAction, adjustAgencyWalletAction, setAgencyCreditLimitAction, saveCommissionRuleAction, deleteCommissionRuleAction, sendOwnerInviteAction, updateAgencyDetailsAction } from '@/app/actions/admin';
import { viewAsAgencyAction } from '@/app/actions/impersonation';
import { platformCommissionTotalPaise } from '@/lib/db/commissions';
import { ArrowLeft, FileText, Users as UsersIcon, Wallet, Percent, Coins, Trash2, Plus, Eye, Mail, History, Building2 } from 'lucide-react';
import Link from 'next/link';
import { ActionForm } from '@/components/ui/action-form';
import { statusLabel, roleLabel } from '@/lib/labels';
import { AdminPage, PrintedDate } from '@/components/admin/admin-ui';
import { PRODUCT_TYPES, APPLIES_TO, productLabel, appliesToLabel } from '@/components/admin/commission-labels';
import { WalletAdjustForm } from '@/components/admin/wallet-adjust-form';
import { formatRupeesExact } from '@/lib/admin/wallet-adjust';
import { CopyLink } from '@/components/admin/copy-link';
import { appUrl } from '@/lib/flags';
import { formatDateTimeIST } from '@/lib/format';
import { auditLabel } from '@/lib/admin/audit-labels';

export const dynamic = 'force-dynamic';

function auditDetail(reason: string | null, meta: string | null): string {
  let m: Record<string, unknown> = {};
  try { m = meta ? JSON.parse(meta) : {}; } catch { /* old or hand-written row */ }
  const parts: string[] = [];
  if ((m.from !== undefined || m.to !== undefined) && typeof m.from !== 'object' && typeof m.to !== 'object') parts.push(`${statusLabel(String(m.from ?? '—'))} → ${statusLabel(String(m.to ?? '—'))}`);
  if (typeof m.fromPaise === 'string') parts.push(`was ${formatINR(BigInt(m.fromPaise))}`);
  if (typeof m.productType === 'string') parts.push(`${productLabel(m.productType)}${typeof m.percent === 'number' ? ` ${m.percent}%` : ''}`);
  if (reason) parts.push(reason);
  return parts.join(' · ') || '—';
}

const statusVariant: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = {
  ACTIVE: 'success', PENDING: 'warning', SUSPENDED: 'danger',
};

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const actor = await getActor();
  if (actor?.role !== 'SUPER_ADMIN') return { title: 'Agency' };
  const a = await db.agency.findUnique({ where: { id: (await params).id }, select: { name: true } }).catch(() => null);
  return { title: a?.name ?? 'Not found' };
}

const INVITE_NOTICE: Record<string, { tone: string; text: string }> = {
  sent: { tone: 'bg-success-100 text-success-600', text: 'Agency created. We emailed the owner an invite to set their password.' },
  skipped: { tone: 'bg-amber-100 text-amber-900', text: 'Agency created. Email is switched off, so copy the invite link below and send it to the owner yourself.' },
  failed: { tone: 'bg-amber-100 text-amber-900', text: 'Agency created, but the invite email could not be sent. Copy the invite link below and send it to the owner yourself.' },
};

export default async function AdminAgencyDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ invite?: string }> }) {
  await requireSuperAdmin();
  const { id } = await params;
  const sp = await searchParams;
  const agency = await db.agency.findUnique({
    where: { id }, include: {
      users: { orderBy: { createdAt: 'asc' } },
      invites: { where: { acceptedAt: null }, orderBy: { createdAt: 'desc' } },
      proposals: { take: 10, orderBy: { createdAt: 'desc' }, select: { id: true, code: true, name: true, status: true, pricePaise: true, lead: { select: { customerName: true } } } },
      walletTxns: { take: 20, orderBy: { createdAt: 'desc' } },
      _count: { select: { proposals: true, walletTxns: true } },
    },
  });
  if (!agency) notFound();

  const [estCommission, confirmedBookings, commissionRules, platformRules, auditRows] = await Promise.all([
    platformCommissionTotalPaise({ agencyId: agency.id }),
    db.booking.count({ where: { agencyId: agency.id, status: 'CONFIRMED' } }),
    db.commissionRule.findMany({ where: { agencyId: agency.id }, orderBy: { productType: 'asc' } }),
    db.commissionRule.findMany({ where: { agencyId: null, active: true }, orderBy: { productType: 'asc' } }),
    db.adminAuditLog.findMany({ where: { agencyId: agency.id }, orderBy: { createdAt: 'desc' }, take: 20 }),
  ]);
  // Who posted each manual wallet entry.
  const posterIds = [...new Set(agency.walletTxns.map((t) => t.createdById).filter((x): x is string => !!x))];
  const posters = new Map((posterIds.length ? await db.user.findMany({ where: { id: { in: posterIds } }, select: { id: true, name: true, email: true } }) : []).map((u) => [u.id, u.name ?? u.email]));
  const notice = sp.invite ? INVITE_NOTICE[sp.invite] : undefined;
  const ownerInvite = agency.invites.find((i) => i.role === 'AGENCY_OWNER');

  return (
    <AdminPage>
      <Link href="/admin/agencies" className="inline-flex items-center gap-1.5 min-h-8 text-sm text-[rgb(var(--text-secondary))] hover:text-ink"><ArrowLeft className="w-4 h-4" />Back to agencies</Link>

      <PageHeader
        title={agency.name}
        description={`${agency.email ?? '—'} · ${agency.contact ?? '—'} · /${agency.slug} · joined ${formatDateShort(agency.createdAt)}`}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <form action={viewAsAgencyAction.bind(null, agency.id)}>
              <Button size="sm" variant="secondary" className="gap-1.5" title="See the agency's screens. Changes are blocked while you look."><Eye className="w-4 h-4" />View as this agency (look only)</Button>
            </form>
            <span className="font-mono text-[12.5px] font-bold text-crimson-700">{agency.code}</span>
            <Pill variant={statusVariant[agency.status] ?? 'neutral'}>{statusLabel(agency.status)}</Pill>
            {agency.logoUrl && <img src={agency.logoUrl} alt="" className="h-10 w-auto rounded bg-white p-1 border border-border-subtle" />}
            <span aria-hidden className="w-8 h-8 rounded-full border border-border-subtle" style={{ background: agency.primaryColor ?? '#0369A1' }} />
          </div>
        }
      />

      {notice && <p role="status" className={`rounded-md px-4 py-3 text-sm ${notice.tone}`}>{notice.text}</p>}

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <StatCard label="Users" value={String(agency.users.length)} sub="team members" />
        <StatCard label="Proposals" value={String(agency._count.proposals)} sub={`${confirmedBookings} confirmed booking${confirmedBookings === 1 ? '' : 's'}`} />
        <StatCard label="Wallet" value={formatINR(agency.walletPaise)} sub={agency.creditLimitPaise > 0n ? `credit limit ${formatINR(agency.creditLimitPaise)}` : 'prepaid, no credit limit'} mono />
        <StatCard label="Estimated commission" value={formatINR(estCommission)} sub="on booked trips, not collected" mono />
      </div>

      {agency.users.length === 0 && (
        <Card>
          <CardContent className="pt-5 space-y-4">
            <h2 className="text-sm font-semibold text-ink inline-flex items-center gap-1.5"><Mail className="w-4 h-4 text-crimson-700" />Owner invite</h2>
            {ownerInvite ? (
              <div className="space-y-2">
                <p className="text-sm text-[rgb(var(--text-secondary))]">
                  Invite for <span className="font-medium text-ink">{ownerInvite.email}</span>
                  {ownerInvite.expiresAt < new Date() ? ' has expired. Send a new one below.' : `, works until ${formatDateTimeIST(ownerInvite.expiresAt)}. The owner opens it to set a password. Anyone with this link can claim the account, so share it only with the owner.`}
                </p>
                {ownerInvite.expiresAt >= new Date() && <CopyLink value={`${appUrl()}/invite/${ownerInvite.token}`} label="Owner invite link" />}
              </div>
            ) : (
              <p className="text-sm text-[rgb(var(--text-secondary))]">Nobody can sign in to this agency yet. Send the owner an invite to set their password.</p>
            )}
            <ActionForm action={sendOwnerInviteAction.bind(null, agency.id)} success="Invite emailed" className="flex flex-col sm:flex-row gap-2 sm:items-end">
              <div className="flex-1">
                <Label>Owner email</Label>
                <Input name="email" type="email" required defaultValue={ownerInvite?.email ?? agency.email ?? ''} />
              </div>
              <Button size="sm" variant="secondary">{ownerInvite ? 'Send a new invite' : 'Send invite'}</Button>
            </ActionForm>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardContent className="pt-5">
            <h2 className="text-sm font-semibold text-ink mb-3 inline-flex items-center gap-1.5"><UsersIcon className="w-4 h-4 text-crimson-700" />Account status</h2>
            <ActionForm action={setAgencyStatusAction.bind(null, agency.id)} confirm={`Change ${agency.name}'s account status? A suspended agency's staff are signed out and its customer links stop working.`} success="Status updated" className="space-y-2">
              <select name="status" aria-label="Account status" defaultValue={agency.status} className="control">
                <option value="ACTIVE">Active: full access</option>
                <option value="PENDING">Pending: onboarding</option>
                <option value="SUSPENDED">Suspended: sign-in blocked</option>
              </select>
              <Button size="sm" variant="secondary" className="w-full">Update status</Button>
            </ActionForm>
            <h2 className="text-sm font-semibold text-ink mt-6 mb-3 inline-flex items-center gap-1.5"><Percent className="w-4 h-4 text-crimson-700" />Default markup</h2>
            <ActionForm action={updateAgencyMarkupAction.bind(null, agency.id)} success="Markup saved" className="space-y-2">
              <div className="flex items-center gap-2">
                <Input type="number" name="markupPct" aria-label="Default markup percent" defaultValue={agency.markupPct} step="any" min={0} max={100} required className="flex-1 money" />
                <span className="text-sm text-[rgb(var(--text-secondary))]">%</span>
              </div>
              <Button size="sm" variant="secondary" className="w-full">Save markup</Button>
            </ActionForm>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5">
            <h2 className="text-sm font-semibold text-ink mb-3 inline-flex items-center gap-1.5"><Wallet className="w-4 h-4 text-crimson-700" />Wallet entry</h2>
            <WalletAdjustForm action={adjustAgencyWalletAction.bind(null, agency.id)} agencyName={agency.name} />
            <p className="text-xs text-[rgb(var(--text-secondary))] mt-2">Shows in the agency&apos;s wallet statement and in the <Link href={`/admin/audit?agency=${agency.id}` as any} className="text-crimson-700 hover:underline">audit log</Link> with your name. Amounts above ₹5,00,000 ask twice.</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5">
            <h2 className="text-sm font-semibold text-ink mb-3 inline-flex items-center gap-1.5"><Coins className="w-4 h-4 text-crimson-700" />Credit limit</h2>
            <ActionForm action={setAgencyCreditLimitAction.bind(null, agency.id)} confirm={`Change ${agency.name}'s credit limit?`} success="Credit limit saved" className="space-y-2">
              <Input type="number" name="rupees" aria-label="Credit limit in rupees" defaultValue={Number(agency.creditLimitPaise / 100n)} min={0} step={1} required className="money" />
              <Button size="sm" variant="secondary" className="w-full">Save credit limit</Button>
            </ActionForm>
            <p className="text-xs text-[rgb(var(--text-secondary))] mt-2">The agency can book until its wallet is this far below zero. 0 means prepaid only.</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="pt-5">
          <h2 className="text-sm font-semibold text-ink mb-3 inline-flex items-center gap-1.5"><Building2 className="w-4 h-4 text-crimson-700" />Agency details</h2>
          <ActionForm action={updateAgencyDetailsAction.bind(null, agency.id)} success="Details saved" className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
            <div><Label required>Agency name</Label><Input name="name" required maxLength={120} defaultValue={agency.name} /></div>
            <div><Label required>Agency email</Label><Input name="email" type="email" required defaultValue={agency.email ?? ''} /></div>
            <div><Label>Contact phone</Label><Input name="contact" type="tel" maxLength={40} defaultValue={agency.contact ?? ''} /></div>
            <Button size="sm" variant="secondary">Save details</Button>
          </ActionForm>
          <p className="text-xs text-[rgb(var(--text-secondary))] mt-2">The agency&apos;s record only. People sign in with their own email, which this does not change.</p>
        </CardContent>
      </Card>

      <section>
        <h2 className="text-[18px] font-extrabold text-ink tracking-[-0.01em] mb-3 inline-flex items-center gap-2"><History className="w-5 h-5 text-crimson-700" />Wallet history</h2>
        <Card><CardContent className="pt-2">
          {agency.walletTxns.length === 0 ? (
            <EmptyState dense icon={<Wallet className="w-7 h-7" />} title="No wallet movements yet" body="Credits, booking charges and refunds appear here." />
          ) : (
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Wallet history table">
              <table className="w-full text-sm">
                <thead><tr className="text-left label border-b border-border"><th className="py-3 pr-4">Date</th><th className="py-3 pr-4">Type</th><th className="py-3 pr-4">Reference</th><th className="py-3 pr-4 w-full">Note</th><th className="py-3 pr-4">By</th><th className="py-3 pr-4 text-right">Amount</th></tr></thead>
                <tbody>
                  {agency.walletTxns.map((t) => (
                    <tr key={t.id} className="border-b border-border-subtle">
                      <td className="py-3 pr-4 whitespace-nowrap text-[rgb(var(--text-secondary))] text-[12.5px]">{formatDateTimeIST(t.createdAt)}</td>
                      <td className="py-3 pr-4"><Pill variant={t.type === 'DEBIT' ? 'danger' : t.type === 'REFUND' ? 'warning' : 'success'}>{statusLabel(t.type)}</Pill></td>
                      <td className="py-3 pr-4 font-mono text-[12px] whitespace-nowrap">{t.ref === 'admin-manual' ? 'Platform admin' : t.ref ?? '—'}</td>
                      <td className="py-3 pr-4 text-[rgb(var(--text-secondary))]">{t.note ?? '—'}</td>
                      <td className="py-3 pr-4 whitespace-nowrap text-[12.5px]">{t.createdById ? posters.get(t.createdById) ?? '—' : 'System'}</td>
                      <td className={`py-3 pr-4 money text-right whitespace-nowrap ${t.type === 'DEBIT' ? 'text-danger-500' : 'text-success-500'}`}>{t.type === 'DEBIT' ? '−' : '+'}{formatRupeesExact(t.amountPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {agency._count.walletTxns > agency.walletTxns.length && <p className="text-xs text-[rgb(var(--text-secondary))] text-center pt-3">Showing the latest {agency.walletTxns.length} of {agency._count.walletTxns}. View as this agency to see the full statement.</p>}
            </div>
          )}
        </CardContent></Card>
      </section>

      {/* Agency-specific commission overrides */}
      <section>
        <h2 className="text-xl font-semibold text-ink mb-1 inline-flex items-center gap-2"><Coins className="w-5 h-5 text-crimson-700" />Commission overrides</h2>
        <p className="text-sm text-[rgb(var(--text-secondary))] mb-3">Rules set here apply only to <span className="font-medium text-ink">{agency.name}</span> and take priority over platform defaults. Commission is an estimate for reporting; nothing is deducted from the wallet.</p>
        <Card><CardContent className="pt-5 space-y-5">
          {commissionRules.length > 0 ? (
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Commission overrides table">
              <table className="w-full text-sm">
                <thead><tr className="text-left label border-b border-border"><th className="py-2 pr-4">Product</th><th className="py-2 pr-4">Rate</th><th className="py-2 pr-4">Calculated on</th><th className="py-2 pr-4">Status</th><th className="py-2 pr-4">Note</th><th><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {commissionRules.map((r) => (
                    <tr key={r.id} className="border-b border-border-subtle/60">
                      <td className="py-2 pr-4 font-medium text-ink whitespace-nowrap">{productLabel(r.productType)}</td>
                      <td className="py-2 pr-4 money whitespace-nowrap">{r.percent != null ? `${r.percent}%` : ''}{r.flatPaise ? ` + ${formatINR(r.flatPaise)}` : ''}{r.percent == null && !r.flatPaise ? '—' : ''}</td>
                      <td className="py-2 pr-4 whitespace-nowrap">{appliesToLabel(r.appliesTo)}</td>
                      <td className="py-2 pr-4"><Pill variant={r.active ? 'success' : 'neutral'}>{r.active ? 'Active' : 'Inactive'}</Pill></td>
                      <td className="py-2 pr-4 text-[rgb(var(--text-secondary))] text-xs">{r.note ?? '—'}</td>
                      <td className="py-2 text-right">
                        <ActionForm action={deleteCommissionRuleAction.bind(null, r.id)} confirm="Delete this commission override?" success="Override removed">
                          <button className="w-8 h-8 inline-flex items-center justify-center rounded-md text-danger-500 hover:bg-danger-100" aria-label={`Delete ${productLabel(r.productType)} override`}><Trash2 className="w-4 h-4" /></button>
                        </ActionForm>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-[rgb(var(--text-secondary))]">No overrides yet. This agency uses the platform defaults{platformRules.length ? ` (${platformRules.map((r) => `${productLabel(r.productType)} ${r.percent ?? 0}%`).join(', ')})` : ''}.</p>
          )}

          <ActionForm action={saveCommissionRuleAction} success="Override saved" resetOnSuccess className="border-t border-border-subtle pt-4 grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
            <input type="hidden" name="agencyId" value={agency.id} />
            <input type="hidden" name="active" value="on" />
            <div>
              <Label>Product</Label>
              <select name="productType" className="control">
                {PRODUCT_TYPES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
              </select>
            </div>
            <div>
              <Label>Commission %</Label>
              <Input type="number" name="percent" step="any" min={0} max={100} placeholder="e.g. 8" className="money" />
            </div>
            <div>
              <Label>Calculated on</Label>
              <select name="appliesTo" className="control" defaultValue="TOTAL">
                {APPLIES_TO.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
              </select>
            </div>
            <Button size="sm" className="gap-1.5"><Plus className="w-4 h-4" />Add override</Button>
            <div className="sm:col-span-4">
              <Input name="note" aria-label="Override note" placeholder="Note (optional), e.g. negotiated rate for FY26" />
            </div>
          </ActionForm>
        </CardContent></Card>
      </section>

      <section>
        <h2 className="text-[18px] font-extrabold text-ink tracking-[-0.01em] mb-3">Team ({agency.users.length})</h2>
        <Card><CardContent className="pt-2">
          {agency.users.length === 0 ? (
            <EmptyState dense icon={<UsersIcon className="w-7 h-7" />} title="No users yet" body="Once the owner accepts the invite above, they can add their team from Settings, Team." />
          ) : (
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Team table">
              <table className="w-full text-sm">
                <thead><tr className="text-left label border-b border-border"><th className="py-3 pr-4">Email</th><th>Name</th><th>Role</th><th>Last login</th><th>Joined</th></tr></thead>
                <tbody>
                  {agency.users.map((u) => (
                    <tr key={u.id} className="border-b border-border-subtle hover:bg-surface-2"><td className="py-3 pr-4">{u.email}</td><td>{u.name ?? '—'}</td><td><Pill variant="neutral">{roleLabel(u.role)}</Pill></td><td className="text-[rgb(var(--text-secondary))]">{u.lastLoginAt ? <PrintedDate d={u.lastLoginAt} /> : <span className="text-xs">Never</span>}</td><td className="text-[rgb(var(--text-secondary))]"><PrintedDate d={u.createdAt} /></td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent></Card>
      </section>

      <section>
        <h2 className="text-[18px] font-extrabold text-ink tracking-[-0.01em] mb-3">Recent proposals</h2>
        <Card><CardContent className="pt-2">
          {agency.proposals.length === 0 ? (
            <EmptyState dense icon={<FileText className="w-7 h-7" />} title="No proposals yet" body="Once this agency creates proposals, the most recent 10 show up here." />
          ) : (
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Recent proposals table">
              <table className="w-full text-sm">
                <thead><tr className="text-left label border-b border-border"><th className="py-3 pr-4">Code</th><th>Customer</th><th>Trip</th><th className="text-right">Price</th><th>Status</th></tr></thead>
                <tbody>
                  {agency.proposals.map((p) => (
                    <tr key={p.id} className="border-b border-border-subtle hover:bg-surface-2"><td className="py-3 pr-4 font-mono text-[12.5px] font-bold text-crimson-700 whitespace-nowrap">{p.code}</td><td>{p.lead?.customerName ?? '—'}</td><td>{p.name}</td><td className="text-right money whitespace-nowrap pr-4">{formatINR(p.pricePaise)}</td><td><Pill variant={p.status === 'ACCEPTED' || p.status === 'BOOKED' ? 'success' : p.status === 'DECLINED' ? 'danger' : 'neutral'}>{statusLabel(p.status)}</Pill></td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent></Card>
      </section>

      <section>
        <h2 className="text-[18px] font-extrabold text-ink tracking-[-0.01em] mb-1">Admin activity</h2>
        <p className="text-sm text-[rgb(var(--text-secondary))] mb-3">Changes made to this agency from the admin console, newest first (latest 20). Times are India time.</p>
        <Card><CardContent className="pt-2">
          {auditRows.length === 0 ? (
            <EmptyState dense icon={<FileText className="w-7 h-7" />} title="No admin changes yet" body="Wallet credits, status, markup and credit-limit changes, commission overrides and View as agency show up here." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left label border-b border-border"><th className="py-3 pr-4">When</th><th className="pr-4">Who</th><th className="pr-4">What</th><th className="text-right pr-4">Amount</th><th>Details</th></tr></thead>
                <tbody>
                  {auditRows.map((r) => (
                    <tr key={r.id} className="border-b border-border-subtle">
                      <td className="py-3 pr-4 whitespace-nowrap text-[rgb(var(--text-secondary))]">{formatDateTimeIST(r.createdAt)}</td>
                      <td className="pr-4">{r.actorEmail ?? '—'}</td>
                      <td className="pr-4 font-medium text-ink whitespace-nowrap">{auditLabel(r.action)}</td>
                      <td className="text-right money whitespace-nowrap pr-4">{r.amountPaise != null ? formatINR(r.amountPaise) : '—'}</td>
                      <td className="text-[rgb(var(--text-secondary))] text-xs">{auditDetail(r.reason, r.meta)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent></Card>
      </section>
    </AdminPage>
  );
}
