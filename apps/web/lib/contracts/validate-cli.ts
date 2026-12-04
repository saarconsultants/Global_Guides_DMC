// Check converted contract files against the schema.
// Run: npx tsx apps/web/lib/contracts/validate-cli.ts <file.json> [more.json ...]
import { readFileSync } from 'node:fs';
import { contractSchema } from './schema';

let bad = 0;
for (const f of process.argv.slice(2)) {
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(f, 'utf8')); } catch (e) { console.log(`✗ ${f}: not JSON (${(e as Error).message})`); bad++; continue; }
  const r = contractSchema.safeParse(raw);
  if (r.success) console.log(`✓ ${f}: ${r.data.resort.name} · ${r.data.rooms.length} rooms · ${r.data.rates.length + r.data.packageRates.length} prices`);
  else { bad++; console.log(`✗ ${f}:\n${r.error.issues.slice(0, 15).map((i) => `   ${i.path.join('.')}: ${i.message}`).join('\n')}`); }
}
process.exit(bad ? 1 : 0);
