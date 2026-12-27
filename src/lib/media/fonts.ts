import fs from "node:fs";
import path from "node:path";

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

/**
 * Write a minimal fontconfig file for user-installed fonts under HOME/.fonts.
 * Needed on rootless hosts where fontconfig has no system config and no fonts.
 */
export function writeUserFontConfig(home: string): string | undefined {
  const fontsDir = path.join(home, ".fonts");
  if (!fs.existsSync(fontsDir)) return undefined;
  const cacheDir = path.join(home, ".cache", "fontconfig");
  const outDir = path.join(home, ".cache", "gerakkata");
  const file = path.join(outDir, "fonts.conf");
  const xml = `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
  <dir>${escapeXml(fontsDir)}</dir>
  <cachedir>${escapeXml(cacheDir)}</cachedir>
</fontconfig>
`;
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.mkdirSync(outDir, { recursive: true });
    if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== xml) {
      fs.writeFileSync(file, xml, "utf8");
    }
    return file;
  } catch {
    return undefined;
  }
}

/**
 * Find a fontconfig config for Chrome and ffmpeg/libass. Keep the system
 * config when present; otherwise use FONTCONFIG_FILE or create a user config.
 */
export function resolveFontConfigPath(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (env.FONTCONFIG_FILE && fs.existsSync(env.FONTCONFIG_FILE)) return env.FONTCONFIG_FILE;
  if (fs.existsSync("/etc/fonts/fonts.conf")) return undefined;
  if (!env.HOME) return undefined;
  return writeUserFontConfig(env.HOME);
}

/** Set FONTCONFIG_FILE when a user-space font config is needed. */
export function withFontConfig(
  env: NodeJS.ProcessEnv,
  fontConfigPath: string | undefined = resolveFontConfigPath(env),
): NodeJS.ProcessEnv {
  if (!fontConfigPath || env.FONTCONFIG_FILE === fontConfigPath) return env;
  return { ...env, FONTCONFIG_FILE: fontConfigPath };
}
