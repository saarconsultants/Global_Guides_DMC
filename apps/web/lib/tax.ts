// GST and TCS on a customer quote, from the agency's tax settings. Pure: browser and server.
// Rates are the agency's own (Settings › Tax); 0 means the line is off. Never hard-code a rate here.

export interface TaxSettings { gstPct: number; gstBasis: string; tcsPct: number }

export interface TaxLines {
  /** GST charged, paise. 0 when GST is off. */
  gstPaise: number;
  /** What GST was charged on: the whole package (TOTAL) or only the agency's margin (MARKUP). */
  gstBasePaise: number;
  /** TCS collected, paise. 0 when TCS is off or the trip is domestic. */
  tcsPaise: number;
  /** Customer pays: price before tax + GST + TCS. */
  totalPaise: number;
}

const pct = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n > 0 && n < 100 ? n : 0);

/**
 * `sellPaise` is the customer price before tax, `netPaise` the supplier cost (for the MARKUP basis).
 * TCS applies only to overseas packages and is collected on the amount including GST.
 */
export function computeTax(s: TaxSettings, input: { sellPaise: number; netPaise: number; overseas: boolean }): TaxLines {
  const sell = Math.max(0, Math.round(input.sellPaise));
  const gstPct = pct(s.gstPct), tcsPct = pct(s.tcsPct);
  const gstBasePaise = s.gstBasis === 'MARKUP' ? Math.max(0, sell - Math.max(0, Math.round(input.netPaise))) : sell;
  const gstPaise = gstPct ? Math.round((gstBasePaise * gstPct) / 100) : 0;
  const tcsPaise = tcsPct && input.overseas ? Math.round(((sell + gstPaise) * tcsPct) / 100) : 0;
  return { gstPaise, gstBasePaise: gstPct ? gstBasePaise : 0, tcsPaise, totalPaise: sell + gstPaise + tcsPaise };
}

export const taxIsOn = (s: TaxSettings) => pct(s.gstPct) > 0 || pct(s.tcsPct) > 0;

/** Shown on quotes when the agency has not set rates. Never invent a rate. */
export const DEFAULT_TAX_NOTE = 'Taxes such as GST and TCS are charged as applicable under Indian law; your travel consultant will confirm the final amount.';
