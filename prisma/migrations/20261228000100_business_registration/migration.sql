CREATE TABLE "BusinessRegistration" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "mode" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "email" TEXT NOT NULL,
    "businessKey" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" DATETIME,
    "reviewedBy" TEXT,
    "workspaceId" TEXT,
    "inviteStatus" TEXT,
    CONSTRAINT "BusinessRegistration_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CHECK ("status" IN ('PENDING', 'REJECTED', 'APPROVED')),
    CHECK (("status" = 'APPROVED') = ("workspaceId" IS NOT NULL))
);
CREATE UNIQUE INDEX "BusinessRegistration_workspaceId_key" ON "BusinessRegistration"("workspaceId");
CREATE INDEX "BusinessRegistration_mode_status_createdAt_idx" ON "BusinessRegistration"("mode","status","createdAt");
CREATE INDEX "BusinessRegistration_mode_email_businessKey_idx" ON "BusinessRegistration"("mode","email","businessKey");
