// Self-check for PDF logo filtering. Run: cd apps/web && ../../node_modules/.bin/tsx lib/pdf/logo.check.ts
import assert from 'node:assert/strict';
import { pdfLogoUrl, resolvePdfLogo } from './logo';

const O = 'https://app.example.com';
assert.equal(pdfLogoUrl('data:image/png;base64,AAA', O), 'data:image/png;base64,AAA');
assert.equal(pdfLogoUrl('data:image/jpeg;base64,AAA', O), 'data:image/jpeg;base64,AAA');
assert.equal(pdfLogoUrl('data:image/svg+xml;base64,AAA', O), 'data:image/svg+xml;base64,AAA');
assert.equal(pdfLogoUrl('data:image/webp;base64,AAA', O), null);   // react-pdf draws nothing for WebP
assert.equal(pdfLogoUrl('data:image/gif;base64,AAA', O), null);
assert.equal(pdfLogoUrl('/brand/ggdmc-logo.svg', O), `${O}/brand/ggdmc-logo.png`);
assert.equal(pdfLogoUrl('https://cdn.x.com/logo.svg', O), null);
assert.equal(pdfLogoUrl('https://cdn.x.com/logo.webp?v=2', O), null);
assert.equal(pdfLogoUrl('https://cdn.x.com/logo.png', O), 'https://cdn.x.com/logo.png');
assert.equal(pdfLogoUrl(null, O), null);

(async () => {
  assert.equal(await resolvePdfLogo('data:image/png;base64,AAA', O), 'data:image/png;base64,AAA');
  assert.equal(await resolvePdfLogo('ftp://x/logo.png', O), null);
  assert.equal(await resolvePdfLogo('http://127.0.0.1:1/logo.png', O), null);   // unreachable → wordmark
  console.log('pdf logo: all checks passed');
})();
