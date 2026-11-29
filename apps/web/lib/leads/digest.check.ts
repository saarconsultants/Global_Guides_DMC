// Self-check for the digest grouping: ../../node_modules/.bin/tsx lib/leads/digest.check.ts
import assert from 'node:assert/strict';
import { groupDueLeads, type DueLead } from './digest';

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const lead = (id: string, o: Partial<DueLead>): DueLead => ({ id, agencyId: 'A', customerName: id, followUpAt: d('2026-12-01'), assigneeId: null, createdById: null, ...o });
const owners = new Map([['A', ['owner1', 'owner2']], ['B', ['ownerB']]]);
const active = new Set(['owner1', 'owner2', 'ownerB', 'asha', 'ravi']);

const groups = groupDueLeads([
  lead('assigned', { assigneeId: 'asha', createdById: 'ravi' }),
  lead('created', { createdById: 'ravi', followUpAt: d('2026-11-28') }),
  lead('removedStaff', { assigneeId: 'gone', createdById: 'ravi', followUpAt: d('2026-11-30') }),
  lead('website', {}),
  lead('otherAgency', { agencyId: 'B' }),
], owners, active);

const by = new Map(groups.map((g) => [g.userId, g.leads.map((l) => l.id)]));
assert.deepEqual(by.get('asha'), ['assigned']);
assert.deepEqual(by.get('ravi'), ['created', 'removedStaff'], 'oldest first; a removed assignee falls back to the creator');
assert.deepEqual(by.get('owner1'), ['website']);
assert.deepEqual(by.get('owner2'), ['website']);
assert.deepEqual(by.get('ownerB'), ['otherAgency']);
assert.equal(groups.find((g) => g.userId === 'ownerB')!.agencyId, 'B');
assert.equal(groupDueLeads([], owners, active).length, 0);
console.log('digest checks passed');
