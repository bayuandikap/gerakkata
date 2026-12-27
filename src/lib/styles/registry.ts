import fs from "node:fs";
import path from "node:path";
import { StyleDefinitionSchema, type StyleCard, type StyleDefinition } from "./schema";

export const DEFAULT_STYLE_ID = "clean";
export const LEGACY_STYLE_IDS = ["clean", "bold", "calm"] as const;

let cache: StyleDefinition[] | null = null;

/** Allow tests to point the registry at a temporary data directory. */
export function stylesDataDir(): string {
  return process.env.GERAKKATA_STYLES_DIR || path.join(process.cwd(), "src", "lib", "styles", "data");
}

export function clearStyleCache(): void {
  cache = null;
}

function loadStylesUncached(): StyleDefinition[] {
  const dir = stylesDataDir();
  if (!fs.existsSync(/*turbopackIgnore: true*/ dir)) return [];
  const files = fs
    .readdirSync(/*turbopackIgnore: true*/ dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name)
    .sort();
  const styles: StyleDefinition[] = [];
  const seen = new Set<string>();
  for (const file of files) {
    const raw = JSON.parse(fs.readFileSync(path.join(/*turbopackIgnore: true*/ dir, file), "utf8")) as unknown;
    const style = StyleDefinitionSchema.parse(raw);
    if (seen.has(style.id)) throw new Error(`Duplicate style id "${style.id}" in ${file}`);
    seen.add(style.id);
    styles.push(style);
  }
  return styles.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
}

/** Load every validated style JSON file, sorted by registry order. */
export function listStyles(): StyleDefinition[] {
  if (!cache) cache = loadStylesUncached();
  return cache;
}

/** Resolve an unknown/missing id to the clean fallback. */
export function resolveStyleId(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_STYLE_ID;
  const id = value.trim().toLowerCase();
  return listStyles().some((style) => style.id === id) ? id : DEFAULT_STYLE_ID;
}

export function styleExists(value: unknown): boolean {
  return typeof value === "string" && listStyles().some((style) => style.id === value.trim().toLowerCase());
}

/** Return a style definition by id, falling back to clean for legacy/unknown ids. */
export function getStyle(value: unknown): StyleDefinition {
  const styles = listStyles();
  const id = resolveStyleId(value);
  const found = styles.find((style) => style.id === id) ?? styles.find((style) => style.id === DEFAULT_STYLE_ID);
  if (!found) {
    throw new Error("Style registry has no clean style definition.");
  }
  return found;
}

export type { StyleCard };

export function listStyleCards(): StyleCard[] {
  return listStyles().map((style) => ({
    id: style.id,
    label: style.label,
    category: style.category,
    description: style.description,
    tags: style.tags,
    previewUrl: `/styles/${style.id}.png`,
    previewAlt: `Pratinjau gaya ${style.label}`,
    colors: { bg: style.colors.bg, accent: style.colors.accent, text: style.colors.text },
  }));
}
