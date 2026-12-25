import "dotenv/config";
import { claimNextJob, failStaleRunningJobs, JobCanceledError, resetStaleJobs } from "../lib/jobs/queue";
import { processRenderJob } from "../lib/render/pipeline";

const pollMs = Math.max(500, Number(process.env.WORKER_POLL_MS ?? 1500));
let running = true;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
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
