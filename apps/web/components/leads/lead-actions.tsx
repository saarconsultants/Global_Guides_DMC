'use client';
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { toast } from '@/components/ui/toast';
import { deleteLeadAction, updateLeadAction } from '@/app/actions/leads';
import { Eye, FileDown, Pencil, Trash2 } from 'lucide-react';
import { statusLabel } from '@/lib/labels';

interface Lead {
  id: string;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string | null;
  status: string;
}

const STATUSES = ['NEW', 'QUOTED', 'FOLLOWUP', 'BOOKED', 'LOST'];

export function LeadActions({ lead, latestProposalId, quoteCount = 0, deleteLocked = false }: { lead: Lead; latestProposalId?: string | null; quoteCount?: number; deleteLocked?: boolean }) {
  const [editOpen, setEditOpen] = useState(false);
  const [pending, start] = useTransition();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    start(async () => {
      try {
        await updateLeadAction(lead.id, fd);
        toast.success('Lead updated');
        setEditOpen(false);
      } catch (err: any) {
        toast.error('Update failed', 'Please try again.');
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
    } catch {
      setDeleteError('Could not delete this lead. Try again.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="flex items-center justify-end gap-1">
      <Link href={`/leads/${lead.id}` as any} title="View lead" aria-label={`View lead ${lead.customerName}`} className="w-11 h-11 lg:w-10 lg:h-10 inline-flex items-center justify-center rounded-md text-[rgb(var(--text-secondary))] hover:bg-surface-2 hover:text-ink">
        <Eye className="w-4 h-4" />
      </Link>
      {latestProposalId ? (
        <a href={`/api/proposal-pdf/${latestProposalId}`} target="_blank" rel="noreferrer" title="Download latest proposal PDF" aria-label={`Download latest proposal PDF for ${lead.customerName}`} className="w-11 h-11 lg:w-10 lg:h-10 inline-flex items-center justify-center rounded-md text-[rgb(var(--text-secondary))] hover:bg-surface-2 hover:text-ink">
          <FileDown className="w-4 h-4" />
        </a>
      ) : (
        <span title="No proposal yet" aria-label="No proposal yet" role="img" className="w-11 h-11 lg:w-10 lg:h-10 inline-flex items-center justify-center rounded-md text-[rgb(var(--text-tertiary))] opacity-40 cursor-not-allowed">
          <FileDown className="w-4 h-4" />
        </span>
      )}
      <button type="button" onClick={() => setEditOpen(true)} title="Edit lead" aria-label={`Edit lead ${lead.customerName}`} className="w-11 h-11 lg:w-10 lg:h-10 inline-flex items-center justify-center rounded-md text-[rgb(var(--text-secondary))] hover:bg-surface-2 hover:text-ink">
        <Pencil className="w-4 h-4" />
      </button>
      <button type="button" onClick={() => { setDeleteError(null); setDeleteOpen(true); }} title="Delete lead" aria-label={`Delete lead ${lead.customerName}`} className="w-11 h-11 lg:w-10 lg:h-10 inline-flex items-center justify-center rounded-md text-[rgb(var(--text-secondary))] hover:bg-danger-100 hover:text-danger-500">
        <Trash2 className="w-4 h-4" />
      </button>

      <Dialog open={editOpen} onClose={() => setEditOpen(false)} title="Edit lead" size="sm">
        <form onSubmit={save} className="space-y-4">
          <div>
            <Label required>Customer name</Label>
            <Input name="customerName" defaultValue={lead.customerName} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Email</Label><Input name="customerEmail" type="email" defaultValue={lead.customerEmail ?? ''} /></div>
            <div><Label>Phone</Label><Input name="customerPhone" defaultValue={lead.customerPhone ?? ''} /></div>
          </div>
          <div>
            <Label>Status</Label>
            <select name="status" defaultValue={lead.status} className="control">
              {STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save lead'}</Button>
          </div>
        </form>
      </Dialog>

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
    </div>
  );
}
