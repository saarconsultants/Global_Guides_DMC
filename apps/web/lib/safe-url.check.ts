// Run: ../../node_modules/.bin/tsx lib/safe-url.check.ts
import assert from 'node:assert/strict';
import { isSafeImageUrl } from './safe-url';

for (const ok of ['https://cdn.example.com/logo.png', 'http://photos.hotelbeds.com/a.jpg', 'https://1.example.com/x']) {
  assert.equal(isSafeImageUrl(ok), true, ok);
}
for (const bad of [
  'http://localhost:3000/a.png', 'http://127.0.0.1/a', 'http://127.1/a', 'http://0x7f.1/a', 'http://2130706433/a',
  'http://[::1]/a', 'http://169.254.169.254/latest/meta-data', 'http://metadata.google.internal/x',
  'http://db.internal/x', 'http://printer.local/x', 'http://intranet/x', 'file:///etc/passwd', 'ftp://x.com/a',
  'https://user:pw@example.com/a', 'not a url', '',
]) {
  assert.equal(isSafeImageUrl(bad), false, bad);
}
console.log('safe-url.check: ok');
