'use server';
// Lead actions. Every action checks the role matrix (lead.manage) and the lead scope: counsellors only
// touch leads they created, are assigned to, or own a proposal of. Each returns { ok, error } so the
// screen can show the real reason (thrown messages are hidden in production).
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/db/client';
import { can, checkPermission, leadScope } from '@/lib/auth/permissions';
import { isLeadStatus, statusLabel } from '@/lib/labels';
import { calendarDate, leadSource, parseLeadFields } from '@/lib/leads/form';
import { emitNotification, later } from '@/lib/db/notifications';
import { notifyStaff } from '@/lib/email/notify';
import { formatTripDate } from '@/lib/format';
import { requireAgency } from '@/lib/auth/ctx';

type Result = { ok: true } | { ok: false; error: string };
type Actor = Extract<Awaited<ReturnType<typeof checkPermission>>, { ok: true }>['actor'];

const PROTECTED_QUOTES = ['ACCEPTED', 'BOOKED'];
const NOT_FOUND = 'This lead no longer exists, or it is not one of yours.';

function refresh(leadId?: string) {
  revalidatePath('/leads');
  revalidatePath('/dashboard');
  if (leadId) revalidatePath(`/leads/${leadId}`);
}

/** The lead when this actor may work on it, else null. */
function findLead(actor: Actor, leadId: string) {
  return db.lead.findFirst({ where: { id: leadId, agencyId: actor.agencyId, ...leadScope(actor) }, select: { id: true, customerName: true, assigneeId: true, status: true } });
}

/** A team member of the actor's agency, or null for "nobody". Undefined = not a valid choice. */
async function agencyUser(actor: Actor, id: string): Promise<{ id: string } | null | undefined> {
  if (!id) return null;
  return (await db.user.findFirst({ where: { id, agencyId: actor.agencyId }, select: { id: true } })) ?? undefined;
}

/** In-app + email to the new assignee (never to yourself). Email runs after the response is sent. */
async function tellAssignee(actor: Actor, lead: { id: string; customerName: string }, assigneeId: string | null) {
  if (!assigneeId || assigneeId === actor.userId) return;
  const by = actor.name ?? actor.email;
  await emitNotification({ agencyId: actor.agencyId, userId: assigneeId, kind: 'LEAD_ASSIGNED', title: `Lead assigned to you: ${lead.customerName}`, body: `Assigned by ${by}`, href: `/leads/${lead.id}` });
  later(() => notifyStaff({ agencyId: actor.agencyId, userId: assigneeId, template: 'lead_assigned', data: { customerName: lead.customerName, assignedBy: by, href: `/leads/${lead.id}` } }));
}

/** Quick "New lead" dialog: a phone, walk-in or WhatsApp enquiry noted without building a trip. */
export async function createLeadAction(formData: FormData): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const perm = await checkPermission('lead.manage');
  if (!perm.ok) return perm;
  const actor = perm.actor;
  const get = (k: string) => String(formData.get(k) ?? '');
  const parsed = parseLeadFields(get);
  if (!parsed.ok) return parsed;
  // Default owner of a new lead is whoever adds it. Only owner and ops hand leads to someone else
  // (same rule as assignLeadAction).
  const picked = can(actor.role, 'lead.viewAll') ? get('assigneeId') : '';
  const assignee = await agencyUser(actor, picked || actor.userId);
  if (assignee === undefined) return { ok: false, error: 'Pick someone from your team to look after this lead.' };
  const note = get('notes').trim().slice(0, 2000);

  const lead = await db.lead.create({
    data: {
      agencyId: actor.agencyId, ...parsed.data,
      source: leadSource(get('source')), status: 'NEW',
      createdById: actor.userId, assigneeId: assignee?.id ?? null,
      ...(note ? { notes: { create: { authorId: actor.userId, kind: 'NOTE', body: note } } } : {}),
    },
    select: { id: true, customerName: true },
  });
  await tellAssignee(actor, lead, assignee?.id ?? null);
  refresh();
  return { ok: true, id: lead.id };
}

export async function setLeadStatusAction(leadId: string, formData: FormData): Promise<Result> {
  const perm = await checkPermission('lead.manage');
  if (!perm.ok) return perm;
  const status = String(formData.get('status') ?? '');
  if (!isLeadStatus(status)) return { ok: false, error: 'Pick a stage from the list.' };
  const lead = await findLead(perm.actor, leadId);
  if (!lead) return { ok: false, error: NOT_FOUND };
  if (lead.status === status) return { ok: true };
  await db.lead.update({ where: { id: lead.id }, data: { status } });
  await db.leadNote.create({ data: { leadId, authorId: perm.actor.userId, kind: 'SYSTEM', body: `Stage changed to ${statusLabel(status)}` } });
  refresh(leadId);
  return { ok: true };
}

/** Edit lead: contact, trip request, travellers, budget, follow-up date and stage. */
export async function updateLeadAction(leadId: string, formData: FormData): Promise<Result> {
  const perm = await checkPermission('lead.manage');
  if (!perm.ok) return perm;
  const lead = await findLead(perm.actor, leadId);
  if (!lead) return { ok: false, error: NOT_FOUND };
  const parsed = parseLeadFields((k) => String(formData.get(k) ?? ''), { requireContact: false });
  if (!parsed.ok) return parsed;
  const status = String(formData.get('status') ?? '');
  await db.lead.update({ where: { id: lead.id }, data: { ...parsed.data, ...(isLeadStatus(status) ? { status } : {}) } });
  if (isLeadStatus(status) && status !== lead.status) {
    await db.leadNote.create({ data: { leadId, authorId: perm.actor.userId, kind: 'SYSTEM', body: `Stage changed to ${statusLabel(status)}` } });
  }
  refresh(leadId);
  return { ok: true };
}

/** Set or clear the follow-up date (blank clears it). */
export async function setLeadFollowUpAction(leadId: string, formData: FormData): Promise<Result> {
  const perm = await checkPermission('lead.manage');
  if (!perm.ok) return perm;
  const date = calendarDate(String(formData.get('followUpAt') ?? ''));
  if (date === undefined) return { ok: false, error: 'Pick a valid follow-up date.' };
  const lead = await findLead(perm.actor, leadId);
  if (!lead) return { ok: false, error: NOT_FOUND };
  await db.lead.update({ where: { id: lead.id }, data: { followUpAt: date } });
  await db.leadNote.create({ data: { leadId, authorId: perm.actor.userId, kind: 'SYSTEM', body: date ? `Follow-up set for ${formatTripDate(date)}` : 'Follow-up cleared' } });
  refresh(leadId);
  return { ok: true };
}

/** Owner and ops hand a lead to a team member; the new assignee is told in the app and by email. */
export async function assignLeadAction(leadId: string, formData: FormData): Promise<Result> {
  const perm = await checkPermission('lead.manage');
  if (!perm.ok) return perm;
  const actor = perm.actor;
  if (!can(actor.role, 'lead.viewAll')) return { ok: false, error: 'Ask your agency owner or ops to reassign this lead.' };
  const lead = await findLead(actor, leadId);
  if (!lead) return { ok: false, error: NOT_FOUND };
  const user = await agencyUser(actor, String(formData.get('assigneeId') ?? ''));
  if (user === undefined) return { ok: false, error: 'Pick someone from your team.' };
  const assigneeId = user?.id ?? null;
  if (assigneeId === lead.assigneeId) return { ok: true };
  await db.lead.update({ where: { id: lead.id }, data: { assigneeId } });
  const who = assigneeId ? await db.user.findUnique({ where: { id: assigneeId }, select: { name: true, email: true } }) : null;
  await db.leadNote.create({ data: { leadId, authorId: actor.userId, kind: 'SYSTEM', body: who ? `Assigned to ${who.name ?? who.email}` : 'Unassigned' } });
  await tellAssignee(actor, lead, assigneeId);
  refresh(leadId);
  return { ok: true };
}

const VALID_NOTE_KINDS = ['NOTE', 'CALL', 'EMAIL', 'WHATSAPP'] as const;

export async function addLeadNoteAction(leadId: string, formData: FormData): Promise<Result> {
  const perm = await checkPermission('lead.manage');
  if (!perm.ok) return perm;
  const body = String(formData.get('body') ?? '').trim().slice(0, 2000);
  const kind = String(formData.get('kind') ?? 'NOTE');
  if (!body) return { ok: false, error: 'Write the note first.' };
  if (!(VALID_NOTE_KINDS as readonly string[]).includes(kind)) return { ok: false, error: 'Pick a note type.' };
  const lead = await findLead(perm.actor, leadId);
  if (!lead) return { ok: false, error: NOT_FOUND };
  await db.leadNote.create({ data: { leadId, authorId: perm.actor.userId, kind, body } });
  revalidatePath(`/leads/${leadId}`);
  return { ok: true };
}

export async function deleteLeadNoteAction(noteId: string, leadId: string): Promise<Result> {
  const perm = await checkPermission('lead.manage');
  if (!perm.ok) return perm;
  const actor = perm.actor;
  // Tenant-scoped through the lead, so a forged id can never reach another agency's note.
  const note = await db.leadNote.findFirst({ where: { id: noteId, lead: { agencyId: actor.agencyId } }, select: { authorId: true, kind: true } });
  if (!note) return { ok: false, error: 'This note was already deleted.' };
  if (note.kind === 'SYSTEM') return { ok: false, error: 'Activity entries can’t be deleted.' };
  if (note.authorId !== actor.userId && actor.role !== 'AGENCY_OWNER') return { ok: false, error: 'Only the person who wrote this note or the agency owner can delete it.' };
  await db.leadNote.deleteMany({ where: { id: noteId, lead: { agencyId: actor.agencyId } } });
  revalidatePath(`/leads/${leadId}`);
  return { ok: true };
}

/**
 * Deletes a lead, its notes and its quotes. Agency owner only. Refused when any quote was accepted,
 * booked or paid: bookings, payments and invoices are financial records and must keep their proposal.
 * Commission estimates on the quotes are only projections, so they go with them.
 */
export async function deleteLeadAction(leadId: string): Promise<Result> {
  const perm = await checkPermission('lead.manage');
  if (!perm.ok) return perm;
  const actor = perm.actor;
  if (actor.role !== 'AGENCY_OWNER' && actor.role !== 'SUPER_ADMIN') return { ok: false, error: 'Only the agency owner can delete leads. Mark it as Lost instead.' };
  const lead = await db.lead.findFirst({
    where: { id: leadId, agencyId: actor.agencyId },
    select: { id: true, proposals: { select: { id: true, status: true } } },
  });
  if (!lead) return { ok: false, error: 'This lead no longer exists.' };

  const proposalIds = lead.proposals.map((p) => p.id);
  const [bookings, payments, invoices] = await Promise.all([
    db.booking.count({ where: { proposalId: { in: proposalIds } } }),
    db.customerPayment.count({ where: { proposalId: { in: proposalIds } } }),
    db.invoice.count({ where: { proposalId: { in: proposalIds } } }),
  ]);
  if (bookings > 0 || lead.proposals.some((p) => PROTECTED_QUOTES.includes(p.status))) {
    return { ok: false, error: 'This lead has an accepted or booked quote, so it can’t be deleted. Mark it as Lost instead.' };
  }
  if (payments > 0 || invoices > 0) {
    return { ok: false, error: 'This lead has a customer payment or an invoice, so it can’t be deleted. Mark it as Lost instead.' };
  }

  await db.$transaction([
    db.notification.deleteMany({
      where: { agencyId: actor.agencyId, OR: [{ href: `/leads/${leadId}` }, ...proposalIds.map((id) => ({ href: { contains: id } }))] },
    }),
    db.commissionEntry.deleteMany({ where: { proposalId: { in: proposalIds }, agencyId: actor.agencyId } }),
    db.proposal.deleteMany({ where: { id: { in: proposalIds }, agencyId: actor.agencyId } }),
    db.lead.delete({ where: { id: leadId } }),   // notes go with it (cascade)
  ]);
  for (const path of ['/leads', '/proposals', '/dashboard', '/reports']) revalidatePath(path);
  return { ok: true };
}

/** Read-only: the lead's contact details, to prefill the builder's save dialog for a trip started from a lead. */
export async function leadContactAction(leadId: string): Promise<{ name: string; email: string; phone: string } | null> {
  const actor = await requireAgency();
  const lead = await db.lead.findFirst({
    where: { id: String(leadId), agencyId: actor.agencyId, ...leadScope(actor) },
    select: { customerName: true, customerEmail: true, customerPhone: true },
  });
  if (!lead) return null;
  return { name: lead.customerName === 'Unknown customer' ? '' : lead.customerName, email: lead.customerEmail ?? '', phone: lead.customerPhone ?? '' };
}
