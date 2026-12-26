-- The key in the address of an account's personal calendar feed. Additive and
-- nullable, with no backfill: an account gets a key the first time its owner
-- asks for the address.
ALTER TABLE "users" ADD COLUMN "calendarFeedKey" TEXT;

CREATE UNIQUE INDEX "users_calendarFeedKey_key" ON "users"("calendarFeedKey");
