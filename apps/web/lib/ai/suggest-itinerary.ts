// AI route step: takes the agent's destinations + total nights and returns an ordered city plan.
// Powered by OpenRouter (model chain in openrouter.ts); we ask for raw JSON in the prompt and parse
// and validate it defensively: the result always holds exactly the requested cities, once each, with
// nights that add up to the requested total, or this throws and the caller uses the typed order.

import { chat } from './openrouter';
import { CITY_BANK } from '@/lib/itinerary/mock-inventory';
import { IATA_TO_HOTELBEDS_DESTINATION } from '@gg/hotelbeds';
import { findCity, findCityCodeByName } from '@/lib/cities';

export interface SuggestInput {
  destinationsText: string;     // "Paris, Amsterdam, Zurich, London"
  totalNights: number;          // 7
  budget?: 'standard' | 'premium' | 'luxury';
  travelers?: { adults: number; children: number };
  notes?: string;               // free text e.g. "honeymoon, prefers boutique"
}

export interface SuggestedCity {
  cityCode: string;             // 'PAR'
  cityName: string;             // 'Paris'
  nights: number;
  rationale: string;            // one-liner why this many nights
}

export interface SuggestResult {
  cities: SuggestedCity[];
  summary: string;              // 1-2 sentence overview written by the model (no visa/season advice)
}

// Supported = union of the sample CITY_BANK and the cities in the Hotelbeds destination map, plus
// whatever the agent asked for that our city list knows (live hotel suppliers search by city).
const SUPPORTED_CITY_CODES = Array.from(new Set([
  ...Object.keys(CITY_BANK),
  ...Object.keys(IATA_TO_HOTELBEDS_DESTINATION),
]));

/** The agent's destinations text as city codes, in typed order, de-duplicated. Unknown names are dropped. */
export function requestedCityCodes(text: string): string[] {
  const codes = text.split(/,|\band\b|&|→|->|\+/i).map((t) => t.trim()).filter(Boolean)
    .map((t) => (t.length === 3 && findCity(t.toUpperCase()) ? t.toUpperCase() : findCityCodeByName(t)))
    .filter((c): c is string => !!c);
  return [...new Set(codes)];
}

function systemPrompt(allowed: string[]): string {
  const list = allowed.map((code) => `${code} (${findCity(code)?.name ?? code})`).join(', ');
  return `You are an expert outbound travel agent assembling multi-city itineraries for B2B travel agents in India.

Hard rules:
- You may ONLY use cities from this list (code + name): ${list}.
- Use every requested city exactly once and add no others. City codes MUST be the exact 3-letter codes from the list.
- The sum of nights across all cities MUST equal exactly the requested total nights.
- Order cities for a sensible travel route (minimise long backtracks, group neighbours).
- Each city gets at least 1 night; prefer 2 or more when the total allows.
- For 7+ night trips with 3+ cities, allocate more nights to the marquee city.
- Do not write visa, entry, health, safety or seasonal/weather advice anywhere.

Respond with ONLY a single JSON object (no markdown code fences, no commentary before or after) of exactly this shape:
{
  "cities": [
    { "cityCode": "PAR", "cityName": "Paris", "nights": 3, "rationale": "one short sentence" }
  ],
  "summary": "1-2 sentence overview of the route for the agent"
}`;
}

// Pull the JSON object out of a model reply that may be wrapped in markdown
// fences, prefixed with prose, or preceded by a <think> reasoning block.
function extractJson(text: string): any {
  let t = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence?.[1]) t = fence[1].trim();
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) {
    throw new Error('The AI response did not contain a JSON itinerary. Please try again.');
  }
  return JSON.parse(t.slice(start, end + 1));
}

/**
 * Validate the model's answer. Pure (exported for the self-check).
 * Keeps only allowed, requested (when known), unique cities; coerces nights; repairs the total
 * without changing the city order; throws when a requested city is missing or the total cannot fit.
 */
export function cleanRoute(raw: any, requested: string[], totalNights: number): SuggestResult {
  if (!raw || !Array.isArray(raw.cities) || raw.cities.length === 0) throw new Error('AI returned no cities.');
  const allowed = new Set([...SUPPORTED_CITY_CODES, ...requested]);
  const want = new Set(requested);
  const seen = new Set<string>();
  const cities: SuggestedCity[] = [];
  for (const c of raw.cities) {
    const code = typeof c?.cityCode === 'string' ? c.cityCode.trim().toUpperCase() : '';
    if (!allowed.has(code) || (want.size > 0 && !want.has(code)) || seen.has(code)) continue;
    seen.add(code);
    cities.push({
      cityCode: code,
      cityName: findCity(code)?.name ?? CITY_BANK[code]?.name ?? code,
      nights: Math.max(1, Math.round(Number(c.nights)) || 1),
      rationale: typeof c.rationale === 'string' ? c.rationale.slice(0, 200) : '',
    });
  }
  if (cities.length === 0) throw new Error('AI suggested only unsupported cities.');
  if (requested.some((code) => !seen.has(code))) throw new Error('AI left out a requested city.');

  // Repair the total one night at a time on the longest stay, keeping the AI's city order.
  let delta = totalNights - cities.reduce((s, c) => s + c.nights, 0);
  while (delta !== 0) {
    let i = 0;
    cities.forEach((c, j) => { if (c.nights > cities[i]!.nights) i = j; });
    if (delta < 0 && cities[i]!.nights <= 1) throw new Error('More cities than nights.');
    cities[i]!.nights += Math.sign(delta);
    delta -= Math.sign(delta);
  }
  return { cities, summary: typeof raw.summary === 'string' ? raw.summary.trim().slice(0, 300) : '' };
}

export async function suggestItinerary(input: SuggestInput, opts: { timeoutMs?: number; deadline?: number; signal?: AbortSignal } = {}): Promise<SuggestResult> {
  const requested = requestedCityCodes(input.destinationsText);
  const userMsg = [
    `Destinations the customer wants to visit: ${input.destinationsText}`,
    `Total nights: ${input.totalNights}`,
    input.travelers ? `Travellers: ${input.travelers.adults} adult${input.travelers.adults !== 1 ? 's' : ''}${input.travelers.children ? `, ${input.travelers.children} child${input.travelers.children !== 1 ? 'ren' : ''}` : ''}` : '',
    input.budget ? `Budget tier: ${input.budget}` : '',
    input.notes ? `Notes: ${input.notes}` : '',
    '',
    'Return ONLY the JSON object described in the instructions.',
  ].filter(Boolean).join('\n');

  const allowed = Array.from(new Set([...SUPPORTED_CITY_CODES, ...requested]));
  const text = await chat({ system: systemPrompt(allowed), user: userMsg, maxTokens: 4000, temperature: 0.3, ...opts });

  let raw: any;
  try {
    raw = extractJson(text);
  } catch (e: any) {
    console.error('[suggestItinerary] JSON parse failed. Raw:', text.slice(0, 400));
    throw new Error(e?.message ?? 'Could not read the AI itinerary. Please try again.');
  }
  return cleanRoute(raw, requested, input.totalNights);
}
