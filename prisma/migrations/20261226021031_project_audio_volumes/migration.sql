-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Project" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "inputText" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'id',
    "durationSec" INTEGER NOT NULL,
    "aspectRatio" TEXT NOT NULL DEFAULT '9:16',
    "style" TEXT NOT NULL,
    "voice" TEXT NOT NULL,
    "musicVolume" REAL NOT NULL DEFAULT 0.18,
    "sfxVolume" REAL NOT NULL DEFAULT 0.45,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Project" ("aspectRatio", "createdAt", "durationSec", "id", "inputText", "language", "status", "style", "title", "updatedAt", "voice") SELECT "aspectRatio", "createdAt", "durationSec", "id", "inputText", "language", "status", "style", "title", "updatedAt", "voice" FROM "Project";
DROP TABLE "Project";
ALTER TABLE "new_Project" RENAME TO "Project";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
