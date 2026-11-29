'use client';
// Row actions on the Proposals list that send the customer link. Each one marks a draft as Sent.
import { useState } from 'react';
import { Link2, Mail, MessageCircle } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { toast } from '@/components/ui/toast';
import { emailProposalToCustomerAction, markProposalSentAction } from '@/app/actions/save-proposal';

const rowBtn = 'inline-flex items-center gap-1 min-h-6 hit-area text-xs text-[rgb(var(--text-secondary))] hover:text-crimson-700 disabled:cursor-wait disabled:opacity-70';

/** Emails the proposal link to the lead's email address, from the agency (replies go to the agency). */
export function EmailCustomerButton({ proposalId, email }: { proposalId: string; email: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button" disabled={busy} aria-busy={busy || undefined} className={rowBtn} title={`Email the proposal link to ${email}`}
      onClick={async () => {
        setBusy(true);
        const r = await emailProposalToCustomerAction(proposalId).catch(() => ({ ok: false as const, error: 'Could not send just now. Please try again.' }));
        setBusy(false);
        if (r.ok) toast.success('Proposal emailed', `Sent to ${r.to}. Replies come to your agency email.`);
        else toast.error('Email not sent', r.error);
      }}
    >
      {busy ? <Spinner size="xs" /> : <Mail className="w-3 h-3" aria-hidden />}{busy ? 'Sending…' : 'Email to customer'}
    </button>
  );
}

/** Copies a ready-to-paste WhatsApp message with the customer link. */
export function CopyWhatsAppButton({ proposalId, shareToken, code, customerName }: { proposalId: string; shareToken: string; code: string; customerName?: string | null }) {
  return (
    <button
      type="button" className={rowBtn} title="Copy a WhatsApp message with the customer link"
      onClick={async () => {
        const first = customerName && customerName !== 'Unknown customer' ? customerName.trim().split(/\s+/)[0] : '';
        const text = `Hi${first ? ` ${first}` : ''}, here is your trip proposal (${code}). Open the link to see the plan, then accept it or ask for changes:\n${window.location.origin}/p/${shareToken}`;
        try {
          await navigator.clipboard.writeText(text);
          toast.success('Message copied', 'Paste it into WhatsApp to send it.');
          void markProposalSentAction(proposalId);
        } catch {
          toast.error('Could not copy', 'Your browser blocked copying. Open the customer link and copy it from the address bar.');
        }
      }}
    >
      <MessageCircle className="w-3 h-3" aria-hidden />Copy WhatsApp message
    </button>
  );
}

/** Copies a customer link (path like /p/abc) to paste anywhere; with proposalId, marks that proposal Sent. */
export function CopyLinkButton({ path, proposalId }: { path: string; proposalId?: string }) {
  return (
    <button
      type="button" className={rowBtn} title="Copy the customer link"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(`${window.location.origin}${path}`);
          toast.success('Customer link copied');
          if (proposalId) void markProposalSentAction(proposalId);
        } catch {
          toast.error('Could not copy', 'Your browser blocked copying. Open the customer link and copy it from the address bar.');
        }
      }}
    >
      <Link2 className="w-3 h-3" aria-hidden />Copy link
    </button>
  );
}

/** A link that sends the customer link elsewhere (WhatsApp, email app) and marks the proposal Sent on click. */
export function SendProposalLink({ proposalId, href, className, children }: { proposalId: string; href: string; className?: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={className} onClick={() => { void markProposalSentAction(proposalId); }}>
      {children}
    </a>
  );
}
