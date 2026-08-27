-- AlterTable: add array column, copy existing single email, then drop old column
ALTER TABLE "Configuration" ADD COLUMN "inquiriesNotificationEmails" TEXT[] DEFAULT ARRAY[]::TEXT[];

UPDATE "Configuration"
SET "inquiriesNotificationEmails" = ARRAY["inquiriesNotificationEmail"]
WHERE "inquiriesNotificationEmail" IS NOT NULL AND TRIM("inquiriesNotificationEmail") <> '';

ALTER TABLE "Configuration" DROP COLUMN "inquiriesNotificationEmail";
