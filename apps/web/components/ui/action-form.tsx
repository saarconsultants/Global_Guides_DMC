'use client';
// Wrapper for server-action forms that would otherwise save silently.
// Adds an optional confirm step, a pending state (all fields disabled while the
// action runs), and success/error toasts. Children remain server-rendered.
import { useRef, useState, useTransition } from 'react';
import { useUnsavedGuard } from './use-unsaved-guard';
import { toast } from '@/components/ui/toast';

interface Props {
  action: (formData: FormData) => Promise<unknown>;
  /** Toast title shown after the action resolves without throwing (and without returning { ok: false }). A returned `message` becomes its text. */
  success?: string;
  /** If set, window.confirm() must be accepted before the action runs. */
  confirm?: string;
  resetOnSuccess?: boolean;
  /** Ask before leaving the page while the form has unsaved edits (any input or change event inside it). */
  guardUnsaved?: boolean;
  className?: string;
  children: React.ReactNode;
}

export function ActionForm({ action, success, confirm: confirmMsg, resetOnSuccess, guardUnsaved, className, children }: Props) {
  const [pending, start] = useTransition();
  const ref = useRef<HTMLFormElement>(null);
  const [dirty, setDirty] = useState(false);
  useUnsavedGuard(!!guardUnsaved && dirty);
  // Only named fields count: they are what gets saved (a helper like the margin calculator has no name).
  const markDirty = guardUnsaved ? (e: React.FormEvent) => { if ((e.target as HTMLInputElement).name) setDirty(true); } : undefined;
  return (
    <form
      ref={ref}
      className={className}
      onChange={markDirty}
      onInput={markDirty}
      onSubmit={(e) => {
        e.preventDefault();
        if (confirmMsg && !window.confirm(confirmMsg)) return;
        const fd = new FormData(e.currentTarget);
        start(async () => {
          try {
            const r = await action(fd) as { ok?: boolean; error?: string; message?: string } | undefined;
            // Actions may return { ok: false, error } instead of throwing (thrown messages are hidden in production).
            if (r && typeof r === 'object' && r.ok === false) { toast.error('Not saved', r.error ?? 'Please try again.'); return; }
            setDirty(false);
            if (success) toast.success(success, r && typeof r === 'object' ? r.message : undefined);
            if (resetOnSuccess) ref.current?.reset();
          } catch (err: any) {
            // redirect() inside a server action throws a control-flow error — let it pass.
            if (typeof err?.digest === 'string' && err.digest.startsWith('NEXT_REDIRECT')) throw err;
            toast.error('Something went wrong', err?.message ?? 'Please try again.');
          }
        });
      }}
    >
      <fieldset disabled={pending} className="contents">{children}</fieldset>
    </form>
  );
}
