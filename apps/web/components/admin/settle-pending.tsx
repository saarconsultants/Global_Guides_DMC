'use client';
import { useActionState } from 'react';
import { Input, Label } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { settleLeamigoPendingAction, type SettleState } from '@/app/actions/settle-pending';

const initial: SettleState = { ok: false };

/** One pending Leamigo item: booked (with Leamigo's reference) or not booked (refund). */
export function SettlePending({ bookingId, itemKey }: { bookingId: string; itemKey: string }) {
  const [state, action, pending] = useActionState(settleLeamigoPendingAction, initial);
  if (state.ok) return <p role="status" className="text-sm font-medium text-success-600">{state.done}</p>;
  const id = `ref-${bookingId}-${itemKey}`;
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="bookingId" value={bookingId} />
      <input type="hidden" name="key" value={itemKey} />
      <div>
        <Label htmlFor={id}>Leamigo reference</Label>
        <Input id={id} name="reference" placeholder="e.g. TAL01190125" className="w-44" />
      </div>
      <Button type="submit" name="decision" value="booked" size="sm" disabled={pending}>Mark booked</Button>
      <Button type="submit" name="decision" value="not_booked" size="sm" variant="secondary" disabled={pending}>Not booked: refund</Button>
      {state.error && <p role="alert" className="basis-full text-sm text-danger-500">{state.error}</p>}
    </form>
  );
}
