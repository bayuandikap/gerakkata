import type { StyleDefinition } from "../styles/schema";
import type { AbsoluteWordTiming } from "./timing";

export type SubtitleStyleOptions = StyleDefinition["subtitle"];

export interface AssSubtitleOptions {
  width: number;
  height: number;
  words: AbsoluteWordTiming[];
  /** Highlight color in #RRGGBB format. */
  highlightColor?: string;
  /** Style-registry subtitle look (font, colors, box, margins, case). */
  subtitleStyle?: SubtitleStyleOptions;
  maxLineChars?: number;
  maxWordsPerLine?: number;
}

function assTime(ms: number): string {
  const totalCentis = Math.max(0, Math.round(ms / 10));
  const centis = totalCentis % 100;
  const totalSeconds = Math.floor(totalCentis / 100);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const hours = Math.floor(totalSeconds / 3600);
  return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(centis).padStart(2, "0")}`;
}

function escapeAssText(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("{", "\\{").replaceAll("}", "\\}").replaceAll("\n", " ");
}

/** Convert #RRGGBB to ASS &HBBGGRR& color override. */
function hexToAssColor(hex: string): string {
  const clean = hex.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return "&H38BDFF&";
  const r = clean.slice(0, 2);
  const g = clean.slice(2, 4);
  const b = clean.slice(4, 6);
  return `&H${b}${g}${r}&`;
}

/** Convert #RRGGBB to the style-line format &H00BBGGRR (opaque). */
function hexToAssStyleColor(hex: string): string {
  const clean = hex.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return "&H00FFFFFF";
  const r = clean.slice(0, 2);
  const g = clean.slice(2, 4);
  const b = clean.slice(4, 6);
  return `&H00${b}${g}${r}`;
}

function chunkWords(words: AbsoluteWordTiming[], maxLineChars: number, maxWordsPerLine: number): AbsoluteWordTiming[][] {
  const lines: AbsoluteWordTiming[][] = [];
  let current: AbsoluteWordTiming[] = [];
  let length = 0;

  for (const word of words) {
    const previous = current[current.length - 1];
    const sceneChanged = previous && previous.sceneIndex !== word.sceneIndex;
    const largePause = previous && word.startMs - previous.endMs > 500;
    const nextLength = length + (current.length > 0 ? 1 : 0) + word.word.length;
    if (
      current.length > 0 &&
      (sceneChanged || largePause || nextLength > maxLineChars || current.length >= maxWordsPerLine)
    ) {
      lines.push(current);
      current = [];
      length = 0;
    }
    current.push(word);
    length += (current.length > 1 ? 1 : 0) + word.word.length;
  }
  if (current.length > 0) lines.push(current);
  return lines;
}

/**
 * Generate an ASS subtitle script with word-by-word highlighting.
 * The active word uses the style highlight color; surrounding words keep the
 * style-primary color. Font, box background, casing and margins come from the
 * style registry so every visual style renders distinct subtitles.
 */
export function generateWordHighlightAss(options: AssSubtitleOptions): string {
  const { width, height, words, subtitleStyle, maxLineChars, maxWordsPerLine } = options;
  const landscape = width > height;
  const style = subtitleStyle;

  const font = style?.font ?? "Noto Sans";
  const baseFontSize = style?.fontSize ?? 30;
  const primaryColor = style?.color ?? "#FFFFFF";
  const highlightColor = style?.highlight ?? options.highlightColor ?? "#38BDF8";
  const outlineColor = style?.outline ?? "#111820";
  const outlineWidthBase = style?.outlineWidth ?? 2;
  const bold = style?.bold ?? true;
  const italic = style?.italic ?? false;
  const uppercase = style?.uppercase ?? false;
  const letterSpacingBase = style?.letterSpacing ?? 0;
  const box = style?.box ?? false;

  // Portrait is designed at 540x960 (scale from width); landscape at 960x540
  // (scale from height), so 540p test and 1080p full renders share proportions.
  const scale = landscape ? height / 540 : width / 540;
  const fontSize = Math.round(baseFontSize * scale);
  const outline =
    outlineWidthBase <= 0 ? 0 : Math.max(1, Math.round(outlineWidthBase * scale));
  // Margin values in the registry are tuned for 540x960 (9:16) or 960x540
  // (16:9) and then scaled for the output resolution. Legacy (no style) values
  // keep the original 210/48 portrait/landscape and 36/64 horizontal margins.
  const baseMarginV = style
    ? (style.marginV * (landscape ? 48 : 210)) / 210
    : landscape
      ? 48
      : 210;
  const baseMarginH = style
    ? (style.marginH * (landscape ? 64 : 36)) / 36
    : landscape
      ? 64
      : 36;
  const scaledMarginV = Math.round(baseMarginV * scale);
  const scaledMarginH = Math.round(baseMarginH * scale);
  const spacing = Math.round(letterSpacingBase * scale * 10) / 10;

  const primaryAss = hexToAssStyleColor(primaryColor);
  const highlightAss = hexToAssColor(highlightColor);
  const outlineAss = hexToAssStyleColor(box ? outlineColor : outlineColor);
  const primaryReset = `{\\c${primaryAss}&\\b${bold ? 1 : 0}}`;

  const header = [
    "[Script Info]",
    "Title: GerakKata word-highlight subtitles",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Default,${font},${fontSize},${primaryAss},&H000000FF,${outlineAss},&H80000000,${bold ? -1 : 0},${italic ? -1 : 0},0,0,100,100,${spacing},0,${box ? 3 : 1},${outline},0,2,${scaledMarginH},${scaledMarginH},${scaledMarginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const lines = chunkWords(words, maxLineChars ?? (landscape ? 64 : 42), maxWordsPerLine ?? (landscape ? 10 : 7));
  const events: string[] = [];
  const display = (value: string) => (uppercase ? value.toUpperCase() : value);

  for (const line of lines) {
    const lineEnd = line[line.length - 1].endMs;
    for (let i = 0; i < line.length; i++) {
      const active = line[i];
      const startMs = active.startMs;
      const endMs = Math.min(lineEnd, i < line.length - 1 ? line[i + 1].startMs : active.endMs);
      if (endMs <= startMs) continue;
      const text = line
        .map((word, index) =>
          index === i
            ? `{\\c${highlightAss}\\b1}${escapeAssText(display(word.word))}${primaryReset}`
            : escapeAssText(display(word.word)),
        )
        .join(" ");
      events.push(`Dialogue: 0,${assTime(startMs)},${assTime(endMs)},Default,,0,0,0,,${text}`);
    }
  }

  return [...header, ...events, ""].join("\n");
}
