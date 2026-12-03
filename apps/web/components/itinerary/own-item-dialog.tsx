'use client';
// Add something the agency arranges itself (a guide, a private car, a fee) to one day of the trip.
import { useState } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input, Label, FormField } from '@/components/ui/input';
import { parseRupeesToPaise } from '@/lib/admin/wallet-adjust';
import { useBuilderSettings } from './builder-context';
import type { OwnItem } from '@/lib/itinerary/types';

export function OwnItemDialog({ dayNo, onClose, onAdd }: { dayNo: number; onClose: () => void; onAdd: (item: OwnItem) => void }) {
  const { canViewCost } = useBuilderSettings();
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const paise = parseRupeesToPaise(amount);
    if (!name.trim()) { setError('Say what the item is.'); return; }
    if (paise == null || paise < 0 || paise > 1_00_00_000 * 100) { setError('Enter a price in rupees, for example 2,500. Use 0 if it is free.'); return; }
    onAdd({ id: `own_${crypto.randomUUID()}`, name: name.trim().slice(0, 120), pricePaise: Number(paise) });
    onClose();
  }
  return (
    <Dialog open onClose={onClose} title={`Add your own item to day ${dayNo}`} size="sm">
      <form onSubmit={submit} noValidate className="space-y-3">
        <FormField><Label required>What is it?</Label><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. Private guide, half day" /></FormField>
        <FormField><Label required>{canViewCost ? 'Your cost (₹)' : 'Customer price (₹)'}</Label><Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className="money" placeholder="e.g. 2,500" /></FormField>
        <p className="text-xs text-[rgb(var(--text-secondary))]">Price for the whole group. {canViewCost ? 'Your markup is added on top. ' : ''}You arrange and pay for this yourself: it is not booked here and not taken from the wallet.</p>
        {error && <p role="alert" className="text-sm text-danger-500">{error}</p>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button>Add item</Button></div>
      </form>
    </Dialog>
  );
}
