'use client';
// The one set of "how to top up your wallet" instructions, shared by every Recharge wallet dialog.
// Bank details come from the server (WALLET_BANK_NAME, WALLET_ACCOUNT_NAME, WALLET_ACCOUNT_NUMBER,
// WALLET_IFSC); when any is missing the bank panel is hidden. Online top-up shows only to the
// agency owner, and only when Razorpay is switched on.
import { SUPPORT_EMAIL, SUPPORT_WHATSAPP } from '@/lib/contact';
import { useEffect, useState } from 'react';
import { MessageCircle, Loader2 } from 'lucide-react';
import { OnlineTopup } from './online-topup';
import { walletTopupInfoAction, type WalletTopupInfo } from '@/app/actions/wallet';

export const WALLET_WHATSAPP_DISPLAY = '+91 83780 73375';
export const WALLET_WHATSAPP_LINK =
  `${SUPPORT_WHATSAPP}?text=Wallet%20recharge%20%E2%80%94%20transfer%20done%2C%20screenshot%20attached.`;

export function WalletTopupDetails({ info: given }: { info?: WalletTopupInfo }) {
  const [info, setInfo] = useState<WalletTopupInfo | null>(given ?? null);
  useEffect(() => {
    if (!given) walletTopupInfoAction().then(setInfo).catch(() => setInfo({ bank: null, online: false, canTopUp: false }));
  }, [given]);

  if (!info) return <p role="status" className="text-sm text-[rgb(var(--text-secondary))]"><Loader2 className="inline w-4 h-4 animate-spin mr-1" />Loading top-up details…</p>;
  if (!info.canTopUp) return <p className="text-sm text-ink">Only the agency owner can top up the wallet. Ask them to add funds.</p>;

  const whatsapp = (
    <a href={WALLET_WHATSAPP_LINK} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-crimson-700 font-semibold hover:underline">
      <MessageCircle className="w-3.5 h-3.5" />{WALLET_WHATSAPP_DISPLAY}
    </a>
  );
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink">Bookings are paid from your wallet balance. Top up {info.online ? 'online, or by bank transfer' : 'by bank transfer'}.</p>
      {info.online && <OnlineTopup />}
      {info.online && <p className="label pt-1">Or by bank transfer</p>}
      {info.bank ? (
        <ol className="text-sm text-ink space-y-2 list-decimal list-inside">
          <li>Send the amount by NEFT/IMPS to:
            <div className="ml-5 mt-1.5 font-mono text-xs bg-surface-2 border border-border-subtle p-2.5 rounded-md leading-relaxed">
              Bank: {info.bank.bankName}<br />
              A/c: {info.bank.accountNumber}<br />
              IFSC: {info.bank.ifsc}<br />
              Name: {info.bank.accountName}
            </div>
          </li>
          <li>WhatsApp the transfer screenshot and your agency code to {whatsapp}</li>
          <li>Your wallet is credited once the transfer reaches us and is checked.</li>
        </ol>
      ) : (
        <p className="text-sm text-ink">Ask Global Guides for bank details on WhatsApp at {whatsapp} or by email at <a href={`mailto:${SUPPORT_EMAIL}`} className="font-semibold text-crimson-700 hover:underline">{SUPPORT_EMAIL}</a>.</p>
      )}
    </div>
  );
}
