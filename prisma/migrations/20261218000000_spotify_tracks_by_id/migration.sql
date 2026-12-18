-- AlterTable
-- Songs stored before this were chosen by artist name, so some belong to a
-- different artist with the same name. The nightly Spotify job chooses them
-- again by artist ID and sets this.
ALTER TABLE "artists" ADD COLUMN "spotifyTracksById" BOOLEAN NOT NULL DEFAULT false;
