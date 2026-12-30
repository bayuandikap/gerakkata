import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Scene, SceneImage, SceneImageSource, Storyboard } from "../storyboard/schema";
import { getImagesDir, isValidImageFileName, resolveStoredImagePath, saveImage, storedImageExists } from "./storage";

export const IMAGE_USER_AGENT = "GerakKata/0.1 (self-hosted video generator; free image search)";

const OPENVERSE_ENDPOINT = "https://api.openverse.org/v1/images/";
const WIKIMEDIA_ENDPOINT = "https://commons.wikimedia.org/w/api.php";
const SEARCH_TIMEOUT_MS = 6_000;
const DOWNLOAD_TIMEOUT_MS = 8_000;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MIN_IMAGE_WIDTH = 500;
const MIN_IMAGE_HEIGHT = 350;

export interface ImageCandidate {
  provider: SceneImageSource;
  imageUrl: string;
  sourceUrl?: string;
  alt?: string;
  author?: string;
  license?: string;
  width?: number;
  height?: number;
}

export interface ResolveImageOptions {
  fetchImpl?: typeof fetch;
  imagesDir?: string;
  searchTimeoutMs?: number;
  downloadTimeoutMs?: number;
}

type FetchLike = typeof fetch;

function timeoutSignal(ms: number, external?: AbortSignal): AbortSignal {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(100, ms));
  if (external) {
    if (external.aborted) controller.abort();
    else external.addEventListener("abort", () => controller.abort(), { once: true });
  }
  // Keep the timer referenced so it is not collected early in some runtimes.
  void timer;
  return controller.signal;
}

function isHttpUrl(value: unknown): value is string {
  return typeof value === "string" && /^https?:\/\//i.test(value.trim());
}

function oneLine(value: string, max: number): string {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function stripHtml(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
  return text || undefined;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function normalizedDimensions(width: unknown, height: unknown): { width?: number; height?: number } {
  const w = typeof width === "number" && Number.isFinite(width) ? Math.round(width) : undefined;
  const h = typeof height === "number" && Number.isFinite(height) ? Math.round(height) : undefined;
  return { width: w, height: h };
}

function dimensionsAcceptable(candidate: ImageCandidate): boolean {
  if (candidate.width && candidate.width < MIN_IMAGE_WIDTH) return false;
  if (candidate.height && candidate.height < MIN_IMAGE_HEIGHT) return false;
  return true;
}

function urlLooksUnsupported(url: string): boolean {
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    return /\.(svg|gif|tiff?|bmp|ico)$/.test(pathname);
  } catch {
    return true;
  }
}

export function formatOpenverseLicense(license: unknown, version: unknown): string | undefined {
  if (typeof license !== "string" || !license.trim()) return undefined;
  const code = license.trim().toLowerCase();
  const ver = typeof version === "string" ? version.trim() : "";
  if (code === "cc0") return ver ? `CC0 ${ver}` : "CC0";
  const label = code
    .split("-")
    .map((part) => part.toUpperCase())
    .join("-");
  return `CC ${label}${ver ? ` ${ver}` : ""}`;
}

export function buildOpenverseUrl(query: string): string {
  const url = new URL(OPENVERSE_ENDPOINT);
  url.searchParams.set("q", query);
  url.searchParams.set("license_type", "commercial");
  url.searchParams.set("page_size", "8");
  url.searchParams.set("mature", "false");
  return url.toString();
}

export function buildWikimediaUrl(query: string): string {
  const url = new URL(WIKIMEDIA_ENDPOINT);
  url.searchParams.set("action", "query");
  url.searchParams.set("format", "json");
  url.searchParams.set("origin", "*");
  url.searchParams.set("generator", "search");
  url.searchParams.set("gsrsearch", `${query} filetype:bitmap`);
  url.searchParams.set("gsrnamespace", "6");
  url.searchParams.set("gsrlimit", "8");
  url.searchParams.set("prop", "imageinfo");
  url.searchParams.set("iiprop", "url|size|mime|extmetadata");
  url.searchParams.set("iiurlwidth", "1280");
  return url.toString();
}

const OPENVERSE_COMMERCIAL_LICENSES = new Set(["cc0", "by", "by-sa", "pdm"]);

export function parseOpenverseResponse(payload: unknown): ImageCandidate[] {
  const root = asRecord(payload);
  const results = root && Array.isArray(root.results) ? root.results : [];
  const candidates: ImageCandidate[] = [];
  for (const item of results) {
    const record = asRecord(item);
    if (!record) continue;
    const imageUrl = record.url;
    if (!isHttpUrl(imageUrl) || urlLooksUnsupported(imageUrl)) continue;
    const filetype = typeof record.filetype === "string" ? record.filetype.toLowerCase() : "";
    if (filetype && !/^image\/(jpeg|jpg|png|webp)$/.test(filetype)) continue;
    const licenseCode = typeof record.license === "string" ? record.license.trim().toLowerCase() : "";
    if (!licenseCode || !OPENVERSE_COMMERCIAL_LICENSES.has(licenseCode)) continue;
    const { width, height } = normalizedDimensions(record.width, record.height);
    const candidate: ImageCandidate = {
      provider: "openverse",
      imageUrl,
      sourceUrl: isHttpUrl(record.foreign_landing_url) ? record.foreign_landing_url : undefined,
      alt: typeof record.title === "string" ? oneLine(record.title, 160) || undefined : undefined,
      author: typeof record.creator === "string" ? oneLine(record.creator, 160) || undefined : undefined,
      license: formatOpenverseLicense(record.license, record.license_version),
      width,
      height,
    };
    if (!dimensionsAcceptable(candidate)) continue;
    candidates.push(candidate);
  }
  return candidates;
}

export function parseWikimediaResponse(payload: unknown): ImageCandidate[] {
  const root = asRecord(payload);
  if (root?.error) return [];
  const query = asRecord(root?.query);
  const pages = asRecord(query?.pages);
  if (!pages) return [];
  const ordered = Object.values(pages)
    .map((page) => asRecord(page))
    .filter((page): page is Record<string, unknown> => Boolean(page))
    .sort((a, b) => {
      const ai = typeof a.index === "number" ? a.index : 0;
      const bi = typeof b.index === "number" ? b.index : 0;
      return ai - bi;
    });

  const candidates: ImageCandidate[] = [];
  for (const page of ordered) {
    const infos = Array.isArray(page.imageinfo) ? page.imageinfo : [];
    const info = asRecord(infos[0]);
    if (!info) continue;
    const mime = typeof info.mime === "string" ? info.mime.toLowerCase() : "";
    if (mime && !/^image\/(jpeg|png|webp)$/.test(mime)) continue;
    const imageUrl = isHttpUrl(info.thumburl)
      ? info.thumburl
      : isHttpUrl(info.url)
        ? info.url
        : undefined;
    if (!imageUrl || urlLooksUnsupported(imageUrl)) continue;
    const metadata = asRecord(info.extmetadata);
    const metaValue = (key: string): unknown => {
      const entry = asRecord(metadata?.[key]);
      return entry?.value;
    };
    const title = typeof page.title === "string" ? page.title.replace(/^File:/i, "") : "";
    const description = stripHtml(metaValue("ImageDescription"));
    const { width, height } = normalizedDimensions(info.thumbwidth ?? info.width, info.thumbheight ?? info.height);
    const license = stripHtml(metaValue("LicenseShortName"))?.slice(0, 80);
    // Only keep Commons files with an explicit reusable license stamp.
    if (!license) continue;
    const candidate: ImageCandidate = {
      provider: "wikimedia",
      imageUrl,
      sourceUrl: isHttpUrl(info.descriptionurl)
        ? info.descriptionurl
        : isHttpUrl(info.canonicalurl)
          ? info.canonicalurl
          : undefined,
      alt: description ? oneLine(description, 160) : oneLine(title, 160) || undefined,
      author: stripHtml(metaValue("Artist"))?.slice(0, 160),
      license,
      width,
      height,
    };
    if (!dimensionsAcceptable(candidate)) continue;
    candidates.push(candidate);
  }
  return candidates;
}

async function searchOpenverse(
  query: string,
  fetchImpl: FetchLike,
  timeoutMs: number,
): Promise<ImageCandidate[]> {
  const response = await fetchImpl(buildOpenverseUrl(query), {
    headers: { Accept: "application/json", "User-Agent": IMAGE_USER_AGENT },
    signal: timeoutSignal(timeoutMs),
  });
  if (!response.ok) throw new Error(`Openverse error ${response.status}`);
  return parseOpenverseResponse(await response.json());
}

async function searchWikimedia(
  query: string,
  fetchImpl: FetchLike,
  timeoutMs: number,
): Promise<ImageCandidate[]> {
  const response = await fetchImpl(buildWikimediaUrl(query), {
    headers: { Accept: "application/json", "User-Agent": IMAGE_USER_AGENT },
    signal: timeoutSignal(timeoutMs),
  });
  if (!response.ok) throw new Error(`Wikimedia error ${response.status}`);
  return parseWikimediaResponse(await response.json());
}

export async function findTopicImage(
  query: string,
  options: ResolveImageOptions = {},
): Promise<ImageCandidate | null> {
  const cleaned = query.trim();
  if (!cleaned) return null;
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.searchTimeoutMs ?? SEARCH_TIMEOUT_MS;
  for (const search of [searchOpenverse, searchWikimedia]) {
    try {
      const candidates = await search(cleaned, fetchImpl, timeoutMs);
      if (candidates.length > 0) return candidates[0];
    } catch {
      // Try the next free provider; image fetch is best-effort.
    }
  }
  return null;
}

function extensionFromContentType(contentType: string): "jpg" | "png" | "webp" | null {
  if (contentType === "image/jpeg" || contentType === "image/jpg") return "jpg";
  if (contentType === "image/png") return "png";
  if (contentType === "image/webp") return "webp";
  return null;
}

function sniffImageExtension(bytes: Buffer): "jpg" | "png" | "webp" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png";
  }
  if (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "webp";
  }
  return null;
}

function extensionFromUrl(url: string): "jpg" | "png" | "webp" | null {
  try {
    const match = /\.(jpe?g|png|webp)$/i.exec(new URL(url).pathname);
    if (!match) return null;
    const ext = match[1].toLowerCase();
    return ext === "jpeg" ? "jpg" : (ext as "jpg" | "png" | "webp");
  } catch {
    return null;
  }
}

function compactImage(image: SceneImage): SceneImage {
  const output: SceneImage = { query: image.query };
  if (image.alt) output.alt = image.alt;
  if (image.fileName) output.fileName = image.fileName;
  if (image.source) output.source = image.source;
  if (image.sourceUrl) output.sourceUrl = image.sourceUrl;
  if (image.author) output.author = image.author;
  if (image.license) output.license = image.license;
  return output;
}

async function downloadCandidateImage(
  candidate: ImageCandidate,
  query: string,
  options: ResolveImageOptions,
): Promise<SceneImage> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const imagesDir = options.imagesDir ?? getImagesDir();
  const timeoutMs = options.downloadTimeoutMs ?? DOWNLOAD_TIMEOUT_MS;
  const response = await fetchImpl(candidate.imageUrl, {
    headers: { Accept: "image/jpeg,image/png,image/webp,*/*;q=0.5", "User-Agent": IMAGE_USER_AGENT },
    signal: timeoutSignal(timeoutMs),
  });
  if (!response.ok) throw new Error(`Image download error ${response.status}`);
  const contentType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (contentType && !contentType.startsWith("image/") && contentType !== "application/octet-stream") {
    throw new Error(`Unsupported image content type: ${contentType}`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 512) throw new Error("Downloaded image is too small");
  if (bytes.length > MAX_IMAGE_BYTES) throw new Error("Downloaded image is too large");
  const ext = sniffImageExtension(bytes) ?? extensionFromContentType(contentType) ?? extensionFromUrl(candidate.imageUrl);
  if (!ext) throw new Error(`Unsupported image content type: ${contentType || "unknown"}`);

  const fileName = `${crypto.createHash("sha256").update(candidate.imageUrl).digest("hex").slice(0, 24)}.${ext}`;
  const filePath = resolveStoredImagePath(fileName, imagesDir);
  if (!filePath) throw new Error("Invalid image file name");
  try {
    fs.mkdirSync(/* turbopackIgnore: true */ imagesDir, { recursive: true });
  } catch {
    // Cloudflare Workers have no persistent filesystem; R2 is used instead.
  }
  await saveImage(fileName, bytes, undefined, imagesDir);

  return compactImage({
    query: oneLine(query, 100) || "topic",
    alt: candidate.alt ? oneLine(candidate.alt, 160) : undefined,
    fileName,
    source: candidate.provider,
    sourceUrl: candidate.sourceUrl && isHttpUrl(candidate.sourceUrl) ? candidate.sourceUrl : undefined,
    author: candidate.author ? oneLine(candidate.author, 160) : undefined,
    license: candidate.license ? oneLine(candidate.license, 80) : undefined,
  });
}

/**
 * Search a free provider and store the first usable result locally. Failures
 * never block storyboard generation; the query is preserved for a later retry.
 */
export async function resolveSceneImage(query: string, options: ResolveImageOptions = {}): Promise<SceneImage> {
  const cleaned = oneLine(query, 100) || "topic";
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.searchTimeoutMs ?? SEARCH_TIMEOUT_MS;
  for (const search of [searchOpenverse, searchWikimedia]) {
    let candidates: ImageCandidate[] = [];
    try {
      candidates = await search(cleaned, fetchImpl, timeoutMs);
    } catch {
      continue;
    }
    for (const candidate of candidates.slice(0, 3)) {
      try {
        return await downloadCandidateImage(candidate, cleaned, options);
      } catch {
        // Try the next candidate or provider.
      }
    }
  }
  return { query: cleaned };
}

/** Choose a server-side fallback query when an older/LLM response omitted image.query. */
export function deriveSceneImageQuery(scene: Pick<Scene, "image" | "onScreenText" | "narration">, topic: string): string {
  const existing = scene.image?.query?.trim();
  if (existing) return oneLine(existing, 100);
  const strings: string[] = [];
  const collect = (value: unknown): void => {
    if (typeof value === "string") strings.push(value);
    else if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === "object") Object.values(value as Record<string, unknown>).forEach(collect);
  };
  collect(scene.onScreenText);
  const highlighted = strings.map((item) => item.trim()).find((item) => item.length > 0);
  const fallback = highlighted ?? scene.narration.trim().split(/\s+/).slice(0, 8).join(" ");
  return oneLine([fallback, topic].filter(Boolean).join(" "), 100) || "topic";
}

async function mapWithLimit<T, R>(items: T[], limit: number, task: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await task(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

async function collectTopicCandidates(
  query: string,
  fetchImpl: FetchLike,
  timeoutMs: number,
  limit: number,
): Promise<ImageCandidate[]> {
  const collected: ImageCandidate[] = [];
  const seen = new Set<string>();
  for (const search of [searchOpenverse, searchWikimedia]) {
    try {
      const candidates = await search(query, fetchImpl, timeoutMs);
      for (const candidate of candidates) {
        if (seen.has(candidate.imageUrl)) continue;
        seen.add(candidate.imageUrl);
        collected.push(candidate);
        if (collected.length >= limit) return collected;
      }
    } catch {
      // Try the next free provider; image fetch is best-effort.
    }
  }
  return collected;
}

export interface ResolveImageCandidatesOptions extends ResolveImageOptions {
  maxCandidates?: number;
}

/**
 * Search free providers and download several previewable candidates for a
 * query. Files are stored locally under their content-source hash so the
 * editor can preview them before choosing one for the scene/render.
 */
export async function resolveSceneImageCandidates(
  query: string,
  options: ResolveImageCandidatesOptions = {},
): Promise<SceneImage[]> {
  const cleaned = oneLine(query, 100) || "topic";
  const maxCandidates = Math.min(8, Math.max(1, Math.trunc(options.maxCandidates ?? 4)));
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.searchTimeoutMs ?? SEARCH_TIMEOUT_MS;
  const candidates = await collectTopicCandidates(cleaned, fetchImpl, timeoutMs, maxCandidates + 2);
  if (candidates.length === 0) return [];
  // Allow a couple of extra attempts so one failed download does not shrink the result set.
  const attempts = candidates.slice(0, Math.min(candidates.length, maxCandidates + 2));
  const downloaded = await mapWithLimit(attempts, 3, async (candidate) => {
    try {
      return await downloadCandidateImage(candidate, cleaned, options);
    } catch {
      return null;
    }
  });
  const results: SceneImage[] = [];
  const seenFiles = new Set<string>();
  for (const image of downloaded) {
    if (!image?.fileName || seenFiles.has(image.fileName)) continue;
    seenFiles.add(image.fileName);
    results.push(image);
    if (results.length >= maxCandidates) break;
  }
  return results;
}

export interface EnrichImagesOptions extends ResolveImageOptions {
  concurrency?: number;
}

/**
 * Ensure every scene has a topic image. Existing local files are reused;
 * missing images are resolved from the scene query (or a derived fallback).
 */
export async function enrichScenesWithImages(
  scenes: Scene[],
  topic: string,
  options: EnrichImagesOptions = {},
): Promise<Scene[]> {
  const imagesDir = options.imagesDir ?? getImagesDir();
  return mapWithLimit(scenes, options.concurrency ?? 3, async (scene) => {
    const query = deriveSceneImageQuery(scene, topic);
    const existingFile = scene.image?.fileName;
    if (isValidImageFileName(existingFile) && storedImageExists(existingFile, imagesDir)) {
      const existingImage = compactImage({ ...scene.image!, query });
      return { ...scene, image: existingImage };
    }
    const image = await resolveSceneImage(query, { ...options, imagesDir });
    return { ...scene, image };
  });
}

export async function enrichStoryboardImages(
  storyboard: Storyboard,
  options: EnrichImagesOptions = {},
): Promise<Storyboard> {
  const scenes = await enrichScenesWithImages(storyboard.scenes, storyboard.title, options);
  return { ...storyboard, scenes };
}

/** Resolve one scene image while keeping an already-downloaded file for the same query. */
export async function resolveSceneImageWithReuse(
  previous: SceneImage | undefined,
  query: string,
  options: ResolveImageOptions = {},
): Promise<SceneImage> {
  const cleaned = oneLine(query, 100) || "topic";
  const imagesDir = options.imagesDir ?? getImagesDir();
  if (
    previous &&
    previous.query === cleaned &&
    isValidImageFileName(previous.fileName) &&
    storedImageExists(previous.fileName, imagesDir)
  ) {
    return compactImage(previous);
  }
  return resolveSceneImage(cleaned, options);
}
