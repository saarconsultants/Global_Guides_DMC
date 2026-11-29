'use client';
import { useState } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Plus, MessageCircle } from 'lucide-react';
import { WalletTopupDetails, WALLET_WHATSAPP_LINK } from '@/components/wallet/wallet-topup-details';
import type { WalletTopupInfo } from '@/app/actions/wallet';

// Recharge wallet: explains the bank transfer + WhatsApp confirmation flow.
// Same details as the top-bar recharge dialog (shared WalletTopupDetails).
export function RechargeButton({ info }: { info?: WalletTopupInfo }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button className="gap-1.5" onClick={() => setOpen(true)}><Plus className="w-4 h-4" />Recharge wallet</Button>

      <Dialog open={open} onClose={() => setOpen(false)} title="Recharge wallet" size="sm">
        <div className="space-y-4">
          <WalletTopupDetails info={info} />
          <div className="flex justify-end gap-2 pt-2 border-t border-border-subtle">
            <a href={WALLET_WHATSAPP_LINK} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 h-10 px-4 rounded-md border border-border bg-surface text-sm font-semibold text-ink hover:border-border-strong">
              <MessageCircle className="w-4 h-4" />Send transfer proof on WhatsApp
            </a>
            <Button variant="ghost" onClick={() => setOpen(false)}>Close</Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
