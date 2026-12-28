-- CreateEnum
CREATE TYPE "TimeWindow" AS ENUM ('MORNING', 'AFTERNOON', 'EVENING');

-- AlterTable
-- Existing rows get no coordinates and no time windows ("flexible"), so this is safe to apply
-- to a database that already has requests.
ALTER TABLE "SittingRequest" ADD COLUMN     "latitude" DECIMAL(9,6),
ADD COLUMN     "longitude" DECIMAL(9,6),
ADD COLUMN     "timeWindows" "TimeWindow"[] DEFAULT ARRAY[]::"TimeWindow"[];

-- Last line of defence, like the other CHECKs on this table (Prisma cannot model them):
-- a point is either complete and on Earth, or absent. Half a coordinate is never valid.
ALTER TABLE "SittingRequest" ADD CONSTRAINT "SittingRequest_location_check" CHECK (
  ("latitude" IS NULL AND "longitude" IS NULL)
  OR ("latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180)
);
