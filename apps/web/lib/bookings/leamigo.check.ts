// Run: npx tsx lib/bookings/leamigo.check.ts
import assert from 'node:assert';
import { createdState } from './leamigo';
for (const s of ['confirmed', 'completed', 'amended', '', undefined]) assert.equal(createdState(s).status, 'CONFIRMED');
for (const s of ['pending_supplier_confirmation', 'pending_confirmation']) assert.equal(createdState(s).status, 'PENDING');
for (const s of ['failed', 'cancelled', 'confirmation_deadline_missed']) assert.equal(createdState(s).status, 'FAILED');
console.log('leamigo status checks passed');
