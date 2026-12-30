import { NextResponse } from "next/server";
import { getD1 } from "../../../lib/d1";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS "Project" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "inputText" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'id',
    "durationSec" INTEGER NOT NULL,
    "aspectRatio" TEXT NOT NULL DEFAULT '9:16',
    "style" TEXT NOT NULL,
    "tone" TEXT NOT NULL DEFAULT 'santai',
    "voice" TEXT NOT NULL,
    "musicVolume" REAL NOT NULL DEFAULT 0.18,
    "sfxVolume" REAL NOT NULL DEFAULT 0.45,
    "speechRate" INTEGER NOT NULL DEFAULT 0,
    "speechPitch" INTEGER NOT NULL DEFAULT 0,
    "sentencePauseMs" INTEGER NOT NULL DEFAULT 250,
    "scenePauseMs" INTEGER NOT NULL DEFAULT 180,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "createdAt" TEXT NOT NULL DEFAULT (datetime('now')),
    "updatedAt" TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS "Scene" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "narration" TEXT NOT NULL,
    "onScreenText" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "visualParams" TEXT NOT NULL,
    "sfxCue" TEXT NOT NULL DEFAULT 'none',
    "image" TEXT,
    "durationMs" INTEGER,
    "audioPath" TEXT,
    "wordTimings" TEXT,
    "createdAt" TEXT NOT NULL DEFAULT (datetime('now')),
    "updatedAt" TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS "Scene_projectId_idx" ON "Scene"("projectId")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Scene_projectId_order_key" ON "Scene"("projectId", "order")`,
  `CREATE TABLE IF NOT EXISTS "RenderJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "stage" TEXT NOT NULL DEFAULT 'queued',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "quality" TEXT NOT NULL DEFAULT 'test',
    "aspectRatio" TEXT NOT NULL DEFAULT '9:16',
    "error" TEXT,
    "outputPath" TEXT,
    "logs" TEXT,
    "startedAt" TEXT,
    "finishedAt" TEXT,
    "createdAt" TEXT NOT NULL DEFAULT (datetime('now')),
    "updatedAt" TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS "RenderJob_status_createdAt_idx" ON "RenderJob"("status", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "RenderJob_projectId_idx" ON "RenderJob"("projectId")`,
  `CREATE TABLE IF NOT EXISTS "AppSetting" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "updatedAt" TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
];

export async function POST() {
  const d1 = getD1();
  if (!d1) {
    return NextResponse.json({ error: "D1 not available" }, { status: 500 });
  }

  const results: string[] = [];
  for (const sql of STATEMENTS) {
    try {
      await d1.prepare(sql).run();
      results.push("OK");
    } catch (e: any) {
      results.push(e?.message ?? String(e));
    }
  }

  return NextResponse.json({ results });
}

export async function GET() {
  return POST();
}
