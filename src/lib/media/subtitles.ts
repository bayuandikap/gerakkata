import type { AbsoluteWordTiming } from "./timing";

export interface AssSubtitleOptions {
  width: number;
  height: number;
  words: AbsoluteWordTiming[];
  /** Highlight color in #RRGGBB format. */
  highlightColor?: string;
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
 * The active word is styled in the theme accent color; surrounding words stay white.
 */
export function generateWordHighlightAss(options: AssSubtitleOptions): string {
  const {
    width,
    height,
    words,
    highlightColor = "#38BDF8",
    maxLineChars,
    maxWordsPerLine,
  } = options;
  const landscape = width > height;

  // Portrait is designed at 540x960 (scale from width); landscape at 960x540
  // (scale from height), so 540p test and 1080p full renders share proportions.
  const scale = landscape ? height / 540 : width / 540;
  const fontSize = Math.round(30 * scale);
  const outline = Math.max(1, Math.round(2 * scale));
  const marginV = Math.round((landscape ? 48 : 210) * scale);
  const marginL = Math.round((landscape ? 64 : 36) * scale);
  const marginR = Math.round((landscape ? 64 : 36) * scale);
  const accent = hexToAssColor(highlightColor);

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
    `Style: Default,Noto Sans,${fontSize},&H00FFFFFF,&H000000FF,&H00111820,&H80000000,-1,0,0,0,100,100,0,0,1,${outline},0,2,${marginL},${marginR},${marginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const lines = chunkWords(words, maxLineChars ?? (landscape ? 64 : 42), maxWordsPerLine ?? (landscape ? 10 : 7));
  const events: string[] = [];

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
            ? `{\\c${accent}\\b1}${escapeAssText(word.word)}{\\c&H00FFFFFF&\\b-1}`
            : escapeAssText(word.word),
        )
        .join(" ");
      events.push(`Dialogue: 0,${assTime(startMs)},${assTime(endMs)},Default,,0,0,0,,${text}`);
    }
  }

  return [...header, ...events, ""].join("\n");
}
