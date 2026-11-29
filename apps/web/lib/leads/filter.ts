// The /leads URL filters, shared by the list page and its CSV export so both list the same leads.
import { todayIST } from '@/lib/format';
import { calendarDate, followUpDueCutoff } from './form';
import type { LeadListFilter } from '@/lib/db/proposals';

export type LeadSearchParams = { q?: string; status?: string; due?: string; mine?: string; from?: string; to?: string };

export function leadFilter(sp: LeadSearchParams, userId: string): LeadListFilter {
  const from = calendarDate(sp.from ?? '') ?? undefined;
  const to = calendarDate(sp.to ?? '');
  return {
    q: sp.q, status: sp.status,
    dueBy: sp.due === '1' ? followUpDueCutoff(todayIST()) : undefined,
    assigneeId: sp.mine === '1' ? userId : undefined,
    from, to: to ? new Date(to.getTime() + 86_400_000 - 1) : undefined,   // up to the end of the "to" day
  };
}
