// Agency codes (GGN000001, ...). Derived from the highest existing code, not count(), so a deleted
// agency never causes a permanent clash. Two creations at the same moment can still pick the same
// number: callers retry on the unique-code error (see withAgencyCodeRetry).

import { Prisma } from '@prisma/client';
import { db } from './client';

export async function nextAgencyCode(): Promise<string> {
  const last = await db.agency.findFirst({ where: { code: { startsWith: 'GGN' } }, orderBy: { code: 'desc' }, select: { code: true } });
  const n = last ? parseInt(last.code.slice(3), 10) || 0 : 0;
  return `GGN${String(n + 1).padStart(6, '0')}`;
}

/** Runs create(code) with a fresh code, retrying up to 3 times when the code was taken meanwhile. */
export async function withAgencyCodeRetry<T>(create: (code: string) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await create(await nextAgencyCode());
    } catch (e) {
      const codeClash = e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && String(e.meta?.target ?? '').includes('code');
      if (!codeClash || attempt >= 2) throw e;
    }
  }
}
