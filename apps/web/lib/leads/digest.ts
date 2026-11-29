// Who gets which follow-up in the morning digest. Pure, so it can be checked without a database.
// A due lead goes to its assignee, else whoever added it, else the agency owners.

export interface DueLead { id: string; agencyId: string; customerName: string; followUpAt: Date; assigneeId: string | null; createdById: string | null }
export interface DigestGroup { userId: string; agencyId: string; leads: DueLead[] }

export function groupDueLeads(leads: DueLead[], ownersByAgency: Map<string, string[]>, activeUserIds: Set<string>): DigestGroup[] {
  const groups = new Map<string, DigestGroup>();
  const add = (userId: string, l: DueLead) => {
    const g = groups.get(userId) ?? { userId, agencyId: l.agencyId, leads: [] };
    g.leads.push(l);
    groups.set(userId, g);
  };
  for (const l of leads) {
    const person = [l.assigneeId, l.createdById].find((u): u is string => !!u && activeUserIds.has(u));
    if (person) add(person, l);
    else for (const o of ownersByAgency.get(l.agencyId) ?? []) add(o, l);
  }
  for (const g of groups.values()) g.leads.sort((a, b) => a.followUpAt.getTime() - b.followUpAt.getTime());
  return [...groups.values()];
}
