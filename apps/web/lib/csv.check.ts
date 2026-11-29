// Self-check for CSV escaping. Run: ../../node_modules/.bin/tsx lib/csv.check.ts
import assert from 'node:assert/strict';
import { csvEscape, csvFromRows } from './csv';

assert.equal(csvEscape('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
assert.equal(csvEscape('+91 98200'), "'+91 98200");
assert.equal(csvEscape('-cmd'), "'-cmd");
assert.equal(csvEscape('@SUM(A1)'), "'@SUM(A1)");
assert.equal(csvEscape(-500), '-500');          // negative amounts stay numbers
assert.equal(csvEscape('Paris, France'), '"Paris, France"');
assert.equal(csvEscape(null), '');
assert.equal(csvEscape('Plain'), 'Plain');
assert.ok(csvFromRows(['A'], [['x']]).startsWith('﻿A\nx'));
console.log('csv check: ok');
