import fs from "node:fs";
import path from "node:path";
import type { StyleDefinition } from "./schema";

const root = () => process.cwd();

/** Resolve the music bed for a style's `musicMood`; falls back to the ambient bed. */
export function resolveMusicFileForStyle(style: Pick<StyleDefinition, "musicMood">): string | undefined {
  const candidates =
    style.musicMood === "ambient"
      ? ["assets/music/gerakkata-ambient.mp3", "assets/music/ambient.mp3"]
      : [`assets/music/${style.musicMood}.mp3`, "assets/music/gerakkata-ambient.mp3"];
  for (const candidate of candidates) {
    const file = path.join(root(), candidate);
    if (fs.existsSync(file)) return file;
  }
  return undefined;
}

/** Resolve an SFX cue inside the style's `sfxSet`, falling back to the default set. */
export function resolveSfxFileForStyle(
  style: Pick<StyleDefinition, "sfxSet">,
  cue: string,
): string | undefined {
  if (!cue || cue === "none") return undefined;
  const safeCue = cue.replace(/[^a-z0-9-]/gi, "");
  if (!safeCue) return undefined;
  const safeSet = style.sfxSet.replace(/[^a-z0-9-]/gi, "");
  const candidates = [
    ...(safeSet && safeSet !== "default" ? [`assets/sfx/${safeSet}/${safeCue}.mp3`] : []),
    `assets/sfx/${safeCue}.mp3`,
  ];
  for (const candidate of candidates) {
    const file = path.join(root(), candidate);
    if (fs.existsSync(file)) return file;
  }
  return undefined;
}
