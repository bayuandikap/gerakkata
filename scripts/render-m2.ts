/**
 * M2 proof: TTS per scene + real audio-driven timing + word-highlight subtitles
 * + FFmpeg audio mix (voice, ducked music, SFX slot) + final burn-in.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { burnSubtitles, mixAudio } from "../src/lib/media/ffmpeg";
import { generateWordHighlightAss } from "../src/lib/media/subtitles";
import { buildSceneTimeline, buildWordTimeline } from "../src/lib/media/timing";
import { renderComposition, renderSceneHtml } from "../src/lib/templates/render-html";
import { getTheme } from "../src/lib/templates/themes";
import { synthesizeWithFallback } from "../src/lib/tts";

const ROOT = process.cwd();
const WORK_DIR = "/tmp/gerakkata/m2-work";
const TEMP_FINAL = "/tmp/gerakkata/m2-test.mp4";
const OUTPUT = path.join(ROOT, "storage", "renders", "m2-test.mp4");

const WIDTH = 540;
const HEIGHT = 960;
const GAP_MS = 180;
const THEME = getTheme("clean");
const VOICE = "id-ID-GadisNeural";

const SCENES = [
  {
    narration: "Satu kalimat saja, lalu jadi cerita yang bergerak.",
    headline: "Satu kalimat, jadi cerita bergerak.",
    subheadline: "Suara, musik, dan teks yang sinkron.",
  },
  {
    narration: "Semua dibuat gratis dengan alat open source, tanpa layanan berbayar.",
    headline: "Semua gratis, semua lokal.",
    subheadline: "Tidak ada API berbayar. Tidak ada kartu kredit.",
  },
];

function concatVideos(inputs: string[], output: string): void {
  if (inputs.length === 0) throw new Error("No video segments to concatenate");
  if (inputs.length === 1) {
    fs.copyFileSync(inputs[0], output);
    return;
  }
  const args: string[] = ["-y", "-hide_banner", "-loglevel", "error"];
  for (const input of inputs) args.push("-i", input);
  const concatFilter = inputs.map((_, index) => `[${index}:v]`).join("") + `concat=n=${inputs.length}:v=1:a=0[v]`;
  args.push("-filter_complex", concatFilter, "-map", "[v]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-r", "30", output);
  execFileSync("ffmpeg", args);
}

async function main(): Promise<void> {
  fs.rmSync(WORK_DIR, { recursive: true, force: true });
  fs.mkdirSync(WORK_DIR, { recursive: true });
  fs.rmSync(TEMP_FINAL, { force: true });
  fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });

  console.log("[M2] Synthesizing speech for", SCENES.length, "scenes via edge-tts...");
  const synthesized = [];
  for (let i = 0; i < SCENES.length; i++) {
    const scene = SCENES[i];
    const result = await synthesizeWithFallback(
      { text: scene.narration, voice: VOICE, language: "id-ID" },
      "auto",
    );
    const audioPath = path.join(WORK_DIR, `voice-${i}.mp3`);
    fs.writeFileSync(audioPath, result.audio);
    synthesized.push({ ...result, audioPath, scene });
    console.log(
      `[M2] Scene ${i + 1}: ${result.durationMs} ms, ${result.wordTimings.length} words (${result.providerId})`,
    );
  }

  const timeline = buildSceneTimeline(
    synthesized.map((item) => ({ durationMs: item.durationMs })),
    GAP_MS,
  );
  const absoluteWords = buildWordTimeline(
    synthesized.map((item) => item.wordTimings),
    timeline.scenes,
  );

  const subtitlePath = path.join(WORK_DIR, "subtitles.ass");
  fs.writeFileSync(
    subtitlePath,
    generateWordHighlightAss({
      width: WIDTH,
      height: HEIGHT,
      words: absoluteWords,
      highlightColor: THEME.accent,
    }),
    "utf8",
  );

  console.log("[M2] Rendering scene visuals with HyperFrames (1 worker)...");
  const segments: string[] = [];
  for (let i = 0; i < synthesized.length; i++) {
    const item = synthesized[i];
    const timing = timeline.scenes[i];
    const sceneDir = path.join(WORK_DIR, `scene-${i}`);
    const segmentPath = path.join(WORK_DIR, `scene-${i}.mp4`);
    // Small padding covers partial frames without changing the audio-driven scene clock.
    const durationSec = (timing.durationMs + 60) / 1000;
    renderComposition({
      workingDir: sceneDir,
      html: renderSceneHtml({
        headline: item.scene.headline,
        subheadline: item.scene.subheadline,
        themeId: THEME.id,
        width: WIDTH,
        height: HEIGHT,
        durationSec,
      }),
      outputPath: segmentPath,
      width: WIDTH,
      height: HEIGHT,
      durationSec,
    });
    segments.push(segmentPath);
    if (i < synthesized.length - 1) {
      const gapPath = path.join(WORK_DIR, `gap-${i}.mp4`);
      execFileSync("ffmpeg", [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        `color=c=${THEME.bg.replace("#", "0x")}:s=${WIDTH}x${HEIGHT}:r=30:d=${GAP_MS / 1000}`,
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-pix_fmt",
        "yuv420p",
        gapPath,
      ]);
      segments.push(gapPath);
    }
  }

  const silentVideo = path.join(WORK_DIR, "video-silent.mp4");
  concatVideos(segments, silentVideo);

  const mixedAudio = path.join(WORK_DIR, "mixed.m4a");
  const musicFile = path.join(ROOT, "assets", "music", "gerakkata-ambient.mp3");
  console.log("[M2] Mixing voice + ducked music...");
  await mixAudio({
    voices: synthesized.map((item, i) => ({
      filePath: item.audioPath,
      startMs: timeline.scenes[i].startMs,
    })),
    musicFile: fs.existsSync(musicFile) ? musicFile : undefined,
    musicVolume: 0.18,
    totalDurationMs: timeline.totalDurationMs,
    outputPath: mixedAudio,
  });

  console.log("[M2] Burning word-highlight subtitles...");
  await burnSubtitles({
    videoPath: silentVideo,
    audioPath: mixedAudio,
    subtitlePath,
    outputPath: TEMP_FINAL,
  });

  fs.copyFileSync(TEMP_FINAL, OUTPUT);
  console.log(`[M2] Done: ${OUTPUT} (${(fs.statSync(OUTPUT).size / 1024).toFixed(1)} KB)`);
  execFileSync(
    "ffprobe",
    ["-hide_banner", "-show_entries", "format=duration,size:stream=width,height,codec_name", "-of", "compact", OUTPUT],
    { stdio: "inherit" },
  );
}

main().catch((error) => {
  console.error("[M2] Failed:", error);
  process.exit(1);
});
