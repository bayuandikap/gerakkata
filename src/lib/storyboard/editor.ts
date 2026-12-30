import type { ProjectDto } from "../api/types";
import type { SceneImage } from "./schema";
import { DEFAULT_MUSIC_VOLUME, DEFAULT_SFX_VOLUME } from "../media/audio-settings";
import { DEFAULT_TONE } from "./tone";
import {
  DEFAULT_SCENE_PAUSE_MS,
  DEFAULT_SENTENCE_PAUSE_MS,
  DEFAULT_SPEECH_PITCH,
  DEFAULT_SPEECH_RATE,
} from "../media/voice-settings";

export interface EditableScene {
  key: string;
  templateId: string;
  narration: string;
  onScreenText: Record<string, unknown>;
  visualParams: Record<string, unknown>;
  sfxCue: string;
  image?: SceneImage;
}

export type SceneField =
  | { kind: "text"; key: string; label: string; max: number; multiline?: boolean; optional?: boolean }
  | { kind: "list"; key: string; label: string; min: number; max: number; maxLength: number; itemLabel: string };

export const TEMPLATE_FIELDS: Record<string, SceneField[]> = {
  "title-hook": [
    { kind: "text", key: "headline", label: "Judul utama", max: 80 },
    { kind: "text", key: "subheadline", label: "Subjudul", max: 120, optional: true },
  ],
  "bullet-list": [
    { kind: "text", key: "headline", label: "Judul utama", max: 80 },
    { kind: "list", key: "items", label: "Poin daftar", min: 2, max: 5, maxLength: 60, itemLabel: "poin" },
  ],
  "big-number": [
    { kind: "text", key: "headline", label: "Judul utama", max: 80 },
    { kind: "text", key: "number", label: "Angka besar", max: 16 },
    { kind: "text", key: "caption", label: "Keterangan angka", max: 80, optional: true },
  ],
  comparison: [
    { kind: "text", key: "headline", label: "Judul utama", max: 80 },
    { kind: "text", key: "leftLabel", label: "Label kiri", max: 40 },
    { kind: "text", key: "rightLabel", label: "Label kanan", max: 40 },
    { kind: "list", key: "leftPoints", label: "Poin kiri", min: 1, max: 3, maxLength: 50, itemLabel: "poin kiri" },
    { kind: "list", key: "rightPoints", label: "Poin kanan", min: 1, max: 3, maxLength: 50, itemLabel: "poin kanan" },
  ],
  timeline: [
    { kind: "text", key: "headline", label: "Judul utama", max: 80 },
    { kind: "list", key: "steps", label: "Urutan langkah", min: 2, max: 5, maxLength: 60, itemLabel: "langkah" },
  ],
  quote: [
    { kind: "text", key: "quote", label: "Kutipan", max: 160, multiline: true },
    { kind: "text", key: "author", label: "Penulis", max: 60, optional: true },
  ],
  outro: [
    { kind: "text", key: "headline", label: "Judul utama", max: 80 },
    { kind: "text", key: "cta", label: "Ajakan (CTA)", max: 80 },
  ],
};

export const TEMPLATE_DEFAULT_TEXT: Record<string, Record<string, unknown>> = {
  "title-hook": { headline: "Judul pembuka", subheadline: "Subjudul singkat" },
  "bullet-list": { headline: "Poin penting", items: ["Poin pertama", "Poin kedua"] },
  "big-number": { headline: "Angka penting", number: "26°C", caption: "Keterangan singkat" },
  comparison: {
    headline: "Sebelum vs sesudah",
    leftLabel: "Sebelum",
    rightLabel: "Sesudah",
    leftPoints: ["Poin kiri"],
    rightPoints: ["Poin kanan"],
  },
  timeline: { headline: "Urutan langkah", steps: ["Langkah pertama", "Langkah kedua"] },
  quote: { quote: "Kutipan singkat yang bermakna.", author: "GerakKata" },
  outro: { headline: "Mulai hari ini", cta: "Coba sekarang" },
};

export function cloneRecord(input: unknown): Record<string, unknown> {
  let value: unknown = input;
  if (typeof input === "string") {
    try {
      value = JSON.parse(input);
    } catch {
      return {};
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  try {
    return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function normalizeVisualParams(
  templateId: string,
  visualParams: unknown,
  theme: string,
): Record<string, unknown> {
  let params: unknown = visualParams ?? {};
  if (typeof visualParams === "string") {
    try {
      params = JSON.parse(visualParams);
    } catch {
      params = {};
    }
  }
  const record = params && typeof params === "object" ? (params as Record<string, unknown>) : {};
  if (templateId === "title-hook") {
    return { theme, layout: record.layout === "left" ? "left" : "center" };
  }
  return { theme };
}

export function toEditableScenes(project: ProjectDto): EditableScene[] {
  return project.scenes.map((scene, index) => ({
    key: `${project.id}-${index}`,
    templateId: scene.templateId,
    narration: scene.narration,
    onScreenText: cloneRecord(scene.onScreenText as Record<string, unknown>),
    visualParams: normalizeVisualParams(scene.templateId, scene.visualParams, project.style),
    sfxCue: scene.sfxCue,
    ...(scene.image ? { image: { ...scene.image } } : {}),
  }));
}

export function textValue(text: Record<string, unknown>, key: string): string {
  return typeof text[key] === "string" ? (text[key] as string) : "";
}

export function listValue(text: Record<string, unknown>, key: string): string[] {
  const value = text[key];
  return Array.isArray(value) ? value.map((item) => (typeof item === "string" ? item : String(item ?? ""))) : [];
}

export function newScene(theme: string): EditableScene {
  const templateId = "bullet-list";
  return {
    key: `new-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    templateId,
    narration: "Tambahkan narasi yang dibacakan untuk scene ini.",
    onScreenText: cloneRecord(TEMPLATE_DEFAULT_TEXT[templateId]),
    visualParams: normalizeVisualParams(templateId, {}, theme),
    sfxCue: "none",
  };
}

/** Deep-copy one draft scene so it can be inserted next to the original. */
export function duplicateEditableScene(scene: EditableScene): EditableScene {
  return {
    ...scene,
    key: `copy-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    onScreenText: cloneRecord(scene.onScreenText),
    visualParams: cloneRecord(scene.visualParams),
    ...(scene.image ? { image: { ...scene.image } } : {}),
  };
}

export function switchSceneTemplate(scene: EditableScene, templateId: string, theme: string): EditableScene {
  if (templateId === scene.templateId) return scene;
  const nextText = cloneRecord(TEMPLATE_DEFAULT_TEXT[templateId] ?? {});
  const previousHeadline = scene.onScreenText.headline;
  if (typeof previousHeadline === "string" && "headline" in nextText) {
    nextText.headline = previousHeadline;
  }
  return {
    ...scene,
    templateId,
    onScreenText: nextText,
    visualParams: normalizeVisualParams(templateId, scene.visualParams, theme),
    ...(scene.image ? { image: { ...scene.image } } : {}),
  };
}

export function validateEditable(projectTitle: string, scenes: EditableScene[]): string | null {
  if (!projectTitle.trim()) return "Judul proyek wajib diisi.";
  if (projectTitle.trim().length > 120) return "Judul proyek maksimal 120 karakter.";
  if (scenes.length < 2) return "Storyboard minimal berisi 2 scene.";
  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    const label = `Scene ${i + 1}`;
    const narration = scene.narration.trim();
    if (narration.length < 8) return `${label}: narasi minimal 8 karakter.`;
    if (narration.length > 700) return `${label}: narasi maksimal 700 karakter.`;
    if (scene.image) {
      const query = scene.image.query.trim();
      if (!query) return `${label}: kata kunci gambar wajib diisi.`;
      if (query.length > 100) return `${label}: kata kunci gambar maksimal 100 karakter.`;
    }
    for (const field of TEMPLATE_FIELDS[scene.templateId] ?? []) {
      if (field.kind === "text") {
        const value = textValue(scene.onScreenText, field.key).trim();
        if (!field.optional && value.length === 0) return `${label}: ${field.label} wajib diisi.`;
        if (value.length > field.max) return `${label}: ${field.label} maksimal ${field.max} karakter.`;
      } else {
        const items = listValue(scene.onScreenText, field.key).map((item) => item.trim());
        if (items.length < field.min) return `${label}: ${field.label} minimal ${field.min} item.`;
        if (items.length > field.max) return `${label}: ${field.label} maksimal ${field.max} item.`;
        if (items.some((item) => item.length === 0)) return `${label}: setiap ${field.itemLabel} wajib diisi.`;
        if (items.some((item) => item.length > field.maxLength)) {
          return `${label}: setiap ${field.itemLabel} maksimal ${field.maxLength} karakter.`;
        }
      }
    }
  }
  return null;
}

export interface StoryboardScenePayload {
  id: string;
  templateId: string;
  narration: string;
  onScreenText: Record<string, unknown>;
  visualParams: Record<string, unknown>;
  sfxCue: string;
  image?: SceneImage;
}

/** Build the PUT /api/projects/:id scene payload from the editor draft. */
export function buildScenePayload(editable: EditableScene[], theme: string): StoryboardScenePayload[] {
  return editable.map((scene, i) => ({
    id: `scene-${i + 1}`,
    templateId: scene.templateId,
    narration: scene.narration,
    onScreenText: scene.onScreenText,
    visualParams: normalizeVisualParams(scene.templateId, scene.visualParams, theme),
    sfxCue: scene.sfxCue,
    ...(scene.image ? { image: { ...scene.image } } : {}),
  }));
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, canonicalize(record[key])]),
    );
  }
  return value;
}

/** Stable JSON stringification so object key order never causes false dirty state. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

export interface DraftProjectSettings {
  musicVolume: number;
  sfxVolume: number;
  style: string;
  tone: string;
  aspectRatio: string;
  voice: string;
  speechRate: number;
  speechPitch: number;
  sentencePauseMs: number;
  scenePauseMs: number;
}

export function projectSignature(project: ProjectDto): string {
  return stableStringify({
    title: project.title,
    style: project.style,
    tone: project.tone ?? DEFAULT_TONE,
    aspectRatio: project.aspectRatio,
    voice: project.voice,
    musicVolume: project.musicVolume,
    sfxVolume: project.sfxVolume,
    speechRate: project.speechRate ?? DEFAULT_SPEECH_RATE,
    speechPitch: project.speechPitch ?? DEFAULT_SPEECH_PITCH,
    sentencePauseMs: project.sentencePauseMs ?? DEFAULT_SENTENCE_PAUSE_MS,
    scenePauseMs: project.scenePauseMs ?? DEFAULT_SCENE_PAUSE_MS,
    scenes: project.scenes.map((scene) => ({
      templateId: scene.templateId,
      narration: scene.narration,
      onScreenText: scene.onScreenText,
      visualParams: normalizeVisualParams(scene.templateId, scene.visualParams, project.style),
      sfxCue: scene.sfxCue,
      ...(scene.image ? { image: scene.image } : {}),
    })),
  });
}

export function draftSignature(
  title: string,
  editable: EditableScene[],
  settings: DraftProjectSettings,
): string {
  return stableStringify({
    title,
    style: settings.style,
    tone: settings.tone,
    aspectRatio: settings.aspectRatio,
    voice: settings.voice,
    musicVolume: settings.musicVolume,
    sfxVolume: settings.sfxVolume,
    speechRate: settings.speechRate,
    speechPitch: settings.speechPitch,
    sentencePauseMs: settings.sentencePauseMs,
    scenePauseMs: settings.scenePauseMs,
    scenes: buildScenePayload(editable, settings.style).map(({ id: _id, ...scene }) => scene),
  });
}

export function isDraftDirty(
  project: ProjectDto | null,
  title: string,
  editable: EditableScene[],
  settings?: Partial<DraftProjectSettings>,
): boolean {
  if (!project) return false;
  const resolved: DraftProjectSettings = {
    musicVolume: settings?.musicVolume ?? project.musicVolume,
    sfxVolume: settings?.sfxVolume ?? project.sfxVolume,
    style: settings?.style ?? project.style,
    tone: settings?.tone ?? project.tone ?? DEFAULT_TONE,
    aspectRatio: settings?.aspectRatio ?? project.aspectRatio,
    voice: settings?.voice ?? project.voice,
    speechRate: settings?.speechRate ?? project.speechRate ?? DEFAULT_SPEECH_RATE,
    speechPitch: settings?.speechPitch ?? project.speechPitch ?? DEFAULT_SPEECH_PITCH,
    sentencePauseMs: settings?.sentencePauseMs ?? project.sentencePauseMs ?? DEFAULT_SENTENCE_PAUSE_MS,
    scenePauseMs: settings?.scenePauseMs ?? project.scenePauseMs ?? DEFAULT_SCENE_PAUSE_MS,
  };
  return draftSignature(title, editable, resolved) !== projectSignature(project);
}
