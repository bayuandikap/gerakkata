import fs from "node:fs";
import path from "node:path";

/**
 * Delete final MP4 files belonging to a project. Only basename lookups inside
 * the renders directory are allowed so stored paths can never escape it.
 */
export function removeRenderFiles(
  outputPaths: Array<string | null | undefined>,
  rendersDir = path.join(process.cwd(), "storage", "renders"),
): string[] {
  const root = path.resolve(/* turbopackIgnore: true */ rendersDir);
  const removed: string[] = [];
  for (const outputPath of outputPaths) {
    if (!outputPath) continue;
    const candidate = path.resolve(/* turbopackIgnore: true */ root, path.basename(outputPath));
    if (!candidate.startsWith(`${root}${path.sep}`)) continue;
    if (!fs.existsSync(/* turbopackIgnore: true */ candidate)) continue;
    fs.rmSync(candidate, { force: true });
    removed.push(path.basename(candidate));
  }
  return removed;
}
