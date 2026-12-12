-- Null on existing messages. A message ID identifies at most one staff reminder.
ALTER TABLE "Message" ADD COLUMN "staffReviewDueAt" DATETIME;
ALTER TABLE "Message" ADD COLUMN "staffReviewMode" INTEGER;
ALTER TABLE "Message" ADD COLUMN "staffReviewStage" INTEGER;
CREATE INDEX "Message_workspaceId_staffReviewDueAt_id_idx" ON "Message"("workspaceId","staffReviewDueAt","id");
