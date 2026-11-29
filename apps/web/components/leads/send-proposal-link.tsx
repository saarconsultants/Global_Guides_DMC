'use client';
// A share link (WhatsApp/email) that also marks the quote as sent when the agent uses it.
import { markProposalSentAction } from '@/app/actions/mark-sent';

export function SendProposalLink({ code, href, className, children }: { code: string; href: string; className?: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={className} onClick={() => { void markProposalSentAction(code).catch(() => {}); }}>
      {children}
    </a>
  );
}
