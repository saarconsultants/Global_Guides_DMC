'use client';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

/** House confirmation for destructive or money actions (replaces window.confirm). Cancel gets focus first. */
export function ConfirmDialog({ open, message, confirmLabel = 'Confirm', destructive = true, onConfirm, onCancel }: {
  open: boolean;
  message: React.ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog open={open} onClose={onCancel} title="Are you sure?" size="sm">
      <p className="text-sm text-ink">{message}</p>
      <div className="flex justify-end gap-2 mt-5">
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button type="button" variant={destructive ? 'destructive' : 'primary'} onClick={onConfirm}>{confirmLabel}</Button>
      </div>
    </Dialog>
  );
}
