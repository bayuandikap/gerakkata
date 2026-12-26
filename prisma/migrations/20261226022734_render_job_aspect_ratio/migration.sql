-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_RenderJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "stage" TEXT NOT NULL DEFAULT 'queued',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "quality" TEXT NOT NULL DEFAULT 'test',
    "aspectRatio" TEXT NOT NULL DEFAULT '9:16',
    "error" TEXT,
    "outputPath" TEXT,
    "logs" JSONB,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "RenderJob_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_RenderJob" ("createdAt", "error", "finishedAt", "id", "logs", "outputPath", "progress", "projectId", "quality", "aspectRatio", "stage", "startedAt", "status", "updatedAt") SELECT "createdAt", "error", "finishedAt", "id", "logs", "outputPath", "progress", "projectId", "quality", COALESCE((SELECT "aspectRatio" FROM "Project" WHERE "Project"."id" = "RenderJob"."projectId"), '9:16'), "stage", "startedAt", "status", "updatedAt" FROM "RenderJob";
DROP TABLE "RenderJob";
ALTER TABLE "new_RenderJob" RENAME TO "RenderJob";
CREATE INDEX "RenderJob_status_createdAt_idx" ON "RenderJob"("status", "createdAt");
CREATE INDEX "RenderJob_projectId_idx" ON "RenderJob"("projectId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
