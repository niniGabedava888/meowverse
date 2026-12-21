
-- CreateEnum
CREATE TYPE "SittingRequestStatus" AS ENUM ('OPEN', 'MATCHED', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "SittingRequest" (
    "id" SERIAL NOT NULL,
    "ownerId" INTEGER NOT NULL,
    "catId" INTEGER NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "visitsPerDay" INTEGER NOT NULL,
    "pricePerDay" DECIMAL(10,2) NOT NULL,
    "city" TEXT NOT NULL,
    "address" TEXT,
    "notes" TEXT,
    "status" "SittingRequestStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SittingRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SittingRequest_ownerId_idx" ON "SittingRequest"("ownerId");

-- CreateIndex
CREATE INDEX "SittingRequest_catId_idx" ON "SittingRequest"("catId");

-- CreateIndex
CREATE INDEX "SittingRequest_status_city_startDate_idx" ON "SittingRequest"("status", "city", "startDate");

-- AddForeignKey
ALTER TABLE "SittingRequest" ADD CONSTRAINT "SittingRequest_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SittingRequest" ADD CONSTRAINT "SittingRequest_catId_fkey" FOREIGN KEY ("catId") REFERENCES "Cat"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The API validates these too, but the database is the last line of defence: whatever code
-- writes to this table in the future, impossible rows cannot get in. Prisma does not model
-- CHECK constraints, so they live only here.
ALTER TABLE "SittingRequest" ADD CONSTRAINT "SittingRequest_dates_check" CHECK ("endDate" >= "startDate");
ALTER TABLE "SittingRequest" ADD CONSTRAINT "SittingRequest_visits_check" CHECK ("visitsPerDay" BETWEEN 1 AND 4);
ALTER TABLE "SittingRequest" ADD CONSTRAINT "SittingRequest_price_check" CHECK ("pricePerDay" > 0);
