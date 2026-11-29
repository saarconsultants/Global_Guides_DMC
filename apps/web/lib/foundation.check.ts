// Self-check for the shared helpers (rate limit, IP, test hosts, India-time formatting, idempotency).
// Needs the local database. Run from apps/web: ../../node_modules/.bin/tsx lib/foundation.check.ts
import assert from 'node:assert';
import { hit, resetHits, clientIp } from './rate-limit';
import { isTestHost } from './flags';
import { formatDateIST, formatDateTimeIST, formatTripDate, todayIST, hourIST, formatInr } from './format';
import { claimOnce } from './db/idempotency';
import { can, denyReason, LOOK_ONLY } from './auth/permissions';
import { db } from './db/client';

(async () => {
  // Rate limit: 3 allowed, the 4th refused with a retry time; reset clears it.
  const key = `selfcheck:${Date.now()}`;
  for (let i = 1; i <= 3; i++) assert.equal((await hit(key, 3, 60)).ok, true);
  const r4 = await hit(key, 3, 60);
  assert.equal(r4.ok, false); assert.equal(r4.count, 4); assert.ok(r4.retryAfterSec > 0 && r4.retryAfterSec <= 60);
  // Parallel hits are all counted (atomic upsert).
  const k2 = `${key}:par`;
  const rs = await Promise.all(Array.from({ length: 10 }, () => hit(k2, 5, 60)));
  assert.equal(rs.filter((r) => r.ok).length, 5);
  await resetHits(key); await resetHits(k2);
  assert.equal((await hit(key, 3, 60)).count, 1);
  await resetHits(key);

  // Client IP
  assert.equal(clientIp(new Headers({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' })), '203.0.113.7');
  assert.equal(clientIp(new Request('http://x', { headers: { 'x-real-ip': '2001:db8::1' } })), '2001:db8::1');
  assert.equal(clientIp(new Headers({ 'x-forwarded-for': '<script>' })), 'unknown');
  assert.equal(clientIp(new Headers()), 'unknown');

  // Supplier test hosts
  for (const u of ['https://api.test.hotelbeds.com', 'https://api-sandbox.unifystays.com', 'https://staging-transfers.leamigo.com', 'https://apitest.tripjack.com', 'not a url']) assert.equal(isTestHost(u), true, u);
  for (const u of ['https://api.hotelbeds.com', 'https://api.unifystays.com', 'https://transfers.leamigo.com', 'https://tripjack.com', 'https://developer.example.com']) assert.equal(isTestHost(u), false, u);

  // India time: 2026-09-04T20:00Z is 5 Sep 01:30 IST.
  const t = new Date('2026-09-04T20:00:00Z');
  assert.equal(formatDateIST(t), '05 SEP 2026');
  assert.equal(formatDateTimeIST(t), '05 SEP 2026, 1:30 AM');
  assert.equal(formatDateTimeIST('2026-09-05T09:37:00Z'), '05 SEP 2026, 3:07 PM');
  assert.equal(todayIST(t), '2026-09-05');
  assert.equal(hourIST(t), 1);
  assert.equal(formatDateIST('junk'), '—');
  // Trip dates never shift.
  assert.equal(formatTripDate('2026-12-10'), '10 DEC 2026');
  assert.equal(formatTripDate(new Date('2026-12-10')), '10 DEC 2026');
  assert.equal(formatTripDate('2026-12-10T00:00:00.000Z'), '10 DEC 2026');
  assert.equal(formatInr(11455000), '₹1,14,550');

  // Idempotency: second claim of the same key is refused, inside a transaction too.
  const ik = `selfcheck:${Date.now()}`;
  assert.equal(await claimOnce(db, ik), true);
  assert.equal(await db.$transaction((tx) => claimOnce(tx, ik)), false);
  await db.idempotencyKey.delete({ where: { key: ik } });

  // Role matrix
  assert.equal(can('COUNSELLOR', 'booking.create'), false);
  assert.equal(can('OPS', 'booking.cancel'), true);
  assert.equal(can('OPS', 'settings.markup'), false);
  assert.equal(can('AGENCY_OWNER', 'wallet.topup'), true);
  assert.equal(can('SUPER_ADMIN', 'team.manage'), true);
  assert.equal(denyReason({ role: 'SUPER_ADMIN', impersonating: true }, 'trip.build'), LOOK_ONLY);
  assert.equal(denyReason({ role: 'SUPER_ADMIN', impersonating: true }, 'wallet.view'), null);
  assert.match(denyReason({ role: 'COUNSELLOR' }, 'booking.create')!, /Ask your agency owner or ops/);

  console.log('foundation.check: all good');
  await db.$disconnect();
})().catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
