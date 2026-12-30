import "dotenv/config";

const APP_URL = (process.env.APP_URL ?? "http://localhost:8080").replace(/\/$/, "");

async function call(action: string, params: Record<string, any> = {}): Promise<any> {
  const maxAttempts = 4;
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(`${APP_URL}/api/worker`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...params }),
      });
      if (res.ok) return res.json();
      const text = await res.text();
      // Retry server errors; client errors are final.
      if (res.status >= 500 && attempt < maxAttempts) {
        lastError = new Error(`Worker API ${action} failed: ${res.status} ${text}`);
        await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
        continue;
      }
      throw new Error(`Worker API ${action} failed: ${res.status} ${text}`);
    } catch (error) {
      lastError = error;
      if (attempt >= maxAttempts) break;
      await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
    }
  }
  throw (lastError instanceof Error ? lastError : new Error(String(lastError)));
}

export const httpDb = {
  async claimNextJob() {
    return call("claim");
  },
  async updateProgress(jobId: string, stage: string, progress: number, logs?: { lines: string[] }) {
    return call("progress", { jobId, stage, progress, logs });
  },
  async completeJob(jobId: string, outputPath: string) {
    return call("complete", { jobId, outputPath });
  },
  async failJob(jobId: string, message: string) {
    return call("fail", { jobId, message });
  },
  async assertRunning(jobId: string) {
    const res = await call("assert-running", { jobId });
    if (!res.running) throw new Error("JobCanceledError");
  },
  async updateScene(sceneId: string, data: { durationMs?: number; audioPath?: string; wordTimings?: any }) {
    return call("update-scene", { sceneId, ...data });
  },
  async resetStale() {
    return call("reset-stale");
  },
  async failStaleRunning(staleAfterMs?: number) {
    return call("fail-stale-running", { staleAfterMs });
  },
  async getJob(jobId: string) {
    return call("get-job", { jobId });
  },
  async getProject(projectId: string) {
    return call("get-project", { projectId });
  },
  async getScenes(projectId: string) {
    return call("get-scenes", { projectId });
  },
  async getPronunciations() {
    return call("get-pronunciations");
  },
};
