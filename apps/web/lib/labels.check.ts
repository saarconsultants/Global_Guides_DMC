// Self-check: ../../node_modules/.bin/tsx lib/labels.check.ts
import assert from 'node:assert/strict';
import { hideSupplierNames } from './labels';

assert.equal(hideSupplierNames('Leamigo did not respond in time.'), 'The supplier did not respond in time.');
assert.equal(hideSupplierNames('Could not reach Leamigo.'), 'Could not reach the supplier.');
assert.equal(hideSupplierNames('Payable through Hotelbeds (HBX Group).'), 'Payable through the supplier.');
assert.equal(hideSupplierNames('UnifyStays and Tripjack failed'), 'The supplier and the supplier failed');
assert.equal(hideSupplierNames('Room sold out.'), 'Room sold out.');
console.log('labels.check: ok');
