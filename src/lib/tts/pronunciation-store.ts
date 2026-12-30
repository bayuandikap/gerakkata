import { eq } from "drizzle-orm";
import { db } from "../db";
import { appSettings } from "../db/schema";
import { normalizePronunciations, DEFAULT_PRONUNCIATIONS, type PronunciationEntry } from "./normalize";

export const PRONUNCIATION_SETTING_KEY = "tts.pronunciations";

export async function getPronunciations(dbInstance?: any): Promise<PronunciationEntry[]> {
  const d = dbInstance ?? db;
  const row = await d.query.appSettings.findFirst({ where: eq(appSettings.key, PRONUNCIATION_SETTING_KEY) });
  if (!row) return normalizePronunciations(DEFAULT_PRONUNCIATIONS);
  const value = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
  return normalizePronunciations(value);
}

export async function savePronunciations(
  dbInstance: any,
  entries: PronunciationEntry[],
): Promise<PronunciationEntry[]> {
  const d = dbInstance ?? db;
  const normalized = normalizePronunciations(entries);
  const now = new Date().toISOString();
  const existing = await d.query.appSettings.findFirst({ where: eq(appSettings.key, PRONUNCIATION_SETTING_KEY) });
  if (existing) {
    await d.update(appSettings).set({ value: JSON.stringify(normalized), updatedAt: now }).where(eq(appSettings.key, PRONUNCIATION_SETTING_KEY));
  } else {
    await d.insert(appSettings).values({ key: PRONUNCIATION_SETTING_KEY, value: JSON.stringify(normalized), updatedAt: now });
  }
  return normalized;
}
