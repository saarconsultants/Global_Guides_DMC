// The /leads URL filters, shared by the list page and its CSV export so both list the same leads.
import { todayIST } from '@/lib/format';
import { calendarDate, followUpDueCutoff } from './form';
import type { LeadListFilter } from '@/lib/db/proposals';

export type LeadSearchParams = { q?: string; status?: string; due?: string; mine?: string; from?: string; to?: string };

/** Start of an India calendar day ("YYYY-MM-DD"), as the instant it begins; undefined when blank or invalid. */
function istDayStart(ymd: string | undefined): Date | undefined {
  return ymd && calendarDate(ymd) ? new Date(`${ymd.trim()}T00:00:00+05:30`) : undefined;
}

export function leadFilter(sp: LeadSearchParams, userId: string): LeadListFilter {
  // "Created" dates are shown in India time, so the filter uses India days too.
  const to = istDayStart(sp.to);
  return {
    q: sp.q, status: sp.status,
    dueBy: sp.due === '1' ? followUpDueCutoff(todayIST()) : undefined,
    assigneeId: sp.mine === '1' ? userId : undefined,
    from: istDayStart(sp.from),
    to: to ? new Date(to.getTime() + 86_400_000 - 1) : undefined,   // up to the end of the "to" day
  };
}
