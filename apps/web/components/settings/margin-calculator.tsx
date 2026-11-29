'use client';
import { useState, useMemo } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { Calculator } from 'lucide-react';
import { useCurrency } from '@/components/providers/currency-provider';
import { formatMoney, currencyMeta } from '@/lib/money';

interface Props {
  defaultMarkupPct: number;
  overrides: Record<string, number>;
  flightsOn: boolean;
}

const PRODUCTS = [
  { key: 'FLIGHT', label: 'Flights' },
  { key: 'HOTEL', label: 'Hotels' },
  { key: 'TRANSFER', label: 'Transfers' },
  { key: 'ACTIVITY', label: 'Activities' },
  { key: 'VISA', label: 'Visa' },
];

export function MarginCalculator({ defaultMarkupPct, overrides, flightsOn }: Props) {
  const [netInr, setNetInr] = useState('100000');
  const [product, setProduct] = useState('HOTEL');

  const { effectivePct, customerTotal, margin } = useMemo(() => {
    const net = Math.max(0, parseFloat(netInr) || 0);
    const pct = overrides[product] ?? defaultMarkupPct;
    const total = Math.round(net * (1 + pct / 100));
    return { effectivePct: pct, customerTotal: total, margin: total - net };
  }, [netInr, product, defaultMarkupPct, overrides]);

  // Markup is a percentage, so the what-if works in whatever currency the agency
  // displays: the agent types an amount in that currency and sees results in it
  // (rate 1 = format only, no conversion).
  const { currency } = useCurrency();
  const fmt = (n: number) => formatMoney(Math.round(n * 100), currency, 1);

  return (
    <Card className="min-w-0 overflow-hidden">
      <CardContent className="pt-6 space-y-4 min-w-0">
        <h2 className="text-lg font-semibold text-ink inline-flex items-center gap-2">
          <Calculator className="w-4 h-4 text-crimson-700" />Margin calculator
        </h2>
        <p className="text-xs text-[rgb(var(--text-secondary))]">
          Paste a net supplier cost and pick a product to see what the customer pays — using your current saved settings above. Changes here aren't persisted; this is a what-if tool.
        </p>
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="min-w-0">
            <Label>Net supplier cost ({currencyMeta(currency).symbol})</Label>
            <Input type="number" min={0} step="any" value={netInr} onChange={(e) => setNetInr(e.target.value)} />
          </div>
          <div>
            <Label>Product type</Label>
            <select value={product} onChange={(e) => setProduct(e.target.value)} className="control">
              {PRODUCTS.filter((p) => flightsOn || p.key !== 'FLIGHT').map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-md border border-border-subtle bg-surface-2 p-4 text-left sm:text-center">
          <div className="min-w-0">
            <p className="label">Markup applied</p>
            <p className="money text-lg text-ink mt-1">{effectivePct}%</p>
            <p className="text-[10px] text-[rgb(var(--text-tertiary))] mt-0.5">{overrides[product] != null ? 'override' : 'default'}</p>
          </div>
          <div className="min-w-0">
            <p className="label">Your margin</p>
            <p className="money text-lg text-success-500 mt-1 break-words">{fmt(margin)}</p>
          </div>
          <div className="min-w-0">
            <p className="label">Customer total</p>
            <p className="money text-lg text-ink mt-1 break-words">{fmt(customerTotal)}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
