
-- CreateEnum
CREATE TYPE "ApplicationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'WITHDRAWN');

-- CreateTable
CREATE TABLE "Application" (
    "id" SERIAL NOT NULL,
    "requestId" INTEGER NOT NULL,
    "sitterId" INTEGER NOT NULL,
    "status" "ApplicationStatus" NOT NULL DEFAULT 'PENDING',
    "acceptedOfferId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Application_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApplicationOffer" (
    "id" SERIAL NOT NULL,
    "applicationId" INTEGER NOT NULL,
    "authorId" INTEGER NOT NULL,
    "pricePerDay" DECIMAL(10,2) NOT NULL,
    "visitsPerDay" INTEGER NOT NULL,
    "message" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApplicationOffer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Application_acceptedOfferId_key" ON "Application"("acceptedOfferId");

-- CreateIndex
CREATE INDEX "Application_sitterId_idx" ON "Application"("sitterId");

-- CreateIndex
CREATE INDEX "Application_requestId_status_idx" ON "Application"("requestId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Application_requestId_sitterId_key" ON "Application"("requestId", "sitterId");

-- CreateIndex
CREATE INDEX "ApplicationOffer_applicationId_idx" ON "ApplicationOffer"("applicationId");

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "SittingRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_sitterId_fkey" FOREIGN KEY ("sitterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_acceptedOfferId_fkey" FOREIGN KEY ("acceptedOfferId") REFERENCES "ApplicationOffer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicationOffer" ADD CONSTRAINT "ApplicationOffer_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicationOffer" ADD CONSTRAINT "ApplicationOffer_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------------------------
-- Guarantees Prisma cannot express. The API enforces all of these too; they are the last line of
-- defence against any future code path (or a manual query) that forgets a rule.
-- ---------------------------------------------------------------------------------------------

-- At most ONE accepted application per request. A partial unique index: the uniqueness applies
-- only to the rows matching the WHERE. Even if two "accept" requests slipped past the locking in
-- the service, the database would refuse the second one.
CREATE UNIQUE INDEX "Application_one_accepted_per_request"
  ON "Application"("requestId") WHERE "status" = 'ACCEPTED';

-- An application is ACCEPTED exactly when it points at the offer that was agreed.
ALTER TABLE "Application" ADD CONSTRAINT "Application_accepted_offer_check"
  CHECK (("status" = 'ACCEPTED') = ("acceptedOfferId" IS NOT NULL));

-- Same bounds as a request's own price and visits.
ALTER TABLE "ApplicationOffer" ADD CONSTRAINT "ApplicationOffer_price_check"
  CHECK ("pricePerDay" > 0 AND "pricePerDay" <= 10000);
ALTER TABLE "ApplicationOffer" ADD CONSTRAINT "ApplicationOffer_visits_check"
  CHECK ("visitsPerDay" BETWEEN 1 AND 4);
