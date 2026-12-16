-- Store money as whole cents (INTEGER) instead of floating point dollars, so
-- totals and fees never pick up rounding errors. Existing values are converted
-- in place: no data is lost.

-- GuideProfile.dailyRate -> dailyRateCents
ALTER TABLE "GuideProfile" ADD COLUMN "dailyRateCents" INTEGER;
UPDATE "GuideProfile" SET "dailyRateCents" = ROUND("dailyRate" * 100) WHERE "dailyRate" IS NOT NULL;
ALTER TABLE "GuideProfile" DROP COLUMN "dailyRate";

-- Listing.tourFee -> tourFeeCents
ALTER TABLE "Listing" ADD COLUMN "tourFeeCents" INTEGER;
UPDATE "Listing" SET "tourFeeCents" = ROUND("tourFee" * 100);
ALTER TABLE "Listing" ALTER COLUMN "tourFeeCents" SET NOT NULL;
ALTER TABLE "Listing" DROP COLUMN "tourFee";

-- Booking.totalPrice / platformFee -> totalPriceCents / platformFeeCents
ALTER TABLE "Booking" ADD COLUMN "totalPriceCents" INTEGER;
ALTER TABLE "Booking" ADD COLUMN "platformFeeCents" INTEGER NOT NULL DEFAULT 0;
UPDATE "Booking" SET "totalPriceCents" = ROUND("totalPrice" * 100), "platformFeeCents" = ROUND("platformFee" * 100);
ALTER TABLE "Booking" ALTER COLUMN "totalPriceCents" SET NOT NULL;
ALTER TABLE "Booking" DROP COLUMN "totalPrice";
ALTER TABLE "Booking" DROP COLUMN "platformFee";

-- Payment.amount -> amountCents
ALTER TABLE "Payment" ADD COLUMN "amountCents" INTEGER;
UPDATE "Payment" SET "amountCents" = ROUND("amount" * 100);
ALTER TABLE "Payment" ALTER COLUMN "amountCents" SET NOT NULL;
ALTER TABLE "Payment" DROP COLUMN "amount";
