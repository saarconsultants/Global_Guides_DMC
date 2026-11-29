'use client';
import { createContext, useContext } from 'react';
import type { MarkupConfig } from '@/lib/markup';

/** What the signed-in agency lets this builder show and do. Seeded by the customize layout (server). */
export interface BuilderSettings {
  /** Owner and ops see net cost and margin; counsellors see customer prices only. */
  canViewCost: boolean;
  /** Flights can be searched and added (FLIGHTS_ENABLED). */
  flightsOn: boolean;
  /** Agency visa fee per traveller per visa, paise. 0 = visa is information only. */
  visaFeePaise: number;
  markup: MarkupConfig;
}

const Ctx = createContext<BuilderSettings>({ canViewCost: false, flightsOn: false, visaFeePaise: 0, markup: { defaultPct: 15, productPct: {}, rules: [] } });

export function BuilderSettingsProvider({ value, children }: { value: BuilderSettings; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useBuilderSettings = () => useContext(Ctx);
