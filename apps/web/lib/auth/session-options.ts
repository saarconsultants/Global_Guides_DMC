// Session cookie config + payload type. Kept free of `next/headers` so the edge
// the proxy can import it without pulling in server-only modules.

import type { SessionOptions } from 'iron-session';

export interface SessionPayload {
  userId?: string;
  agencyId?: string;
  role?: 'SUPER_ADMIN' | 'AGENCY_OWNER' | 'COUNSELLOR' | 'OPS';
  email?: string;
  name?: string;
  // Super-admin "view as agency": when set, the admin sees the agency-side app
  // scoped to this agency. Only honoured for SUPER_ADMIN.
  impersonatingAgencyId?: string;
  // Copy of User.sessionVersion when the session started; getActor() refuses a mismatch.
  // Set it wherever a session starts (s.sv = user.sessionVersion); missing reads as 0.
  sv?: number;
  // When this session started from an email code (ms). For 15 minutes after that, Change password
  // does not ask for the current one: the code already proved the email (forgot-password path).
  codeLoginAt?: number;
}

const SESSION_PASSWORD = process.env.SESSION_PASSWORD ?? 'dev-only-please-change-min-32-chars-long-secret';
// Fail loudly in production if the session secret is missing/weak — silently
// falling back to the public dev string would let anyone forge sessions.
if (process.env.NODE_ENV === 'production' && (!process.env.SESSION_PASSWORD || process.env.SESSION_PASSWORD.length < 32)) {
  throw new Error('SESSION_PASSWORD must be set (min 32 chars) in production.');
}

export const sessionOptions: SessionOptions = {
  password: SESSION_PASSWORD,
  cookieName: 'gg_session',
  cookieOptions: {
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 14,           // 14 days
  },
  ttl: 60 * 60 * 24 * 14,                 // 14 days (iron-session's own seal expiry; keep equal to maxAge)
};
