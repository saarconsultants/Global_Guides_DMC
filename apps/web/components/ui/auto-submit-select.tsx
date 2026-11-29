'use client';
import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Handlers that submit a <select>'s form when its value changes — at once for a mouse or touch
 * pick, but for the keyboard only on Enter or when focus leaves. (On Windows each arrow press on a
 * closed select fires change; submitting then would reload or save on every press.)
 */
export function useAutoSubmitSelect(initial: unknown) {
  const viaKeys = React.useRef(false);
  const last = React.useRef(String(initial ?? ''));
  const submitIfChanged = (el: HTMLSelectElement) => {
    if (el.value === last.current) return;
    last.current = el.value;
    el.form?.requestSubmit();
  };
  return {
    onPointerDown: () => { viaKeys.current = false; },
    onKeyDown: (e: React.KeyboardEvent<HTMLSelectElement>) => {
      viaKeys.current = true;
      if (e.key === 'Enter') { e.preventDefault(); submitIfChanged(e.currentTarget); }
    },
    onChange: (e: React.ChangeEvent<HTMLSelectElement>) => { if (!viaKeys.current) submitIfChanged(e.currentTarget); },
    onBlur: (e: React.FocusEvent<HTMLSelectElement>) => submitIfChanged(e.currentTarget),
  };
}

/**
 * A native <select> that submits its parent <form> when the value changes. Lets a plain GET filter
 * form (rendered by a server component) work without a separate "Filter" button.
 */
export function AutoSubmitSelect({ className, onChange, onKeyDown, onBlur, onPointerDown, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  const auto = useAutoSubmitSelect(props.value ?? props.defaultValue);
  return (
    <select
      {...props}
      onPointerDown={(e) => { onPointerDown?.(e); auto.onPointerDown(); }}
      onKeyDown={(e) => { onKeyDown?.(e); auto.onKeyDown(e); }}
      onBlur={(e) => { onBlur?.(e); auto.onBlur(e); }}
      onChange={(e) => { onChange?.(e); auto.onChange(e); }}
      className={cn('control', className)}
    />
  );
}
