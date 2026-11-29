'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, X, ChevronDown, Plus, Sparkles, Users, Megaphone, Wallet, Wand2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { NotificationBell } from './notification-bell';
import { NavAccount, type Actor, type NavPerms } from './nav-account';
import { isCustomerFacing } from '@/lib/routes';

type NavLink = { href: string; label: string; match?: string[] };
type NavGroup = { label: string; items: Array<NavLink & { desc: string; icon: React.ComponentType<{ className?: string }> }> };
type NavItem = NavLink | NavGroup;

const NAV: NavItem[] = [
  { href: '/dashboard', label: 'Home' },
  { href: '/flights', label: 'Flights' },
  { href: '/hotels', label: 'Hotels' },
  { href: '/activities', label: 'Activities' },
  { href: '/transfers', label: 'Transfers' },
  {
    label: 'Packages',
    items: [
      { href: '/itinerary/ai', label: 'Plan with AI', desc: 'Describe a trip, get a priced draft', icon: Wand2 },
      { href: '/suggested', label: 'Suggested itineraries', desc: 'Ready-made trips to clone and sell', icon: Sparkles },
      { href: '/holidays', label: 'Holidays', desc: 'FIT holidays and group quote requests', icon: Users },
      { href: '/marketing', label: 'Marketing flyers', desc: 'Branded PDFs and your lead widget', icon: Megaphone },
    ],
  },
  { href: '/proposals', label: 'Proposals', match: ['/itinerary'] },
  { href: '/leads', label: 'Leads' },
  { href: '/bookings', label: 'Bookings' },
  { href: '/statement', label: 'Wallet' },
];

// Every href the menu links to directly: a page with its own entry never also lights up a `match` item.
const OWN_HREFS = NAV.flatMap((n) => ('items' in n ? n.items : [n])).map((n) => n.href);

interface Props {
  walletLabel: string;
  actor: Actor | null;
  /** What this role may use (from the server): links it cannot use are not shown. */
  perms: NavPerms;
  /** FLIGHTS_ENABLED flag from the server layout. */
  flightsOn: boolean;
  notif?: { unread: number; items: Array<{ id: string; kind: string; title: string; body: string | null; href: string | null; readAt: string | null; createdAt: string }> };
}

function isActive(pathname: string, href: string, match?: string[]) {
  if (pathname === href || pathname.startsWith(href + '/')) return true;
  if (OWN_HREFS.some((h) => pathname === h || pathname.startsWith(h + '/'))) return false;
  return (match ?? []).some((m) => pathname.startsWith(m));
}

/** Drops the links this role or the platform flags cannot use (and a group left empty). */
function visibleNav(perms: NavPerms, flightsOn: boolean): NavItem[] {
  const show = (href: string) => (href !== '/flights' || flightsOn) && (href !== '/statement' || perms.wallet);
  return NAV.flatMap((n): NavItem[] => {
    if (!('items' in n)) return show(n.href) ? [n] : [];
    const items = n.items.filter((i) => show(i.href));
    return items.length ? [{ ...n, items }] : [];
  });
}

export function TopNav({ walletLabel, actor, perms, flightsOn, notif }: Props) {
  const pathname = usePathname() ?? '';
  const [mobileOpen, setMobileOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState<string | null>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const mobileToggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    function onDoc(e: MouseEvent) { if (groupRef.current && !groupRef.current.contains(e.target as Node)) setGroupOpen(null); }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);
  useEffect(() => { setMobileOpen(false); setGroupOpen(null); }, [pathname]);

  if (!pathname || isCustomerFacing(pathname) || pathname.startsWith('/admin')) return null;
  if (!actor) return null;
  const nav = visibleNav(perms, flightsOn);

  const linkCls = (active: boolean) => cn(
    'relative inline-flex items-center gap-1 h-16 px-2.5 min-[1440px]:px-3 text-[14px] font-semibold transition-colors',
    active ? 'text-crimson-700' : 'text-navy-700 hover:text-ink',
    active && 'after:absolute after:left-2.5 after:right-2.5 min-[1440px]:after:left-3 min-[1440px]:after:right-3 after:bottom-0 after:h-[3px] after:rounded-t-full after:bg-crimson-700',
  );

  return (
    <header
      className="sticky top-0 z-30 w-full bg-surface border-b border-border-subtle"
      onKeyDown={(e) => { if (e.key === 'Escape' && mobileOpen) { setMobileOpen(false); mobileToggleRef.current?.focus(); } }}
    >
      <div className="shell h-16 flex items-center gap-2 xl:gap-4">
        <Link href="/dashboard" className="flex items-center shrink-0 mr-1 min-h-11" aria-label="Global Guides — home">
          <img src="/brand/ggdmc-logo.svg" alt="Global Guides DMC" className="h-9 w-auto" />
        </Link>

        <nav className="hidden xl:flex items-center" aria-label="Primary">
          {nav.map((n) => {
            if ('items' in n) {
              const active = n.items.some((i) => isActive(pathname, i.href));
              const open = groupOpen === n.label;
              return (
                <div
                  key={n.label}
                  ref={groupRef}
                  className="relative"
                  // Disclosure pattern: Escape closes and refocuses the trigger;
                  // moving focus outside the group closes it.
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && open) {
                      e.stopPropagation();
                      setGroupOpen(null);
                      (e.currentTarget.querySelector('button') as HTMLButtonElement | null)?.focus();
                    }
                  }}
                  onBlur={(e) => { if (open && !e.currentTarget.contains(e.relatedTarget as Node | null)) setGroupOpen(null); }}
                >
                  <button type="button" onClick={() => setGroupOpen(open ? null : n.label)} aria-expanded={open} aria-controls={`nav-group-${n.label.toLowerCase()}`} className={linkCls(active)}>
                    {n.label}<ChevronDown aria-hidden className={cn('w-3.5 h-3.5 transition-transform', open && 'rotate-180')} />
                  </button>
                  {open && (
                    <div id={`nav-group-${n.label.toLowerCase()}`} className="gg-pop origin-top-left absolute left-0 top-full mt-1 w-[300px] bg-surface rounded-lg shadow-xl border border-border-subtle z-50 overflow-hidden p-1.5">
                      {n.items.map((i) => {
                        const Icon = i.icon;
                        return (
                          <Link key={i.href} href={i.href as any} aria-current={isActive(pathname, i.href) ? 'page' : undefined} className={cn('flex items-start gap-3 px-3 py-2.5 rounded-md hover:bg-surface-2 transition-colors', isActive(pathname, i.href) && 'bg-crimson-50')}>
                            <span className="mt-0.5 w-5 inline-flex justify-center flex-shrink-0 text-[rgb(var(--text-tertiary))]"><Icon className="w-4 h-4" /></span>
                            <span className="min-w-0"><span className="block text-sm font-bold text-ink">{i.label}</span><span className="block text-xs text-[rgb(var(--text-secondary))] mt-0.5">{i.desc}</span></span>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            }
            const active = isActive(pathname, n.href, n.match);
            return <Link key={n.href} href={n.href as any} aria-current={active ? 'page' : undefined} className={linkCls(active)}>{n.label}</Link>;
          })}
        </nav>

        <div className="ml-auto flex items-center gap-1.5 xl:gap-2.5">
          <Link href="/itinerary/new" className="hidden md:inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md whitespace-nowrap shrink-0 bg-crimson-700 text-white text-[13px] font-bold hover:bg-crimson-900 transition-colors shadow-sm">
            <Plus className="w-4 h-4" />New trip
          </Link>
          {notif && <NotificationBell initialUnread={notif.unread} initialItems={notif.items} />}
          <NavAccount actor={actor} walletLabel={walletLabel} perms={perms} compact />
          <button ref={mobileToggleRef} type="button" onClick={() => setMobileOpen(!mobileOpen)} className="xl:hidden w-11 h-11 inline-flex items-center justify-center rounded-md text-navy-700 hover:bg-navy-50" aria-label={mobileOpen ? 'Close menu' : 'Open menu'} aria-expanded={mobileOpen} aria-controls="mobile-menu">
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        // Below the 64px bar: scrolls on its own when taller than the screen (phones in landscape).
        <div id="mobile-menu" className="xl:hidden border-t border-border-subtle bg-surface max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain">
          <nav className="px-3 py-3 grid grid-cols-2 gap-1 text-sm" aria-label="Primary mobile">
            {nav.flatMap((n) => ('items' in n ? n.items : [n])).map((n) => {
              const active = isActive(pathname, n.href, (n as NavLink).match);
              return (
                <Link key={n.href} href={n.href as any} aria-current={active ? 'page' : undefined} className={cn('px-3 min-h-11 inline-flex items-center rounded-md font-semibold', active ? 'bg-crimson-50 text-crimson-700' : 'text-navy-700 hover:bg-surface-2')}>{n.label}</Link>
              );
            })}
            <Link href="/itinerary/new" className="col-span-2 mt-1 inline-flex items-center justify-center gap-1.5 h-11 rounded-md bg-crimson-700 text-white font-bold"><Plus className="w-4 h-4" />New trip</Link>
          </nav>
          {perms.wallet && (
            <div className="px-3 py-3 border-t border-border-subtle text-sm">
              <Link href="/statement" className="inline-flex items-center gap-1.5 min-h-11 text-navy-700"><Wallet className="w-4 h-4" /> Wallet <span className="money">{walletLabel}</span></Link>
            </div>
          )}
        </div>
      )}
    </header>
  );
}
