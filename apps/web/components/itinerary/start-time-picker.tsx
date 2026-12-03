'use client';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useMoney } from '@/components/providers/currency-provider';
import type { Activity } from '@/lib/itinerary/types';

interface TimeOption { start: string; end?: string; available: boolean; seatsLeft: number | null; ticketId: string | null; pricePaise: number | null }
const SLOT_DEFAULT = { morning: '09:00', afternoon: '14:00', evening: '18:00' } as const;

/** Start-time step for Leamigo activities that need one. */
export function StartTimePicker({ a, date, slot, onBack, onConfirm }: { a: Activity; date: string; slot: 'morning' | 'afternoon' | 'evening'; onBack: () => void; onConfirm: (a: Activity) => void }) {
  const money = useMoney();
  const lm = a.leamigo!;
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'soldout'>('loading');
  const [times, setTimes] = useState<TimeOption[]>([]);
  const [anyTime, setAnyTime] = useState(false);
  const [chosen, setChosen] = useState<string>(lm.startTime ?? '');
  const [error, setError] = useState<string>();

  useEffect(() => {
    let live = true;
    fetch('/api/activity-times', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ activityId: lm.activityId, optionId: lm.optionId, ticketId: lm.ticketId, quantity: lm.quantity, lines: lm.lines, date }) })
      .then((r) => r.json())
      .then((r) => {
        if (!live) return;
        if (!r.ok) { setError(r.error); setState('error'); return; }
        if (!r.available) { setState('soldout'); return; }
        setTimes(r.times); setAnyTime(r.anyTime);
        if (!lm.startTime) {
          const want = SLOT_DEFAULT[slot];
          const open = (r.times as TimeOption[]).filter((t) => t.available);
          setChosen(r.anyTime ? want : (open.find((t) => t.start >= want) ?? open[0])?.start ?? '');
        }
        setState('ready');
      })
      .catch(() => { if (live) { setError("Start times couldn't load. Try again in a minute."); setState('error'); } });
    return () => { live = false; };
  }, [lm.activityId, lm.optionId, lm.ticketId, lm.quantity, lm.startTime, date, slot]);

  const pick = times.find((t) => t.start === chosen);
  const valid = anyTime ? /^\d{2}:\d{2}$/.test(chosen) : !!pick?.available;
  const confirm = () => {
    if (!valid) return;
    onConfirm({
      ...a,
      pricePaise: pick?.pricePaise ?? a.pricePaise,
      leamigo: { ...lm, startTime: chosen, ticketId: (lm.lines?.length ?? 0) > 1 ? lm.ticketId : pick?.ticketId ?? lm.ticketId, lines: (lm.lines?.length ?? 0) > 1 ? lm.lines : undefined },
    });
  };

  return (
    <div className="space-y-4">
      <div>
        <p className="font-semibold text-ink">{a.name}</p>
        <p className="text-xs text-[rgb(var(--text-secondary))] mt-0.5">{new Date(date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })} · {lm.quantity} ticket{lm.quantity !== 1 ? 's' : ''}</p>
      </div>

      {state === 'loading' && <div className="py-8 text-center text-sm text-[rgb(var(--text-secondary))]"><Spinner size="sm" className="inline mr-2" />Checking start times…</div>}
      {state === 'error' && <div role="alert" className="rounded-md border border-warning-500/30 bg-amber-50 text-amber-700 px-3 py-2 text-xs">{error}</div>}
      {state === 'soldout' && <div role="alert" className="rounded-md border border-warning-500/30 bg-amber-50 text-amber-700 px-3 py-2 text-xs">Not enough places for {lm.quantity} traveller{lm.quantity !== 1 ? 's' : ''} on this day. Pick another day or another activity.</div>}

      {state === 'ready' && (anyTime ? (
        <label className="block text-sm">
          <span className="label block mb-1">Start time</span>
          <input type="time" className="control" value={chosen} onChange={(e) => setChosen(e.target.value)} />
          <span className="block text-xs text-[rgb(var(--text-secondary))] mt-1">The supplier accepts any start time on this day.</span>
        </label>
      ) : (
        <fieldset>
          <legend className="label mb-2">Available start times</legend>
          <div className="flex flex-wrap gap-2">
            {times.map((t) => (
              <button key={t.start} type="button" disabled={!t.available} onClick={() => setChosen(t.start)} aria-pressed={chosen === t.start}
                className={`min-h-[44px] px-3 py-1.5 rounded-md border text-sm text-left disabled:opacity-40 disabled:line-through transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.97] ${chosen === t.start ? 'bg-ink text-white border-ink' : 'border-border-subtle hover:border-crimson-300'}`}>
                <span className="font-mono font-semibold">{t.start}{t.end ? `–${t.end}` : ''}</span>
                {t.pricePaise !== null && <span className="block text-[11px] opacity-80">{money(t.pricePaise)}</span>}
                {t.available && t.seatsLeft !== null && t.seatsLeft <= 5 && <span className="block text-[11px] opacity-80">{t.seatsLeft} left</span>}
              </button>
            ))}
          </div>
        </fieldset>
      ))}

      <div className="flex items-center justify-between pt-3 border-t border-border-subtle">
        <p className="money text-lg text-ink">{money(pick?.pricePaise ?? a.pricePaise)}</p>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onBack}>Back</Button>
          <Button onClick={confirm} disabled={state !== 'ready' || !valid}>Add at {chosen || '—'}</Button>
        </div>
      </div>
    </div>
  );
}
