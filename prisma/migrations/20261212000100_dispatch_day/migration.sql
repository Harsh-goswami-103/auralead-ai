ALTER TABLE "DispatchAttempt" ADD COLUMN "dispatchStartedAt" DATETIME;
-- Old rows have no reservation time. The most recent change is a conservative estimate.
UPDATE "DispatchAttempt" SET "dispatchStartedAt" = "updatedAt"
WHERE "state" IN ('SENDING', 'SENT', 'AMBIGUOUS');
CREATE INDEX "DispatchAttempt_workspaceId_channel_dispatchStartedAt_idx"
ON "DispatchAttempt"("workspaceId","channel","dispatchStartedAt");
