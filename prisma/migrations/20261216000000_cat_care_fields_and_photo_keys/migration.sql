-- Store S3 object keys instead of URLs (renamed, not dropped, to keep existing values).
ALTER TABLE "User" RENAME COLUMN "profilePhotoUrl" TO "profilePhotoKey";
ALTER TABLE "Cat" RENAME COLUMN "photoUrl" TO "photoKey";

-- Care details for sitters.
ALTER TABLE "Cat"
  ADD COLUMN "feedingInstructions" TEXT,
  ADD COLUMN "medication" TEXT,
  ADD COLUMN "vetName" TEXT,
  ADD COLUMN "vetPhone" TEXT,
  ADD COLUMN "temperament" TEXT;
