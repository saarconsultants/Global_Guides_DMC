'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CitySearchCombobox } from '@/components/common/city-search-combobox';
import { RoomsGuestsPicker } from '@/components/common/rooms-guests-picker';
import { COUNTRIES } from '@/lib/countries';
import { CITIES } from '@/lib/cities';
import { encodeRooms } from '@/lib/hotels/occupancy';
import type { Room } from '@/lib/itinerary/types';
import { HeroBand, HeroBar, HeroCell, HeroSubmit, HeroDate } from '@/components/ui/hero-search';
import { addDaysIso, daysBetweenIso } from '@/lib/utils';
import { todayIST } from '@/lib/format';

interface Props {
  defaults: {
    city: string; checkin: string; checkout: string;
    rooms: Room[];
    nationality?: string; residence?: string;
    star?: string;
  };
  heroImg?: string | null;
}

// Every city the trip builder covers: the live supplier searches by city name, so it is not limited to one list.
const CITY_LIST = CITIES.map((c) => ({ code: c.code, name: c.name, country: c.country }));

export function HotelSearchForm({ defaults, heroImg }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [city, setCity] = useState(defaults.city);
  const [checkin, setCheckin] = useState(defaults.checkin);
  const [checkout, setCheckout] = useState(defaults.checkout);
  const [rooms, setRooms] = useState<Room[]>(defaults.rooms);
  const [nationality, setNationality] = useState(defaults.nationality ?? 'IN');
  const [residence, setResidence] = useState(defaults.residence ?? 'IN');
  const [star, setStar] = useState(defaults.star ?? '');
  const [dateError, setDateError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (new Date(checkout) <= new Date(checkin)) {
      setDateError('Check-out must be after check-in.');
      return;
    }
    const params = new URLSearchParams({ city, checkin, checkout, occ: encodeRooms(rooms), nationality, residence });
    if (star) params.set('star', star);
    // Board, refundable and sort are chosen above the results; a new search keeps them.
    const current = new URLSearchParams(window.location.search);
    for (const k of ['board', 'refundable', 'sort']) { const v = current.get(k); if (v) params.set(k, v); }
    startTransition(() => router.push(`/hotels?${params}`));
  }

  const optionCls = 'h-11 sm:h-9 rounded-md border border-border bg-surface pl-2 pr-1 text-[13px] font-semibold text-navy-700';
  const moreOptions = (
    <>
      <label className="inline-flex items-center gap-1.5 text-[13px] text-[rgb(var(--text-secondary))]">Rating
        <select value={star} onChange={(e) => setStar(e.target.value)} className={optionCls}>
          <option value="">Any</option>
          <option value="5">5★ only</option>
          <option value="4">4★ only</option>
          <option value="3">3★ only</option>
          <option value="4plus">4★ &amp; up</option>
        </select>
      </label>
      <label className="inline-flex items-center gap-1.5 text-[13px] text-[rgb(var(--text-secondary))]">Nationality
        <select value={nationality} onChange={(e) => setNationality(e.target.value)} className={`${optionCls} max-w-[160px]`}>
          {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select>
      </label>
      <label className="inline-flex items-center gap-1.5 text-[13px] text-[rgb(var(--text-secondary))]">Country of residence
        <select value={residence} onChange={(e) => setResidence(e.target.value)} className={`${optionCls} max-w-[160px]`}>
          {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select>
      </label>
    </>
  );

  return (
      <form onSubmit={submit}>
        <HeroBand
          title="Stays your customers"
          accent="will love."
          ghost="stay"
          img={heroImg}
        >
          <p className="mt-3 text-[15px] font-medium text-white max-w-2xl">
            Live hotel rates where available · rooms and guests set per booking
          </p>
        </HeroBand>

        <HeroBar>
          <HeroCell eyebrow="Destination" grow>
            <CitySearchCombobox bare label="Going to" value={city} onChange={setCity} placeholder="Search destination" cities={CITY_LIST} />
          </HeroCell>
          <HeroCell eyebrow="Check-in" className="lg:flex-[1.25]">
            <HeroDate value={checkin} min={todayIST()} onChange={(v) => {
              // Moving check-in onto or past check-out keeps the same number of nights.
              if (v && checkout <= v) setCheckout(addDaysIso(v, Math.max(1, daysBetweenIso(checkin, checkout) || 1)));
              setCheckin(v); setDateError(null);
            }} label="Check-in" sub="Arrive" />
          </HeroCell>
          <HeroCell eyebrow="Check-out" className="lg:flex-[1.25]">
            <HeroDate value={checkout} min={checkin} onChange={(v) => { setCheckout(v); setDateError(null); }} label="Check-out" sub="Depart" />
          </HeroCell>
          <HeroCell eyebrow="Rooms & guests" className="lg:flex-[1.1]">
            <RoomsGuestsPicker value={rooms} onChange={setRooms} />
          </HeroCell>
          <HeroSubmit pending={pending}>Search hotels</HeroSubmit>
        </HeroBar>

        <div className="shell mt-3.5 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {moreOptions}
            {dateError && <p className="text-sm text-danger-500" role="alert">{dateError}</p>}
          </div>
        </div>
      </form>
  );
}
