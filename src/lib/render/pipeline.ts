import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";



import { JobCanceledError } from "../jobs/queue";
import { burnSubtitles, concatVideos, createGapVideo, mixAudio, type SfxTrack } from "../media/ffmpeg";
import { clampAudioVolume } from "../media/audio-settings";
import { getResolution, normalizeRenderQuality } from "../media/resolution";
import { generateWordHighlightAss } from "../media/subtitles";
import { buildSceneTimeline, buildWordTimeline, type WordTiming } from "../media/timing";
import { renderComposition } from "../templates/render-html";
import { fetchRelatedImage, resolveImagePath, writeFallbackImage } from "../media/images";
import { renderStoryboardSceneHtml } from "../templates/scene-html";
import { getStyle } from "../styles/registry";
import { resolveMusicFileForStyle, resolveSfxFileForStyle } from "../styles/assets";
import { clampSpeechSettings } from "../media/voice-settings";
import type { TTSProviderName } from "../tts";
import { synthesizeSceneSpeech } from "../tts";

import { storyboardFromDb } from "../storyboard/project";
import { enrichScenesWithImages } from "../images/resolve";
import { copySceneImageToWorkingDir } from "../images/storage";
import { createDrizzleAdapter, type RenderDbAdapter } from "./db-adapter";

const ROOT = process.cwd();
const TEMP_ROOT = "/tmp/gerakkata";

/** Resolve a local SFX file for the default set (kept for older callers). */
export function resolveSfxFile(cue: string): string | undefined {
  return resolveSfxFileForStyle({ sfxSet: "default" }, cue);
}

/**
 * Full render of one queued RenderJob: TTS per scene -> exact audio timeline ->
 * HyperFrames visuals (1 worker) -> FFmpeg mix + ASS word-highlight burn-in.
 * All intermediate files live under /tmp/gerakkata; only the final MP4 is copied
 * into $HOME/storage/renders.
 */
export async function processRenderJob(jobId: string, adapter?: RenderDbAdapter): Promise<string> {
  const db = adapter ?? createDrizzleAdapter();
  const job = await db.getJob(jobId);
  if (!job) throw new Error(`RenderJob not found: ${jobId}`);
  const project = await db.getProject(job.projectId);
  if (!project) throw new Error(`Project not found: ${job.projectId}`);
  const projectScenes = await db.getScenes(job.projectId);
  (project as any).scenes = projectScenes;

  const logs: string[] = [];
  let workDir: string | null = null;
  let copiedFinalPath: string | null = null;
  const log = async (stage: "tts" | "render_scenes" | "compose" | "finalize", progress: number, message: string) => {
    logs.push(message);
    const updated = await db.updateProgress(jobId, stage, progress, { lines: logs.slice(-20) });
    if (updated.count === 0) throw new JobCanceledError();
    console.log(`[worker] ${jobId} ${progress}% ${message}`);
  };

  try {
    let storyboard = storyboardFromDb(project, project.scenes);
    const quality = normalizeRenderQuality(job.quality);
    const aspectRatio = job.aspectRatio === "16:9" ? "16:9" : "9:16";
    const { width, height } = getResolution(aspectRatio, quality);
    const style = getStyle(project.style);
    const musicVolume = clampAudioVolume(project.musicVolume, 0.18);
    const sfxVolume = clampAudioVolume(project.sfxVolume, 0.45);
    const speech = clampSpeechSettings(project);
    const pronunciations = await db.getPronunciations();
    workDir = path.join(TEMP_ROOT, "jobs", jobId);
    fs.rmSync(workDir, { recursive: true, force: true });
    fs.mkdirSync(workDir, { recursive: true });

    const provider = (process.env.TTS_PROVIDER ?? "auto") as TTSProviderName;
    await log("tts", 4, "Menyiapkan gambar topik untuk tiap scene...");
    const enrichedScenes = await enrichScenesWithImages(storyboard.scenes, storyboard.title, {
      concurrency: 2,
      searchTimeoutMs: 4_000,
      downloadTimeoutMs: 6_000,
    });
    storyboard = { ...storyboard, scenes: enrichedScenes };
    for (let i = 0; i < enrichedScenes.length; i++) {
      const dbScene = project.scenes.find((item: any) => item.order === i);
      const image = enrichedScenes[i].image;
      if (dbScene && image && JSON.stringify(dbScene.image ?? null) !== JSON.stringify(image)) {
        await db.updateScene(dbScene.id, { image });
      }
    }
    await db.assertRunning(jobId);
    await log(
      "tts",
      8,
      `Memulai TTS (${provider}) untuk ${storyboard.scenes.length} scene di ${width}x${height} (${quality === "full" ? "Full HD" : "uji cepat"})...`,
    );

    const synthesized: Array<{
      audioPath: string;
      durationMs: number;
      wordTimings: WordTiming[];
      sceneIndex: number;
    }> = [];

    for (let i = 0; i < storyboard.scenes.length; i++) {
      const scene = storyboard.scenes[i];
      const result = await Promise.race([
        synthesizeSceneSpeech({
          text: scene.narration,
          voice: project.voice,
          language: project.language,
          ratePercent: speech.speechRate,
          pitchHz: speech.speechPitch,
          sentencePauseMs: speech.sentencePauseMs,
          pronunciations,
          preferred: provider,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`TTS timeout untuk scene ${i + 1}`)), 150_000),
        ),
      ]);
      await db.assertRunning(jobId);
      const audioPath = path.join(workDir, `voice-${i}.mp3`);
      fs.writeFileSync(audioPath, result.audio);
      const dbScene = project.scenes.find((item: any) => item.order === i);
      if (dbScene) {
        await db.updateScene(dbScene.id, {
          durationMs: result.durationMs,
          audioPath,
          wordTimings: result.wordTimings,
        });
      }
      synthesized.push({
        audioPath,
        durationMs: result.durationMs,
        wordTimings: result.wordTimings,
        sceneIndex: i,
      });
      const progress = 8 + Math.round((30 * (i + 1)) / storyboard.scenes.length);
      await log("tts", progress, `Scene ${i + 1}/${storyboard.scenes.length}: suara ${result.durationMs} ms, ${result.wordTimings.length} kata (${result.providerId})`);
    }

    const timeline = buildSceneTimeline(
      synthesized.map((item) => ({ durationMs: item.durationMs })),
      speech.scenePauseMs,
    );
    const absoluteWords = buildWordTimeline(
      synthesized.map((item) => item.wordTimings),
      timeline.scenes,
    );

    const subtitlePath = path.join(workDir, "subtitles.ass");
    fs.writeFileSync(
      subtitlePath,
      generateWordHighlightAss({
        width,
        height,
        words: absoluteWords,
        highlightColor: style.subtitle.highlight,
        subtitleStyle: style.subtitle,
      }),
      "utf8",
    );

    await log("render_scenes", 40, "Menggambar animasi tiap scene dengan HyperFrames (1 worker)...");
    const segments: string[] = [];
    for (let i = 0; i < storyboard.scenes.length; i++) {
      await db.assertRunning(jobId);
      const timing = timeline.scenes[i];
      const segmentPath = path.join(workDir, `scene-${i}.mp4`);
      const sceneDir = path.join(workDir, `scene-${i}`);
      fs.mkdirSync(sceneDir, { recursive: true });
      const imageSrc = copySceneImageToWorkingDir(storyboard.scenes[i].image, sceneDir);
      if (!imageSrc) {
        const sceneImageDest = path.join(sceneDir, "scene-image.jpg");
        const imageQuery = [
          storyboard.title,
          (storyboard.scenes[i].onScreenText as { headline?: string })?.headline,
          storyboard.scenes[i].narration?.slice(0, 80),
        ]
          .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
          .join(" ");
        const hasImage = await fetchRelatedImage(imageQuery, sceneImageDest);
        if (!hasImage) writeFallbackImage(sceneImageDest);
      }
      renderComposition({
        workingDir: sceneDir,
        html: renderStoryboardSceneHtml(storyboard.scenes[i], {
          width,
          height,
          durationSec: (timing.durationMs + 60) / 1000,
          imageSrc: imageSrc ?? "scene-image.jpg",
        }),
        outputPath: segmentPath,
        width,
        height,
        durationSec: (timing.durationMs + 60) / 1000,
        quality,
      });
      segments.push(segmentPath);
      if (i < storyboard.scenes.length - 1 && speech.scenePauseMs > 0) {
        const gapPath = path.join(workDir, `gap-${i}.mp4`);
        createGapVideo(style.colors.bg, width, height, speech.scenePauseMs, gapPath);
        segments.push(gapPath);
      }
      const progress = 40 + Math.round((35 * (i + 1)) / storyboard.scenes.length);
      await log("render_scenes", progress, `Animasi scene ${i + 1}/${storyboard.scenes.length} selesai (gambar dimuat).`);
    }

    await log(
      "compose",
      80,
      `Menggabungkan video, suara, musik (${Math.round(musicVolume * 100)}%), dan efek suara (${Math.round(sfxVolume * 100)}%)...`,
    );
    const silentVideo = path.join(workDir, "video-silent.mp4");
    concatVideos(segments, silentVideo);

    const sfx: SfxTrack[] = [];
    if (sfxVolume > 0) {
      storyboard.scenes.forEach((scene, i) => {
        const file = resolveSfxFileForStyle(style, scene.sfxCue);
        if (file) sfx.push({ filePath: file, startMs: timeline.scenes[i].startMs, volume: sfxVolume });
      });
    }
    const musicFile = resolveMusicFileForStyle(style);
    const mixedAudio = path.join(workDir, "mixed.m4a");
    await mixAudio({
      voices: synthesized.map((item, i) => ({ filePath: item.audioPath, startMs: timeline.scenes[i].startMs })),
      sfx,
      musicFile: musicVolume > 0 ? musicFile : undefined,
      musicVolume,
      totalDurationMs: timeline.totalDurationMs,
      outputPath: mixedAudio,
    });

    await log("finalize", 90, "Menyisipkan subtitle word-highlight ke MP4 akhir...");
    const tempFinal = path.join(workDir, "final.mp4");
    await burnSubtitles({
      videoPath: silentVideo,
      audioPath: mixedAudio,
      subtitlePath,
      outputPath: tempFinal,
    });

    await db.assertRunning(jobId);
    const filename = `${jobId}.mp4`;
    const rendersDir = path.join(ROOT, "storage", "renders");
    fs.mkdirSync(rendersDir, { recursive: true });
    const finalPath = path.join(rendersDir, filename);
    fs.copyFileSync(tempFinal, finalPath);
    copiedFinalPath = finalPath;

    const probe = execFileSync(
      "ffprobe",
      ["-v", "error", "-show_entries", "format=duration,size", "-of", "default=noprint_wrappers=1:nokey=1", finalPath],
      { encoding: "utf8" },
    ).trim();
    await log("finalize", 98, `MP4 siap (${(fs.statSync(finalPath).size / 1024).toFixed(1)} KB), probe: ${probe.replaceAll("\n", " / ")}`);
    await db.complete(jobId, filename);
    return filename;
  } catch (error) {
    const current = await db.getJobStatus(jobId).then(s => s ? { status: s } : null);
    if (error instanceof JobCanceledError || current?.status === "canceled") {
      // A canceled job must not leave a final MP4 behind or be marked failed.
      if (copiedFinalPath && current?.status !== "done") {
        fs.rmSync(copiedFinalPath, { force: true });
      }
      throw error instanceof JobCanceledError ? error : new JobCanceledError();
    }
    const message = error instanceof Error ? error.message : String(error);
    logs.push(`Gagal: ${message}`);
    await db.fail(jobId, message);
    throw error;
  } finally {
    if (workDir) fs.rmSync(workDir, { recursive: true, force: true });
  }
}
