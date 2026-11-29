// Build step: bring the database up to prisma/schema.prisma, but only with additive changes.
//
//   node prisma/safe-push.mjs            (run by `npm run build`, after prisma generate)
//   node prisma/safe-push.mjs --dry-run  (print the planned SQL and the verdict, change nothing)
//
// 1. Preview deployments (VERCEL_ENV=preview) never touch the database: a branch must not change
//    the shared tables under the live site.
// 2. Ask Prisma for the SQL that would turn the live database into the schema (`migrate diff`, read-only).
// 3. Nothing to do: stop. Anything that can lose data (drop a table or column, change a column type,
//    rename, truncate, delete): stop the build and print the statements, so the live site keeps running
//    on the old code and nothing is dropped. Otherwise run `prisma db push` (without --accept-data-loss,
//    so Prisma refuses data loss on its own as a second guard).

import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const SCHEMA = 'prisma/schema.prisma';

const statementsOf = (sql) => sql.split(';').map((s) => s.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean);

/** The statements in a migrate-diff script that could lose data (empty array = additive only). */
export function destructiveStatements(sql) {
  const statements = statementsOf(sql);
  const risky = [
    /\bDROP\s+(TABLE|COLUMN|SCHEMA|TYPE|VIEW)\b/i,
    /\bALTER\s+COLUMN\s+("[^"]+"|\w+)\s+(SET\s+DATA\s+)?TYPE\b/i,
    /\bRENAME\b/i,
    /\bTRUNCATE\b/i,
    /\bDELETE\s+FROM\b/i,
  ];
  return statements.filter((s) => risky.some((r) => r.test(s)));
}

function main() {
  const dryRun = process.argv.includes('--dry-run');
  if (process.env.VERCEL_ENV === 'preview') {
    console.log('[db] Preview deployment: the database is left unchanged.');
    return;
  }
  const sql = execFileSync('prisma', ['migrate', 'diff', '--from-schema-datasource', SCHEMA, '--to-schema-datamodel', SCHEMA, '--script'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  const statements = statementsOf(sql);
  if (statements.length === 0) {
    console.log('[db] Database already matches the schema.');
    return;
  }
  const bad = destructiveStatements(sql);
  if (bad.length) {
    console.error('[db] Build stopped: these schema changes could delete data, so they were not applied:');
    for (const s of bad) console.error('   ' + s.replace(/\s+/g, ' '));
    console.error('[db] Make the change additive (new nullable column or table), or apply it by hand after a backup.');
    process.exit(1);
  }
  console.log(`[db] ${statements.length} additive change(s):`);
  for (const s of statements) console.log('   ' + s.replace(/\s+/g, ' ').slice(0, 200));
  if (dryRun) { console.log('[db] Dry run: nothing applied.'); return; }
  execFileSync('prisma', ['db', 'push', '--skip-generate'], { stdio: 'inherit' });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
