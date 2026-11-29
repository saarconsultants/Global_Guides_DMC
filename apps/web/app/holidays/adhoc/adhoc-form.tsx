'use client';
import { useActionState } from 'react';
import { CheckCircle2, Mail } from 'lucide-react';
import { todayIST } from '@/lib/format';
import { Input, Label } from '@/components/ui/input';
import { Button, ButtonLink } from '@/components/ui/button';
import { submitAdhocGroupAction, type AdhocGroupState } from '@/app/actions/adhoc-group';

const initial: AdhocGroupState = { ok: false };

export function AdhocGroupForm() {
  const [state, formAction, pending] = useActionState(submitAdhocGroupAction, initial);
  const v = state.values ?? {};
  const today = todayIST();

  if (state.ok) {
    return (
      <div className="text-center py-6 space-y-3" role="status">
        <CheckCircle2 className="w-10 h-10 mx-auto text-success-500" />
        <h2 className="text-lg font-bold text-ink">Request sent to Global Guides</h2>
        <p className="text-sm text-[rgb(var(--text-secondary))] max-w-md mx-auto">
          We've saved this as a lead so you can track it. We'll get back to you.
        </p>
        <div className="flex items-center justify-center gap-2 pt-2">
          {state.leadId && <ButtonLink href={`/leads/${state.leadId}`} size="sm">Open the lead</ButtonLink>}
          <ButtonLink href="/holidays" size="sm" variant="ghost">Back to holidays</ButtonLink>
        </div>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-4">
      <fieldset disabled={pending} className="m-0 min-w-0 border-0 p-0 space-y-4">
        {state.error && (
          <p role="alert" className="rounded-md bg-danger-100 border border-danger-500/30 px-3 py-2 text-sm text-danger-500 font-medium">{state.error}</p>
        )}
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <Label htmlFor="adhoc-destinations" required>Destination(s)</Label>
            <Input id="adhoc-destinations" name="destinations" defaultValue={v.destinations} placeholder="Bali, Phuket, Dubai…" required />
          </div>
          <div>
            <Label htmlFor="adhoc-pax" required>Approx. group size</Label>
            <Input id="adhoc-pax" name="paxCount" defaultValue={v.paxCount} type="number" min={15} max={500} placeholder="e.g. 35" required />
          </div>
        </div>
        <div>
          <Label htmlFor="adhoc-name">Client or group name</Label>
          <Input id="adhoc-name" name="groupName" defaultValue={v.groupName} placeholder="e.g. Infosys Pune offsite" />
        </div>
        <div className="grid sm:grid-cols-3 gap-4">
          <div>
            <Label htmlFor="adhoc-from">Travel from</Label>
            <Input id="adhoc-from" name="fromDate" defaultValue={v.fromDate} min={today} type="date" className="font-mono uppercase text-[14px]" />
          </div>
          <div>
            <Label htmlFor="adhoc-to">Travel to</Label>
            <Input id="adhoc-to" name="toDate" defaultValue={v.toDate} min={today} type="date" className="font-mono uppercase text-[14px]" />
          </div>
          <div>
            <Label htmlFor="adhoc-nights">Nights</Label>
            <Input id="adhoc-nights" name="nights" defaultValue={v.nights} type="number" min={1} max={60} placeholder="6" />
          </div>
        </div>
        <div>
          <Label htmlFor="adhoc-type">Group type</Label>
          <select key={v.groupType ?? 'init'} id="adhoc-type" name="groupType" defaultValue={v.groupType} className="control">
            <option>Corporate offsite</option>
            <option>Wedding / family event</option>
            <option>College / school tour</option>
            <option>MICE / conference</option>
            <option>Other</option>
          </select>
        </div>
        <div>
          <Label htmlFor="adhoc-brief">Brief / special requirements</Label>
          <textarea id="adhoc-brief" name="brief" defaultValue={v.brief} rows={4} className="control h-auto py-2.5 text-[15px] placeholder:text-[rgb(var(--text-tertiary))] placeholder:font-normal" placeholder="Dietary preferences, accessibility, must-see activities, budget per head…" />
        </div>
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between pt-4 border-t border-border-subtle">
          <p className="text-xs text-[rgb(var(--text-secondary))]">We'll get back to you.</p>
          <Button type="submit" className="gap-1.5"><Mail className="w-4 h-4" />{pending ? 'Sending…' : 'Send request'}</Button>
        </div>
      </fieldset>
    </form>
  );
}
