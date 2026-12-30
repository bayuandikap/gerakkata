import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { saveImage } from "../images/storage";

const GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
const OPENVERSE_ENDPOINT = "https://api.openverse.org/v1/images/";
const WIKIMEDIA_ENDPOINT = "https://commons.wikimedia.org/w/api.php";

type ImageCandidate = {
  url: string;
  title: string;
  mime: string;
  width: number;
  height: number;
};

const BAD_TITLE_KEYWORDS = [
  "logo",
  "icon",
  "diagram",
  "chart",
  "map",
  "flag",
  "coat of arms",
  "symbol",
  "signature",
  "stamp",
];

const MIN_WIDTH = 300;
const MIN_HEIGHT = 200;

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Translate a (possibly Indonesian) phrase into 3-5 English search keywords
 * using the free Gemini tier. Returns null when no key is configured or the
 * call fails.
 */
async function translateQueryToEnglish(query: string): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  const model = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";
  try {
    const url = `${GEMINI_ENDPOINT}/${encodeURIComponent(model)}:generateContent`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `Convert this phrase into 3 to 5 English search keywords for finding a related photo. Reply with JSON only: {"keywords":"..."}. Phrase: ${query}`,
              },
            ],
          },
        ],
        generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
      }),
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
    const parsed = JSON.parse(text) as { keywords?: string };
    const keywords = parsed?.keywords?.trim();
    return keywords && keywords.length > 0 ? keywords : null;
  } catch {
    return null;
  }
}

function isUsableCandidate(candidate: { title: string; mime: string; width: number; height: number; url: string }): boolean {
  if (!candidate.url) return false;
  if (!candidate.mime.startsWith("image/")) return false;
  if (candidate.width < MIN_WIDTH || candidate.height < MIN_HEIGHT) return false;
  const title = candidate.title.toLowerCase();
  if (BAD_TITLE_KEYWORDS.some((keyword) => title.includes(keyword))) return false;
  if (!/\.(jpe?g|png)(\?|$)/i.test(candidate.url) && !candidate.url.includes("openverse.org")) return false;
  return true;
}

/**
 * Search Openverse (free, no auth) for images matching `query`. Returns
 * candidates sorted by area (largest first). Retries once on transient errors.
 */
async function searchOpenverse(query: string): Promise<ImageCandidate[]> {
  const cleaned = query.trim().replace(/\s+/g, " ").slice(0, 120);
  if (!cleaned) return [];
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const url = `${OPENVERSE_ENDPOINT}?q=${encodeURIComponent(cleaned)}&page_size=10`;
      const response = await fetch(url, {
        headers: { "User-Agent": "GerakKata/1.0 (motion video generator)" },
      });
      if (response.status === 429 || response.status >= 500) {
        await sleep(1000 * (attempt + 1));
        continue;
      }
      if (!response.ok) return [];
      const data = (await response.json()) as {
        results?: Array<{
          title?: string;
          url?: string;
          thumbnail?: string;
          width?: number;
          height?: number;
          mime_type?: string;
        }>;
      };
      const results = data?.results ?? [];
      const candidates: ImageCandidate[] = [];
      for (const result of results) {
        const imageUrl = result.url || result.thumbnail;
        if (!imageUrl) continue;
        const mime = result.mime_type || "image/jpeg";
        const candidate: ImageCandidate = {
          url: imageUrl,
          title: result.title ?? "",
          mime,
          width: result.width ?? 0,
          height: result.height ?? 0,
        };
        if (!isUsableCandidate(candidate)) continue;
        candidates.push(candidate);
      }
      candidates.sort((a, b) => b.width * b.height - a.width * a.height);
      return candidates;
    } catch {
      await sleep(1000 * (attempt + 1));
    }
  }
  return [];
}

/**
 * Search Wikimedia Commons for images matching `query`. Returns candidates
 * sorted by area. Retries once on transient errors.
 */
async function searchWikimedia(query: string): Promise<ImageCandidate[]> {
  const cleaned = query.trim().replace(/\s+/g, " ").slice(0, 120);
  if (!cleaned) return [];
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const searchUrl =
        `${WIKIMEDIA_ENDPOINT}` +
        "?action=query" +
        "&generator=search" +
        "&gsrnamespace=6" +
        `&gsrsearch=${encodeURIComponent(cleaned)}` +
        "&gsrlimit=15" +
        "&prop=imageinfo" +
        "&iiprop=url|mime|size" +
        "&iiurlwidth=1280" +
        "&format=json" +
        "&origin=*";
      const searchResponse = await fetch(searchUrl, {
        headers: { "User-Agent": "GerakKata/1.0 (motion video generator)" },
      });
      if (searchResponse.status === 429 || searchResponse.status >= 500) {
        await sleep(1000 * (attempt + 1));
        continue;
      }
      if (!searchResponse.ok) return [];
      const data = (await searchResponse.json()) as {
        error?: { code?: string };
        query?: {
          pages?: Record<
            string,
            {
              title?: string;
              imageinfo?: Array<{ url?: string; thumburl?: string; mime?: string; width?: number; height?: number }>;
            }
          >;
        };
      };
      if (data?.error) {
        await sleep(1000 * (attempt + 1));
        continue;
      }
      const pages = data?.query?.pages;
      if (!pages) return [];
      const candidates: ImageCandidate[] = [];
      for (const page of Object.values(pages)) {
        const info = page?.imageinfo?.[0];
        const imageUrl = info?.thumburl || info?.url;
        if (!imageUrl) continue;
        const candidate: ImageCandidate = {
          url: imageUrl,
          title: page?.title ?? "",
          mime: info?.mime ?? "",
          width: info?.width ?? 0,
          height: info?.height ?? 0,
        };
        if (!isUsableCandidate(candidate)) continue;
        candidates.push(candidate);
      }
      candidates.sort((a, b) => b.width * b.height - a.width * a.height);
      return candidates;
    } catch {
      await sleep(1000 * (attempt + 1));
    }
  }
  return [];
}

async function downloadFirst(candidates: ImageCandidate[]): Promise<Buffer | null> {
  for (const candidate of candidates) {
    try {
      const imageResponse = await fetch(candidate.url, {
        headers: { "User-Agent": "GerakKata/1.0 (motion video generator)" },
      });
      if (!imageResponse.ok) continue;
      const buffer = Buffer.from(await imageResponse.arrayBuffer());
      if (buffer.byteLength < 1024) continue;
      return buffer;
    } catch {
      continue;
    }
  }
  return null;
}

/**
 * Fetch a topic-correlating image and save it to `destPath`. Tries Openverse
 * (free, no auth) with Gemini-translated English keywords first, then
 * Wikimedia Commons. Returns true on success. Never throws.
 */
function buildVariants(text: string): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const variants: string[] = [];
  if (words.length === 0) return variants;
  // Full phrase, then shorter prefixes to handle search engines that dislike
  // long multi-word queries.
  for (let n = Math.min(words.length, 4); n >= 1; n--) {
    variants.push(words.slice(0, n).join(" "));
  }
  return variants;
}

const FALLBACK_IMAGE_BASE64 =
  "/9j/4AAQSkZJRgABAgAAAQABAAD//gAPTGF2YzYxLjMuMTAwAP/bAEMACAQEBAQEBQUFBQUFBgYGBgYGBgYGBgYGBgcHBwgICAcHBwYGBwcICAgICQkJCAgICAkJCgoKDAwLCw4ODhERFP/EAEwAAQEAAAAAAAAAAAAAAAAAAAAHAQEBAAAAAAAAAAAAAAAAAAAABBABAAAAAAAAAAAAAAAAAAAAABEBAAAAAAAAAAAAAAAAAAAAAP/AABEIAEAAQAMBIgACEQADEQD/2gAMAwEAAhEDEQA/AJ8AtTAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP//Z";

/**
 * Write a small placeholder image to `destPath` so previews and renders always
 * have something to display when no topic image could be fetched. Never throws.
 */
export function writeFallbackImage(destPath: string): void {
  try {
    fs.writeFileSync(destPath, Buffer.from(FALLBACK_IMAGE_BASE64, "base64"));
  } catch {
    // Ignore write errors; callers still handle missing files.
  }
}

/** Directory where uploaded scene images are stored. */
export function getImageDir(): string {
  const base =
    process.env.GERAKKATA_IMAGE_DIR ||
    path.join(process.env.HOME || process.cwd(), "storage", "images");
  try {
    fs.mkdirSync(base, { recursive: true });
  } catch {
    // Cloudflare Workers have no persistent filesystem; R2 is used instead.
  }
  return base;
}

/** Resolve a stored image filename to its full path, guarding against traversal. */
export function resolveImagePath(filename: string): string {
  const dir = path.resolve(getImageDir());
  const base = path.basename(filename);
  if (!base || base === "." || base === ".." || base.includes("\0")) {
    return path.join(dir, "__invalid__");
  }
  const resolved = path.resolve(dir, base);
  if (path.dirname(resolved) !== dir) {
    return path.join(dir, "__invalid__");
  }
  return resolved;
}

export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024;
export type SupportedImageFormat = "jpg" | "png" | "webp" | "gif";

export class ImageUploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageUploadError";
  }
}

/** Detect the real image format from magic bytes instead of trusting a file name. */
export function detectImageFormat(buffer: Uint8Array): SupportedImageFormat | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "jpg";
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "png";
  }
  if (buffer.length >= 6) {
    const header = Buffer.from(buffer.subarray(0, 6)).toString("ascii");
    if (header === "GIF87a" || header === "GIF89a") return "gif";
  }
  if (buffer.length >= 12) {
    const riff = Buffer.from(buffer.subarray(0, 4)).toString("ascii");
    const webp = Buffer.from(buffer.subarray(8, 12)).toString("ascii");
    if (riff === "RIFF" && webp === "WEBP") return "webp";
  }
  return null;
}

/** Validate and persist an uploaded scene image under its detected extension. */
export async function saveUploadedImage(buffer: Buffer): Promise<string> {
  if (buffer.byteLength === 0) {
    throw new ImageUploadError("Berkas gambar kosong.");
  }
  if (buffer.byteLength > MAX_IMAGE_UPLOAD_BYTES) {
    throw new ImageUploadError("Ukuran gambar maksimal 5 MB.");
  }
  const format = detectImageFormat(buffer);
  if (!format) {
    throw new ImageUploadError("Berkas harus berupa gambar JPG, PNG, WebP, atau GIF.");
  }
  const filename = `${randomBytes(12).toString("hex")}.${format}`;
  await saveImage(filename, buffer);
  return filename;
}

/** Delete a stored scene image file. Returns false when it does not exist. */
export function deleteStoredImage(filename: string): boolean {
  const filePath = resolveImagePath(filename);
  try {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return false;
    fs.rmSync(filePath, { force: true });
    return !fs.existsSync(filePath);
  } catch {
    return false;
  }
}

/**
 * Generate a scene-related image using free providers. Tries Gemini 2.5 Flash
 * Image first (free tier), then falls back to the free Pollinations route.
 * Returns true on success. Never throws.
 */
async function saveGeneratedBuffer(buffer: Buffer): Promise<string> {
  const format = detectImageFormat(buffer) ?? "jpg";
  const filename = `${randomBytes(12).toString("hex")}.${format}`;
  await saveImage(filename, buffer);
  return filename;
}

export async function generateSceneImage(prompt: string): Promise<string | null> {
  const cleaned = prompt.trim().replace(/\s+/g, " ").slice(0, 300);
  if (!cleaned) return null;

  // 1. Gemini 2.5 Flash Image (free tier, may be quota-limited).
  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey) {
    try {
      const url = `${GEMINI_ENDPOINT}/gemini-2.5-flash-image:generateContent`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [{ parts: [{ text: cleaned }] }],
          generationConfig: { responseModalities: ["IMAGE"] },
        }),
      });
      if (response.ok) {
        const payload = (await response.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> } }>;
        };
        const part = payload.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
        if (part?.inlineData?.data) {
          const buffer = Buffer.from(part.inlineData.data, "base64");
          if (buffer.byteLength > 1024) {
            return await saveGeneratedBuffer(buffer);
          }
        }
      }
    } catch {
      // Fall through to Pollinations.
    }
  }

  // 2. Pollinations free route (no key, watermarked, 768px, 45s per IP).
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(cleaned)}?width=768&height=768&nologo=false`;
      const response = await fetch(url, {
        headers: { "User-Agent": "GerakKata/1.0 (motion video generator)" },
      });
      if (response.status === 402) {
        const retryAfter = Number(response.headers.get("retry-after") ?? "45");
        await sleep(Math.min(Math.max(retryAfter, 1), 60) * 1000);
        continue;
      }
      if (!response.ok) {
        await sleep(1000 * (attempt + 1));
        continue;
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.byteLength < 1024) {
        await sleep(1000 * (attempt + 1));
        continue;
      }
      return await saveGeneratedBuffer(buffer);
    } catch {
      await sleep(1000 * (attempt + 1));
    }
  }
  return null;
}

export async function fetchRelatedImage(query: string): Promise<string | null> {
  const english = await translateQueryToEnglish(query);

  const openverseQueries: string[] = [];
  if (english) openverseQueries.push(...buildVariants(english));
  openverseQueries.push(...buildVariants(query));
  // De-duplicate while preserving order.
  const uniqueOpenverse = Array.from(new Set(openverseQueries));

  for (const q of uniqueOpenverse) {
    const candidates = await searchOpenverse(q);
    if (candidates.length > 0) {
      const buffer = await downloadFirst(candidates);
      if (buffer) {
        const ext = detectImageFormat(buffer) ?? "jpg";
        const filename = `${randomBytes(12).toString("hex")}.${ext}`;
        await saveImage(filename, buffer);
        return filename;
      }
    }
  }

  const wikimediaQueries: string[] = [];
  if (english) wikimediaQueries.push(...buildVariants(english));
  wikimediaQueries.push(...buildVariants(query));
  const uniqueWikimedia = Array.from(new Set(wikimediaQueries));

  for (const q of uniqueWikimedia) {
    const candidates = await searchWikimedia(q);
    if (candidates.length > 0) {
      const buffer = await downloadFirst(candidates);
      if (buffer) {
        const ext = detectImageFormat(buffer) ?? "jpg";
        const filename = `${randomBytes(12).toString("hex")}.${ext}`;
        await saveImage(filename, buffer);
        return filename;
      }
    }
  }

  return null;
}
