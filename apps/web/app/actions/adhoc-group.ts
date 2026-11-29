'use server';
import { db } from '@/lib/db/client';
import { checkPermission } from '@/lib/auth/permissions';
import { emitNotification } from '@/lib/db/notifications';
import { notifyPlatform } from '@/lib/email/notify';
import { hit } from '@/lib/rate-limit';
import { todayIST } from '@/lib/format';
import { revalidatePath } from 'next/cache';

export interface AdhocGroupState {
  ok: boolean;
  error?: string;
  leadId?: string;
  /** What the agent typed, so a validation error does not wipe the form (React resets uncontrolled forms). */
  values?: Record<string, string>;
}

const GROUP_TYPES = ['Corporate offsite', 'Wedding / family event', 'College / school tour', 'MICE / conference', 'Other'];
const MAX_NIGHTS = 60;
const clip = (s: string, max: number) => (s.length > max ? s.slice(0, max) : s);

/**
 * Save an ad-hoc group quote request as a lead (source `group_request`, the platform inbox reads by source)
 * with the full brief in a note, and email it to the platform team.
 */
export async function submitAdhocGroupAction(_prev: AdhocGroupState, formData: FormData): Promise<AdhocGroupState> {
  const field = (k: string) => String(formData.get(k) ?? '').trim();
  const values = {
    destinations: field('destinations'), paxCount: field('paxCount'), groupName: field('groupName'),
    fromDate: field('fromDate'), toDate: field('toDate'), nights: field('nights'), groupType: field('groupType'), brief: field('brief'),
  };
  const fail = (error: string): AdhocGroupState => ({ ok: false, error, values });

  const perm = await checkPermission('lead.manage');
  if (!perm.ok) return fail(perm.error);
  const actor = perm.actor;

  const destinations = clip(values.destinations, 300);
  const paxCount = parseInt(values.paxCount, 10);
  const nightsRaw = parseInt(values.nights, 10);
  const groupType = GROUP_TYPES.includes(values.groupType) ? values.groupType : 'Other';
  const groupName = clip(values.groupName, 120);
  const brief = clip(values.brief, 4000);

  if (!destinations) return fail('Please tell us where the group wants to go.');
  if (!Number.isFinite(paxCount) || paxCount < 15) return fail('Group quotes start at 15 travellers. Please enter the approximate group size.');
  if (paxCount > 500) return fail('For groups over 500, enter 500 and give the real size in the brief.');

  const badDate = (s: string) => {
    if (!s) return false;
    const t = /^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(`${s}T00:00:00Z`) : NaN;
    return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== s;   // also rejects 2026-02-31
  };
  if (badDate(values.fromDate)) return fail('The "Travel from" date doesn\'t look right.');
  if (badDate(values.toDate)) return fail('The "Travel to" date doesn\'t look right.');
  if (values.fromDate && values.fromDate < todayIST()) return fail('"Travel from" must be today or later.');
  if (values.fromDate && values.toDate && values.toDate < values.fromDate) return fail('"Travel to" must be on or after "Travel from".');
  const fromDate = values.fromDate ? new Date(`${values.fromDate}T00:00:00Z`) : null;
  const toDate = values.toDate ? new Date(`${values.toDate}T00:00:00Z`) : null;

  let nights: number | null = Number.isFinite(nightsRaw) && nightsRaw > 0 ? Math.min(nightsRaw, MAX_NIGHTS) : null;
  if (!nights && fromDate && toDate) {
    const diff = Math.round((toDate.getTime() - fromDate.getTime()) / 86_400_000);
    if (diff > 0) nights = Math.min(diff, MAX_NIGHTS);
  }

  // Counted after validation so fixing a typo does not use up the hourly allowance.
  if (!(await hit(`group:agency:${actor.agencyId}`, 10, 3600)).ok) return fail('You have sent several group requests in the last hour. Please wait a little and try again.');

  const customerName = groupName || `${groupType} group (${paxCount} pax)`;
  const noteBody = [
    'Ad-hoc group quote request (sent to Global Guides)',
    `Group type: ${groupType}`,
    `Group size: about ${paxCount} travellers`,
    `Destinations: ${destinations}`,
    `Travel dates: ${values.fromDate || 'not set'} to ${values.toDate || 'not set'}`,
    `Nights: ${nights ?? 'not set'}`,
    `Brief: ${brief || 'none given'}`,
  ].join('\n');

  const lead = await db.lead.create({
    data: {
      agencyId: actor.agencyId,
      customerName,
      destinations,
      nights,
      travelDate: fromDate,
      adults: paxCount,
      source: 'group_request',
      status: 'NEW',
      createdById: actor.userId,
      notes: { create: { authorId: actor.userId, kind: 'NOTE', body: noteBody } },
    },
  });

  // Never fails the action (notifyPlatform logs and swallows errors).
  await notifyPlatform(
    `Group quote request: ${customerName} (${paxCount} pax)`,
    [
      `Agency: ${actor.agency?.name ?? actor.agencyId}${actor.agency?.code ? ` (${actor.agency.code})` : ''}`,
      `Requested by: ${actor.name ? `${actor.name} ` : ''}<${actor.email}>`,
      '',
      noteBody,
    ].join('\n'),
  );

  await emitNotification({
    agencyId: actor.agencyId,
    kind: 'LEAD_NEW',
    title: `Group quote requested: ${customerName}`,
    body: `${destinations} · about ${paxCount} travellers. Sent to Global Guides; they will get back to you.`,
    href: `/leads/${lead.id}`,
  });

  revalidatePath('/leads');
  return { ok: true, leadId: lead.id };
}
