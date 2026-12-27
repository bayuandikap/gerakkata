import { getStyle, listStyles } from "../styles/registry";

/** Legacy-compatible theme view derived from the data-only style registry. */
export type ThemeId = string;

export interface Theme {
  id: string;
  label: string;
  bg: string;
  accent: string;
  text: string;
  /** Font stack used in HTML compositions and ASS subtitles. */
  font: string;
}

function toTheme(id: string): Theme {
  const style = getStyle(id);
  return {
    id: style.id,
    label: style.label,
    bg: style.colors.bg,
    accent: style.colors.accent,
    text: style.colors.text,
    font: style.fonts.heading,
  };
}

export const THEMES: Record<string, Theme> = Object.fromEntries(
  listStyles().map((style) => [style.id, toTheme(style.id)]),
);

export function getTheme(id: string): Theme {
  return toTheme(id);
}
