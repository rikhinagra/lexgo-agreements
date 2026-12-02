-- Two separate email ticks for each admin. The old "notify" column stays for now so the
-- version of the app that is already live keeps working. It is dropped in a later migration.
ALTER TABLE "Admin" ADD COLUMN "notifyOnSign" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Admin" ADD COLUMN "notifyOnQuestion" BOOLEAN NOT NULL DEFAULT true;
UPDATE "Admin" SET "notifyOnSign" = "notify", "notifyOnQuestion" = "notify";
