-- AlterTable
ALTER TABLE "events" ADD COLUMN "startTimeUnknown" BOOLEAN NOT NULL DEFAULT false;

-- These scrapers saved 8 PM whenever they found no time. The next scrape puts
-- back every time it can read.
UPDATE "events" e
SET "startTimeUnknown" = true
FROM "sources" s
WHERE s.id = e."sourceId"
  AND s.name IN ('Marigold Scraper', 'Marigold Brattleboro Scraper', 'Fame (Holyoke)')
  AND e."startsAt" >= NOW()
  AND to_char(e."startsAt" AT TIME ZONE 'UTC' AT TIME ZONE 'America/New_York', 'HH24:MI') = '20:00';
