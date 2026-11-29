'use client';
// A date input inside a GET filter form that applies the filter as soon as a date is picked or cleared.
export function AutoSubmitDate({ name, defaultValue, label }: { name: string; defaultValue?: string; label: string }) {
  return (
    <input
      type="date"
      name={name}
      defaultValue={defaultValue ?? ''}
      aria-label={label}
      title={label}
      onChange={(e) => e.currentTarget.form?.requestSubmit()}
      className="h-11 sm:h-9 w-[160px] rounded-md border border-border bg-surface px-3 text-[13px] font-medium text-ink hover:border-border-strong focus:border-crimson-700 focus:outline-none focus:ring-2 focus:ring-crimson-700/15"
    />
  );
}
