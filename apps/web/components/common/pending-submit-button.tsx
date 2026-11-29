'use client';
// Submit button for a bare <form action={serverAction}>: disabled with a spinner while the action
// runs, so a slow action (e.g. cloning a template) cannot be submitted twice.
import { useFormStatus } from 'react-dom';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';

type Props = Omit<React.ComponentProps<typeof Button>, 'type' | 'children'> & { label: string; pendingLabel: string };

export function PendingSubmitButton({ label, pendingLabel, disabled, ...props }: Props) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending || disabled} aria-busy={pending || undefined} {...props}>
      {pending ? <><Spinner size="xs" />{pendingLabel}</> : label}
    </Button>
  );
}
