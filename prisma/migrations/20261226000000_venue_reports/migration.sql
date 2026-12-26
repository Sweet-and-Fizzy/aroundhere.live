-- CreateEnum
CREATE TYPE "VenueReportReason" AS ENUM ('WRONG_ADDRESS', 'WRONG_CONTACT', 'EVENTS_WRONG', 'CLOSED', 'OTHER');

-- CreateTable
CREATE TABLE "venue_reports" (
    "id" TEXT NOT NULL,
    "venueId" TEXT NOT NULL,
    "userId" TEXT,
    "reason" "VenueReportReason" NOT NULL,
    "message" TEXT,
    "status" "EventReportStatus" NOT NULL DEFAULT 'OPEN',
    "resolvedBy" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "adminNote" TEXT,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "venue_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "venue_reports_venueId_idx" ON "venue_reports"("venueId");

-- CreateIndex
CREATE INDEX "venue_reports_status_idx" ON "venue_reports"("status");

-- AddForeignKey
ALTER TABLE "venue_reports" ADD CONSTRAINT "venue_reports_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "venues"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venue_reports" ADD CONSTRAINT "venue_reports_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

