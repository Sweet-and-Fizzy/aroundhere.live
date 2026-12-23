-- AlterTable
-- What decided each Spotify and MusicBrainz match, and when the match was last
-- looked at. Existing matches start unchecked, so the nightly job re-checks them.
ALTER TABLE "artists"
  ADD COLUMN "spotifyMatchSource" TEXT,
  ADD COLUMN "spotifyMatchNote" TEXT,
  ADD COLUMN "spotifyMatchCheckedAt" TIMESTAMP(3),
  ADD COLUMN "spotifyMatchTriedAt" TIMESTAMP(3),
  ADD COLUMN "spotifyMatchFlagged" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "musicbrainzName" TEXT,
  ADD COLUMN "musicbrainzSpotifyId" TEXT,
  ADD COLUMN "musicbrainzMatchNote" TEXT,
  ADD COLUMN "musicbrainzMatchCheckedAt" TIMESTAMP(3);

-- Matches a person verified are not judged again.
UPDATE "artists"
SET "spotifyMatchSource" = 'manual', "spotifyMatchCheckedAt" = CURRENT_TIMESTAMP
WHERE "spotifyMatchStatus" = 'VERIFIED';
