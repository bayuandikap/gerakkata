export type ThemeId = "clean" | "bold" | "calm";

export interface Theme {
  id: ThemeId;
  label: string;
  bg: string;
  accent: string;
  text: string;
  /** Font stack used in HTML compositions and ASS subtitles. */
  font: string;
}

export const THEMES: Record<ThemeId, Theme> = {
  clean: {
    id: "clean",
    label: "Bersih",
    bg: "#0F172A",
    accent: "#38BDF8",
    text: "#F8FAFC",
    font: "Noto Sans",
  },
  bold: {
    id: "bold",
    label: "Berani",
    bg: "#1A0B2E",
    accent: "#FBBF24",
    text: "#FFF7ED",
    font: "Noto Sans",
  },
  calm: {
    id: "calm",
    label: "Tenang",
    bg: "#0B2924",
    accent: "#5EEAD4",
    text: "#ECFDF5",
    font: "Noto Sans",
  },
};

export function getTheme(id: string): Theme {
  return THEMES[id as ThemeId] ?? THEMES.clean;
}
