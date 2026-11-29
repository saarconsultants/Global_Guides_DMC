'use client';
import { useState, useRef, useEffect, useId } from 'react';
import { Plane } from 'lucide-react';
import { searchAirports, airportByIata, type Airport } from '@/lib/airports';

interface Props {
  value: string;                 // IATA code
  onChange: (iata: string) => void;
  label: string;
  placeholder?: string;
  iconRotate?: boolean;          // rotate the plane icon (for "To")
  bare?: boolean;                // borderless input for use inside a HeroCell (label rendered by the cell)
}

// Skyscanner-style airport autocomplete. Type a city/airport/country and pick
// from the dropdown; the IATA code is what we store and search with.
// ARIA combobox: options are not tab stops, the active one is announced, and Tab or a click away closes it.
export function AirportCombobox({ value, onChange, label, placeholder = 'City or airport', iconRotate, bare }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const uid = useId();
  const listId = `${uid}-list`;
  const optId = (i: number) => `${uid}-opt-${i}`;

  // Display text for the current value when not actively typing.
  const selected = airportByIata(value);
  const displayWhenClosed = selected ? `${selected.city} (${selected.iata})` : value;

  const found = searchAirports(query, 8);
  // A typed 3-letter code we don't list can still be searched (the supplier knows every airport).
  const code = query.trim().toUpperCase();
  const results: Airport[] = /^[A-Z]{3}$/.test(code) && !found.some((a) => a.iata === code)
    ? [...found, { iata: code, name: 'Use this airport code', city: code, country: '' }]
    : found;

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  function pick(a: Airport) {
    onChange(a.iata);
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
  }

  return (
    <div ref={wrapRef} className="relative" onBlur={(e) => { if (!wrapRef.current?.contains(e.relatedTarget as Node)) setOpen(false); }}>
      {!bare && <label htmlFor={`${uid}-input`} className="label block mb-1.5">{label}</label>}
      <div className="relative">
        {!bare && <Plane className={`pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[rgb(var(--text-tertiary))] z-10 ${iconRotate ? 'rotate-90' : ''}`} />}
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
            : 'h-11 w-full rounded-md border border-border-control bg-surface pr-3.5 pl-10 text-[15px] font-medium text-ink transition-colors duration-150 hover:border-navy-500 focus:border-crimson-700 focus:outline-none focus:ring-2 focus:ring-crimson-700/15'}
          autoComplete="off"
        />
      </div>

      {open && (
        <div onMouseDown={(e) => e.preventDefault()} className="gg-pop origin-top absolute z-30 mt-1 w-full sm:min-w-[280px] bg-surface rounded-md shadow-xl border border-border-subtle overflow-hidden max-h-72 overflow-y-auto">
          {results.length === 0 ? (
            <p role="status" className="px-4 py-3 text-sm text-[rgb(var(--text-secondary))]">No airports match “{query}”.</p>
          ) : <div role="listbox" id={listId} aria-label={label}>{results.map((a, i) => (
            <div
              key={a.iata}
              id={optId(i)}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); pick(a); }}
              onMouseEnter={() => setActive(i)}
              className={`w-full flex items-center gap-3 px-4 py-2.5 text-left cursor-pointer transition-colors ${i === active ? 'bg-surface-2' : 'hover:bg-surface-2'}`}
            >
              <Plane className="w-4 h-4 text-[rgb(var(--text-tertiary))] flex-shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink truncate">{a.city} <span className="font-mono text-xs text-[rgb(var(--text-secondary))]">({a.iata})</span></p>
                <p className="text-xs text-[rgb(var(--text-secondary))] truncate">{a.country ? `${a.name} · ${a.country}` : a.name}</p>
              </div>
            </div>
          ))}</div>}
        </div>
      )}
    </div>
  );
}
