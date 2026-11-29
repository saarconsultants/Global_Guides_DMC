'use client';
import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * FormField — pairs a <Label> with its control so screen readers announce the
 * label. Inside a <FormField>, <Label> gets `htmlFor` and <Input> gets `id`
 * automatically (shared React useId). For native <select>/<textarea>, read
 * the id with `useFieldId()` or pass `id` yourself.
 *
 *   <FormField><Label>Email</Label><Input type="email" /></FormField>
 *
 * `hint` and `error` render under the control and are tied to it with
 * aria-describedby (and aria-invalid for an error).
 */
interface Field { id: string; describedBy?: string; invalid: boolean }
const FieldContext = React.createContext<Field | null>(null);

export function FormField({ id, className, hint, error, children }: { id?: string; className?: string; hint?: React.ReactNode; error?: React.ReactNode; children: React.ReactNode }) {
  const auto = React.useId();
  const fid = id ?? auto;
  const describedBy = [hint ? `${fid}-hint` : '', error ? `${fid}-error` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <FieldContext.Provider value={{ id: fid, describedBy, invalid: !!error }}>
      <div className={className}>
        {children}
        {hint && <p id={`${fid}-hint`} className="mt-1.5 text-xs text-[rgb(var(--text-secondary))]">{hint}</p>}
        {error && <p id={`${fid}-error`} role="alert" className="mt-1.5 text-xs font-medium text-danger-500">{error}</p>}
      </div>
    </FieldContext.Provider>
  );
}

/** The enclosing FormField's control id (for native <select>/<textarea>), or null. */
export function useFieldId() {
  return React.useContext(FieldContext)?.id ?? null;
}

/** aria-describedby / aria-invalid of the enclosing FormField, to spread on a native control. */
export function useFieldAria(): { 'aria-describedby'?: string; 'aria-invalid'?: true } {
  const f = React.useContext(FieldContext);
  return { 'aria-describedby': f?.describedBy, 'aria-invalid': f?.invalid ? true : undefined };
}

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {}

// Sensible defaults per type: the right phone keyboard and autofill, and no
// spellcheck squiggles under emails. Explicit props always win.
const TYPE_DEFAULTS: Record<string, Partial<React.InputHTMLAttributes<HTMLInputElement>>> = {
  email: { autoComplete: 'email', spellCheck: false, autoCapitalize: 'none', inputMode: 'email' },
  tel: { autoComplete: 'tel', inputMode: 'tel' },
  url: { autoComplete: 'url', spellCheck: false, autoCapitalize: 'none', inputMode: 'url' },
  search: { autoComplete: 'off', spellCheck: false },
};

export const Input = React.forwardRef<InputProps extends never ? never : HTMLInputElement, InputProps>(({ className, id, ...rawProps }, ref) => {
  const props = { ...(TYPE_DEFAULTS[rawProps.type ?? ''] ?? {}), ...rawProps };
  const field = React.useContext(FieldContext);
  return (
    <input
      ref={ref}
      id={id ?? field?.id ?? undefined}
      aria-describedby={field?.describedBy}
      aria-invalid={field?.invalid || undefined}
      className={cn(
        'h-11 w-full rounded-md border border-border-control bg-surface px-3.5 text-[15px] font-medium text-ink tnum',
        'placeholder:text-[rgb(var(--text-tertiary))] placeholder:font-normal',
        'transition-colors duration-150 ease-standard hover:border-navy-500',
        'focus:border-crimson-700 focus:outline-none focus:ring-2 focus:ring-crimson-700/15',
        'aria-[invalid=true]:border-danger-500',
        'disabled:cursor-not-allowed disabled:bg-surface-2 disabled:hover:border-border-control',
        className,
      )}
      {...props}
    />
  );
});
Input.displayName = 'Input';

const CONTROL = 'input:not([type="hidden"]), select, textarea';

function isUnlabelled(el: Element): el is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement {
  const c = el as HTMLInputElement;
  return (!c.labels || c.labels.length === 0) && !c.hasAttribute('aria-label') && !c.hasAttribute('aria-labelledby');
}

/** First unlabelled form control that follows `start` in document order,
 *  searching its following siblings, then its parent's following siblings.
 *  Stops at the next label (that control belongs to another field) so a label
 *  over a custom widget never "steals" the next field's control. */
function findControlAfter(start: Element): HTMLElement | null {
  let node: Element | null = start;
  for (let level = 0; node && level < 2; level++) {
    for (let sib = node.nextElementSibling; sib; sib = sib.nextElementSibling) {
      if (sib.matches(CONTROL)) return isUnlabelled(sib) ? (sib as HTMLElement) : null;
      if (sib.matches('label') || sib.querySelector('label')) return null;
      const inner = sib.querySelector(CONTROL);
      if (inner) return isUnlabelled(inner) ? (inner as HTMLElement) : null;
    }
    node = node.parentElement;
  }
  return null;
}

/** Field label in the pass vocabulary: caps, letterspaced, quiet.
 *  Association, in order: explicit `htmlFor` → enclosing <FormField> → the next
 *  unlabelled control after the label in the DOM (so legacy
 *  `<Label/><Input/>` sibling markup is still announced correctly). */
export function Label({ children, htmlFor, required, className, id }: { children: React.ReactNode; htmlFor?: string; required?: boolean; className?: string; id?: string }) {
  const fieldId = React.useContext(FieldContext)?.id;
  const autoId = React.useId();
  const ref = React.useRef<HTMLLabelElement>(null);
  const target = htmlFor ?? fieldId ?? undefined;

  React.useEffect(() => {
    const label = ref.current;
    if (!label || target) return;
    const control = findControlAfter(label);
    if (!control) return;
    if (!control.id) control.id = `f${autoId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
    label.htmlFor = control.id;
  }, [target, autoId]);

  return (
    <label ref={ref} id={id} htmlFor={target} className={cn('label block mb-1.5', className)}>
      {children}{required && <span className="text-crimson-700 ml-0.5" aria-hidden>*</span>}
    </label>
  );
}
