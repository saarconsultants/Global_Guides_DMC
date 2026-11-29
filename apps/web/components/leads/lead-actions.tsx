'use client';
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { deleteLeadAction, updateLeadAction } from '@/app/actions/leads';
import { Eye, FileDown, Pencil, Trash2 } from 'lucide-react';
import { LeadFormFields, type LeadFormValues } from './lead-form-fields';

export interface LeadActionsLead extends LeadFormValues {
  id: string;
  customerName: string;
  status: string;
}

export function LeadActions({ lead, latestProposalId, quoteCount = 0, deleteLocked = false, canDelete = false, showView = true, redirectAfterDelete = false }: {
  lead: LeadActionsLead; latestProposalId?: string | null; quoteCount?: number; deleteLocked?: boolean;
  /** Only the agency owner may delete leads; the bin is hidden for everyone else. */
  canDelete?: boolean;
  showView?: boolean;
  /** On the lead's own page: go back to the list once it is deleted. */
  redirectAfterDelete?: boolean;
}) {
  const [editOpen, setEditOpen] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const router = useRouter();

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setEditError(null);
    start(async () => {
      try {
        const r = await updateLeadAction(lead.id, fd);
        if (!r.ok) { setEditError(r.error); return; }
        toast.success('Lead updated');
        setEditOpen(false);
      } catch {
        setEditError('Could not save the lead. Check your connection and try again.');
      }
    });
  }

  async function remove() {
    setDeleteError(null);
    setDeleting(true);
    try {
      const res = await deleteLeadAction(lead.id);
      if (!res.ok) { setDeleteError(res.error); return; }
      setDeleteOpen(false);
      toast.success('Lead deleted', `${lead.customerName} was removed.`);
      if (redirectAfterDelete) router.push('/leads');
    } catch {
      setDeleteError('Could not delete this lead. Try again.');
    } finally {
      setDeleting(false);
    }
  }

  const iconBtn = 'w-11 h-11 lg:w-10 lg:h-10 inline-flex items-center justify-center rounded-md text-[rgb(var(--text-secondary))] hover:bg-surface-2 hover:text-ink';
  return (
    <div className="flex items-center justify-end gap-1">
      {showView && (
        <Link href={`/leads/${lead.id}` as any} title="View lead" aria-label={`View lead ${lead.customerName}`} className={iconBtn}>
          <Eye className="w-4 h-4" aria-hidden />
        </Link>
      )}
      {latestProposalId !== undefined && (latestProposalId ? (
        <a href={`/api/proposal-pdf/${latestProposalId}`} target="_blank" rel="noreferrer" title="Download latest proposal PDF" aria-label={`Download latest proposal PDF for ${lead.customerName} (opens in a new tab)`} className={iconBtn}>
          <FileDown className="w-4 h-4" aria-hidden />
        </a>
      ) : (
        <span title="No proposal yet" role="img" aria-label="No proposal yet" className="w-11 h-11 lg:w-10 lg:h-10 inline-flex items-center justify-center rounded-md text-[rgb(var(--text-tertiary))] opacity-40 cursor-not-allowed">
          <FileDown className="w-4 h-4" aria-hidden />
        </span>
      ))}
      <button type="button" onClick={() => { setEditError(null); setEditOpen(true); }} title="Edit lead" aria-label={`Edit lead ${lead.customerName}`} className={iconBtn}>
        <Pencil className="w-4 h-4" aria-hidden />
      </button>
      {canDelete && (
        <button type="button" onClick={() => { setDeleteError(null); setDeleteOpen(true); }} title="Delete lead" aria-label={`Delete lead ${lead.customerName}`} className="w-11 h-11 lg:w-10 lg:h-10 inline-flex items-center justify-center rounded-md text-[rgb(var(--text-secondary))] hover:bg-danger-100 hover:text-danger-500">
          <Trash2 className="w-4 h-4" aria-hidden />
        </button>
      )}

      <Dialog open={editOpen} onClose={() => setEditOpen(false)} title="Edit lead" size="lg">
        <form onSubmit={save} className="space-y-4 text-left">
          <fieldset disabled={pending} className="contents">
            <LeadFormFields mode="edit" values={lead} />
          </fieldset>
          {editError && <p role="alert" className="rounded-md bg-danger-100 text-danger-500 px-3 py-2 text-sm">{editError}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save lead'}</Button>
          </div>
        </form>
      </Dialog>

      {canDelete && (
        <Dialog open={deleteOpen} onClose={() => setDeleteOpen(false)} title="Delete this lead?" size="sm">
          <div className="space-y-4 text-left">
            {deleteLocked ? (
              <p className="text-sm text-ink"><span className="font-bold">{lead.customerName}</span> has an accepted or booked quote, so this lead can&apos;t be deleted. Mark it as Lost instead.</p>
            ) : (
              <p className="text-sm text-ink">
                <span className="font-bold">{lead.customerName}</span> and all its notes will be permanently deleted
                {quoteCount > 0 ? <>, along with <span className="font-bold">{quoteCount} quote{quoteCount !== 1 ? 's' : ''}</span>. Any links already shared with the customer will stop working</> : ''}. This can&apos;t be undone.
              </p>
            )}
            {deleteError && <p role="alert" className="text-sm text-danger-500">{deleteError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setDeleteOpen(false)}>{deleteLocked ? 'Close' : 'Keep lead'}</Button>
              {!deleteLocked && <Button type="button" disabled={deleting} onClick={remove} variant="destructive">{deleting ? 'Deleting…' : 'Delete lead'}</Button>}
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
