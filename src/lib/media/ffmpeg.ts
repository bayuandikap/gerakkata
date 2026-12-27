import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { withFontConfig } from "./fonts";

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

export interface MixGraphInputs {
  voices: Array<{ startMs: number }>;
  sfx: Array<{ startMs: number; volume?: number }>;
  hasMusic: boolean;
  musicVolume: number;
  totalDurationMs: number;
}

export interface MixGraph {
  filters: string[];
  outputLabel: string;
}

/** Voice normalization target: loudness-normalize speech before mixing/ducking. */
export const VOICE_LOUDNORM_FILTER = "loudnorm=I=-16:TP=-1.5:LRA=7";
export const MUSIC_DUCK_FILTER =
  "sidechaincompress=threshold=0.02:ratio=8:attack=15:release=350:makeup=1";

/**
 * Build the FFmpeg filter graph for the final mix: place per-scene voices on
 * the timeline, loudness-normalize the voice bus, duck the music under it with
 * sidechain compression, add SFX, limit the full mix.
 */
export function buildMixFilterGraph(inputs: MixGraphInputs): MixGraph {
  const { voices, sfx, hasMusic, musicVolume, totalDurationMs } = inputs;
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
    voiceBus = "[voiceprebus]";
    filters.push(`${voiceLabels.join("")}amix=inputs=${voiceLabels.length}:duration=longest:normalize=0${voiceBus}`);
  }
  if (voiceBus) {
    filters.push(`${voiceBus}${VOICE_LOUDNORM_FILTER},aresample=48000[voicebus]`);
    voiceBus = "[voicebus]";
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
  const musicIndex = voices.length + sfx.length;

  if (voiceBus && hasMusic) {
    // Duplicate the normalized voice bus: one branch feeds the mix, the other
    // is the sidechain key that ducks the music under the narration.
    filters.push(
      `${voiceBus}asplit=2[voicemix][voicesidechain]`,
      `[${musicIndex}:a]atrim=0:${durationSec},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=${musicVolume},afade=t=in:st=0:d=0.5,afade=t=out:st=${Math.max(0, totalDurationMs / 1000 - 1).toFixed(3)}:d=1[musicpre]`,
      `[musicpre][voicesidechain]${MUSIC_DUCK_FILTER}[music]`,
    );
    const mixInputs = ["[voicemix]", "[music]", ...sfxLabels];
    filters.push(
      `${mixInputs.join("")}amix=inputs=${mixInputs.length}:duration=first:normalize=0,atrim=0:${durationSec},alimiter=limit=0.95[out]`,
    );
  } else if (hasMusic) {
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
  return { filters, outputLabel: "[out]" };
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
  if (musicFile) {
    args.push("-stream_loop", "-1", "-i", musicFile);
  }

  const graph = buildMixFilterGraph({
    voices,
    sfx,
    hasMusic: Boolean(musicFile),
    musicVolume,
    totalDurationMs,
  });
  args.push(
    "-filter_complex",
    graph.filters.join(";"),
    "-map",
    graph.outputLabel,
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    outputPath,
  );
  await execFileAsync("ffmpeg", args);
}

/** Probe an audio stream's sample rate (Hz) with ffprobe. */
export async function probeSampleRate(filePath: string): Promise<number> {
  const { stdout } = await execFileAsync("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "a:0",
    "-show_entries",
    "stream=sample_rate",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    filePath,
  ]);
  const rate = Number.parseInt(stdout.trim(), 10);
  return Number.isFinite(rate) && rate > 0 ? rate : 24000;
}

/**
 * Apply speed and pitch controls to a voice buffer with FFmpeg. Used by
 * providers without native rate/pitch parameters (e.g. Google Translate TTS).
 * Pitch is expressed in Hz around a ~200 Hz speech reference for a gentle
 * timbre shift; atempo compensates so speed stays at the requested rate.
 */
export async function adjustVoiceAudio(
  inputPath: string,
  outputPath: string,
  options: { ratePercent?: number; pitchHz?: number },
): Promise<void> {
  const ratePercent = Math.max(-50, Math.min(50, options.ratePercent ?? 0));
  const pitchHz = Math.max(-50, Math.min(50, options.pitchHz ?? 0));
  if (ratePercent === 0 && pitchHz === 0) {
    execFileSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-i", inputPath, "-c:a", "libmp3lame", "-b:a", "96k", outputPath]);
    return;
  }
  const sampleRate = await probeSampleRate(inputPath);
  const pitchRatio = Math.max(0.8, Math.min(1.2, 1 + pitchHz / 200));
  const rateFactor = 1 + ratePercent / 100;
  const tempo = Math.max(0.5, Math.min(2, rateFactor / pitchRatio));
  const filters: string[] = [];
  if (pitchHz !== 0) {
    filters.push(`asetrate=${Math.round(sampleRate * pitchRatio)}`, `aresample=${sampleRate}`);
  }
  filters.push(`atempo=${tempo.toFixed(5)}`);
  await execFileAsync("ffmpeg", [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    inputPath,
    "-af",
    filters.join(","),
    "-c:a",
    "libmp3lame",
    "-b:a",
    "96k",
    outputPath,
  ]);
}

export interface AudioSegmentInput {
  filePath: string;
  pauseAfterMs?: number;
}

/** Concatenate MP3 segments with optional silent pauses between them. */
export async function concatenateAudioSegments(
  segments: AudioSegmentInput[],
  outputPath: string,
): Promise<void> {
  if (segments.length === 0) throw new Error("concatenateAudioSegments requires at least one segment");
  if (segments.length === 1 && !segments[0].pauseAfterMs) {
    execFileSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-i", segments[0].filePath, "-c:a", "libmp3lame", "-b:a", "96k", outputPath]);
    return;
  }
  const args: string[] = ["-y", "-hide_banner", "-loglevel", "error"];
  const filters: string[] = [];
  const labels: string[] = [];
  let inputIndex = 0;
  segments.forEach((segment, index) => {
    args.push("-i", segment.filePath);
    filters.push(`[${inputIndex}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=mono[a${inputIndex}]`);
    labels.push(`[a${inputIndex}]`);
    inputIndex += 1;
    const pauseMs = segment.pauseAfterMs ?? 0;
    if (index < segments.length - 1 && pauseMs > 0) {
      args.push("-f", "lavfi", "-t", (pauseMs / 1000).toFixed(3), "-i", "anullsrc=r=44100:cl=mono");
      filters.push(`[${inputIndex}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=mono[p${inputIndex}]`);
      labels.push(`[p${inputIndex}]`);
      inputIndex += 1;
    }
  });
  filters.push(`${labels.join("")}concat=n=${labels.length}:v=0:a=1[out]`);
  args.push("-filter_complex", filters.join(";"), "-map", "[out]", "-c:a", "libmp3lame", "-b:a", "96k", outputPath);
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
  await execFileAsync(
    "ffmpeg",
    [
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
    ],
    { env: withFontConfig(process.env) },
  );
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
