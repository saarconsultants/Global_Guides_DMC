'use client';
import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { Bell, Check, Sparkles, Send, Eye, PartyPopper, Undo2, Clock, CheckCircle2, Users, UserCheck } from 'lucide-react';
import { markReadAction, getNotificationsAction } from '@/app/actions/notifications';
import { formatDateTimeIST } from '@/lib/format';
import { cn } from '@/lib/utils';
import Link from 'next/link';

interface NotifItem {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  href: string | null;
  readAt: string | null;
  createdAt: string;
}

interface Props {
  initialUnread: number;
  initialItems: NotifItem[];
}

const kindIcon: Record<string, React.ComponentType<{ className?: string }>> = {
  PROPOSAL_SENT: Send,
  PROPOSAL_VIEWED: Eye,
  PROPOSAL_ACCEPTED: PartyPopper,
  PROPOSAL_DECLINED: Undo2,
  PROPOSAL_CHANGES_REQUESTED: Undo2,
  LEAD_NEW: Sparkles,
  LEAD_FOLLOWUP: Clock,
  LEAD_ASSIGNED: UserCheck,
  BOOKING_CONFIRMED: CheckCircle2,
  TEAM_JOINED: Users,
};

export function NotificationBell({ initialUnread, initialItems }: Props) {
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(initialUnread);
  const [items, setItems] = useState(initialItems);
  const [, start] = useTransition();
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const openRef = useRef(open);
  openRef.current = open;

  // New data from a server render (e.g. after a save) replaces what the bell holds.
  useEffect(() => { setUnread(initialUnread); setItems(initialItems); }, [initialUnread, initialItems[0]?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Light poll: once a minute while the tab is visible and the panel is closed.
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible' || openRef.current) return;
      getNotificationsAction().then((r) => { setUnread(r.unread); setItems(r.items); }).catch(() => {});
    }, 60_000);
    return () => clearInterval(t);
  }, []);

  // close on outside click
  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  function openAndMarkRead() {
    setOpen((o) => !o);
    // Mark read only what the panel shows; older unread items stay unread.
    const ids = items.filter((n) => !n.readAt).map((n) => n.id);
    if (!open && ids.length) {
      setUnread((u) => Math.max(0, u - ids.length));
      setItems((cur) => cur.map((n) => n.readAt ? n : ({ ...n, readAt: new Date().toISOString() })));
      start(() => markReadAction(ids));
    }
  }

  return (
    <div
      ref={wrapRef}
      className="relative"
      // Escape closes and returns focus to the bell; tabbing out closes too.
      onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); buttonRef.current?.focus(); } }}
      onBlur={(e) => { if (open && !wrapRef.current?.contains(e.relatedTarget as Node | null)) setOpen(false); }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={openAndMarkRead}
        className="inline-flex items-center justify-center w-11 h-11 lg:w-9 lg:h-9 rounded-md text-navy-700 hover:bg-navy-50 hover:text-ink transition-colors cursor-pointer relative"
      >
        <Bell className="w-4 h-4" aria-hidden />
        {unread > 0 && (
          <span aria-hidden className="absolute -top-0.5 -right-0.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-crimson-700 text-white text-[10px] font-bold border-2 border-surface tnum">{unread > 9 ? '9+' : unread}</span>
        )}
      </button>

      {open && (
        <div id={panelId} className="fixed left-4 right-4 top-[68px] sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[360px] z-50 bg-surface text-[rgb(var(--text-primary))] rounded-lg shadow-xl border border-border-subtle overflow-hidden gg-pop origin-top-right">
          <header className="px-4 py-3 border-b border-border-subtle flex items-center justify-between">
            <p className="font-bold text-sm">Notifications</p>
            {items.length > 0 && unread === 0 && <span className="text-xs text-success-500 inline-flex items-center gap-1"><Check className="w-3 h-3" />All caught up</span>}
          </header>

          <div className="max-h-[420px] overflow-y-auto">
            {items.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <div className="w-12 h-12 mx-auto rounded-md bg-navy-50 text-crimson-700 inline-flex items-center justify-center mb-3"><Sparkles className="w-5 h-5" /></div>
                <p className="text-sm font-medium text-navy-900">Nothing yet</p>
                <p className="text-xs text-[rgb(var(--text-secondary))] mt-1">When a customer opens a proposal or a lead changes state, you'll see it here.</p>
              </div>
            ) : (
              <ul className="divide-y divide-border-subtle">
                {items.map((n) => {
                  const inner = (
                    <div className={cn('px-4 py-3 flex gap-3 hover:bg-surface-2 transition-colors', !n.readAt && 'bg-amber-50/40')}>
                      <span className="w-5 inline-flex justify-center flex-shrink-0 text-[rgb(var(--text-tertiary))]" aria-hidden="true">{(() => { const I = kindIcon[n.kind] ?? Bell; return <I className="w-4 h-4" />; })()}</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-navy-900 leading-snug">{n.title}</p>
                        {n.body && <p className="text-xs text-[rgb(var(--text-secondary))] mt-0.5 leading-snug line-clamp-2">{n.body}</p>}
                        <p className="text-[10px] text-[rgb(var(--text-tertiary))] mt-1">{formatDateTimeIST(n.createdAt)}</p>
                      </div>
                      {!n.readAt && <><span className="w-2 h-2 rounded-full bg-amber-500 mt-2 flex-shrink-0" aria-hidden /><span className="sr-only">Unread</span></>}
                    </div>
                  );
                  return n.href ? (
                    <li key={n.id}><Link href={n.href as any} onClick={() => setOpen(false)} className="block">{inner}</Link></li>
                  ) : (
                    <li key={n.id}>{inner}</li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
