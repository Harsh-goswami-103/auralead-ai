-- Existing open work remains unassigned. Actor IDs follow handledBy and resolvedBy.
ALTER TABLE "CallRequest" ADD COLUMN "assignedTo" TEXT;
ALTER TABLE "CallRequest" ADD COLUMN "workVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "MergeReview" ADD COLUMN "assignedTo" TEXT;
ALTER TABLE "MergeReview" ADD COLUMN "workVersion" INTEGER NOT NULL DEFAULT 0;
