'use client';
import { useState, useRef, useEffect, useId } from 'react';
import { MapPin } from 'lucide-react';
import { searchSupportedCities, cityByCode, type SupportedCity } from '@/lib/supported-cities';

interface Props {
  value: string;                 // city code
  onChange: (code: string, city?: SupportedCity) => void;
  label: string;
  placeholder?: string;
  bare?: boolean;                // borderless input for use inside a HeroCell (label rendered by the cell)
  cities?: SupportedCity[];      // search this list instead of the Hotelbeds destinations
  searchMore?: (query: string) => Promise<SupportedCity[]>;   // further matches from a supplier, as the agent types
}

// Destination autocomplete for the Hotels, Activities and Transfers search forms (pass `cities`
// for the list to search). Same UX as the flight airport combobox, and the same ARIA combobox:
// options are not tab stops, the active one is announced, and Tab or a click away closes it.
export function CitySearchCombobox({ value, onChange, label, placeholder = 'Search destination', bare, cities, searchMore }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const uid = useId();
  const listId = `${uid}-list`;
  const optId = (i: number) => `${uid}-opt-${i}`;

  const selected = cities?.find((c) => c.code === value.toUpperCase()) ?? cityByCode(value);
  // A supplier-only code means nothing to read while its list is still loading.
  const displayWhenClosed = selected ? `${selected.name}, ${selected.country}` : value.startsWith('LM-') ? '' : value;
  const [more, setMore] = useState<SupportedCity[]>([]);
  const local = searchSupportedCities(query, 8, cities);
  const results = query.trim() ? [...local, ...more.filter((m) => !local.some((c) => c.code === m.code))] : local;

  useEffect(() => {
    const q = query.trim();
    if (!searchMore || q.length < 2) { setMore([]); return; }
    let live = true;
    const t = setTimeout(() => { searchMore(q).then((r) => { if (live) setMore(r); }).catch(() => {}); }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [query, searchMore]);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  function pick(c: SupportedCity) {
    onChange(c.code, c);
    setQuery('');
    setOpen(false);
  }

  useEffect(() => {
    if (open) document.getElementById(optId(active))?.scrollIntoView({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, open]);

  function onKey(e: React.KeyboardEvent) {
    if (!open) { if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); } return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (results[active]) pick(results[active]!); }
    else if (e.key === 'Escape') setOpen(false);
    else if (e.key === 'Tab') setOpen(false);   // focus moves on normally
  }

  return (
    <div ref={wrapRef} className="relative" onBlur={(e) => { if (!wrapRef.current?.contains(e.relatedTarget as Node)) setOpen(false); }}>
      {!bare && <label htmlFor={`${uid}-input`} className="block text-sm font-medium text-[rgb(var(--text-secondary))] mb-1.5">{label}</label>}
      <div className="relative">
        {!bare && <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[rgb(var(--text-tertiary))]" />}
        <input
          id={`${uid}-input`}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && results[active] ? optId(active) : undefined}
          value={open ? query : displayWhenClosed}
          onChange={(e) => { setQuery(e.target.value); setActive(0); setOpen(true); }}
          onFocus={() => { setQuery(''); setActive(0); setOpen(true); }}
          onKeyDown={onKey}
          placeholder={placeholder}
          aria-label={bare ? label : undefined}
          className={bare
            ? 'h-11 lg:h-7 w-full border-0 bg-transparent p-0 text-[15px] font-semibold text-ink placeholder:text-[rgb(var(--text-tertiary))] placeholder:font-medium focus:outline-none focus:ring-0'
            : 'h-10 w-full rounded-sm border border-border-control bg-surface pl-9 pr-3 text-sm hover:border-navy-500 focus:outline-none focus:ring-2 focus:ring-crimson-500'}
          autoComplete="off"
        />
      </div>

      {open && (
        <div tabIndex={-1} onMouseDown={(e) => e.preventDefault()} className="gg-pop origin-top absolute z-30 mt-1 w-full min-w-[260px] bg-surface rounded-md shadow-xl border border-border-subtle overflow-hidden max-h-72 overflow-y-auto">
          {results.length === 0 ? (
            <p role="status" className="px-4 py-3 text-sm text-[rgb(var(--text-secondary))]">No destinations match “{query}”.</p>
          ) : <div role="listbox" id={listId} aria-label={label}>{results.map((c, i) => (
            <div
              key={c.code}
              id={optId(i)}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); pick(c); }}
              onMouseEnter={() => setActive(i)}
              className={`w-full flex items-center gap-3 px-4 py-2.5 text-left cursor-pointer transition-colors ${i === active ? 'bg-surface-2' : 'hover:bg-surface-2'}`}
            >
              <MapPin className="w-4 h-4 text-[rgb(var(--text-tertiary))] flex-shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink truncate">{c.name}</p>
                <p className="text-xs text-[rgb(var(--text-secondary))] truncate">{c.country}{c.note ? ` · ${c.note}` : ''}</p>
              </div>
            </div>
          ))}</div>}
        </div>
      )}
    </div>
  );
}
