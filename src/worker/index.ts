import "dotenv/config";
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { createHttpAdapter } from "../lib/render/db-adapter";
import { processRenderJob } from "../lib/render/pipeline";
import { httpDb } from "./http-db";

const pollMs = Math.max(500, Number(process.env.WORKER_POLL_MS ?? 1500));
let running = true;

function ensureRenderDeps(): void {
  const home = process.env.HOME ?? "";
  const chromeLibs = path.join(home, ".cache", "gerakkata", "chrome-libs", "libglib-2.0.so.0");
  const script = path.join(process.cwd(), "scripts", "ensure-render-deps.sh");
  if (existsSync(chromeLibs) || !existsSync(script)) return;
  console.log("[worker] Chrome system libraries missing; restoring (this may take a minute)...");
  try {
    execSync(`bash "${script}"`, { stdio: "inherit" });
  } catch (error) {
    console.error("[worker] Failed to restore render deps:", error instanceof Error ? error.message : error);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  ensureRenderDeps();
  const adapter = createHttpAdapter();
  const reset = await httpDb.resetStale();
  console.log(`[worker] Ready. Poll ${pollMs} ms, 1 job at a time. Reset ${reset?.count ?? 0} stale job(s).`);

  process.on("SIGINT", () => { running = false; });
  process.on("SIGTERM", () => { running = false; });

  let lastStaleCheck = 0;
  while (running) {
    try {
      const now = Date.now();
      if (now - lastStaleCheck >= pollMs * 10) {
        const stale = await httpDb.failStaleRunning(10 * 60 * 1000);
        if (stale?.count > 0) console.log(`[worker] Failed ${stale.count} stale running job(s).`);
        lastStaleCheck = now;
      }
      const claim = await httpDb.claimNextJob();
      const job = claim?.job;
      if (!job) {
        await sleep(pollMs);
        continue;
      }
      console.log(`[worker] Claimed job ${job.id} (project ${job.projectId})`);
      try {
        const filename = await processRenderJob(job.id, adapter);
        console.log(`[worker] Job ${job.id} done: ${filename}`);
      } catch (error) {
        if (error instanceof Error && error.message === "JobCanceledError") {
          console.log(`[worker] Job ${job.id} canceled by user.`);
        } else {
          console.error(`[worker] Job ${job.id} failed:`, error instanceof Error ? error.message : error);
        }
      }
    } catch (error) {
      console.error("[worker] Queue error:", error instanceof Error ? error.message : error);
      await sleep(pollMs);
    }
  }
  console.log("[worker] Stopped.");
}

main().catch((error) => {
  console.error("[worker] Fatal:", error);
  process.exit(1);
});
