import fs from "node:fs";
import path from "node:path";
import { db } from "../db";
import { scenes } from "../db/schema";

export const IMAGE_FILE_PATTERN = /^[a-f0-9]{16,64}\.(jpg|jpeg|png|webp)$/;

const CONTENT_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

/** Directory holding downloaded scene images; tests can override with GERAKKATA_IMAGES_DIR. */
export function getImagesDir(override?: string): string {
  return override || process.env.GERAKKATA_IMAGES_DIR || path.join(process.cwd(), "storage", "images");
}

export function isValidImageFileName(fileName: unknown): fileName is string {
  return typeof fileName === "string" && IMAGE_FILE_PATTERN.test(fileName);
}

export function imagePublicUrl(fileName: string): string {
  return `/api/images/${encodeURIComponent(fileName)}`;
}

export function imageContentType(fileName: string): string {
  const ext = path.extname(fileName).slice(1).toLowerCase();
  return CONTENT_TYPES[ext] ?? "application/octet-stream";
}

/**
 * Resolve a stored image file name inside the images directory. Unsafe names
 * (paths, dot segments, unknown extensions) return null.
 */
export function resolveStoredImagePath(fileName: string, imagesDir = getImagesDir()): string | null {
  if (!isValidImageFileName(fileName)) return null;
  const root = path.resolve(/* turbopackIgnore: true */ imagesDir);
  const candidate = path.resolve(/* turbopackIgnore: true */ root, fileName);
  if (!candidate.startsWith(`${root}${path.sep}`)) return null;
  return candidate;
}

export function storedImageExists(fileName: string, imagesDir = getImagesDir()): boolean {
  const filePath = resolveStoredImagePath(fileName, imagesDir);
  return Boolean(filePath && fs.existsSync(/* turbopackIgnore: true */ filePath));
}

function referencedImageNames(sceneImages: Array<{ image: unknown }>): Set<string> {
  const names = new Set<string>();
  for (const scene of sceneImages) {
    if (!scene.image || typeof scene.image !== "object" || Array.isArray(scene.image)) continue;
    const fileName = (scene.image as Record<string, unknown>).fileName;
    if (typeof fileName === "string") names.add(fileName);
  }
  return names;
}

/**
 * Delete candidate image files that are no longer referenced by any scene.
 * Used after project delete/update so replaced images do not accumulate in storage.
 */
export async function removeUnreferencedImageFiles(
  candidateFileNames: Array<string | null | undefined>,
  dbInstance: any = db,
  imagesDir = getImagesDir(),
): Promise<string[]> {
  const candidates = Array.from(
    new Set(candidateFileNames.filter((name): name is string => isValidImageFileName(name))),
  );
  if (candidates.length === 0) return [];
  const remaining = await dbInstance.query.scenes.findMany({ columns: { image: true } });
  const referenced = referencedImageNames(remaining);
  const removed: string[] = [];
  for (const fileName of candidates) {
    if (referenced.has(fileName)) continue;
    const filePath = resolveStoredImagePath(fileName, imagesDir);
    if (!filePath || !fs.existsSync(/* turbopackIgnore: true */ filePath)) continue;
    fs.rmSync(/* turbopackIgnore: true */ filePath, { force: true });
    removed.push(fileName);
  }
  return removed;
}

/** Collect stored image file names from scene image JSON values. */
export function imageFileNameFrom(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const fileName = (value as Record<string, unknown>).fileName;
  return isValidImageFileName(fileName) ? fileName : null;
}

/**
 * Copy a stored scene image into a HyperFrames working directory and return
 * its local relative src ("./file.ext"). Returns undefined if the image is
 * absent or its file is missing, so renders still succeed without an image.
 */
export function copySceneImageToWorkingDir(
  image: unknown,
  workingDir: string,
  imagesDir = getImagesDir(),
): string | undefined {
  const fileName = imageFileNameFrom(image);
  if (!fileName) return undefined;
  const source = resolveStoredImagePath(fileName, imagesDir);
  if (!source || !fs.existsSync(/* turbopackIgnore: true */ source)) return undefined;
  fs.mkdirSync(/* turbopackIgnore: true */ workingDir, { recursive: true });
  const target = path.join(/* turbopackIgnore: true */ workingDir, fileName);
  fs.copyFileSync(/* turbopackIgnore: true */ source, /* turbopackIgnore: true */ target);
  return `./${fileName}`;
}
