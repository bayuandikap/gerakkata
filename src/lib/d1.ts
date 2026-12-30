import { getCloudflareContext } from "@opennextjs/cloudflare";

export function getD1(): any | null {
  try {
    const ctx = getCloudflareContext({ async: false });
    return (ctx?.env as any)?.DB ?? null;
  } catch {
    // Not on Cloudflare Workers (local dev / Node.js).
  }
  // Fallback to the symbol used by the old db.ts.
  try {
    const sym = Symbol.for("__cloudflare-context__");
    const ctx = (globalThis as any)[sym];
    return ctx?.env?.DB ?? null;
  } catch {
    return null;
  }
}

export function getFilesBucket(): any | null {
  try {
    const ctx = getCloudflareContext({ async: false });
    return (ctx?.env as any)?.FILES ?? null;
  } catch {
    // ignore
  }
  try {
    const sym = Symbol.for("__cloudflare-context__");
    const ctx = (globalThis as any)[sym];
    return ctx?.env?.FILES ?? null;
  } catch {
    return null;
  }
}
