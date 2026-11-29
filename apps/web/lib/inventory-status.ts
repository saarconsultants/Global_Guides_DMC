// Single source of truth for "which inventory APIs are live right now".
// Live = the relevant credentials are present in the environment. Used by
// /api/health and the admin Inventory Status page. Server-only (reads env).

import { isLive as hotelbedsIsLive, isEnabled as hotelbedsEnabled } from '@gg/hotelbeds';
import { isLive as leamigoIsLive } from '@gg/leamigo';
import { isLive as unifyIsLive } from '@gg/unifystays';
import { isLive as tripjackIsLive } from '@gg/tripjack';
import { supplierIsTest } from '@/lib/flags';

export interface ApiStatus {
  key: string;
  label: string;
  provider: string;
  live: boolean;
  note: string;
  /** Deliberately switched off (Hotelbeds without HOTELBEDS_ENABLED): not counted as "not connected". */
  off?: boolean;
  /** Keys in place but pointing at the supplier's test system (sandbox/staging). */
  test?: boolean;
}

export function inventoryStatus(): ApiStatus[] {
  const flightsLive = tripjackIsLive();
  const proxy = !!process.env.TRIPJACK_PROXY_TOKEN;
  const hbOff = !hotelbedsEnabled();
  const hbTest = supplierIsTest('HOTELBEDS');
  const turnedOff = 'Turned off — set HOTELBEDS_ENABLED=true to restore';

  return [
    {
      key: 'flights',
      label: 'Flights',
      provider: 'Tripjack',
      live: flightsLive,
      test: flightsLive && !proxy && supplierIsTest('TRIPJACK'),
      note: flightsLive
        ? (proxy ? 'Keys set · calls go through the fixed-IP proxy (use Check now: the proxy must be running)' : 'Keys set (direct)')
        : 'Not connected — set TRIPJACK_PROXY_TOKEN (or TRIPJACK_API_KEY)',
    },
    {
      key: 'hotels',
      label: 'Hotels',
      provider: 'Hotelbeds (HBX Group)',
      live: hotelbedsIsLive('hotels'),
      off: hbOff,
      test: hotelbedsIsLive('hotels') && hbTest,
      note: hotelbedsIsLive('hotels') ? 'Keys set · hotels' : (hbOff ? turnedOff : 'Not connected — set HOTELBEDS_HOTELS_API_KEY'),
    },
    {
      key: 'unifystays',
      label: 'Hotels',
      provider: 'Unifystays',
      live: unifyIsLive(),
      test: unifyIsLive() && supplierIsTest('UNIFYSTAYS'),
      note: unifyIsLive() ? 'Keys set · multi-supplier hotels' : 'Not connected — set UNIFYSTAYS_API_KEY',
    },
    {
      key: 'transfers',
      label: 'Transfers',
      provider: 'Hotelbeds (HBX Group)',
      live: hotelbedsIsLive('transfers'),
      off: hbOff,
      test: hotelbedsIsLive('transfers') && hbTest,
      note: hotelbedsIsLive('transfers') ? 'Keys set · airport ↔ hotel' : (hbOff ? turnedOff : 'Not connected — set HOTELBEDS_TRANSFERS_API_KEY'),
    },
    {
      key: 'leamigo',
      label: 'Transfers, car rentals and activities',
      provider: 'Leamigo',
      live: leamigoIsLive(),
      test: leamigoIsLive() && supplierIsTest('LEAMIGO'),
      note: leamigoIsLive() ? 'Keys set · transfers, cars with driver and activities' : 'Not connected — set LEAMIGO_API_KEY',
    },
    {
      key: 'activities',
      label: 'Activities',
      provider: 'Hotelbeds (HBX Group)',
      live: hotelbedsIsLive('activities'),
      off: hbOff,
      test: hotelbedsIsLive('activities') && hbTest,
      note: hotelbedsIsLive('activities') ? 'Keys set · tours & excursions' : (hbOff ? turnedOff : 'Not connected — set HOTELBEDS_ACTIVITIES_API_KEY'),
    },
  ];
}
