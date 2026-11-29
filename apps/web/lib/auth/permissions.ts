// Role matrix (DECISIONS.md "Accounts, sign-up, roles") and the server guards that enforce it.
// Server-only (imports the DB through ctx.ts). For the UI, `can(role, action)` is pure: pass the
// actor's role from a server component and hide what the role cannot do.
//
//   AGENCY_OWNER  everything in the agency
//   OPS           build/save/send/book/cancel trips, see wallet + statement, manage all leads
//   COUNSELLOR    build/save/send trips; only leads and proposals they created or are assigned to
//   SUPER_ADMIN   everything; while "viewing as agency" it is look-only (write actions refused)

import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { getActor, requireAgency, type ActorContext, type Role } from './ctx';

type AgencyRole = Exclude<Role, 'SUPER_ADMIN'>;
const ALL: AgencyRole[] = ['AGENCY_OWNER', 'OPS', 'COUNSELLOR'];
const OWNER_OPS: AgencyRole[] = ['AGENCY_OWNER', 'OPS'];
const OWNER: AgencyRole[] = ['AGENCY_OWNER'];

/** One row per action: which agency roles may do it, and whether it changes data (refused while impersonating). */
const MATRIX = {
  'trip.build':          { roles: ALL,       write: true,  deny: 'You can’t change trips.' },               // build, save, copy, revise, send
  'booking.create':      { roles: OWNER_OPS, write: true,  deny: 'Ask your agency owner or ops to book.' },
  'booking.cancel':      { roles: OWNER_OPS, write: true,  deny: 'Ask your agency owner or ops to cancel.' },
  'wallet.view':         { roles: OWNER_OPS, write: false, deny: 'Only the agency owner and ops can see the wallet.' },
  'wallet.topup':        { roles: OWNER,     write: true,  deny: 'Only the agency owner can top up the wallet.' },
  'settings.branding':   { roles: OWNER,     write: true,  deny: 'Only the agency owner can change branding.' },
  'settings.markup':     { roles: OWNER,     write: true,  deny: 'Only the agency owner can change markup.' },
  'settings.currency':   { roles: OWNER,     write: true,  deny: 'Only the agency owner can change the currency.' },
  'settings.tax':        { roles: OWNER,     write: true,  deny: 'Only the agency owner can change tax and terms.' },
  'team.manage':         { roles: OWNER,     write: true,  deny: 'Only the agency owner can manage the team.' },
  'lead.manage':         { roles: ALL,       write: true,  deny: 'You can’t change leads.' },              // scope with leadScope()
  'lead.view':           { roles: ALL,       write: false, deny: 'You can’t see leads.' },                 // read only (CSV export); scope with leadScope()
  'lead.viewAll':        { roles: OWNER_OPS, write: false, deny: 'You can only see your own leads.' },
  'proposal.viewAll':    { roles: OWNER_OPS, write: false, deny: 'You can only see your own proposals.' },
  'cost.view':           { roles: OWNER_OPS, write: false, deny: 'Net cost and margin are hidden for your role.' },
  'performance.viewAll': { roles: OWNER_OPS, write: false, deny: 'You can only see your own performance.' },
  'profile.edit':        { roles: ALL,       write: true,  deny: 'You can’t change this profile.' },       // own name/password
} as const satisfies Record<string, { roles: AgencyRole[]; write: boolean; deny: string }>;

export type Action = keyof typeof MATRIX;

export const LOOK_ONLY = 'View as agency is look-only. Stop viewing as this agency to make changes.';

/** Pure role check (no impersonation rule). SUPER_ADMIN may do everything. */
export function can(role: Role | null | undefined, action: Action): boolean {
  if (!role) return false;
  if (role === 'SUPER_ADMIN') return true;
  return (MATRIX[action].roles as readonly string[]).includes(role);
}

/** Why `actor` may not do `action`, or null when allowed. Includes the look-only rule. */
export function denyReason(actor: Pick<ActorContext, 'role' | 'impersonating'>, action: Action): string | null {
  if (!can(actor.role, action)) return MATRIX[action].deny;
  if (actor.impersonating && MATRIX[action].write) return LOOK_ONLY;
  return null;
}

/** Thrown by requirePermission/assertCanWrite. Its message is safe to show to the user. */
export class PermissionError extends Error {
  constructor(message: string) { super(message); this.name = 'PermissionError'; }
}

type AgencyActor = ActorContext & { agencyId: string };

/** For server actions that return `{ ok, error }` (thrown messages are hidden in production). Never redirects. */
export async function checkPermission(action: Action): Promise<{ ok: true; actor: AgencyActor } | { ok: false; error: string; status: 401 | 403 }> {
  const a = await getActor();
  if (!a) return { ok: false, error: 'Your session has ended. Sign in again.', status: 401 };
  if (!a.agencyId) return { ok: false, error: 'Open an agency first.', status: 403 };
  const why = denyReason(a, action);
  return why ? { ok: false, error: why, status: 403 } : { ok: true, actor: a as AgencyActor };
}

/** For pages and lib helpers: the actor, or redirect to /login (signed out), or throw PermissionError. */
export async function requirePermission(action: Action): Promise<AgencyActor> {
  const a = await requireAgency();
  const why = denyReason(a, action);
  if (why) throw new PermissionError(why);
  return a;
}

/** For route handlers: the actor, or a ready 401/403 JSON response `{ ok: false, error }`.
 *  const a = await routePermission('booking.create'); if (a instanceof Response) return a; */
export async function routePermission(action: Action): Promise<AgencyActor | NextResponse> {
  const r = await checkPermission(action);
  return r.ok ? r.actor : NextResponse.json({ ok: false, error: r.error }, { status: r.status });
}

/** For writes not in the matrix (e.g. a lead note): refuse while a SUPER_ADMIN is viewing as an agency. */
export function assertCanWrite(actor: Pick<ActorContext, 'impersonating'>): void {
  if (actor.impersonating) throw new PermissionError(LOOK_ONLY);
}

/** Prisma `where` fragment limiting leads to the ones this actor may see (merge into the lead query). */
export function leadScope(actor: Pick<ActorContext, 'role' | 'userId'>): Prisma.LeadWhereInput {
  if (can(actor.role, 'lead.viewAll')) return {};
  // Old leads have no createdById: they still count as yours when you own one of their proposals.
  return { OR: [{ createdById: actor.userId }, { assigneeId: actor.userId }, { proposals: { some: { ownerUserId: actor.userId } } }] };
}

/** Prisma `where` fragment limiting proposals to the ones this actor may see. */
export function proposalScope(actor: Pick<ActorContext, 'role' | 'userId'>): Prisma.ProposalWhereInput {
  if (can(actor.role, 'proposal.viewAll')) return {};
  return { OR: [{ ownerUserId: actor.userId }, { lead: { assigneeId: actor.userId } }] };
}
