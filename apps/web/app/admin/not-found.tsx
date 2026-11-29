import type { Metadata } from 'next';
import { ButtonLink } from '@/components/ui/button';
import { Pass, PassMain, PassStub, Perforation, Field } from '@/components/ui/pass';

export const metadata: Metadata = { title: 'Not found' };

/** 404 inside the admin console (unknown agency or template id): keeps the admin sidebar. */
export default function AdminNotFound() {
  return (
    <div className="px-4 lg:px-8 py-12 flex justify-center">
      <Pass className="w-full max-w-2xl">
        <PassMain className="p-5 lg:p-6">
          <h1 className="text-[28px] font-extrabold tracking-[-0.02em] leading-[1.1] text-ink">We can't find that record.</h1>
          <p className="mt-2 text-[14.5px] leading-relaxed text-[rgb(var(--text-secondary))] max-w-md">
            It may have been deleted, or the link is mistyped. Pick it again from the list.
          </p>
          <div className="mt-5 grid grid-cols-2 gap-x-3 gap-y-2.5 max-w-xs">
            <Field label="Status" value="Not found" />
            <Field label="Code" value="404" mono />
          </div>
        </PassMain>
        <Perforation />
        <PassStub tone="paper" className="lg:w-[220px] flex flex-col justify-center gap-2">
          <ButtonLink href="/admin" className="w-full">Back to admin</ButtonLink>
          <span aria-hidden className="barcode mx-auto mt-2 h-7 w-24 text-navy-200" />
        </PassStub>
      </Pass>
    </div>
  );
}
