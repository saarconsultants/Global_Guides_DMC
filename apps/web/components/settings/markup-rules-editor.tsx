'use client';
import { useState, useRef, useEffect, useId } from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { Plus, Trash2, MapPin, X, CalendarRange, Percent } from 'lucide-react';
import { searchSupportedCities, cityByCode, type SupportedCity } from '@/lib/supported-cities';
import type { MarkupRule } from '@/lib/markup';

interface Props {
  initial: MarkupRule[];
  defaultPct: number;
}

let _seq = 0;
function newId() {
  _seq += 1;
  return `r${_seq}-${initialSeed()}`;
}
// Avoid Date.now()/Math.random() at module scope; seed from a counter + perf hint.
function initialSeed() {
  return (typeof performance !== 'undefined' ? Math.floor(performance.now()) : 0).toString(36);
}

export function MarkupRulesEditor({ initial, defaultPct }: Props) {
  const [rules, setRules] = useState<MarkupRule[]>(initial);
  // Adding, removing or picking a city changes only the hidden field, which fires no event, so tell the
  // surrounding form (its unsaved-changes guard) with a bubbling input event.
  const hiddenRef = useRef<HTMLInputElement>(null);
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    hiddenRef.current?.dispatchEvent(new Event('input', { bubbles: true }));
  }, [rules]);

  function update(id: string, patch: Partial<MarkupRule>) {
    setRules((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }
  function remove(id: string) {
    setRules((rs) => rs.filter((r) => r.id !== id));
  }
  function add() {
    setRules((rs) => [...rs, { id: newId(), label: '', destinations: [], markupPct: defaultPct }]);
  }

  return (
    <div className="space-y-3">
      <input ref={hiddenRef} type="hidden" name="markupRules" value={JSON.stringify(rules)} />

      {rules.length === 0 && (
        <p className="text-xs text-[rgb(var(--text-secondary))] rounded-md border border-dashed border-border-subtle px-3 py-4 text-center">
          No destination or season rules yet. The default markup applies to every trip.
        </p>
      )}

      {rules.map((rule) => (
        <div key={rule.id} className="rounded-md border border-border-subtle p-3 space-y-3 bg-surface-2/40">
          <div className="flex items-center gap-2">
            <Input
              aria-label="Rule name"
              value={rule.label ?? ''}
              onChange={(e) => update(rule.id, { label: e.target.value })}
              placeholder="Rule name (e.g. Maldives peak season)"
              maxLength={80}
              className="flex-1"
            />
            <button type="button" onClick={() => remove(rule.id)} aria-label="Remove rule" className="w-11 h-11 shrink-0 inline-flex items-center justify-center rounded-md text-danger-500 hover:bg-danger-100">
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          <DestinationPicker
            codes={rule.destinations}
            onChange={(destinations) => update(rule.id, { destinations })}
          />

          <div className="grid grid-cols-2 sm:grid-cols-[1fr_1fr_auto] gap-2 items-end">
            <div>
              <label className="block text-[11px] font-medium text-[rgb(var(--text-secondary))] mb-1 inline-flex items-center gap-1"><CalendarRange className="w-3 h-3" />Travel from</label>
              <Input type="date" aria-label="Travel from" value={rule.start ?? ''} onChange={(e) => update(rule.id, { start: e.target.value || undefined })} className="px-2" />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[rgb(var(--text-secondary))] mb-1">Travel to</label>
              {/* min= makes the browser refuse to save an end date before the start date. */}
              <Input type="date" aria-label="Travel to" value={rule.end ?? ''} min={rule.start} onChange={(e) => update(rule.id, { end: e.target.value || undefined })}
                aria-invalid={!!(rule.start && rule.end && rule.end < rule.start)} className="px-2" />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[rgb(var(--text-secondary))] mb-1 inline-flex items-center gap-1"><Percent className="w-3 h-3" />Markup</label>
              <div className="flex items-center gap-1">
                <Input type="number" aria-label="Markup percent" min={0} max={100} step="any" value={rule.markupPct}
                  onChange={(e) => update(rule.id, { markupPct: Math.max(0, Math.min(100, parseFloat(e.target.value) || 0)) })}
                  className="w-24 px-2" />
                <span className="text-sm text-[rgb(var(--text-secondary))]">%</span>
              </div>
            </div>
          </div>

          {rule.start && rule.end && rule.end < rule.start
            ? <p role="alert" className="text-xs text-danger-500">The end date is before the start date. Fix it to save.</p>
            : <p className="text-[11px] text-[rgb(var(--text-tertiary))]">{ruleSummary(rule, defaultPct)}</p>}
        </div>
      ))}

      <button type="button" onClick={add} className="inline-flex items-center gap-1.5 min-h-6 text-sm font-medium text-crimson-700 hover:underline">
        <Plus className="w-4 h-4" /> Add destination / season rule
      </button>
    </div>
  );
}

function ruleSummary(rule: MarkupRule, defaultPct: number): string {
  const where = rule.destinations.length
    ? rule.destinations.map((c) => cityByCode(c)?.name ?? c).join(', ')
    : 'any destination';
  const when = rule.start || rule.end ? ` travelling ${rule.start || '…'} → ${rule.end || '…'}` : ' (any date)';
  return `Trips to ${where}${when} are marked up ${rule.markupPct}% instead of the ${defaultPct}% default.`;
}

// ── Multi-city chip picker, backed by the supported-cities list ─────────────
function DestinationPicker({ codes, onChange }: { codes: string[]; onChange: (codes: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [hi, setHi] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const listId = `dest-list${useId().replace(/:/g, '')}`;
  const results = searchSupportedCities(query, 8).filter((c) => !codes.includes(c.code));

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  function pick(c: SupportedCity) {
    onChange([...codes, c.code]);
    setQuery('');
    setOpen(false);
    setHi(0);
  }

  // Arrows move through the matches, Enter picks one (and never submits the whole form), Escape closes.
  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi((i) => Math.min(results.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); const c = results[hi]; if (open && query && c) pick(c); }
    else if (e.key === 'Escape') { setOpen(false); }
  }

  return (
    <div ref={wrapRef} className="relative">
      <label className="block text-[11px] font-medium text-[rgb(var(--text-secondary))] mb-1 inline-flex items-center gap-1"><MapPin className="w-3 h-3" />Destinations <span className="text-[rgb(var(--text-tertiary))] font-normal">(leave empty for all)</span></label>
      <div className="flex flex-wrap items-center gap-1.5 rounded-sm border border-border-control bg-surface px-2 py-1.5 min-h-9">
        {codes.map((code) => (
          <span key={code} className="inline-flex items-center gap-1 rounded bg-crimson-50 text-crimson-900 text-xs px-2 py-0.5">
            {cityByCode(code)?.name ?? code}
            <button type="button" onClick={() => onChange(codes.filter((c) => c !== code))} aria-label={`Remove ${cityByCode(code)?.name ?? code}`} className="hit-area hover:text-crimson-700">
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
        <input
          aria-label="Add destination"
          role="combobox"
          aria-expanded={open && !!query}
          aria-controls={listId}
          aria-activedescendant={open && query && results[hi] ? `${listId}-${results[hi]!.code}` : undefined}
          value={query}
          onKeyDown={onKey}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); setHi(0); }}
          onFocus={() => setOpen(true)}
          placeholder={codes.length ? 'Add another…' : 'Search cities…'}
          className="flex-1 min-w-[120px] bg-transparent text-sm focus:outline-none py-0.5"
          autoComplete="off"
        />
      </div>
      {open && query && (
        <div id={listId} role="listbox" aria-label="Matching cities" className="absolute z-30 mt-1 w-full min-w-[240px] bg-surface rounded-md shadow-xl border border-border-subtle overflow-hidden max-h-60 overflow-y-auto">
          {results.length === 0 ? (
            <p className="px-4 py-3 text-sm text-[rgb(var(--text-secondary))]">No matches for “{query}”.</p>
          ) : results.map((c, i) => (
            <button key={c.code} id={`${listId}-${c.code}`} type="button" role="option" aria-selected={i === hi} tabIndex={-1}
              onMouseDown={(e) => { e.preventDefault(); pick(c); }} onMouseEnter={() => setHi(i)}
              className={cn('w-full flex items-center gap-3 px-4 py-2 text-left hover:bg-surface-2', i === hi && 'bg-surface-2')}>
              <MapPin className="w-4 h-4 text-[rgb(var(--text-tertiary))] flex-shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink truncate">{c.name}</p>
                <p className="text-xs text-[rgb(var(--text-secondary))] truncate">{c.country}</p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
