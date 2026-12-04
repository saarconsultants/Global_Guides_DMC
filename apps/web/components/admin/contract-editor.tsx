'use client';
// Admin › Contracts › Edit: every price table of one contract, editable in place. Rows can be added and removed.
// The whole contract is checked on the server when saved (same rules as an import).
import { useEffect, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { toast } from '@/components/ui/toast';
import { useUnsavedGuard } from '@/components/ui/use-unsaved-guard';
import { updateContractAction } from '@/app/actions/contracts';
import { MARKETS, MEAL_LABEL, MEAL_PLANS, type Contract } from '@/lib/contracts/schema';

type Row = Record<string, any>;
type Col = {
  key: string; label: string; w?: string;
  kind?: 'text' | 'num' | 'date' | 'bool' | 'select' | 'list' | 'custom';
  optional?: boolean;
  options?: () => string[]; optionLabel?: (v: string) => string;
  /** custom: text shown in the box, and how typed text is read back (on leaving the box) */
  fmt?: (row: Row) => string; parse?: (text: string, row: Row) => Row;
  hint?: string;
};

const cell = 'control h-8 px-2 text-sm';
const splitList = (s: string) => s.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
const dates = (s: string) => s.match(/\d{4}-\d{2}-\d{2}/g) ?? [];

/** A text box that keeps what is typed until you leave it, then hands it over to be read (lists, "3A / 2A+2C"…). */
function LazyInput({ value, onCommit, className, placeholder, label }: { value: string; onCommit: (t: string) => void; className?: string; placeholder?: string; label: string }) {
  const [text, setText] = useState(value);
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setText(value); }, [value]);
  return (
    <input aria-label={label} className={className} placeholder={placeholder} value={text}
      onFocus={() => { focused.current = true; }}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => { focused.current = false; onCommit(text); }} />
  );
}

function Cell({ col, row, set }: { col: Col; row: Row; set: (r: Row) => void }) {
  const v = row[col.key];
  const put = (x: unknown) => { const n = { ...row }; if (x === undefined) delete n[col.key]; else n[col.key] = x; set(n); };
  switch (col.kind ?? 'text') {
    case 'bool':
      return <input type="checkbox" aria-label={col.label} className="h-4 w-4" checked={!!v} onChange={(e) => put(e.target.checked)} />;
    case 'num':
      return <input type="number" step="any" min={0} aria-label={col.label} className={`${cell} tnum`} value={v ?? ''}
        onChange={(e) => put(e.target.value === '' ? undefined : Number(e.target.value))} />;
    case 'date':
      return <input type="date" aria-label={col.label} className={cell} value={v ?? ''} onChange={(e) => put(e.target.value || undefined)} />;
    case 'select': {
      const opts = col.options!();
      return (
        <select aria-label={col.label} className={cell} value={v ?? ''} onChange={(e) => put(e.target.value || undefined)}>
          {(col.optional || !opts.includes(v)) && <option value="">{col.optional ? '—' : v ? `${v} (missing)` : 'Pick…'}</option>}
          {opts.map((o) => <option key={o} value={o}>{col.optionLabel ? col.optionLabel(o) : o}</option>)}
        </select>
      );
    }
    case 'list':
      return <LazyInput label={col.label} className={cell} placeholder="all" value={(v ?? []).join(', ')} onCommit={(t) => put(splitList(t))} />;
    case 'custom':
      return <LazyInput label={col.label} className={cell} placeholder={col.hint} value={col.fmt!(row)} onCommit={(t) => set(col.parse!(t, row))} />;
    default:
      return <input aria-label={col.label} className={cell} value={v ?? ''} onChange={(e) => put(col.optional && e.target.value === '' ? undefined : e.target.value)} />;
  }
}

function Grid({ title, hint, rows, cols, blank, onChange }: { title: string; hint?: string; rows: Row[]; cols: Col[]; blank: () => Row; onChange: (rows: Row[]) => void }) {
  return (
    <section className="rounded-lg border border-border-subtle bg-surface p-4 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-bold text-ink">{title} <span className="text-sm font-normal text-[rgb(var(--text-secondary))]">({rows.length})</span></h2>
        <Button type="button" size="sm" variant="secondary" onClick={() => onChange([...rows, blank()])}><Plus className="h-4 w-4" aria-hidden /> Add row</Button>
      </div>
      {hint && <p className="text-xs text-[rgb(var(--text-secondary))]">{hint}</p>}
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="text-sm">
            <thead className="text-left text-xs text-[rgb(var(--text-secondary))]">
              <tr>{cols.map((c) => <th key={c.key} className="px-1 py-1 font-semibold" title={c.hint}>{c.label}{c.optional ? '' : ' *'}</th>)}<th className="w-8"><span className="sr-only">Remove</span></th></tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  {cols.map((c) => <td key={c.key} className={`px-1 py-0.5 align-middle ${c.w ?? 'min-w-24'}`}><Cell col={c} row={r} set={(n) => onChange(rows.map((x, j) => (j === i ? n : x)))} /></td>)}
                  <td className="px-1"><button type="button" aria-label={`Remove row ${i + 1}`} title="Remove row" onClick={() => onChange(rows.filter((_, j) => j !== i))}
                    className="grid h-8 w-8 place-items-center rounded-md text-[rgb(var(--text-secondary))] hover:bg-surface-2 hover:text-danger-500"><X className="h-4 w-4" aria-hidden /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const Field = ({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) => (
  <label className={`grid gap-1 text-sm ${className ?? ''}`}><span className="font-semibold text-ink">{label}</span>{children}</label>
);

export function ContractEditor({ id, status, initial }: { id: string; status: string; initial: Contract }) {
  const [c, setC] = useState<Contract>(initial);
  const [dirty, setDirty] = useState(false);
  const [ask, setAsk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const router = useRouter();
  useUnsavedGuard(dirty);
  const up = (patch: Partial<Contract>) => { setC((x) => ({ ...x, ...patch })); setDirty(true); };
  const grid = <K extends keyof Contract>(k: K) => ({ rows: c[k] as unknown as Row[], onChange: (rows: Row[]) => up({ [k]: rows } as Partial<Contract>) });

  const roomCodes = () => c.rooms.map((r) => r.code).filter(Boolean);
  const periodCodes = () => c.periods.map((p) => p.code).filter(Boolean);
  const meals = () => [...MEAL_PLANS];
  const mealLabel = (m: string) => MEAL_LABEL[m as keyof typeof MEAL_LABEL] ?? m;
  const childCols: Col[] = [
    { key: 'child', label: 'Child $', kind: 'num', optional: true },
    { key: 'childAgeFrom', label: 'Child age from', kind: 'num', optional: true, w: 'min-w-20' },
    { key: 'childAgeTo', label: 'Child age to', kind: 'num', optional: true, w: 'min-w-20' },
  ];

  function save() {
    setAsk(false); setError(null);
    start(async () => {
      const clean = { ...c, inclusions: c.inclusions.map((x) => x.trim()).filter(Boolean), notes: c.notes.map((x) => x.trim()).filter(Boolean) };
      const r = await updateContractAction(id, clean).catch(() => ({ ok: false as const, error: 'Could not save. Try again.' }));
      if (r.ok) { setDirty(false); toast.success('Saved', r.message); router.push(`/admin/contracts/${id}` as any); router.refresh(); }
      else { setError(r.error); toast.error('Not saved', r.error); }
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href={`/admin/contracts/${id}` as any} className="text-sm font-semibold text-crimson-700 hover:underline">← Back to contract</Link>
          <h1 className="mt-1 text-2xl font-bold text-ink">Edit {c.resort.name}</h1>
          <p className="text-sm text-[rgb(var(--text-secondary))]">Prices are net USD, as printed in the contract. Dates are year-month-day. * = required.{status === 'LIVE' && <b className="text-amber-800"> This contract is live: saved prices show in search straight away.</b>}</p>
        </div>
      </div>

      <section className="rounded-lg border border-border-subtle bg-surface p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Resort name *"><input className="control h-9" value={c.resort.name} onChange={(e) => up({ resort: { ...c.resort, name: e.target.value } })} /></Field>
        <Field label="Atoll / island"><input className="control h-9" value={c.resort.location ?? ''} onChange={(e) => up({ resort: { ...c.resort, location: e.target.value || undefined } })} /></Field>
        <Field label="Stars"><input type="number" min={1} max={5} className="control h-9" value={c.resort.stars ?? ''} onChange={(e) => up({ resort: { ...c.resort, stars: e.target.value ? Number(e.target.value) : undefined } })} /></Field>
        <Field label="Contract title"><input className="control h-9" value={c.title ?? ''} onChange={(e) => up({ title: e.target.value || undefined })} /></Field>
        <Field label="Stays from *"><input type="date" className="control h-9" value={c.stayWindow.from} onChange={(e) => up({ stayWindow: { ...c.stayWindow, from: e.target.value } })} /></Field>
        <Field label="Stays to *"><input type="date" className="control h-9" value={c.stayWindow.to} onChange={(e) => up({ stayWindow: { ...c.stayWindow, to: e.target.value } })} /></Field>
        <Field label="Book from"><input type="date" className="control h-9" value={c.bookingWindow.from ?? ''} onChange={(e) => up({ bookingWindow: { ...c.bookingWindow, from: e.target.value || undefined } })} /></Field>
        <Field label="Book by"><input type="date" className="control h-9" value={c.bookingWindow.to ?? ''} onChange={(e) => up({ bookingWindow: { ...c.bookingWindow, to: e.target.value || undefined } })} /></Field>
        <Field label="Minimum nights *"><input type="number" min={1} className="control h-9" value={c.minNights} onChange={(e) => up({ minNights: Number(e.target.value) })} /></Field>
        <label className="flex items-center gap-2 text-sm self-end pb-2"><input type="checkbox" className="h-4 w-4" checked={c.resort.inhabitedIsland} onChange={(e) => up({ resort: { ...c.resort, inhabitedIsland: e.target.checked } })} /> On a local (inhabited) island</label>
        <fieldset className="sm:col-span-2 lg:col-span-4">
          <legend className="text-sm font-semibold text-ink">Markets * <span className="font-normal text-[rgb(var(--text-secondary))]">(guest nationalities this contract is for)</span></legend>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {MARKETS.map((m) => (
              <label key={m} className="flex items-center gap-1.5"><input type="checkbox" className="h-4 w-4" checked={c.markets.includes(m)}
                onChange={(e) => up({ markets: e.target.checked ? [...c.markets, m] : c.markets.filter((x) => x !== m) })} />{m}</label>
            ))}
          </div>
        </fieldset>
      </section>

      <Grid title="Rooms" hint="Code is what the price rows refer to. Allowed guests: every mix allowed, e.g. 3A / 2A+2C." blank={() => ({ code: '', name: '', baseOccupancy: 2, occupancy: [{ adults: 2, children: 0 }] })} {...grid('rooms')} cols={[
        { key: 'code', label: 'Code', w: 'min-w-20' }, { key: 'name', label: 'Room', w: 'min-w-56' },
        { key: 'baseOccupancy', label: 'Price covers', kind: 'num', w: 'min-w-20' },
        { key: 'occupancy', label: 'Allowed guests', kind: 'custom', hint: '3A / 2A+2C', w: 'min-w-40',
          fmt: (r) => (r.occupancy ?? []).map((o: any) => `${o.adults}A${o.children ? `+${o.children}C` : ''}`).join(' / '),
          parse: (t, r) => ({ ...r, occupancy: t.split('/').map((s) => s.match(/(\d+)\s*A(?:\s*\+\s*(\d+)\s*C)?/i)).filter(Boolean).map((m) => ({ adults: Number(m![1]), children: Number(m![2] ?? 0) })) }) },
        { key: 'note', label: 'Note', optional: true, w: 'min-w-48' },
      ]} />

      <Grid title="Seasons" hint="Date ranges as from → to; separate several ranges with ; (e.g. 2026-12-01 → 2026-12-23; 2027-01-06 → 2027-04-30)." blank={() => ({ code: '', ranges: [] })} {...grid('periods')} cols={[
        { key: 'code', label: 'Code', w: 'min-w-20' },
        { key: 'ranges', label: 'Dates', kind: 'custom', w: 'min-w-[28rem]', hint: '2026-05-01 → 2026-07-31',
          fmt: (r) => (r.ranges ?? []).map((x: any) => `${x.from} → ${x.to}`).join('; '),
          parse: (t, r) => { const d = dates(t); const ranges = []; for (let i = 0; i + 1 < d.length; i += 2) ranges.push({ from: d[i], to: d[i + 1] }); return { ...r, ranges }; } },
        { key: 'minNights', label: 'Min nights', kind: 'num', optional: true, w: 'min-w-20' },
      ]} />

      <Grid title="Room prices (per room per night)" blank={() => ({ room: roomCodes()[0] ?? '', period: periodCodes()[0] ?? '', mealPlan: 'BB', price: undefined })} {...grid('rates')} cols={[
        { key: 'room', label: 'Room', kind: 'select', options: roomCodes }, { key: 'period', label: 'Season', kind: 'select', options: periodCodes },
        { key: 'mealPlan', label: 'Meals', kind: 'select', options: meals, optionLabel: mealLabel, w: 'min-w-40' },
        { key: 'price', label: 'Price $', kind: 'num' }, { key: 'single', label: 'Single $', kind: 'num', optional: true },
        { key: 'minNights', label: 'From nights', kind: 'num', optional: true, w: 'min-w-20' },
      ]} />

      <Grid title="Packages (per room)" hint="Price for exactly that many nights; extra night 0 = fixed length. Season = the check-in date's." blank={() => ({ room: roomCodes()[0] ?? '', period: periodCodes()[0] ?? '', mealPlan: 'AI', nights: 3, price: undefined, extraNight: 0 })} {...grid('packageRates')} cols={[
        { key: 'room', label: 'Room', kind: 'select', options: roomCodes }, { key: 'period', label: 'Check-in season', kind: 'select', options: periodCodes },
        { key: 'mealPlan', label: 'Meals', kind: 'select', options: meals, optionLabel: mealLabel, w: 'min-w-40' },
        { key: 'nights', label: 'Nights', kind: 'num', w: 'min-w-20' }, { key: 'price', label: 'Price $', kind: 'num' }, { key: 'extraNight', label: 'Extra night $', kind: 'num' },
      ]} />

      <Grid title="Extra guests (per person per night)" hint="Rooms, seasons and meals: codes separated by commas; empty = all. Child no.: e.g. 3-4 for the 3rd and 4th child." blank={() => ({ type: 'child', ageFrom: 2, ageTo: 11.99, price: undefined, rooms: [], periods: [], mealPlans: [], sharing: false, notAllowed: false })} {...grid('extraGuests')} cols={[
        { key: 'type', label: 'Who', kind: 'select', options: () => ['adult', 'child', 'infant'] },
        { key: 'ageFrom', label: 'Age from', kind: 'num', w: 'min-w-20' }, { key: 'ageTo', label: 'Age to', kind: 'num', w: 'min-w-20' },
        { key: 'price', label: 'Price $', kind: 'num' }, { key: 'notAllowed', label: 'Not allowed', kind: 'bool', optional: true, w: 'min-w-16' },
        { key: 'rooms', label: 'Rooms', kind: 'list', optional: true }, { key: 'periods', label: 'Seasons', kind: 'list', optional: true },
        { key: 'mealPlans', label: 'Meals', kind: 'list', optional: true },
        { key: 'nth', label: 'Child no.', kind: 'custom', optional: true, hint: 'e.g. 3-4', w: 'min-w-20',
          fmt: (r) => (r.nth ? `${r.nth.from}-${r.nth.to}` : ''),
          parse: (t, r) => { const m = t.match(/(\d+)\D*(\d+)?/); const n = { ...r }; if (m) n.nth = { from: Number(m[1]), to: Number(m[2] ?? m[1]) }; else delete n.nth; return n; } },
        { key: 'sharing', label: 'When sharing', kind: 'bool', optional: true, w: 'min-w-16', hint: 'Charged even within the guests the room price covers' },
      ]} />

      <Grid title="Meal upgrades (per person per night)" blank={() => ({ from: 'BB', to: 'HB', adult: undefined, periods: [] })} {...grid('mealSupplements')} cols={[
        { key: 'from', label: 'From', kind: 'select', options: meals, optionLabel: mealLabel, w: 'min-w-36' },
        { key: 'to', label: 'To', kind: 'select', options: meals, optionLabel: mealLabel, w: 'min-w-36' },
        { key: 'adult', label: 'Adult $', kind: 'num' }, ...childCols, { key: 'periods', label: 'Seasons', kind: 'list', optional: true },
      ]} />

      <Grid title="Transfers (per person, return)" hint="Tick one way when the PDF prints one-way prices: they are doubled. Free for: guests per room the price already includes." blank={() => ({ name: 'Speedboat', included: false, adult: 0, infant: 0, oneWay: false, mandatory: false, rooms: [] })} {...grid('transfers')} cols={[
        { key: 'name', label: 'Transfer', w: 'min-w-44' }, { key: 'included', label: 'Included', kind: 'bool', optional: true, w: 'min-w-16' },
        { key: 'adult', label: 'Adult $', kind: 'num' }, ...childCols, { key: 'infant', label: 'Infant $', kind: 'num' },
        { key: 'oneWay', label: 'One way', kind: 'bool', optional: true, w: 'min-w-16' }, { key: 'mandatory', label: 'Compulsory', kind: 'bool', optional: true, w: 'min-w-16' },
        { key: 'includedPerRoom', label: 'Free for', kind: 'num', optional: true, w: 'min-w-20' }, { key: 'rooms', label: 'Rooms', kind: 'list', optional: true },
        { key: 'checkInFrom', label: 'Check-in from', kind: 'date', optional: true, w: 'min-w-36' }, { key: 'checkInTo', label: 'Check-in to', kind: 'date', optional: true, w: 'min-w-36' },
      ]} />

      <Grid title="Compulsory festive dinners (per person)" blank={() => ({ date: '', name: 'Gala dinner', adult: undefined })} {...grid('festive')} cols={[
        { key: 'date', label: 'Date', kind: 'date', w: 'min-w-36' }, { key: 'name', label: 'Dinner', w: 'min-w-44' },
        { key: 'adult', label: 'Adult $', kind: 'num' }, ...childCols, { key: 'freeChildren', label: 'Free children', kind: 'num', optional: true, w: 'min-w-20' },
      ]} />

      <Grid title="Offers" hint="Percentage off. Leave a rule empty when it does not apply." blank={() => ({ name: 'Early booking', pct: 10, appliesTo: 'room' })} {...grid('offers')} cols={[
        { key: 'name', label: 'Offer', w: 'min-w-44' }, { key: 'pct', label: '% off', kind: 'num', w: 'min-w-20' },
        { key: 'appliesTo', label: 'Off', kind: 'select', options: () => ['room', 'room_meals'], optionLabel: (v) => (v === 'room' ? 'Room only' : 'Room and meals'), w: 'min-w-36' },
        { key: 'daysBefore', label: 'Days ahead', kind: 'num', optional: true, w: 'min-w-20' }, { key: 'bookBy', label: 'Book by', kind: 'date', optional: true, w: 'min-w-36' },
        { key: 'stayFrom', label: 'Stays from', kind: 'date', optional: true, w: 'min-w-36' }, { key: 'stayTo', label: 'Stays to', kind: 'date', optional: true, w: 'min-w-36' },
        { key: 'minNights', label: 'Min nights', kind: 'num', optional: true, w: 'min-w-20' },
      ]} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Grid title="Closed dates" hint="No night of a stay may fall in these." blank={() => ({ from: '', to: '' })} {...grid('blackouts')} cols={[
          { key: 'from', label: 'From', kind: 'date', w: 'min-w-36' }, { key: 'to', label: 'To', kind: 'date', w: 'min-w-36' },
        ]} />
        <Grid title="Short-stay supplements" hint="Extra per room per night for stays up to this many nights." blank={() => ({ maxNights: 2, perRoomNight: undefined })} {...grid('shortStaySupplements')} cols={[
          { key: 'maxNights', label: 'Up to nights', kind: 'num' }, { key: 'perRoomNight', label: '$ per room night', kind: 'num' },
        ]} />
      </div>

      <section className="rounded-lg border border-border-subtle bg-surface p-4 grid gap-3 sm:grid-cols-2">
        <Field label="No check-in on (dates)"><LazyInput label="No check-in on" className="control h-9" placeholder="2026-12-31, 2027-01-01" value={c.noCheckIn.join(', ')} onCommit={(t) => up({ noCheckIn: dates(t) })} /></Field>
        <Field label="No check-out on (dates)"><LazyInput label="No check-out on" className="control h-9" placeholder="2026-12-25" value={c.noCheckOut.join(', ')} onCommit={(t) => up({ noCheckOut: dates(t) })} /></Field>
        <div className="sm:col-span-2 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4" checked={c.taxes.included} onChange={(e) => up({ taxes: { ...c.taxes, included: e.target.checked } })} /> Prices include service charge and TGST</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4" checked={c.taxes.greenTaxIncluded ?? c.taxes.included} onChange={(e) => up({ taxes: { ...c.taxes, greenTaxIncluded: e.target.checked } })} /> Prices include green tax</label>
        </div>
        <Field label="Tax wording in the PDF" className="sm:col-span-2"><input className="control h-9" value={c.taxes.note ?? ''} onChange={(e) => up({ taxes: { ...c.taxes, note: e.target.value || undefined } })} /></Field>
      </section>

      <section className="rounded-lg border border-border-subtle bg-surface p-4 grid gap-3 sm:grid-cols-2">
        <Field label="Includes (one per line)"><textarea rows={4} className="control h-auto py-2" value={c.inclusions.join('\n')} onChange={(e) => up({ inclusions: e.target.value.split('\n') })} /></Field>
        <Field label="Not priced automatically: notes for staff (one per line)"><textarea rows={4} className="control h-auto py-2" value={c.notes.join('\n')} onChange={(e) => up({ notes: e.target.value.split('\n') })} /></Field>
        <Field label="Cancellation"><textarea rows={3} className="control h-auto py-2" value={c.cancellation ?? ''} onChange={(e) => up({ cancellation: e.target.value || undefined })} /></Field>
        <Field label="Payment"><textarea rows={3} className="control h-auto py-2" value={c.payment ?? ''} onChange={(e) => up({ payment: e.target.value || undefined })} /></Field>
      </section>

      {c.reviewFlags.length > 0 && (
        <section className="rounded-lg border border-amber-400 bg-amber-50 p-4">
          <h2 className="font-bold text-amber-900">Review flags ({c.reviewFlags.length})</h2>
          <p className="text-xs text-amber-900">Tick off a flag once you have checked or fixed it against the PDF.</p>
          <ul className="mt-2 space-y-1 text-sm text-amber-950">
            {c.reviewFlags.map((f, i) => (
              <li key={i} className="flex items-start gap-2">
                <button type="button" onClick={() => up({ reviewFlags: c.reviewFlags.filter((_, j) => j !== i) })}
                  className="shrink-0 rounded-md border border-amber-500 px-2 py-0.5 text-xs font-semibold hover:bg-amber-100">Checked</button>
                <span>{f}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="sticky bottom-0 z-30 flex flex-wrap items-center gap-3 rounded-lg border border-border-subtle bg-surface/95 px-4 py-3 shadow-lg backdrop-blur">
        <Button type="button" disabled={busy || !dirty} onClick={() => (status === 'LIVE' ? setAsk(true) : save())}>{busy ? 'Saving…' : 'Save changes'}</Button>
        <Link href={`/admin/contracts/${id}` as any} className="text-sm font-semibold text-[rgb(var(--text-secondary))] hover:underline">Cancel</Link>
        {error ? <p role="alert" className="text-sm text-danger-500">{error}</p> : dirty && <p className="text-sm text-[rgb(var(--text-secondary))]">Unsaved changes</p>}
      </div>
      <ConfirmDialog open={ask} destructive={false} confirmLabel="Save" onConfirm={save} onCancel={() => setAsk(false)}
        message="This contract is live. Agents will see the new prices in search straight away. Bookings already made keep their price. Save?" />
    </div>
  );
}
