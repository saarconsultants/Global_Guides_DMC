'use client';
// Wrapper for server-action forms that would otherwise save silently.
// Adds an optional confirm step (house dialog), a pending state (all fields disabled while the
// action runs), and success/error toasts. Children remain server-rendered.
// An action may return { ok: false, error } to show that error instead of the success toast
// (thrown messages are hidden from the browser in production builds).
import { useRef, useState, useTransition } from 'react';
import { toast } from '@/components/ui/toast';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

interface Props {
  action: (formData: FormData) => Promise<unknown>;
  /** Toast title shown after the action succeeds. */
  success?: string;
  /** If set, this question must be confirmed in a dialog before the action runs. */
  confirm?: string;
  /** Label of the dialog's confirm button (default "Confirm"). */
  confirmLabel?: string;
  /** Red confirm button (default). Set false for non-destructive confirmations such as a credit. */
  destructive?: boolean;
  resetOnSuccess?: boolean;
  className?: string;
  children: React.ReactNode;
}

/** The error to show when a server action returned { ok: false }, else null. */
export function actionError(r: unknown): string | null {
  if (r && typeof r === 'object' && (r as { ok?: unknown }).ok === false) {
    const e = (r as { error?: unknown }).error;
    return typeof e === 'string' && e ? e : 'Not saved. Please try again.';
  }
  return null;
}

export function ActionForm({ action, success, confirm: confirmMsg, confirmLabel, destructive = true, resetOnSuccess, className, children }: Props) {
  const [pending, start] = useTransition();
  const [pendingFd, setPendingFd] = useState<FormData | null>(null);
  const ref = useRef<HTMLFormElement>(null);

  function run(fd: FormData) {
    start(async () => {
      try {
        const err = actionError(await action(fd));
        if (err) { toast.error(err); return; }
        if (success) toast.success(success);
        if (resetOnSuccess) ref.current?.reset();
      } catch (err: any) {
        // redirect() inside a server action throws a control-flow error — let it pass.
        if (typeof err?.digest === 'string' && err.digest.startsWith('NEXT_REDIRECT')) throw err;
        toast.error('Something went wrong', 'Please try again.');
      }
    });
  }

  return (
    <>
      <form
        ref={ref}
        className={className}
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          if (confirmMsg) setPendingFd(fd); else run(fd);
        }}
      >
        <fieldset disabled={pending} className="contents">{children}</fieldset>
      </form>
      {confirmMsg && (
        <ConfirmDialog
          open={!!pendingFd}
          message={confirmMsg}
          confirmLabel={confirmLabel}
          destructive={destructive}
          onCancel={() => setPendingFd(null)}
          onConfirm={() => { const fd = pendingFd; setPendingFd(null); if (fd) run(fd); }}
        />
      )}
    </>
  );
}
