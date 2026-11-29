'use client';
// The lead form fields, shared by the New lead and Edit lead dialogs. Names match lib/leads/form.ts.
import { FormField, Input, Label, useFieldId } from '@/components/ui/input';
import { LEAD_STATUSES, MANUAL_LEAD_SOURCES, leadSourceLabel, statusLabel } from '@/lib/labels';

export interface LeadFormValues {
  customerName?: string; customerEmail?: string | null; customerPhone?: string | null;
  destinations?: string; originCity?: string | null; travelDate?: string | null; nights?: number | null;
  adults?: number | null; children?: number | null; budgetRupees?: number | null; followUpAt?: string | null; status?: string;
}
export interface TeamMember { id: string; name: string }

function Select({ name, defaultValue, children }: { name: string; defaultValue?: string; children: React.ReactNode }) {
  const id = useFieldId() ?? undefined;
  return <select id={id} name={name} defaultValue={defaultValue} className="control">{children}</select>;
}

export function LeadFormFields({ values = {}, mode, team, currentUserId }: { values?: LeadFormValues; mode: 'new' | 'edit'; team?: TeamMember[]; currentUserId?: string }) {
  const v = values;
  return (
    <div className="space-y-4">
      <FormField><Label required>Customer name</Label><Input name="customerName" defaultValue={v.customerName ?? ''} required maxLength={120} autoComplete="off" /></FormField>
      <div className="grid sm:grid-cols-2 gap-3">
        <FormField><Label>Phone or WhatsApp</Label><Input name="customerPhone" type="tel" defaultValue={v.customerPhone ?? ''} placeholder="98765 43210" maxLength={32} /></FormField>
        <FormField><Label>Email</Label><Input name="customerEmail" type="email" defaultValue={v.customerEmail ?? ''} maxLength={254} /></FormField>
      </div>
      <p className="-mt-2 text-xs text-[rgb(var(--text-secondary))]">Add a phone number or an email (or both).</p>
      <div className="grid sm:grid-cols-2 gap-3">
        <FormField><Label>Destinations</Label><Input name="destinations" defaultValue={v.destinations ?? ''} placeholder="e.g. Bali, Singapore" maxLength={300} /></FormField>
        <FormField><Label>Leaving from</Label><Input name="originCity" defaultValue={v.originCity ?? ''} placeholder="e.g. Pune" maxLength={80} /></FormField>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <FormField className="col-span-2"><Label>Travel date</Label><Input name="travelDate" type="date" defaultValue={v.travelDate ?? ''} /></FormField>
        <FormField><Label>Nights</Label><Input name="nights" type="number" inputMode="numeric" min={1} max={60} defaultValue={v.nights ?? ''} /></FormField>
        <FormField><Label>Adults</Label><Input name="adults" type="number" inputMode="numeric" min={1} max={50} defaultValue={v.adults ?? ''} /></FormField>
        <FormField><Label>Children</Label><Input name="children" type="number" inputMode="numeric" min={0} max={20} defaultValue={v.children ?? ''} /></FormField>
        <FormField className="col-span-2 sm:col-span-3"><Label>Budget (₹, whole trip)</Label><Input name="budget" inputMode="decimal" defaultValue={v.budgetRupees ?? ''} placeholder="e.g. 150000" /></FormField>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <FormField><Label>Follow up on</Label><Input name="followUpAt" type="date" defaultValue={v.followUpAt ?? ''} /></FormField>
        {mode === 'new' ? (
          <FormField><Label>How did they reach you?</Label>
            <Select name="source" defaultValue="phone">
              {MANUAL_LEAD_SOURCES.map((s) => <option key={s} value={s}>{leadSourceLabel(s)!.replace(/^./, (c) => c.toUpperCase())}</option>)}
            </Select>
          </FormField>
        ) : (
          <FormField><Label>Stage</Label>
            <Select name="status" defaultValue={v.status}>
              {LEAD_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
            </Select>
          </FormField>
        )}
      </div>
      {mode === 'new' && team && team.length > 1 && (
        <FormField><Label>Looked after by</Label>
          <Select name="assigneeId" defaultValue={currentUserId}>
            {team.map((m) => <option key={m.id} value={m.id}>{m.id === currentUserId ? `${m.name} (you)` : m.name}</option>)}
          </Select>
        </FormField>
      )}
      {mode === 'new' && (
        <FormField><Label>Notes</Label>
          <NotesArea />
        </FormField>
      )}
    </div>
  );
}

function NotesArea() {
  const id = useFieldId() ?? undefined;
  return <textarea id={id} name="notes" maxLength={2000} rows={3} placeholder="What did the customer ask for?" className="w-full rounded-md border border-border bg-surface px-3.5 py-2.5 text-[15px] text-ink focus:border-crimson-700 focus:outline-none focus:ring-2 focus:ring-crimson-700/15" />;
}
