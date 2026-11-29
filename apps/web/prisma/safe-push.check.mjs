// Self-check for the build's additive-only guard. Run: node prisma/safe-push.check.mjs
import assert from 'node:assert/strict';
import { destructiveStatements } from './safe-push.mjs';

const additive = `-- AlterTable
ALTER TABLE "Agency" ADD COLUMN "gstin" TEXT;
-- CreateTable
CREATE TABLE "EmailLog" ("id" TEXT NOT NULL, CONSTRAINT "EmailLog_pkey" PRIMARY KEY ("id"));
-- CreateIndex
CREATE INDEX "Booking_proposalId_idx" ON "Booking"("proposalId");
-- DropIndex
DROP INDEX "Old_idx";
ALTER TABLE "Lead" ALTER COLUMN "status" SET DEFAULT 'NEW';`;
assert.deepEqual(destructiveStatements(additive), []);
assert.deepEqual(destructiveStatements('-- This is an empty migration.'), []);

const drops = `ALTER TABLE "Lead" DROP COLUMN "budget";
DROP TABLE "Old";
ALTER TABLE "Booking" ALTER COLUMN "paidPaise" SET DATA TYPE INTEGER;
ALTER TABLE "User" RENAME COLUMN "a" TO "b";
ALTER TABLE "Lead" ADD COLUMN "x" TEXT;`;
const bad = destructiveStatements(drops);
assert.equal(bad.length, 4);
assert.ok(bad.every((s) => !s.includes('ADD COLUMN')));
assert.equal(destructiveStatements('ALTER TABLE "P" ALTER COLUMN "n" TYPE TEXT').length, 1);
assert.equal(destructiveStatements('TRUNCATE "Lead"').length, 1);
console.log('safe-push check: ok');
