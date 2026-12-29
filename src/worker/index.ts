import "dotenv/config";
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { claimNextJob, failStaleRunningJobs, JobCanceledError, resetStaleJobs } from "../lib/jobs/queue";
import { processRenderJob } from "../lib/render/pipeline";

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
  const reset = await resetStaleJobs();
  console.log(`[worker] Ready. Poll ${pollMs} ms, 1 job at a time. Reset ${reset.count} stale job(s).`);

  process.on("SIGINT", () => {
    running = false;
  });
  process.on("SIGTERM", () => {
    running = false;
  });

  let lastStaleCheck = 0;
  while (running) {
    try {
      const now = Date.now();
      if (now - lastStaleCheck >= pollMs) {
        const stale = await failStaleRunningJobs();
        if (stale > 0) console.log(`[worker] Failed ${stale} stale running job(s).`);
        lastStaleCheck = now;
      }
      const job = await claimNextJob();
      if (!job) {
        await sleep(pollMs);
        continue;
      }
      console.log(`[worker] Claimed job ${job.id} (project ${job.projectId})`);
      try {
        const filename = await processRenderJob(job.id);
        console.log(`[worker] Job ${job.id} done: ${filename}`);
      } catch (error) {
        if (error instanceof JobCanceledError) {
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
