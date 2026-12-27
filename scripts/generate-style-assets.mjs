/**
 * Generate original CC0 background music beds and SFX sets for visual styles.
 * All sound is synthesized locally with FFmpeg lavfi sources (no samples, no
 * third-party audio). Re-run with: node scripts/generate-style-assets.mjs
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const musicDir = path.join(root, "assets", "music");
const sfxDir = path.join(root, "assets", "sfx");

function ffmpeg(args) {
  execFileSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...args], { stdio: "inherit" });
}

function renderTone(outputPath, expr, durationSec, filters = []) {
  const fadeOutStart = (durationSec * 0.35).toFixed(3);
  const fadeOutDur = (durationSec * 0.65).toFixed(3);
  ffmpeg([
    "-f", "lavfi", "-i", `aevalsrc=${expr}:s=44100:d=${durationSec.toFixed(3)}`,
    "-af", [...filters, `afade=t=out:st=${fadeOutStart}:d=${fadeOutDur}`, "volume=0.9"].join(","),
    "-ac", "1", "-c:a", "libmp3lame", "-b:a", "64k", outputPath,
  ]);
}

function renderNoise(outputPath, durationSec, band, filters = []) {
  ffmpeg([
    "-f", "lavfi", "-i", `anoisesrc=color=pink:amplitude=0.55:duration=${durationSec.toFixed(3)}:sample_rate=44100`,
    "-af", [`bandpass=f=${band}:width_type=q:w=1.2`, "afade=t=in:st=0:d=0.08", `afade=t=out:st=${(durationSec * 0.4).toFixed(3)}:d=${(durationSec * 0.6).toFixed(3)}`, "volume=0.8", ...filters].join(","),
    "-ac", "1", "-c:a", "libmp3lame", "-b:a", "64k", outputPath,
  ]);
}

const musicMoods = {
  acoustic: {
    expr: "0.16*sin(2*PI*196*t)*(0.65+0.35*sin(2*PI*0.5*t))+0.11*sin(2*PI*246.94*t)*(0.6+0.4*sin(2*PI*0.75*t))+0.08*sin(2*PI*329.63*t)*sin(2*PI*0.25*t)^2",
    filters: ["lowpass=f=1800"],
  },
  chalk: {
    expr: "0.14*sin(2*PI*130.81*t)+0.08*sin(2*PI*196*t)*(0.5+0.5*sin(2*PI*0.2*t))+0.05*sin(2*PI*523.25*t)*sin(2*PI*0.5*t)^4",
    filters: ["lowpass=f=1200"],
  },
  swiss: {
    expr: "0.13*sin(2*PI*110*t)*(0.5+0.5*sin(2*PI*2*t))+0.09*sin(2*PI*220*t)*sin(2*PI*1*t)^2+0.05*sin(2*PI*330*t)*sin(2*PI*4*t)^6",
    filters: ["lowpass=f=1600"],
  },
  riso: {
    expr: "0.13*sin(2*PI*261.63*t)*(0.6+0.4*sin(2*PI*1.5*t))+0.10*sin(2*PI*329.63*t)*(0.5+0.5*sin(2*PI*3*t))+0.08*sin(2*PI*392*t)*sin(2*PI*0.75*t)^2",
    filters: ["lowpass=f=2200"],
  },
  neon: {
    expr: "0.08*sin(2*PI*440*t+0.4*sin(2*PI*0.25*t))+0.07*sin(2*PI*659.25*t+0.3*sin(2*PI*0.5*t))+0.06*sin(2*PI*880*t)*sin(2*PI*2*t)^2",
    filters: ["highpass=f=120", "lowpass=f=4200"],
  },
  data: {
    expr: "0.12*sin(2*PI*293.66*t)*(0.5+0.5*sin(2*PI*1.5*t))+0.09*sin(2*PI*440*t)*sin(2*PI*3*t)^4+0.06*sin(2*PI*587.33*t)*sin(2*PI*0.75*t)^2",
    filters: ["lowpass=f=2000"],
  },
};

const sfxSets = {
  marker: { pop: 520, ding: 980, impact: 170, band: 1400, transition: 460 },
  chalk: { pop: 700, ding: 1320, impact: 130, band: 2600, transition: 600 },
  swiss: { pop: 440, ding: 660, impact: 95, band: 900, transition: 330 },
  riso: { pop: 880, ding: 1100, impact: 150, band: 2100, transition: 520 },
  neon: { pop: 1240, ding: 1568, impact: 65, band: 3400, transition: 420 },
  data: { pop: 660, ding: 880, impact: 110, band: 1200, transition: 380 },
};

fs.mkdirSync(musicDir, { recursive: true });
for (const [mood, spec] of Object.entries(musicMoods)) {
  const output = path.join(musicDir, `${mood}.mp3`);
  ffmpeg([
    "-f", "lavfi", "-i", `aevalsrc=${spec.expr}:s=44100:d=60`,
    "-af", spec.filters.join(","),
    "-ac", "1", "-c:a", "libmp3lame", "-b:a", "48k", output,
  ]);
  console.log("music", mood, (fs.statSync(output).size / 1024).toFixed(0) + " KB");
}

for (const [set, p] of Object.entries(sfxSets)) {
  const dir = path.join(sfxDir, set);
  fs.mkdirSync(dir, { recursive: true });
  renderTone(path.join(dir, "pop.mp3"), `0.7*sin(2*PI*(${p.pop}*t-${Math.round(p.pop * 0.4)}*t*t))*exp(-12*t)`, 0.24);
  renderTone(path.join(dir, "ding.mp3"), `0.45*sin(2*PI*${p.ding}*t)*exp(-5*t)+0.22*sin(2*PI*${Math.round(p.ding * 1.5)}*t)*exp(-6*t)`, 0.7);
  renderTone(path.join(dir, "impact.mp3"), `0.9*sin(2*PI*(${p.impact}*t-${Math.round(p.impact * 0.5)}*t*t))*exp(-6*t)`, 0.5);
  renderNoise(path.join(dir, "whoosh.mp3"), 0.55, p.band);
  renderTone(path.join(dir, "transition.mp3"), `0.4*sin(2*PI*(${p.transition}*t+${Math.round(p.transition * 0.8)}*t*t))*exp(-3*t)`, 0.7);
  console.log("sfx set", set);
}
