'use client';
import { SUPPORT_EMAIL, SUPPORT_PHONE, SUPPORT_PHONE_LABEL, SUPPORT_WHATSAPP } from '@/lib/contact';
import * as React from 'react';
import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { Headphones, Wallet, ChevronDown, LogOut, ShieldCheck, Settings, Users, KeyRound, MessageCircle, Mail, Phone, Pencil, AlertTriangle, TrendingUp } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Button, ButtonLink } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { roleLabel } from '@/lib/labels';
import { WalletTopupDetails } from '@/components/wallet/wallet-topup-details';
import { logoutAction } from '@/app/actions/auth';

export interface Actor {
  name: string;
  role: string;
  agencyName: string;
  logoUrl: string | null;
}

/** What the signed-in role may use, computed on the server with can() (lib/auth/permissions). */
export interface NavPerms {
  wallet: boolean;     // see balance + statement
  topup: boolean;      // recharge the wallet
  settings: boolean;   // agency settings pages (owner only; others get Team and My account)
  team: boolean;       // manage the team
  sales: boolean;      // whole-team performance (Reports link)
}

/** Wallet stub, support menu and account menu for the top bar (white ground). */
export function NavAccount({ actor, walletLabel, perms, compact }: { actor: Actor; walletLabel: string; perms: NavPerms; compact?: boolean }) {
  const [supportOpen, setSupportOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [rechargeOpen, setRechargeOpen] = useState(false);
  const [escalateOpen, setEscalateOpen] = useState(false);
  const supportRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (supportRef.current && !supportRef.current.contains(e.target as Node)) setSupportOpen(false);
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      // Return focus to the menu's trigger button if focus was inside an open menu.
      if (supportRef.current?.contains(document.activeElement)) supportRef.current.querySelector('button')?.focus();
      if (profileRef.current?.contains(document.activeElement)) profileRef.current.querySelector('button')?.focus();
      setSupportOpen(false);
      setProfileOpen(false);
    }
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  /** Close a dropdown when keyboard focus moves somewhere outside it. */
  function closeOnBlur(ref: React.RefObject<HTMLDivElement | null>, close: () => void) {
    return (e: React.FocusEvent<HTMLDivElement>) => {
      const next = e.relatedTarget as Node | null;
      if (next && ref.current && !ref.current.contains(next)) close();
    };
  }

  function openWriteToUs() {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, shiftKey: true, metaKey: true }));
  }

  // Phones: pinned under the 64px bar between 16px gutters (anchored to its button, the support menu
  // would run off the left edge at 375px). From sm up it drops from its button.
  const menu = 'gg-pop origin-top-right fixed left-4 right-4 top-[68px] sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-64 bg-surface text-ink rounded-lg shadow-xl border border-border-subtle z-50 overflow-hidden';
  const item = 'flex items-center gap-2.5 px-4 py-2.5 hover:bg-surface-2 transition-colors text-sm';

  return (
    <div className={cn('flex items-center', compact ? 'gap-2' : 'gap-2.5')}>
      {/* Wallet stub: recharge for the owner, the statement for ops, nothing for counsellors */}
      {perms.topup ? (
        <button
          type="button"
          onClick={() => setRechargeOpen(true)}
          className="hidden sm:inline-flex items-center gap-2 h-9 rounded-md border border-dashed border-border px-3 hover:border-border-strong hover:bg-surface-2 transition-colors"
          aria-label={`Wallet ${walletLabel}. Recharge`}
        >
          <span className="label hidden min-[1600px]:inline">Wallet</span>
          <span className="money text-[13px] text-ink">{walletLabel}</span>
          <span className="text-[12px] font-bold text-crimson-700 hidden min-[1600px]:inline">Recharge</span>
        </button>
      ) : perms.wallet ? (
        <Link
          href="/statement"
          className="hidden sm:inline-flex items-center gap-2 h-9 rounded-md border border-dashed border-border px-3 hover:border-border-strong hover:bg-surface-2 transition-colors"
          aria-label={`Wallet ${walletLabel}. Open statement`}
        >
          <span className="label hidden min-[1600px]:inline">Wallet</span>
          <span className="money text-[13px] text-ink">{walletLabel}</span>
        </Link>
      ) : null}

      {/* Support */}
      <div ref={supportRef} className="relative" onBlur={closeOnBlur(supportRef, () => setSupportOpen(false))}>
        <button
          type="button"
          onClick={() => { setSupportOpen(!supportOpen); setProfileOpen(false); }}
          className="inline-flex items-center justify-center w-11 h-11 lg:w-9 lg:h-9 rounded-md text-navy-700 hover:bg-navy-50 hover:text-ink transition-colors"
          aria-label="Support"
          aria-expanded={supportOpen}
        >
          <Headphones className="w-[18px] h-[18px]" />
        </button>
        {supportOpen && (
          <div className={menu}>
            <div className="px-4 py-3 border-b border-border-subtle bg-surface-2">
              <p className="label">Platform support</p>
              <p className="text-sm font-bold mt-0.5">Global Guides DMC ops</p>
              <p className="text-[11px] text-[rgb(var(--text-tertiary))] mt-0.5">Mon–Sat · 9 AM – 7 PM IST</p>
            </div>
            <a href={SUPPORT_WHATSAPP} target="_blank" rel="noreferrer" className={item}><MessageCircle className="w-4 h-4 text-[#25D366]" /><span><span className="block font-semibold">WhatsApp</span><span className="block text-xs text-[rgb(var(--text-secondary))] font-mono">{SUPPORT_PHONE_LABEL}</span></span></a>
            <a href={`tel:${SUPPORT_PHONE}`} className={item}><Phone className="w-4 h-4 text-action-500" /><span><span className="block font-semibold">Call</span><span className="block text-xs text-[rgb(var(--text-secondary))] font-mono">{SUPPORT_PHONE_LABEL}</span></span></a>
            <a href={`mailto:${SUPPORT_EMAIL}`} className={item}><Mail className="w-4 h-4 text-crimson-700" /><span><span className="block font-semibold">Email</span><span className="block text-xs text-[rgb(var(--text-secondary))] font-mono">{SUPPORT_EMAIL}</span></span></a>
            <button type="button" onClick={() => { setSupportOpen(false); openWriteToUs(); }} className={cn(item, 'w-full text-left border-t border-border-subtle')}><Pencil className="w-4 h-4 text-navy-500" /><span className="font-semibold">Write to us</span></button>
            <button type="button" onClick={() => { setSupportOpen(false); setEscalateOpen(true); }} className={cn(item, 'w-full text-left bg-amber-50 hover:bg-amber-100')}><AlertTriangle className="w-4 h-4 text-amber-700" /><span className="font-semibold">Escalate a live issue</span></button>
          </div>
        )}
      </div>

      {/* Account */}
      <div ref={profileRef} className="relative" onBlur={closeOnBlur(profileRef, () => setProfileOpen(false))}>
        <button
          type="button"
          onClick={() => { setProfileOpen(!profileOpen); setSupportOpen(false); }}
          className="inline-flex items-center gap-2 h-11 lg:h-9 pl-1 pr-2 rounded-md hover:bg-navy-50 transition-colors"
          aria-label="Account menu"
          aria-expanded={profileOpen}
        >
          <span className="w-7 h-7 rounded-full bg-crimson-700 text-white inline-flex items-center justify-center text-[12px] font-bold">{(actor.name || '?')[0]?.toUpperCase()}</span>
          <ChevronDown className="w-3.5 h-3.5 text-navy-500" />
        </button>
        {profileOpen && (
          <div className={cn(menu, 'sm:w-60')}>
            <div className="px-4 py-3 border-b border-border-subtle bg-surface-2">
              {actor.logoUrl && <img src={actor.logoUrl} alt="" className="h-7 w-auto max-w-[120px] object-contain mb-2 rounded-sm bg-ink/90 p-1" />}
              <p className="text-sm font-bold truncate">{actor.name}</p>
              <p className="text-[12px] text-[rgb(var(--text-secondary))] mt-0.5 truncate">{actor.agencyName}</p>
              <p className="label mt-1.5 text-crimson-700">{roleLabel(actor.role)}</p>
            </div>
            {perms.settings && <Link href="/settings" onClick={() => setProfileOpen(false)} className={item}><Settings className="w-4 h-4 text-navy-500" /> Agency settings</Link>}
            {perms.team && <Link href="/settings/team" onClick={() => setProfileOpen(false)} className={item}><Users className="w-4 h-4 text-navy-500" /> Team</Link>}
            {perms.wallet && <Link href="/statement" onClick={() => setProfileOpen(false)} className={item}><Wallet className="w-4 h-4 text-navy-500" /> Wallet &amp; statement</Link>}
            {perms.sales && <Link href={'/reports' as any} onClick={() => setProfileOpen(false)} className={item}><TrendingUp className="w-4 h-4 text-navy-500" /> Reports</Link>}
            <Link href="/settings/account" onClick={() => setProfileOpen(false)} className={item}><KeyRound className="w-4 h-4 text-navy-500" /> My account</Link>
            {actor.role === 'SUPER_ADMIN' && (
              <Link href="/admin" onClick={() => setProfileOpen(false)} className={item}><ShieldCheck className="w-4 h-4 text-crimson-700" /> Platform admin</Link>
            )}
            <form action={logoutAction}>
              <button type="submit" className={cn(item, 'w-full text-left border-t border-border-subtle hover:bg-danger-100 hover:text-danger-500')}><LogOut className="w-4 h-4" /> Sign out</button>
            </form>
          </div>
        )}
      </div>

      {/* Recharge */}
      {perms.topup && <Dialog open={rechargeOpen} onClose={() => setRechargeOpen(false)} title="Recharge wallet" size="sm">
        <div className="space-y-4">
          <WalletTopupDetails />
          <div className="flex justify-end gap-2 pt-2 border-t border-border-subtle">
            <ButtonLink href="/statement" variant="secondary" onClick={() => setRechargeOpen(false)}>View statement</ButtonLink>
            <Button variant="ghost" onClick={() => setRechargeOpen(false)}>Close</Button>
          </div>
        </div>
      </Dialog>}

      {/* Escalate */}
      <Dialog open={escalateOpen} onClose={() => setEscalateOpen(false)} title="Escalate a live issue" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-ink">Use this when something blocks a booking <strong>right now</strong>: payment stuck, customer waiting on the phone, API error during a live demo. We treat these as urgent during business hours (Mon–Sat, 9 AM – 7 PM IST).</p>
          <div className="grid grid-cols-2 gap-2">
            <a href={`${SUPPORT_WHATSAPP}?text=ESCALATE%3A%20`} target="_blank" rel="noreferrer" className="inline-flex items-center justify-center gap-2 h-11 rounded-md bg-[#107C41] text-white font-bold hover:bg-[#0B6334] transition-colors"><MessageCircle className="w-4 h-4" /> WhatsApp now</a>
            <a href={`tel:${SUPPORT_PHONE}`} className="inline-flex items-center justify-center gap-2 h-11 rounded-md bg-crimson-700 text-white font-bold hover:bg-crimson-900 transition-colors"><Phone className="w-4 h-4" /> Call now</a>
          </div>
          <p className="rounded-md bg-surface-2 border border-border-subtle px-3 py-2 text-xs text-[rgb(var(--text-secondary))]">For non-urgent feedback, use the <strong>Report</strong> button at the bottom right, or press <kbd className="px-1.5 py-0.5 rounded bg-surface border border-border text-[10px] font-mono">⌘⇧B</kbd>.</p>
          <div className="flex justify-end"><Button variant="ghost" onClick={() => setEscalateOpen(false)}>Close</Button></div>
        </div>
      </Dialog>
    </div>
  );
}
