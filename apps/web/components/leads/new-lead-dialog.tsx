'use client';
// "New lead": note down a phone, walk-in or WhatsApp enquiry without building a trip first.
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { toast } from '@/components/ui/toast';
import { createLeadAction } from '@/app/actions/leads';
import { LeadFormFields, type TeamMember } from './lead-form-fields';

export function NewLeadDialog({ team, currentUserId }: { team: TeamMember[]; currentUserId: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    start(async () => {
      try {
        const r = await createLeadAction(fd);
        if (!r.ok) { setError(r.error); return; }
        setOpen(false);
        toast.success('Lead added');
        router.push(`/leads/${r.id}` as any);
      } catch {
        setError('Could not save the lead. Check your connection and try again.');
      }
    });
  }

  return (
    <>
      <Button type="button" className="gap-1.5" onClick={() => { setError(null); setOpen(true); }}><Plus className="w-4 h-4" aria-hidden />New lead</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="New lead" size="lg">
        <form onSubmit={submit} className="space-y-4">
          <fieldset disabled={pending} className="contents">
            <LeadFormFields mode="new" team={team} currentUserId={currentUserId} />
          </fieldset>
          {error && <p role="alert" className="rounded-md bg-danger-100 text-danger-500 px-3 py-2 text-sm">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={pending} className="gap-2">{pending ? <><Spinner size="sm" className="text-white" />Saving…</> : 'Add lead'}</Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
