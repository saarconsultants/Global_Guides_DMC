// Shared guard for the local-only scripts (seed.ts, demo-data.ts): they write fixed demo rows and
// delete earlier ones, so they refuse to run against anything but a database on this machine.

export function assertLocalDatabase() {
  // Same file Prisma reads. An already-set DATABASE_URL still wins, so that's what gets checked.
  try { process.loadEnvFile('.env'); } catch { /* no .env: DATABASE_URL must come from the environment */ }
  const url = process.env.DATABASE_URL ?? '';
  let host = '';
  try { host = new URL(url).hostname; } catch { /* unreadable URL: treated as not local */ }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(host);
  if (!local || process.env.NODE_ENV === 'production' || process.env.VERCEL) {
    throw new Error('Refusing to run: this script only runs on a local development database.');
  }
}
