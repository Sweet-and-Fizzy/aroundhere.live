-- AlterTable
ALTER TABLE "artists" ADD COLUMN     "spotifyPhotoFetchedAt" TIMESTAMP(3),
ADD COLUMN     "spotifyPhotoFor" TEXT,
ADD COLUMN     "spotifyPhotoUrl" TEXT;

-- CreateIndex
CREATE INDEX "artists_spotifyPhotoFetchedAt_idx" ON "artists"("spotifyPhotoFetchedAt");
