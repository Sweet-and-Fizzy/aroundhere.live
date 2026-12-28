-- CreateTable
CREATE TABLE "user_extra_areas" (
    "userId" TEXT NOT NULL,
    "regionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_extra_areas_pkey" PRIMARY KEY ("userId","regionId")
);

-- CreateIndex
CREATE INDEX "user_extra_areas_regionId_idx" ON "user_extra_areas"("regionId");

-- AddForeignKey
ALTER TABLE "user_extra_areas" ADD CONSTRAINT "user_extra_areas_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_extra_areas" ADD CONSTRAINT "user_extra_areas_regionId_fkey" FOREIGN KEY ("regionId") REFERENCES "regions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
