'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CitySearchCombobox } from '@/components/common/city-search-combobox';
import type { SupportedCity } from '@/lib/supported-cities';
import { CITIES } from '@/lib/cities';
import { HeroBar, HeroCell, HeroSubmit, HeroDate, heroControl } from '@/components/ui/hero-search';
import { todayIST } from '@/lib/format';

interface Props {
  defaults: { city: string; from: string; adults: string; children: string; cityName?: string; country?: string };
}

/** Our own catalogue is listed straight away; typing also searches the supplier's full directory. */
const CITY_LIST: SupportedCity[] = CITIES.map((c) => ({ code: c.code, name: c.name, country: c.country }));
// app/activities/page.tsx clamps the address to the same limits.
const MAX_ACTIVITY_ADULTS = 12;
const MAX_ACTIVITY_CHILDREN = 6;

const searchDirectory = (q: string): Promise<SupportedCity[]> =>
  fetch(`/api/activity-cities?q=${encodeURIComponent(q)}`).then((r) => r.json()).then((d) => (d.ok ? d.cities : []));

export function ActivitySearchForm({ defaults }: Props) {
  const router = useRouter();
  const [city, setCity] = useState(defaults.city);
  const [from, setFrom] = useState(defaults.from);
  const [adults, setAdults] = useState(defaults.adults);
  const [children, setChildren] = useState(defaults.children);
  // A directory city isn't in the catalogue list, so its name travels in the URL.
  const [picked, setPicked] = useState<SupportedCity | undefined>(defaults.cityName ? { code: defaults.city, name: defaults.cityName, country: defaults.country ?? '' } : undefined);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const named: Record<string, string> = picked?.code === city && city.startsWith('LM-') ? { name: picked.name, country: picked.country } : {};
    router.push(`/activities?${new URLSearchParams({ city, from, adults, ...(children !== '0' ? { children } : {}), ...named })}` as any);
  }

  return (
    <form onSubmit={submit}>
      <HeroBar>
        <HeroCell eyebrow="Destination" grow><CitySearchCombobox bare label="Destination" value={city} onChange={(code, c) => { setCity(code); setPicked(c); }} cities={picked && !CITY_LIST.some((c) => c.code === picked.code) ? [...CITY_LIST, picked] : CITY_LIST} searchMore={searchDirectory} placeholder="Search by city" /></HeroCell>
        <HeroCell eyebrow="Date"><HeroDate value={from} min={todayIST()} onChange={setFrom} label="Activity date" sub="Checked when opened" /></HeroCell>
        <HeroCell eyebrow="Adults" className="lg:flex-[0.8]">
          <select value={adults} onChange={(e) => setAdults(e.target.value)} className={heroControl} aria-label="Adults">
            {Array.from({ length: MAX_ACTIVITY_ADULTS }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} Adult{n > 1 ? 's' : ''}</option>)}
          </select>
        </HeroCell>
        <HeroCell eyebrow="Children" className="lg:flex-[0.8]">
          <select value={children} onChange={(e) => setChildren(e.target.value)} className={heroControl} aria-label="Children">
            {Array.from({ length: MAX_ACTIVITY_CHILDREN + 1 }, (_, i) => i).map((n) => <option key={n} value={n}>{n === 0 ? 'No children' : `${n} Child${n > 1 ? 'ren' : ''}`}</option>)}
          </select>
        </HeroCell>
        <HeroSubmit caption="Tours & tickets">Search tours</HeroSubmit>
      </HeroBar>
    </form>
  );
}
