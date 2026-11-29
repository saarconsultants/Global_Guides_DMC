// Self-check: supplier test-system detection and the booking mode a trip gets.
// Run: cd apps/web && ../../node_modules/.bin/tsx lib/bookings/test-mode.check.ts
import assert from 'node:assert';
import { combineModes, TEST_BLOCKED_REASON, TEST_MIXED_REASON } from './sample';
import { supplierIsTest, supplierBookingMode } from '@/lib/flags';
import { errSummary } from '@/lib/observability';

// One mode for the whole trip; a mix of real and test suppliers is refused (no unpaid real booking).
assert.deepEqual(combineModes([]), { mode: 'LIVE' });
assert.deepEqual(combineModes(['LIVE', 'LIVE']), { mode: 'LIVE' });
assert.deepEqual(combineModes(['TEST', 'TEST']), { mode: 'TEST' });
assert.deepEqual(combineModes(['LIVE', 'TEST']), { mode: 'BLOCKED', reason: TEST_MIXED_REASON });
assert.deepEqual(combineModes(['TEST', 'BLOCKED']), { mode: 'BLOCKED', reason: TEST_BLOCKED_REASON });

// Detection follows each adapter's own base URL: defaults are test hosts; an empty value means the default.
const env = process.env as Record<string, string | undefined>;
for (const k of ['HOTELBEDS_BASE_URL', 'LEAMIGO_BASE_URL', 'UNIFYSTAYS_BASE_URL', 'TRIPJACK_BASE_URL']) delete env[k];
for (const s of ['HOTELBEDS', 'LEAMIGO', 'UNIFYSTAYS', 'TRIPJACK'] as const) assert.equal(supplierIsTest(s), true, `${s} default is a test host`);
env.LEAMIGO_BASE_URL = '';
assert.equal(supplierIsTest('LEAMIGO'), true, 'empty value falls back to the staging default');
env.UNIFYSTAYS_BASE_URL = 'https://api.unifystays.com/';
env.HOTELBEDS_BASE_URL = 'https://api.hotelbeds.com';
env.LEAMIGO_BASE_URL = 'https://transfers.leamigo.com';
for (const s of ['HOTELBEDS', 'LEAMIGO', 'UNIFYSTAYS'] as const) assert.equal(supplierIsTest(s), false, `${s} production host`);

// Production refuses test hosts unless explicitly allowed; dev books them as TEST.
env.LEAMIGO_BASE_URL = 'https://staging-transfers.leamigo.com';
env.NODE_ENV = 'production'; delete env.BOOKINGS_ALLOW_TEST_SUPPLIERS;
assert.equal(supplierBookingMode('LEAMIGO'), 'BLOCKED');
assert.equal(supplierBookingMode('UNIFYSTAYS'), 'LIVE');
env.BOOKINGS_ALLOW_TEST_SUPPLIERS = '1';
assert.equal(supplierBookingMode('LEAMIGO'), 'TEST');
env.NODE_ENV = 'development'; delete env.BOOKINGS_ALLOW_TEST_SUPPLIERS;
assert.equal(supplierBookingMode('LEAMIGO'), 'TEST');

// Alerts and logs carry one line of an error: database errors list the data they wrote further down.
const dbErr = Object.assign(new Error('Invalid `prisma.booking.update()` invocation:\n\n  guests: ["Asha Rao"]'), { name: 'PrismaClientValidationError' });
assert.equal(errSummary(dbErr), 'PrismaClientValidationError · Invalid `prisma.booking.update()` invocation:');
assert.ok(!errSummary(dbErr).includes('Asha'));

console.log('test-mode checks passed');
