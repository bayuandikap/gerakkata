import type { Prisma, PrismaClient } from "../../../generated/prisma/client";
import { normalizePronunciations, DEFAULT_PRONUNCIATIONS, type PronunciationEntry } from "./normalize";

export const PRONUNCIATION_SETTING_KEY = "tts.pronunciations";

/** Read the saved pronunciation list; missing settings seed the defaults. */
export async function getPronunciations(db: PrismaClient): Promise<PronunciationEntry[]> {
  const row = await db.appSetting.findUnique({ where: { key: PRONUNCIATION_SETTING_KEY } });
  if (!row) return normalizePronunciations(DEFAULT_PRONUNCIATIONS);
  return normalizePronunciations(row.value);
}

/** Persist an explicitly saved pronunciation list (an empty list is respected). */
export async function savePronunciations(
  db: PrismaClient,
  entries: PronunciationEntry[],
): Promise<PronunciationEntry[]> {
  const normalized = normalizePronunciations(entries);
  await db.appSetting.upsert({
    where: { key: PRONUNCIATION_SETTING_KEY },
    create: { key: PRONUNCIATION_SETTING_KEY, value: normalized as unknown as Prisma.InputJsonValue },
    update: { value: normalized as unknown as Prisma.InputJsonValue },
  });
  return normalized;
}
