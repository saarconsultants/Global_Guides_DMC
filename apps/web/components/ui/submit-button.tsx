'use client';
// Submit button for server-action forms: disabled with a spinner while the action runs, so a slow
// action (e.g. "Use this package" building a trip) can't be clicked twice.
import { useFormStatus } from 'react-dom';
import { Button, type ButtonProps } from './button';
import { Spinner } from './spinner';

export function SubmitButton({ pendingLabel, children, disabled, ...props }: ButtonProps & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" {...props} disabled={pending || disabled} aria-busy={pending || undefined}>
      {pending ? <><Spinner size="sm" className="text-current" />{pendingLabel ?? children}</> : children}
    </Button>
  );
}
