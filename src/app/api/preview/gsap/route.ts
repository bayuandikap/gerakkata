import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

let cached: string | null = null;

/** Serve the pinned local GSAP bundle to sandboxed preview iframes (no CDN). */
export async function GET() {
  if (cached === null) {
    const gsapPath = path.join(
      /* turbopackIgnore: true */ process.cwd(),
      "node_modules",
      "gsap",
      "dist",
      "gsap.min.js",
    );
    cached = fs.readFileSync(/* turbopackIgnore: true */ gsapPath, "utf8");
  }
  return new NextResponse(cached, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
