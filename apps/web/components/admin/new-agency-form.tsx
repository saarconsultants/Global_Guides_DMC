'use client';
import { useActionState } from 'react';
import { Input, Label } from '@/components/ui/input';
import { Button, ButtonLink } from '@/components/ui/button';
import { createAgencyManualAction } from '@/app/actions/admin';
import { Info } from 'lucide-react';

export function NewAgencyForm() {
  const [state, formAction, pending] = useActionState(createAgencyManualAction, null);
  return (
    <form action={formAction} className="space-y-5">
      <div className="flex items-start gap-3 rounded-md border border-border-subtle bg-surface-2 px-4 py-3">
        <Info className="w-4 h-4 mt-0.5 shrink-0 text-ink-soft" aria-hidden />
        <p className="text-[13.5px] text-ink-soft leading-relaxed">
          We email the owner an invite link to set their password (valid for 7 days). If email is switched off, the next page shows the link for you to send yourself.
        </p>
      </div>
      <fieldset disabled={pending} className="contents">
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <Label required>Agency name</Label>
            <Input name="name" required maxLength={120} placeholder="e.g. Wandermark Travels Pvt Ltd" />
          </div>
          <div>
            <Label required>Owner email</Label>
            <Input name="email" type="email" required placeholder="owner@wandermark.in" />
          </div>
          <div>
            <Label>Contact phone</Label>
            <Input name="contact" type="tel" maxLength={40} placeholder="9XXXXXXXXX" />
          </div>
          <div>
            <Label>Default markup %</Label>
            <Input name="markupPct" type="number" step="any" min="0" max="100" defaultValue="15" />
          </div>
        </div>
        {state?.error && <p role="alert" className="rounded-md bg-danger-100 text-danger-500 px-3 py-2 text-sm">{state.error}</p>}
        <div className="flex items-center justify-end gap-2 pt-2">
          <ButtonLink href="/admin/agencies" variant="ghost">Cancel</ButtonLink>
          <Button type="submit" disabled={pending}>{pending ? 'Creating…' : 'Create agency and invite owner'}</Button>
        </div>
      </fieldset>
    </form>
  );
}
