-- AlterTable
-- A region and everything in it stays hidden from visitors until it is made
-- public. New regions start hidden.
ALTER TABLE "regions" ADD COLUMN "isPublic" BOOLEAN NOT NULL DEFAULT false;

-- Every region that exists today is already public. The holding region
-- ("Other") becomes an ordinary hidden region: whatever waits there for a
-- region is not shown until it is moved to a public one.
UPDATE "regions" SET "isPublic" = true WHERE "slug" <> 'other';
