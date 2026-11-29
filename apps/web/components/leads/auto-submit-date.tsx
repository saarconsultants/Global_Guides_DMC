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
      className="control h-11 sm:h-9 w-auto min-w-[150px] text-[13px]"
    />
  );
}
