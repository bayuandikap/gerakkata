import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { probeDurationMs } from "../media/ffmpeg";
import { estimateWordTimings } from "../media/timing";
import type { TTSProvider, TTSRequest, TTSResult } from "./provider";

/**
 * Offline fallback TTS using Piper (MIT). No model is bundled to protect the
 * 5 GB $HOME budget; set PIPER_BIN and PIPER_MODEL to enable it.
 * Piper does not expose word boundaries, so timings are estimated by word length.
 */
export class PiperTTSProvider implements TTSProvider {
  readonly id = "piper";

  async synthesize(request: TTSRequest): Promise<TTSResult> {
    const binary = process.env.PIPER_BIN;
    const model = process.env.PIPER_MODEL;
    if (!binary || !model) {
      throw new Error(
        "Piper TTS is not configured. Set PIPER_BIN and PIPER_MODEL in .env (offline fallback).",
      );
    }

    const tempDir = await mkdtemp(join(tmpdir(), "gerakkata-piper-"));
    const wavPath = join(tempDir, "scene.wav");
    try {
      await new Promise<void>((resolve, reject) => {
        const child = spawn(binary, ["--model", model, "--output_file", wavPath], {
          stdio: ["pipe", "ignore", "pipe"],
        });
        let stderr = "";
        child.stderr.on("data", (chunk: Buffer) => {
          stderr += chunk.toString();
        });
        child.on("error", reject);
        child.on("close", (code) => {
          if (code === 0) resolve();
          else reject(new Error(`Piper exited with code ${code}: ${stderr.slice(-500)}`));
        });
        child.stdin.end(request.text);
      });

      // Convert Piper's WAV to MP3 with FFmpeg so the TTSProvider contract stays uniform.
      const { execFile } = await import("node:child_process");
      const { promisify } = await import("node:util");
      await promisify(execFile)("ffmpeg", [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        wavPath,
        "-c:a",
        "libmp3lame",
        "-b:a",
        "96k",
        `${tempDir}/scene.mp3`,
      ]);
      const audio = await readFile(`${tempDir}/scene.mp3`);
      const durationMs = await probeDurationMs(`${tempDir}/scene.mp3`);
      return {
        audio,
        format: "mp3",
        durationMs,
        wordTimings: estimateWordTimings(request.text, durationMs),
        providerId: this.id,
        voice: request.voice || "piper",
      };
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  }
}
