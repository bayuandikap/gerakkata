import { z } from "zod";

export interface PronunciationEntry {
  term: string;
  replacement: string;
}

/**
 * Default pronunciation overrides for foreign terms and abbreviations that
 * Indonesian TTS voices often mispronounce. Editable in the UI and stored in
 * AppSetting; the built-in numeric/currency rules always run around this list.
 */
export const DEFAULT_PRONUNCIATIONS: PronunciationEntry[] = [
  { term: "online", replacement: "onlain" },
  { term: "offline", replacement: "oflain" },
  { term: "download", replacement: "daunlod" },
  { term: "upload", replacement: "aplod" },
  { term: "update", replacement: "apdet" },
  { term: "upgrade", replacement: "apgreid" },
  { term: "website", replacement: "websait" },
  { term: "email", replacement: "imeil" },
  { term: "smartphone", replacement: "smartfon" },
  { term: "gadget", replacement: "gedget" },
  { term: "laptop", replacement: "leptop" },
  { term: "WiFi", replacement: "wai fai" },
  { term: "AI", replacement: "A I" },
  { term: "content creator", replacement: "konten kreator" },
  { term: "budget", replacement: "bajet" },
  { term: "meeting", replacement: "miting" },
  { term: "deadline", replacement: "dedlain" },
  { term: "skill", replacement: "skil" },
  { term: "startup", replacement: "startap" },
  { term: "vlog", replacement: "vlog" },
  { term: "dll.", replacement: "dan lain-lain" },
  { term: "dsb.", replacement: "dan sebagainya" },
  { term: "dkk.", replacement: "dan kawan-kawan" },
  { term: "vs", replacement: "versus" },
];

export const PronunciationEntrySchema = z
  .object({
    term: z.string().trim().min(1, "Istilah wajib diisi").max(60),
    replacement: z.string().trim().max(120),
  })
  .strict();

export const PronunciationListSchema = z.array(PronunciationEntrySchema).max(200);

/** Sanitize stored or caller-provided list; ignores blank rows. */
export function normalizePronunciations(value: unknown): PronunciationEntry[] {
  if (!Array.isArray(value)) return [];
  const result: PronunciationEntry[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const term = typeof (item as { term?: unknown }).term === "string" ? (item as { term: string }).term.trim() : "";
    const replacement =
      typeof (item as { replacement?: unknown }).replacement === "string"
        ? (item as { replacement: string }).replacement.trim()
        : "";
    if (!term || !replacement) continue;
    result.push({ term: term.slice(0, 60), replacement: replacement.slice(0, 120) });
    if (result.length >= 200) break;
  }
  return result;
}

const BASIC_NUMBERS = [
  "nol",
  "satu",
  "dua",
  "tiga",
  "empat",
  "lima",
  "enam",
  "tujuh",
  "delapan",
  "sembilan",
  "sepuluh",
  "sebelas",
];

function spellUnder100(n: number): string {
  if (n < 12) return BASIC_NUMBERS[n];
  if (n < 20) return `${BASIC_NUMBERS[n - 10]} belas`;
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  return `${BASIC_NUMBERS[tens]} puluh${ones > 0 ? ` ${BASIC_NUMBERS[ones]}` : ""}`;
}

function spellUnder1000(n: number): string {
  if (n < 100) return spellUnder100(n);
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const prefix = hundreds === 1 ? "seratus" : `${BASIC_NUMBERS[hundreds]} ratus`;
  return rest > 0 ? `${prefix} ${spellUnder100(rest)}` : prefix;
}

/** Spell a non-negative integer in standard Indonesian. */
export function numberToIndonesianWords(value: number): string {
  if (!Number.isFinite(value)) return "";
  const n = Math.round(Math.abs(value));
  if (n === 0) return "nol";
  const scales: Array<[number, string]> = [
    [1_000_000_000_000, "triliun"],
    [1_000_000_000, "miliar"],
    [1_000_000, "juta"],
  ];
  const parts: string[] = [];
  let rest = n;
  for (const [scale, name] of scales) {
    const count = Math.floor(rest / scale);
    if (count > 0) {
      parts.push(`${numberToIndonesianWords(count)} ${name}`);
      rest %= scale;
    }
  }
  const thousands = Math.floor(rest / 1000);
  if (thousands > 0) {
    parts.push(thousands === 1 ? "seribu" : `${spellUnder1000(thousands)} ribu`);
    rest %= 1000;
  }
  if (rest > 0) parts.push(spellUnder1000(rest));
  return parts.join(" ");
}

function spellDigits(digits: string): string {
  return digits
    .split("")
    .map((digit) => BASIC_NUMBERS[Number(digit)] ?? digit)
    .join(" ");
}

/**
 * Spell an Indonesian-formatted number token such as "25.000", "2,5" or "08".
 * Dots are thousands separators; a comma is the decimal separator.
 */
export function spellNumberToken(token: string): string {
  const negative = token.trim().startsWith("-");
  const raw = negative ? token.trim().slice(1) : token.trim();
  const [intRaw, decRaw] = raw.split(",");
  const intDigits = (intRaw ?? "").replaceAll(".", "");
  if (!/^\d+$/.test(intDigits)) return token;
  let spoken: string;
  if (intDigits.length > 1 && intDigits.startsWith("0")) {
    spoken = spellDigits(intDigits);
  } else {
    spoken = numberToIndonesianWords(Number(intDigits));
  }
  if (decRaw && /^\d+$/.test(decRaw)) {
    spoken = `${spoken} koma ${spellDigits(decRaw)}`;
  }
  return negative ? `minus ${spoken}` : spoken;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Replace editable pronunciation terms as whole words, longest terms first. */
export function applyPronunciationList(text: string, entries: PronunciationEntry[]): string {
  const cleaned = normalizePronunciations(entries).sort((a, b) => b.term.length - a.term.length);
  let result = text;
  for (const entry of cleaned) {
    const pattern = new RegExp(
      `(?<![A-Za-z0-9])${escapeRegExp(entry.term)}(?![A-Za-z0-9])`,
      "gi",
    );
    result = result.replace(pattern, () => entry.replacement);
  }
  return result;
}

const UNIT_WORDS: Record<string, string> = {
  ribu: "ribu",
  rb: "ribu",
  juta: "juta",
  jt: "juta",
  miliar: "miliar",
  milyar: "miliar",
  triliun: "triliun",
};

const NUMBER_TOKEN = String.raw`(?:\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?)`;

function replaceCurrency(text: string): string {
  const pattern = new RegExp(
    String.raw`\bRp\.?\s*(${NUMBER_TOKEN})(?:\s*(juta|jt|ribu|rb|miliar|milyar|triliun))?\b`,
    "gi",
  );
  return text.replace(pattern, (_match, numberToken: string, unit?: string) => {
    const spokenNumber = spellNumberToken(numberToken);
    if (unit) return `${spokenNumber} ${UNIT_WORDS[unit.toLowerCase()] ?? unit} rupiah`;
    return `${spokenNumber} rupiah`;
  });
}

function replacePercentages(text: string): string {
  const pattern = new RegExp(String.raw`(${NUMBER_TOKEN})\s*%`, "g");
  return text.replace(pattern, (_match, numberToken: string) => `${spellNumberToken(numberToken)} persen`);
}

function replaceDegrees(text: string): string {
  return text
    .replace(/(-?\d+(?:,\d+)?)\s*°\s*C\b/gi, (_m, token: string) => `${spellNumberToken(token)} derajat Celsius`)
    .replace(/(-?\d+(?:,\d+)?)\s*°/g, (_m, token: string) => `${spellNumberToken(token)} derajat`);
}

const BUILTIN_ABBREVIATIONS: Array<[RegExp, string]> = [
  [/\bNo\.\s*/gi, "nomor "],
  [/\bJl\.\s*/gi, "Jalan "],
  [/\bKel\.\s*/gi, "Kelurahan "],
  [/\bKec\.\s*/gi, "Kecamatan "],
  [/\bvs\.?(?=\s|$)/gi, "versus"],
  [/\bkg\b/gi, "kilogram"],
  [/\bkm\b/gi, "kilometer"],
  [/\bcm\b/gi, "sentimeter"],
  [/\bmm\b/gi, "milimeter"],
  [/\bml\b/gi, "mililiter"],
  [/\bgr\b/gi, "gram"],
  [/\s&\s/g, " dan "],
];

function replaceAbbreviations(text: string): string {
  let result = text;
  for (const [pattern, replacement] of BUILTIN_ABBREVIATIONS) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

function replaceNumbers(text: string): string {
  const pattern = new RegExp(String.raw`(?<![\w])-?${NUMBER_TOKEN}(?![\w])`, "g");
  return text.replace(pattern, (token) => spellNumberToken(token));
}

/**
 * Normalize Indonesian text before sending it to any TTS provider:
 * pronunciation overrides, degrees, currency (Rp), percentages, common
 * abbreviations, and plain numbers. Deterministic and pure.
 */
export function normalizeTextForTts(text: string, entries: PronunciationEntry[] = DEFAULT_PRONUNCIATIONS): string {
  let result = text.replace(/\r\n?/g, "\n").trim();
  if (!result) return "";
  result = applyPronunciationList(result, entries);
  result = replaceDegrees(result);
  result = replaceCurrency(result);
  result = replacePercentages(result);
  result = replaceAbbreviations(result);
  result = replaceNumbers(result);
  return result.replace(/[ \t]+/g, " ").replace(/ +([.,!?;:])/g, "$1").trim();
}

/** Split normalized text into speakable sentences, keeping terminal punctuation. */
export function splitSentences(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const parts = trimmed
    .split(/\n+/)
    .flatMap((line) => line.match(/[^.!?…]+[.!?…]*/g) ?? [])
    .map((part) => part.trim())
    .filter((part) => /[A-Za-zÀ-ÿ0-9]/.test(part));
  return parts.length > 0 ? parts : [trimmed];
}
