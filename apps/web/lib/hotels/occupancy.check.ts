// Self-check: ../../node_modules/.bin/tsx lib/hotels/occupancy.check.ts
import assert from 'node:assert/strict';
import { oneRoomOcc, decodeRooms } from './occupancy';

assert.equal(oneRoomOcc(2, 0), '2');
assert.equal(oneRoomOcc(2, 2), '2-8.8');
assert.deepEqual(decodeRooms(oneRoomOcc(3, 1)), [{ adults: 3, children: 1, childAges: [8] }]);
assert.equal(oneRoomOcc(6, 0), null);   // over 5 adults: the caller passes adults alone
assert.equal(oneRoomOcc(2, 5), null);
assert.equal(oneRoomOcc(NaN, 0), null);
assert.deepEqual(decodeRooms('6'), [{ adults: 5, children: 0, childAges: [] }]);   // old 6-adult links read as 5
console.log('occupancy.check: ok');
