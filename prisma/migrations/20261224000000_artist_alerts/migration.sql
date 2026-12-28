-- Which shows each account has already been sent an artist alert about.
-- A new table with no backfill: nothing has been sent yet, so it starts empty.
CREATE TABLE "artist_alerts" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "claimedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "skipped" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "artist_alerts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "artist_alerts_userId_eventId_key" ON "artist_alerts"("userId", "eventId");

CREATE INDEX "artist_alerts_eventId_idx" ON "artist_alerts"("eventId");

ALTER TABLE "artist_alerts" ADD CONSTRAINT "artist_alerts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "artist_alerts" ADD CONSTRAINT "artist_alerts_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
