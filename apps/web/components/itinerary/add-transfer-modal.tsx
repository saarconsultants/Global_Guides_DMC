'use client';
import { useState, useEffect, useRef } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Pill } from '@/components/ui/pill';
import { Spinner } from '@/components/ui/spinner';
import { useMoney } from '@/components/providers/currency-provider';
import { sampleTransferOptions } from '@/lib/itinerary/mock-inventory';
import type { Transfer, TransferVehicle } from '@/lib/itinerary/types';
import { vehicleLabel } from '@/lib/itinerary/display';
import { Car } from 'lucide-react';
import { TransferSupplierDetails, TransferSupplierPhoto } from './transfer-supplier-info';
import { formatTripDate } from '@/lib/format';
import { useBuilderSettings } from './builder-context';

interface Props {
  open: boolean;
  onClose: () => void;
  kind: 'arrival' | 'departure' | 'inter-city';
  cityCode: string;
  cityName: string;
  fromCityCode?: string;            // inter-city only
  fromCityName?: string;
  airportCode?: string;
  airportName?: string;
  hotelAtlasCode?: string;          // Hotelbeds hotel code from HB- prefix
  hotelName?: string;
  /** Supplier coordinates of the hotel — lets Leamigo quote this leg. */
  hotel?: { address?: string; latitude?: number; longitude?: number };
  /** HH:mm pickup, from the attached flight when known. */
  pickupTime?: string;
  pickupDate: string;               // YYYY-MM-DD
  adults: number;
  children?: number;
  current?: Transfer;               // set when changing a transfer already on the trip
  onPick: (t: Transfer) => void;
}

type Source = 'live' | 'mock' | 'loading';
type VehicleClass = 'ALL' | TransferVehicle;

const CLASSES: Array<{ key: VehicleClass; label: string }> = [
  { key: 'ALL', label: 'All' },
  { key: 'SHARED', label: 'Shared' },
  { key: 'PRIVATE', label: 'Private' },
  { key: 'PRIVATE_PREMIUM', label: 'Premium' },
];

export function AddTransferModal({ open, onClose, kind, cityCode, cityName, fromCityCode, fromCityName, airportCode, airportName, hotelAtlasCode, hotelName, hotel, pickupTime, pickupDate, adults, children = 0, current, onPick }: Props) {
  const money = useMoney();
  const [alternatives, setAlternatives] = useState<Transfer[]>([]);
  const [source, setSource] = useState<Source>('loading');
  const [warning, setWarning] = useState<string | undefined>();
  const [vehicleClass, setVehicleClass] = useState<VehicleClass>('ALL');
  const [extrasByRide, setExtrasByRide] = useState<Record<string, string[]>>({});
  // Sample rides priced by the server for this user; a counsellor never uses the browser's net sample list.
  const [sample, setSample] = useState<Transfer[] | undefined>();
  const { canViewCost } = useBuilderSettings();
  const requestId = useRef(0);

  useEffect(() => {
    if (!open) return;
    const myReq = ++requestId.current;
    setSource('loading');
    setWarning(undefined);
    setVehicleClass('ALL');
    setSample(undefined);

    fetch('/api/search-transfers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind, airportCode, airportName, hotelAtlasCode, cityCode, fromCityCode,
        hotel: hotelName ? { name: hotelName, address: hotel?.address, latitude: hotel?.latitude, longitude: hotel?.longitude } : undefined,
        pickupDate, pickupTime, adults, children,
      }),
    })
      .then((res) => res.json())
      .then((r) => {
        if (myReq !== requestId.current) return;
        if (!r.ok) {
          setSource('mock');
          console.error("[supplier-search]", r.error); setWarning(r.error);
          setAlternatives([]);
          return;
        }
        setSource(r.source === 'live' ? 'live' : 'mock');
        if (r.warning) console.error("[supplier-search]", r.warning);
        setWarning(r.source === 'live' ? undefined : r.warning);
        setAlternatives(r.alternatives);
        setSample(r.sample);
      })
      .catch((e) => {
        if (myReq !== requestId.current) return;
        setSource('mock');
        console.error("[supplier-search]", e); setWarning(String(e?.message ?? e));
        setAlternatives([]);
      });
  }, [open, kind, airportCode, hotelAtlasCode, cityCode, fromCityCode, pickupDate, pickupTime, adults, children, airportName, hotelName, hotel?.latitude, hotel?.longitude, hotel?.address]);

  const place = hotelName ?? `${cityName} centre`;
  const airport = airportName ?? airportCode ?? 'Airport';
  const fromName = kind === 'inter-city' ? `${fromCityName ?? 'City'} (City)` : kind === 'arrival' ? airport : place;
  const toName = kind === 'inter-city' ? `${cityName} (City)` : kind === 'arrival' ? place : airport;
  const title = kind === 'arrival' ? 'Arrival transfer' : kind === 'departure' ? 'Departure transfer' : 'Inter-city transfer';

  // No live ride on this route: offer every class at a sample price, clearly marked.
  const live = alternatives.length > 0;
  const options = live ? alternatives : sample ?? (canViewCost ? sampleTransferOptions(kind, fromName, toName) : []);
  const shown = vehicleClass === 'ALL' ? options : options.filter((t) => t.vehicle === vehicleClass);
  const toggleExtra = (rideId: string, name: string) => setExtrasByRide((prev) => {
    const now = prev[rideId] ?? [];
    return { ...prev, [rideId]: now.includes(name) ? now.filter((n) => n !== name) : [...now, name] };
  });
  const chosenExtras = (t: Transfer) => (t.supplierInfo?.extras ?? [])
    .filter((x) => x.pricePaise !== null && extrasByRide[t.id]?.includes(x.name))
    .map((x) => ({ name: x.name, pricePaise: x.pricePaise as number }));
  const withExtras = (t: Transfer): Transfer => {
    const extras = chosenExtras(t);
    if (!extras.length || !t.leamigo) return t;
    return {
      ...t,
      pricePaise: t.pricePaise + extras.reduce((sum, x) => sum + x.pricePaise, 0),
      description: [t.description, `With ${extras.map((x) => x.name).join(', ')}`].filter(Boolean).join(' · '),
      leamigo: { ...t.leamigo, extras },
    };
  };
  const isCurrent = (t: Transfer) => !!current && (t.id === current.id || (current.id.startsWith('tx_') && t.id.startsWith('tx_') && t.vehicle === current.vehicle));

  return (
    <Dialog open={open} onClose={onClose} title={`${title} — ${cityName}`} size="lg">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <p className="text-xs text-[rgb(var(--text-secondary))]">{fromName} → {toName}</p>
        {source === 'live' && live && <Pill variant="success">{alternatives.length} live option{alternatives.length !== 1 ? 's' : ''}</Pill>}
        {source !== 'loading' && !live && <Pill variant="warning">Sample prices</Pill>}
      </div>

      {source === 'loading' ? (
        <div className="text-center py-12 text-sm text-[rgb(var(--text-secondary))]">
          <Spinner size="sm" className="inline mr-2" /> Searching live transfers…
        </div>
      ) : (
        <>
          {!live && (
            <div role="status" className="rounded-md border border-warning-500/30 bg-amber-50 text-amber-700 px-3 py-2 text-xs mb-3">
              {warning ? "Live prices couldn't load. Try again in a minute." : 'No live transfers for this route and date.'} These sample prices are for quoting and can&apos;t be booked.
            </div>
          )}
          <div className="flex flex-wrap gap-2 mb-3" role="group" aria-label="Vehicle class">
            {CLASSES.map((c) => {
              const count = c.key === 'ALL' ? options.length : options.filter((t) => t.vehicle === c.key).length;
              return (
                <button key={c.key} type="button" aria-pressed={vehicleClass === c.key} onClick={() => setVehicleClass(c.key)}
                  className={`min-h-9 px-3 rounded-md border text-[13px] font-semibold transition-colors ${vehicleClass === c.key ? 'border-crimson-700 bg-crimson-50 text-crimson-700' : 'border-border bg-surface text-ink-soft hover:border-border-strong'}`}>
                  {c.label} <span className="tnum font-bold">{count}</span>
                </button>
              );
            })}
          </div>
          {shown.length === 0 ? (
            <p className="text-sm text-[rgb(var(--text-secondary))] text-center py-8">
              No {CLASSES.find((c) => c.key === vehicleClass)?.label.toLowerCase()} transfers on this route right now. See the other classes above.
            </p>
          ) : (
            <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-2">
              {shown.map((t) => (
                <div key={t.id} className={`p-4 rounded-md border flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4 ${isCurrent(t) ? 'border-crimson-500 bg-crimson-50/40' : 'border-border-subtle bg-surface'}`}>
                  <TransferSupplierPhoto info={t.supplierInfo} />
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-ink inline-flex items-center gap-2 flex-wrap">
                      <Car className="w-4 h-4 text-crimson-700" />
                      {vehicleLabel(t.vehicle)}
                      {t.id.startsWith('tx_') ? <Pill variant="warning">Sample</Pill> : <Pill variant="success">Live price</Pill>}
                    </p>
                    {t.supplierInfo ? <TransferSupplierDetails info={t.supplierInfo} chosen={extrasByRide[t.id]} onToggleExtra={t.leamigo ? (name) => toggleExtra(t.id, name) : undefined} /> : t.description && <p className="text-xs text-ink mt-1">{t.description}</p>}
                    <p className="text-xs text-[rgb(var(--text-secondary))] mt-1">{t.supplierInfo ? '' : `Up to ${t.bagsAllowed} bag${t.bagsAllowed === 1 ? '' : 's'} · `}Pickup on {formatTripDate(pickupDate)}{pickupTime ? ` at ${pickupTime}` : ''}</p>
                  </div>
                  <div className="flex items-center justify-between gap-3 sm:block sm:text-right sm:flex-shrink-0">
                    <p className="font-mono font-semibold text-ink">{money(withExtras(t).pricePaise)}</p>
                    {chosenExtras(t).length > 0 && <p className="text-[11px] text-[rgb(var(--text-secondary))]">with extras</p>}
                    <Button size="sm" className="sm:mt-2" disabled={isCurrent(t)} onClick={() => { onPick(withExtras(t)); onClose(); }}>{isCurrent(t) ? 'Selected' : 'Select'}</Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}
