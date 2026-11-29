'use server';
// What the "Recharge wallet" panels may show this user: bank-transfer details (from env via
// walletBankDetails(); null = hide the panel) and whether online top-up is offered (owner only,
// Razorpay keys set). Read by the shared WalletTopupDetails component wherever it is mounted.

import { getActor } from '@/lib/auth/ctx';
import { denyReason } from '@/lib/auth/permissions';
import { razorpayEnabled, walletBankDetails } from '@/lib/flags';

export interface WalletTopupInfo {
  bank: { bankName: string; accountName: string; accountNumber: string; ifsc: string } | null;
  online: boolean;
  canTopUp: boolean;
}

export async function walletTopupInfoAction(): Promise<WalletTopupInfo> {
  const actor = await getActor();
  if (!actor?.agencyId) return { bank: null, online: false, canTopUp: false };
  const canTopUp = denyReason(actor, 'wallet.topup') === null;
  return { bank: walletBankDetails(), online: canTopUp && razorpayEnabled(), canTopUp };
}
