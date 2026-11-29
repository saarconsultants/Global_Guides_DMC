// Server-only: transactional email through Resend (https://resend.com/docs/api-reference/emails/send-email).
// Env: RESEND_API_KEY, EMAIL_FROM (an address on a domain verified in Resend).

export const emailIsLive = () => !!process.env.RESEND_API_KEY;

const FROM = () => process.env.EMAIL_FROM || 'Global Guides DMC <login@globalguidesdmc.com>';

/** EMAIL_FROM with another display name, e.g. the agency's: "Sharma Travels <login@globalguidesdmc.com>". */
function fromAs(name?: string): string {
  const from = FROM();
  const clean = name?.replace(/["<>\r\n]/g, '').trim().slice(0, 80);
  if (!clean) return from;
  const addr = /<([^>]+)>/.exec(from)?.[1] ?? from.trim();
  return `"${clean}" <${addr}>`;
}

/** Sends one email. Throws when Resend refuses it; never logs the body (it can carry a sign-in code).
 *  fromName replaces the display name of EMAIL_FROM; replyTo sets Reply-To; attachments are base64. */
export async function sendEmail(msg: {
  to: string | string[]; subject: string; text: string; html?: string;
  fromName?: string; replyTo?: string; attachments?: Array<{ filename: string; content: string }>;
}): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error('RESEND_API_KEY is not set.');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: fromAs(msg.fromName), to: Array.isArray(msg.to) ? msg.to : [msg.to], subject: msg.subject, text: msg.text,
      ...(msg.html ? { html: msg.html } : {}),
      ...(msg.replyTo ? { reply_to: msg.replyTo } : {}),
      ...(msg.attachments?.length ? { attachments: msg.attachments } : {}),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const j = await res.json().catch(() => null);
    console.error(`[email] Resend → ${res.status} ${j?.name ?? ''} ${j?.message ?? ''}`);
    throw new Error(`Email could not be sent (${res.status}).`);
  }
}
