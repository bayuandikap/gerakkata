import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** Read the exact duration of an audio/video file in milliseconds using ffprobe. */
export async function probeDurationMs(filePath: string): Promise<number> {
  const { stdout } = await execFileAsync("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    filePath,
  ]);
  const seconds = Number.parseFloat(stdout.trim());
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new Error(`Could not probe duration of ${filePath}: ${stdout.trim()}`);
  }
  return Math.round(seconds * 1000);
}

export function probeDurationMsSync(filePath: string): number {
  const stdout = execFileSync(
    "ffprobe",
    ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", filePath],
    { encoding: "utf8" },
  );
  const seconds = Number.parseFloat(stdout.trim());
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new Error(`Could not probe duration of ${filePath}: ${stdout.trim()}`);
  }
  return Math.round(seconds * 1000);
}

export interface VoiceTrack {
  filePath: string;
  startMs: number;
}

export interface SfxTrack {
  filePath: string;
  startMs: number;
  volume?: number;
}

export interface MixAudioOptions {
  voices: VoiceTrack[];
  sfx?: SfxTrack[];
  musicFile?: string;
  musicVolume?: number;
  totalDurationMs: number;
  outputPath: string;
}

function toFilterPath(filePath: string): string {
  // FFmpeg filter values need escaping for ':' and "'".
  return filePath.replaceAll("\\", "\\\\").replaceAll(":", "\\:").replaceAll("'", "\\'");
}

function escapeFilterPath(filePath: string): string {
  return toFilterPath(filePath);
}

/**
 * Mix per-scene voice tracks at their timeline offsets, duck an optional music bed
 * against the voice bus, add optional SFX hits, and render a single stereo track.
 */
export async function mixAudio(options: MixAudioOptions): Promise<void> {
  const { voices, sfx = [], musicFile, musicVolume = 0.18, totalDurationMs, outputPath } = options;
  if (voices.length === 0 && !musicFile && sfx.length === 0) {
    throw new Error("mixAudio requires at least one audio input");
  }

  const args: string[] = ["-y", "-hide_banner", "-loglevel", "error"];
  for (const voice of voices) args.push("-i", voice.filePath);
  for (const effect of sfx) args.push("-i", effect.filePath);
  let musicIndex = -1;
  if (musicFile) {
    musicIndex = voices.length + sfx.length;
    args.push("-stream_loop", "-1", "-i", musicFile);
  }

  const durationSec = (totalDurationMs / 1000).toFixed(3);
  const filters: string[] = [];
  const voiceLabels: string[] = [];

  voices.forEach((voice, index) => {
    const delay = Math.max(0, Math.round(voice.startMs));
    const label = `v${index}`;
    filters.push(`[${index}:a]adelay=${delay}|${delay},aresample=48000,aformat=channel_layouts=stereo[${label}]`);
    voiceLabels.push(`[${label}]`);
  });

  let voiceBus = "";
  if (voiceLabels.length === 1) {
    voiceBus = voiceLabels[0];
  } else if (voiceLabels.length > 1) {
    voiceBus = "[voicebus]";
    filters.push(`${voiceLabels.join("")}amix=inputs=${voiceLabels.length}:duration=longest:normalize=0${voiceBus}`);
  }

  sfx.forEach((effect, index) => {
    const inputIndex = voices.length + index;
    const delay = Math.max(0, Math.round(effect.startMs));
    const gain = effect.volume ?? 0.5;
    filters.push(
      `[${inputIndex}:a]adelay=${delay}|${delay},aresample=48000,aformat=channel_layouts=stereo,volume=${gain}[s${index}]`,
    );
  });
  const sfxLabels = sfx.map((_, index) => `[s${index}]`);

  if (voiceBus && musicIndex >= 0) {
    // Music is ducked by the voice bus using sidechain compression.
    // Duplicate the voice bus so one branch feeds the final mix and the other
    // acts as the sidechain control input.
    filters.push(
      `${voiceBus}asplit=2[voicemix][voicesidechain]`,
      `[${musicIndex}:a]atrim=0:${durationSec},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=${musicVolume},afade=t=in:st=0:d=0.5,afade=t=out:st=${Math.max(0, totalDurationMs / 1000 - 1).toFixed(3)}:d=1[musicpre]`,
      `[musicpre][voicesidechain]sidechaincompress=threshold=0.025:ratio=5:attack=20:release=400:makeup=1[music]`,
    );
    const mixInputs = ["[voicemix]", "[music]", ...sfxLabels];
    filters.push(
      `${mixInputs.join("")}amix=inputs=${mixInputs.length}:duration=first:normalize=0,atrim=0:${durationSec},alimiter=limit=0.95[out]`,
    );
  } else if (musicIndex >= 0) {
    filters.push(
      `[${musicIndex}:a]atrim=0:${durationSec},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=${musicVolume},afade=t=in:st=0:d=0.5,afade=t=out:st=${Math.max(0, totalDurationMs / 1000 - 1).toFixed(3)}:d=1[music]`,
    );
    const mixInputs = ["[music]", ...sfxLabels];
    filters.push(
      `${mixInputs.join("")}amix=inputs=${mixInputs.length}:duration=first:normalize=0,atrim=0:${durationSec},alimiter=limit=0.95[out]`,
    );
  } else {
    const mixInputs = [...(voiceBus ? [voiceBus] : []), ...sfxLabels];
    filters.push(
      `${mixInputs.join("")}amix=inputs=${mixInputs.length}:duration=first:normalize=0,atrim=0:${durationSec},alimiter=limit=0.95[out]`,
    );
  }

  args.push("-filter_complex", filters.join(";"), "-map", "[out]", "-c:a", "aac", "-b:a", "160k", outputPath);
  await execFileAsync("ffmpeg", args);
}

export interface BurnSubtitlesOptions {
  videoPath: string;
  audioPath: string;
  subtitlePath: string;
  outputPath: string;
  crf?: number;
}

/** Burn ASS word-highlight subtitles into the video and mux the mixed audio. */
export async function burnSubtitles(options: BurnSubtitlesOptions): Promise<void> {
  const { videoPath, audioPath, subtitlePath, outputPath, crf = 20 } = options;
  await execFileAsync("ffmpeg", [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    videoPath,
    "-i",
    audioPath,
    "-vf",
    `ass=${escapeFilterPath(subtitlePath)}`,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    String(crf),
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-movflags",
    "+faststart",
    "-shortest",
    outputPath,
  ]);
}

/** Concatenate silent video segments sharing the same resolution and frame rate. */
export function concatVideos(inputs: string[], outputPath: string): void {
  if (inputs.length === 0) throw new Error("No video segments to concatenate");
  if (inputs.length === 1) {
    execFileSync("ffmpeg", [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      inputs[0],
      "-c",
      "copy",
      outputPath,
    ]);
    return;
  }
  const args: string[] = ["-y", "-hide_banner", "-loglevel", "error"];
  for (const input of inputs) args.push("-i", input);
  const filter = inputs.map((_, index) => `[${index}:v]`).join("") + `concat=n=${inputs.length}:v=1:a=0[v]`;
  args.push(
    "-filter_complex",
    filter,
    "-map",
    "[v]",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "20",
    "-pix_fmt",
    "yuv420p",
    "-r",
    "30",
    outputPath,
  );
  execFileSync("ffmpeg", args);
}

/** Create a solid-color silent gap segment between scenes. */
export function createGapVideo(color: string, width: number, height: number, durationMs: number, outputPath: string): void {
  execFileSync("ffmpeg", [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    `color=c=${color.replace("#", "0x")}:s=${width}x${height}:r=30:d=${(durationMs / 1000).toFixed(3)}`,
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-pix_fmt",
    "yuv420p",
    outputPath,
  ]);
}
