import { sql } from "drizzle-orm";
import { integer, sqliteTable, text, real, customType } from "drizzle-orm/sqlite-core";

export const jsonText = customType<{ data: any; driverData: string }>({
  dataType() { return "text"; },
  toDriver(value) { if (value == null) return null as any; return JSON.stringify(value); },
  fromDriver(value) {
    if (value == null) return null;
    try {
      return JSON.parse(value as string);
    } catch {
      return value;
    }
  },
});

export const projects = sqliteTable("Project", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  title: text("title").notNull(),
  inputText: text("inputText").notNull(),
  language: text("language").notNull().default("id"),
  durationSec: integer("durationSec").notNull(),
  aspectRatio: text("aspectRatio").notNull().default("9:16"),
  style: text("style").notNull(),
  tone: text("tone").notNull().default("santai"),
  voice: text("voice").notNull(),
  musicVolume: real("musicVolume").notNull().default(0.18),
  sfxVolume: real("sfxVolume").notNull().default(0.45),
  speechRate: integer("speechRate").notNull().default(0),
  speechPitch: integer("speechPitch").notNull().default(0),
  sentencePauseMs: integer("sentencePauseMs").notNull().default(250),
  scenePauseMs: integer("scenePauseMs").notNull().default(180),
  status: text("status").notNull().default("draft"),
  createdAt: text("createdAt").notNull().default(sql`(datetime('now'))`),
  updatedAt: text("updatedAt").notNull().default(sql`(datetime('now'))`),
});

export const scenes = sqliteTable("Scene", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  projectId: text("projectId").notNull().references(() => projects.id, { onDelete: "cascade" }),
  order: integer("order").notNull(),
  narration: text("narration").notNull(),
  onScreenText: text("onScreenText").notNull(), // JSON
  templateId: text("templateId").notNull(),
  visualParams: text("visualParams").notNull(), // JSON
  sfxCue: text("sfxCue").notNull().default("none"),
  image: jsonText("image"),
  durationMs: integer("durationMs"),
  audioPath: text("audioPath"),
  wordTimings: text("wordTimings"), // JSON
  createdAt: text("createdAt").notNull().default(sql`(datetime('now'))`),
  updatedAt: text("updatedAt").notNull().default(sql`(datetime('now'))`),
});

export const renderJobs = sqliteTable("RenderJob", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  projectId: text("projectId").notNull().references(() => projects.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("queued"),
  stage: text("stage").notNull().default("queued"),
  progress: integer("progress").notNull().default(0),
  quality: text("quality").notNull().default("test"),
  aspectRatio: text("aspectRatio").notNull().default("9:16"),
  error: text("error"),
  outputPath: text("outputPath"),
  logs: text("logs"), // JSON
  startedAt: text("startedAt"),
  finishedAt: text("finishedAt"),
  createdAt: text("createdAt").notNull().default(sql`(datetime('now'))`),
  updatedAt: text("updatedAt").notNull().default(sql`(datetime('now'))`),
});

export const appSettings = sqliteTable("AppSetting", {
  key: text("key").primaryKey(),
  value: text("value").notNull(), // JSON
  updatedAt: text("updatedAt").notNull().default(sql`(datetime('now'))`),
});
