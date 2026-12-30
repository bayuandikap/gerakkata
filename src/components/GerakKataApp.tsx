"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { JobDto, ProjectDto, SceneImageDto } from "../lib/api/types";
import { DEFAULT_MUSIC_VOLUME, DEFAULT_SFX_VOLUME } from "../lib/media/audio-settings";
import {
  DEFAULT_SCENE_PAUSE_MS,
  DEFAULT_SENTENCE_PAUSE_MS,
  DEFAULT_SPEECH_PITCH,
  DEFAULT_SPEECH_RATE,
  MAX_SCENE_PAUSE_MS,
  MAX_SENTENCE_PAUSE_MS,
  MAX_SPEECH_PITCH,
  MAX_SPEECH_RATE,
  MIN_SCENE_PAUSE_MS,
  MIN_SENTENCE_PAUSE_MS,
  MIN_SPEECH_PITCH,
  MIN_SPEECH_RATE,
} from "../lib/media/voice-settings";
import type { PronunciationEntry } from "../lib/tts/normalize";
import { VOICE_OPTIONS, voiceDescription } from "../lib/tts/voices";
import { DEFAULT_TONE, TONE_META, TONE_OPTIONS, type Tone } from "../lib/storyboard/tone";
import {
  TEMPLATE_FIELDS,
  buildScenePayload,
  duplicateEditableScene,
  isDraftDirty,
  listValue,
  newScene,
  switchSceneTemplate,
  textValue,
  toEditableScenes,
  validateEditable,
  type EditableScene,
  type SceneField,
} from "../lib/storyboard/editor";
import StylePicker from "./StylePicker";
import ScenePreview from "./ScenePreview";
import type { StyleCard } from "../lib/styles/schema";

const DURATIONS = [30, 60, 90] as const;
const FALLBACK_STYLES: StyleCard[] = [
  {
    id: "clean",
    label: "Bersih",
    category: "Klasik",
    description: "Gelap biru, rapi, dan fokus.",
    tags: ["biru", "minimal"],
    previewUrl: "/styles/clean.png",
    previewAlt: "Pratinjau gaya Bersih",
    colors: { bg: "#0F172A", accent: "#38BDF8", text: "#F8FAFC" },
  },
  {
    id: "bold",
    label: "Berani",
    category: "Klasik",
    description: "Ungu pekat dengan aksen kuning.",
    tags: ["ungu", "kontras"],
    previewUrl: "/styles/bold.png",
    previewAlt: "Pratinjau gaya Berani",
    colors: { bg: "#1A0B2E", accent: "#FBBF24", text: "#FFF7ED" },
  },
  {
    id: "calm",
    label: "Tenang",
    category: "Klasik",
    description: "Hijau toska lembut dan gerak pelan.",
    tags: ["hijau", "lembut"],
    previewUrl: "/styles/calm.png",
    previewAlt: "Pratinjau gaya Tenang",
    colors: { bg: "#0B2924", accent: "#5EEAD4", text: "#ECFDF5" },
  },
];

function styleLabel(styles: StyleCard[], id: string): string {
  return styles.find((item) => item.id === id)?.label ?? id;
}
const SFX_CUES = ["none", "pop", "whoosh", "ding", "impact", "transition"] as const;
const TEMPLATE_LABELS: Record<string, string> = {
  "title-hook": "Judul pembuka",
  "bullet-list": "Daftar poin",
  "big-number": "Angka besar",
  comparison: "Perbandingan",
  timeline: "Urutan langkah",
  quote: "Kutipan",
  outro: "Penutup",
};
const SFX_LABELS: Record<string, string> = {
  none: "Tanpa efek",
  pop: "Pop",
  whoosh: "Whoosh",
  ding: "Ding",
  impact: "Impact",
  transition: "Transisi",
};
const STAGE_LABELS: Record<string, string> = {
  queued: "Menunggu worker...",
  tts: "Membuat suara narasi...",
  render_scenes: "Menggambar animasi...",
  compose: "Menggabungkan audio & subtitle...",
  finalize: "Menyelesaikan MP4...",
  done: "Video siap",
  failed: "Render gagal",
  canceled: "Render dibatalkan",
};
const PROJECT_STATUS_LABELS: Record<string, string> = {
  draft: "Draf",
  rendering: "Diproses",
  done: "Selesai",
  failed: "Gagal",
};
const QUALITY_LABELS: Record<string, string> = {
  test: "Uji cepat",
  full: "Full HD",
};

function resolutionFor(aspectRatio: string, quality: string): string {
  const landscape = aspectRatio === "16:9";
  if (quality === "full") return landscape ? "1920×1080" : "1080×1920";
  return landscape ? "960×540" : "540×960";
}

interface ImageSearchState {
  sceneKey: string;
  query: string;
  candidates: SceneImageDto[];
}

interface ImageLightboxState {
  image: SceneImageDto;
  sceneIndex: number | null;
}

function discardCandidateFiles(images: SceneImageDto[]) {
  const fileNames = images
    .map((image) => image.fileName)
    .filter((name): name is string => typeof name === "string" && name.length > 0);
  if (fileNames.length === 0) return;
  void fetch("/api/images/discard", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileNames }),
    keepalive: true,
  }).catch(() => undefined);
}

interface FormState {
  inputText: string;
  durationSec: number;
  aspectRatio: "9:16" | "16:9";
  style: string;
  tone: Tone;
  voice: string;
}

type ApiInit = RequestInit & { timeoutMs?: number };

async function apiFetch<T>(url: string, init?: ApiInit): Promise<T> {
  const { timeoutMs = 120_000, ...requestInit } = init ?? {};
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(url, {
      cache: "no-store",
      ...requestInit,
      headers: { "Content-Type": "application/json", ...(requestInit.headers ?? {}) },
      signal: controller.signal,
    });
  } catch (err) {
    if (controller.signal.aborted) {
      throw new Error("Server tidak merespons (waktu habis). Coba lagi.");
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
  const data = (await response.json().catch(() => ({}))) as {
    error?: string;
    issues?: string[];
  } & T;
  if (!response.ok) {
    const detail = data.issues?.length ? ` (${data.issues.join("; ")})` : "";
    throw new Error(`${data.error ?? `Permintaan gagal (${response.status})`}${detail}`);
  }
  return data;
}

function withJob(project: ProjectDto, job: JobDto): ProjectDto {
  const exists = project.recentJobs.some((item) => item.id === job.id);
  const recentJobs = exists
    ? project.recentJobs.map((item) => (item.id === job.id ? job : item))
    : [job, ...project.recentJobs].slice(0, 5);
  return { ...project, latestJob: recentJobs[0] ?? job, recentJobs };
}

function formatJobTime(iso: string | null): string {
  if (!iso) return "-";
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function GerakKataApp() {
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const searchRef = useRef("");
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [styles, setStyles] = useState<StyleCard[]>(FALLBACK_STYLES);
  const [active, setActive] = useState<ProjectDto | null>(null);
  const [editable, setEditable] = useState<EditableScene[]>([]);
  const [title, setTitle] = useState("");
  const [style, setStyle] = useState<string>("clean");
  const [tone, setTone] = useState<Tone>(DEFAULT_TONE);
  const [aspectRatio, setAspectRatio] = useState<FormState["aspectRatio"]>("9:16");
  const [voice, setVoice] = useState<string>("id-ID-GadisNeural");
  const [speechRate, setSpeechRate] = useState(DEFAULT_SPEECH_RATE);
  const [speechPitch, setSpeechPitch] = useState(DEFAULT_SPEECH_PITCH);
  const [sentencePauseMs, setSentencePauseMs] = useState(DEFAULT_SENTENCE_PAUSE_MS);
  const [scenePauseMs, setScenePauseMs] = useState(DEFAULT_SCENE_PAUSE_MS);
  const [musicVolume, setMusicVolume] = useState(DEFAULT_MUSIC_VOLUME);
  const [sfxVolume, setSfxVolume] = useState(DEFAULT_SFX_VOLUME);
  const [pronunciations, setPronunciations] = useState<PronunciationEntry[]>([]);
  const [pronunciationBusy, setPronunciationBusy] = useState(false);
  const [pronunciationNote, setPronunciationNote] = useState<string | null>(null);
  const [sampleVoiceBusy, setSampleVoiceBusy] = useState<string | null>(null);
  const [regeneratingKey, setRegeneratingKey] = useState<string | null>(null);
  const [imageBusyKey, setImageBusyKey] = useState<string | null>(null);
  const [imageSearch, setImageSearch] = useState<ImageSearchState | null>(null);
  const [imageLightbox, setImageLightbox] = useState<ImageLightboxState | null>(null);
  const imageSearchRef = useRef<ImageSearchState | null>(null);
  const sampleAudioRef = useRef<HTMLAudioElement | null>(null);
  const sampleUrlRef = useRef<string | null>(null);
  const [form, setForm] = useState<FormState>({
    inputText: "",
    durationSec: 60,
    aspectRatio: "9:16",
    style: "clean",
    tone: DEFAULT_TONE,
    voice: "id-ID-GadisNeural",
  });
  const [busy, setBusy] = useState<
    "create" | "save" | "render" | "cancel" | "delete" | "duplicate" | "export" | "import" | null
  >(null);
  const [renderQuality, setRenderQuality] = useState<"test" | "full">("test");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [health, setHealth] = useState<{ queued: number; running: number } | null>(null);
  const dirty = isDraftDirty(active, title, editable, {
    musicVolume,
    sfxVolume,
    style,
    tone,
    aspectRatio,
    voice,
    speechRate,
    speechPitch,
    sentencePauseMs,
    scenePauseMs,
  });

  const fetchProjects = useCallback(async (query = "") => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    const queryString = params.toString();
    const data = await apiFetch<{ projects: ProjectDto[] }>(
      queryString ? `/api/projects?${queryString}` : "/api/projects",
    );
    return data.projects;
  }, []);

  const refreshProjects = useCallback(async () => {
    const list = await fetchProjects(searchRef.current);
    setProjects(list);
    return list;
  }, [fetchProjects]);

  const selectProject = useCallback((project: ProjectDto) => {
    const pendingImages = imageSearchRef.current;
    if (pendingImages) discardCandidateFiles(pendingImages.candidates);
    imageSearchRef.current = null;
    setImageSearch(null);
    setImageLightbox(null);
    setActive(project);
    setEditable(toEditableScenes(project));
    setTitle(project.title);
    setStyle(project.style);
    setTone((project.tone ?? DEFAULT_TONE) as Tone);
    setAspectRatio(project.aspectRatio as FormState["aspectRatio"]);
    setVoice(project.voice);
    setSpeechRate(project.speechRate ?? DEFAULT_SPEECH_RATE);
    setSpeechPitch(project.speechPitch ?? DEFAULT_SPEECH_PITCH);
    setSentencePauseMs(project.sentencePauseMs ?? DEFAULT_SENTENCE_PAUSE_MS);
    setScenePauseMs(project.scenePauseMs ?? DEFAULT_SCENE_PAUSE_MS);
    setMusicVolume(project.musicVolume ?? DEFAULT_MUSIC_VOLUME);
    setSfxVolume(project.sfxVolume ?? DEFAULT_SFX_VOLUME);
    setError(null);
    setNotice(null);
  }, []);

  // Load data-only style cards (previews are pre-rendered static PNG files).
  useEffect(() => {
    fetch("/api/styles", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("Gagal memuat gaya visual."))))
      .then((data: { styles?: StyleCard[] }) => {
        if (Array.isArray(data.styles) && data.styles.length > 0) setStyles(data.styles);
      })
      .catch(() => {
        // Keep the three legacy fallback cards so the app stays usable offline.
      });
  }, []);

  useEffect(() => {
    fetchProjects("").then((list) => {
      setProjects(list);
      if (list.length > 0) selectProject(list[0]);
    }).catch((err: Error) => setError(err.message));
  }, [fetchProjects, selectProject]);

  // Load the editable pronunciation dictionary (seeded with defaults server-side).
  useEffect(() => {
    fetch("/api/settings/pronunciations", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("Gagal memuat kamus pengucapan."))))
      .then((data: { entries?: PronunciationEntry[] }) => {
        if (Array.isArray(data.entries)) setPronunciations(data.entries);
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  // Server-side project search keeps older projects reachable beyond the recent list.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      fetchProjects(searchRef.current)
        .then((list) => setProjects(list))
        .catch((err: Error) => setError(err.message));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery, fetchProjects]);

  useEffect(() => {
    imageSearchRef.current = imageSearch;
  }, [imageSearch]);

  useEffect(
    () => () => {
      const pendingImages = imageSearchRef.current;
      if (pendingImages) discardCandidateFiles(pendingImages.candidates);
    },
    [],
  );

  useEffect(() => {
    if (imageSearch && !editable.some((scene) => scene.key === imageSearch.sceneKey)) {
      discardCandidateFiles(imageSearch.candidates);
      imageSearchRef.current = null;
      setImageSearch(null);
      setImageLightbox(null);
    }
  }, [editable, imageSearch]);

  useEffect(() => {
    if (!imageLightbox) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setImageLightbox(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [imageLightbox]);

  useEffect(() => {
    if (!dirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [dirty]);

  // Keep the queue badge fresh while jobs are created or processed elsewhere.
  useEffect(() => {
    let alive = true;
    async function loadHealth() {
      try {
        const response = await fetch("/api/health", { cache: "no-store" });
        const data = await response.json();
        if (alive) setHealth({ queued: data.queued, running: data.running });
      } catch {
        // Badge is best-effort; keep the last known value.
      }
    }
    loadHealth();
    const timer = window.setInterval(loadHealth, 5000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  // Poll the active job while queued or running. Schedule the next poll only
  // after the previous one settles so slow responses never pile up or race.
  const activeJob: JobDto | null = active?.latestJob ?? null;
  const activeJobId = activeJob?.id;
  const activeJobStatus = activeJob?.status;
  useEffect(() => {
    if (!activeJobId || (activeJobStatus !== "queued" && activeJobStatus !== "running")) return;
    let alive = true;
    let timer = 0;
    async function poll() {
      try {
        const data = await apiFetch<{ job: JobDto }>(`/api/jobs/${activeJobId}`, { timeoutMs: 10_000 });
        if (!alive) return;
        setActive((prev) => (prev ? withJob(prev, data.job) : prev));
        if (["done", "failed", "canceled"].includes(data.job.status)) {
          if (data.job.status === "done") setNotice("Video selesai dibuat. Selamat menonton!");
          if (data.job.status === "failed") setNotice(null);
          if (data.job.status === "canceled") setNotice("Render dibatalkan.");
          refreshProjects().catch(() => undefined);
          return;
        }
      } catch (err) {
        if (!alive) return;
        setError((err as Error).message);
      }
      if (alive) timer = window.setTimeout(poll, 1500);
    }
    timer = window.setTimeout(poll, 1500);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [activeJobId, activeJobStatus, refreshProjects]);

  async function playVoiceSample(voiceId: string, ratePercent: number, pitchHz: number) {
    setSampleVoiceBusy(voiceId);
    setError(null);
    try {
      const response = await fetch("/api/tts/sample", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voice: voiceId, ratePercent, pitchHz }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? `Contoh suara gagal dibuat (${response.status}).`);
      }
      const blob = await response.blob();
      if (sampleAudioRef.current) sampleAudioRef.current.pause();
      if (sampleUrlRef.current) URL.revokeObjectURL(sampleUrlRef.current);
      const url = URL.createObjectURL(blob);
      sampleUrlRef.current = url;
      const audio = new Audio(url);
      sampleAudioRef.current = audio;
      audio.onended = () => {
        if (sampleUrlRef.current === url) {
          URL.revokeObjectURL(url);
          sampleUrlRef.current = null;
        }
      };
      await audio.play();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSampleVoiceBusy(null);
    }
  }

  async function savePronunciationList() {
    setPronunciationBusy(true);
    setPronunciationNote(null);
    setError(null);
    try {
      const cleaned = pronunciations
        .map((entry) => ({ term: entry.term.trim(), replacement: entry.replacement.trim() }))
        .filter((entry) => entry.term.length > 0 && entry.replacement.length > 0);
      const data = await apiFetch<{ entries: PronunciationEntry[] }>("/api/settings/pronunciations", {
        method: "PUT",
        body: JSON.stringify({ entries: cleaned }),
      });
      setPronunciations(data.entries);
      setPronunciationNote(`Kamus pengucapan tersimpan (${data.entries.length} istilah).`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPronunciationBusy(false);
    }
  }

  function requestSelectProject(project: ProjectDto) {
    if (project.id === active?.id) return;
    if (
      dirty &&
      !window.confirm("Perubahan belum disimpan. Pindah proyek dan buang perubahan?")
    ) {
      return;
    }
    selectProject(project);
  }

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    if (
      dirty &&
      !window.confirm("Perubahan pada proyek aktif belum disimpan. Buat storyboard baru dan buang perubahan?")
    ) {
      return;
    }
    setBusy("create");
    setError(null);
    setNotice(null);
    try {
      const data = await apiFetch<{
        project: ProjectDto;
        attempts: number;
        durationWarning?: { estimatedSec: number; targetSec: number };
      }>("/api/projects", {
        method: "POST",
        body: JSON.stringify({ ...form, language: "id" }),
      });
      setSearchQuery("");
      searchRef.current = "";
      await refreshProjects();
      selectProject(data.project);
      const warning = data.durationWarning
        ? ` Perkiraan durasi narasi ${data.durationWarning.estimatedSec.toLocaleString("id-ID", { maximumFractionDigits: 1 })} detik dari target ${data.durationWarning.targetSec} detik; sesuaikan narasi bila perlu.`
        : "";
      setNotice(
        `Storyboard dibuat dalam ${data.attempts} percobaan. Periksa atau sunting sebelum render.${warning}`,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function updateScene(index: number, patch: Partial<EditableScene>) {
    setEditable((prev) => prev.map((scene, i) => (i === index ? { ...scene, ...patch } : scene)));
  }

  function changeSceneTemplate(index: number, templateId: string) {
    if (!active) return;
    setEditable((prev) =>
      prev.map((scene, i) => (i === index ? switchSceneTemplate(scene, templateId, style) : scene)),
    );
  }

  function updateSceneText(index: number, key: string, value: string) {
    setEditable((prev) =>
      prev.map((scene, i) =>
        i === index ? { ...scene, onScreenText: { ...scene.onScreenText, [key]: value } } : scene,
      ),
    );
  }

  function closeImageSearch() {
    const current = imageSearchRef.current;
    if (current) discardCandidateFiles(current.candidates);
    imageSearchRef.current = null;
    setImageSearch(null);
    setImageLightbox(null);
  }

  function updateSceneImageQuery(index: number, query: string) {
    const scene = editable[index];
    if (scene && imageSearchRef.current?.sceneKey === scene.key) closeImageSearch();
    setEditable((prev) =>
      prev.map((item, i) =>
        i === index
          ? { ...item, image: query.length > 0 ? { query } : undefined }
          : item,
      ),
    );
  }

  async function handleSearchSceneImage(index: number) {
    const scene = editable[index];
    const query = scene?.image?.query.trim() ?? "";
    if (!scene || !query) return;
    closeImageSearch();
    setImageBusyKey(scene.key);
    setError(null);
    setNotice(null);
    try {
      const data = await apiFetch<{ image: SceneImageDto; candidates?: SceneImageDto[] }>(
        "/api/images/search",
        {
          method: "POST",
          timeoutMs: 45_000,
          body: JSON.stringify({ query }),
        },
      );
      const candidates = (data.candidates?.length ? data.candidates : [data.image]).filter(
        (image) => typeof image.fileName === "string",
      );
      if (candidates.length === 0) {
        throw new Error("Gambar yang cocok tidak ditemukan. Coba kata kunci lain.");
      }
      const nextSearch: ImageSearchState = { sceneKey: scene.key, query, candidates };
      imageSearchRef.current = nextSearch;
      setImageSearch(nextSearch);
      setNotice(
        `Ditemukan ${candidates.length} gambar untuk scene ${index + 1}. Klik pratinjau untuk memperbesar, lalu pilih "Pakai gambar".`,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setImageBusyKey(null);
    }
  }

  function chooseSceneImage(index: number, candidate: SceneImageDto) {
    const scene = editable[index];
    setEditable((prev) =>
      prev.map((item, i) => (i === index ? { ...item, image: { ...candidate } } : item)),
    );
    const current = imageSearchRef.current;
    if (current && scene && current.sceneKey === scene.key) {
      discardCandidateFiles(current.candidates.filter((image) => image.fileName !== candidate.fileName));
      imageSearchRef.current = null;
      setImageSearch(null);
    }
    setImageLightbox(null);
    setError(null);
    setNotice(
      `Gambar topik untuk scene ${index + 1} dipakai. Pratinjau langsung sudah diperbarui sebelum render.`,
    );
  }

  function removeSceneImage(index: number) {
    const scene = editable[index];
    if (scene && imageSearchRef.current?.sceneKey === scene.key) closeImageSearch();
    updateScene(index, { image: undefined });
  }

  async function handleUploadSceneImage(index: number, file: File) {
    const scene = editable[index];
    if (!scene) return;
    setImageBusyKey(scene.key);
    setError(null);
    setNotice(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch("/api/images", { method: "POST", body: form });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error((data as { error?: string }).error || "Unggah gambar gagal.");
      }
      const filename = (data as { filename?: string }).filename;
      if (!filename) throw new Error("Unggah gambar gagal.");
      const query = (scene.image?.query ?? "").trim() || "uploaded image";
      setEditable((prev) =>
        prev.map((item, i) =>
          i === index
            ? {
                ...item,
                image: {
                  query,
                  alt: file.name,
                  fileName: filename,
                  source: "upload",
                },
              }
            : item,
        ),
      );
      setNotice(`Gambar diunggah untuk scene ${index + 1} dan pratinjau diperbarui.`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setImageBusyKey(null);
    }
  }

  async function handleGenerateSceneImage(index: number) {
    const scene = editable[index];
    if (!scene) return;
    const query = (scene.image?.query ?? "").trim();
    const prompt = (query || scene.narration || "scene image").trim().slice(0, 300);
    setImageBusyKey(scene.key);
    setError(null);
    setNotice(null);
    try {
      const data = await apiFetch<{ filename: string }>("/api/images/generate", {
        method: "POST",
        timeoutMs: 90_000,
        body: JSON.stringify({ prompt }),
      });
      if (!data.filename) throw new Error("Buat gambar gagal.");
      const nextQuery = (query || prompt).trim().slice(0, 100) || "scene image";
      setEditable((prev) =>
        prev.map((item, i) =>
          i === index
            ? {
                ...item,
                image: {
                  query: nextQuery,
                  alt: nextQuery,
                  fileName: data.filename,
                  source: "generated",
                },
              }
            : item,
        ),
      );
      setNotice(`Gambar dibuat untuk scene ${index + 1} dan pratinjau diperbarui.`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setImageBusyKey(null);
    }
  }

  function updateSceneListItem(index: number, key: string, itemIndex: number, value: string) {
    setEditable((prev) =>
      prev.map((scene, i) => {
        if (i !== index) return scene;
        const next = listValue(scene.onScreenText, key);
        next[itemIndex] = value;
        return { ...scene, onScreenText: { ...scene.onScreenText, [key]: next } };
      }),
    );
  }

  function addSceneListItem(index: number, field: Extract<SceneField, { kind: "list" }>) {
    setEditable((prev) =>
      prev.map((scene, i) => {
        if (i !== index) return scene;
        const next = listValue(scene.onScreenText, field.key);
        if (next.length >= field.max) return scene;
        const label = field.itemLabel.charAt(0).toUpperCase() + field.itemLabel.slice(1);
        next.push(`${label} baru`);
        return { ...scene, onScreenText: { ...scene.onScreenText, [field.key]: next } };
      }),
    );
  }

  function removeSceneListItem(index: number, field: Extract<SceneField, { kind: "list" }>, itemIndex: number) {
    setEditable((prev) =>
      prev.map((scene, i) => {
        if (i !== index) return scene;
        const next = listValue(scene.onScreenText, field.key);
        if (next.length <= field.min) return scene;
        next.splice(itemIndex, 1);
        return { ...scene, onScreenText: { ...scene.onScreenText, [field.key]: next } };
      }),
    );
  }

  function duplicateSceneAt(index: number) {
    setEditable((prev) => {
      if (prev.length >= 12 || !prev[index]) return prev;
      const next = [...prev];
      next.splice(index + 1, 0, duplicateEditableScene(prev[index]));
      return next;
    });
  }

  async function handleRegenerateScene(index: number) {
    if (!active) return;
    const scene = editable[index];
    if (!scene) return;
    setRegeneratingKey(scene.key);
    setError(null);
    setNotice(null);
    try {
      const data = await apiFetch<{
        scene: {
          templateId: string;
          narration: string;
          onScreenText: Record<string, unknown>;
          visualParams: Record<string, unknown>;
          sfxCue: string;
          image?: SceneImageDto;
        };
        attempts: number;
      }>(`/api/projects/${active.id}/regenerate-scene`, {
        method: "POST",
        timeoutMs: 60_000,
        body: JSON.stringify({
          templateId: scene.templateId,
          tone,
          style,
          sceneIndex: index + 1,
          sceneCount: editable.length,
          narration: scene.narration,
          onScreenText: scene.onScreenText,
          visualParams: scene.visualParams,
          sfxCue: scene.sfxCue,
          image: scene.image,
        }),
      });
      setEditable((prev) =>
        prev.map((item, i) =>
          i === index
            ? {
                ...item,
                templateId: data.scene.templateId,
                narration: data.scene.narration,
                onScreenText: data.scene.onScreenText,
                visualParams: data.scene.visualParams,
                sfxCue: data.scene.sfxCue,
                image: data.scene.image,
              }
            : item,
        ),
      );
      setNotice(
        `Scene ${index + 1} diregenerasi (${data.attempts} percobaan) di draf. Perubahan belum disimpan.`,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRegeneratingKey(null);
    }
  }

  function moveScene(index: number, delta: -1 | 1) {
    setEditable((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  }

  async function persistStoryboard(): Promise<ProjectDto | null> {
    if (!active) return null;
    const validationError = validateEditable(title, editable);
    if (validationError) {
      setError(validationError);
      setNotice(null);
      return null;
    }
    const data = await apiFetch<{ project: ProjectDto }>(`/api/projects/${active.id}`, {
      method: "PUT",
      timeoutMs: 20_000,
      body: JSON.stringify({
        title,
        scenes: buildScenePayload(editable, style),
        style,
        tone,
        aspectRatio,
        voice,
        musicVolume,
        sfxVolume,
        speechRate,
        speechPitch,
        sentencePauseMs,
        scenePauseMs,
      }),
    });
    setActive(data.project);
    setTitle(data.project.title);
    setEditable(toEditableScenes(data.project));
    setStyle(data.project.style);
    setTone((data.project.tone ?? DEFAULT_TONE) as Tone);
    setAspectRatio(data.project.aspectRatio as FormState["aspectRatio"]);
    setVoice(data.project.voice);
    setSpeechRate(data.project.speechRate ?? DEFAULT_SPEECH_RATE);
    setSpeechPitch(data.project.speechPitch ?? DEFAULT_SPEECH_PITCH);
    setSentencePauseMs(data.project.sentencePauseMs ?? DEFAULT_SENTENCE_PAUSE_MS);
    setScenePauseMs(data.project.scenePauseMs ?? DEFAULT_SCENE_PAUSE_MS);
    setMusicVolume(data.project.musicVolume);
    setSfxVolume(data.project.sfxVolume);
    await refreshProjects();
    return data.project;
  }

  async function handleSave() {
    if (!active) return;
    setBusy("save");
    setError(null);
    setNotice(null);
    try {
      const saved = await persistStoryboard();
      if (saved) setNotice("Storyboard tersimpan.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function handleRender() {
    if (!active) return;
    const hadChanges = dirty;
    setBusy("render");
    setError(null);
    setNotice(null);
    try {
      if (hadChanges) {
        const saved = await persistStoryboard();
        if (!saved) return;
      }
      const data = await apiFetch<{ job: JobDto }>(`/api/projects/${active.id}/render`, {
        method: "POST",
        timeoutMs: 20_000,
        body: JSON.stringify({ quality: renderQuality }),
      });
      setActive((prev) => (prev ? withJob(prev, data.job) : prev));
      setNotice(
        hadChanges
          ? "Storyboard tersimpan dan render masuk antrean. Pastikan worker berjalan (npm run worker)."
          : "Render masuk antrean. Pastikan worker berjalan (npm run worker).",
      );
      refreshProjects().catch(() => undefined);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function handleCancel(jobId: string) {
    setBusy("cancel");
    setError(null);
    setNotice(null);
    try {
      const data = await apiFetch<{ job: JobDto }>(`/api/jobs/${jobId}/cancel`, {
        method: "POST",
        timeoutMs: 15_000,
      });
      setActive((prev) => (prev ? withJob(prev, data.job) : prev));
      setNotice("Render dibatalkan. Kamu bisa menyunting dan merender ulang.");
      refreshProjects().catch(() => undefined);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function handleDuplicateProject() {
    if (!active) return;
    if (
      dirty &&
      !window.confirm(
        "Perubahan belum disimpan. Duplikat dibuat dari versi tersimpan dan perubahan tidak ikut disalin. Lanjutkan?",
      )
    ) {
      return;
    }
    setBusy("duplicate");
    setError(null);
    setNotice(null);
    try {
      const data = await apiFetch<{ project: ProjectDto }>(`/api/projects/${active.id}/duplicate`, {
        method: "POST",
      });
      setSearchQuery("");
      searchRef.current = "";
      await refreshProjects();
      selectProject(data.project);
      setNotice(`Proyek diduplikat sebagai "${data.project.title}".`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function handleExportProject() {
    if (!active) return;
    if (
      dirty &&
      !window.confirm(
        "Perubahan belum disimpan. Ekspor memakai versi tersimpan; simpan dulu bila ingin perubahan ikut diekspor. Lanjutkan?",
      )
    ) {
      return;
    }
    setBusy("export");
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/projects/${active.id}/export`, { cache: "no-store" });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? `Ekspor gagal (${response.status})`);
      }
      const blob = await response.blob();
      const disposition = response.headers.get("Content-Disposition") ?? "";
      const filename =
        /filename="([^"]+)"/.exec(disposition)?.[1] ?? `storyboard-${active.id}.gerakkata.json`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setNotice(`Storyboard diekspor sebagai "${filename}".`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function handleImportFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (
      dirty &&
      !window.confirm("Perubahan pada proyek aktif belum disimpan. Impor proyek baru dan buang perubahan?")
    ) {
      return;
    }
    setBusy("import");
    setError(null);
    setNotice(null);
    try {
      if (file.size > 512 * 1024) throw new Error("Berkas terlalu besar (maksimal 512 KB).");
      const text = await file.text();
      const data = await apiFetch<{ project: ProjectDto }>("/api/projects/import", {
        method: "POST",
        body: text,
      });
      setSearchQuery("");
      searchRef.current = "";
      await refreshProjects();
      selectProject(data.project);
      setNotice(`Storyboard diimpor sebagai "${data.project.title}".`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function handleDeleteProject() {
    if (!active) return;
    if (!window.confirm(`Hapus proyek "${active.title}" beserta hasil rendernya? Tindakan ini tidak bisa dibatalkan.`)) {
      return;
    }
    setBusy("delete");
    setError(null);
    setNotice(null);
    try {
      await apiFetch<{ ok: boolean }>(`/api/projects/${active.id}`, { method: "DELETE" });
      const remaining = (await refreshProjects()).filter((project) => project.id !== active.id);
      if (remaining.length > 0) {
        selectProject(remaining[0]);
      } else {
        setActive(null);
        setEditable([]);
        setTitle("");
        setStyle("clean");
        setTone(DEFAULT_TONE);
        setAspectRatio("9:16");
        setVoice("id-ID-GadisNeural");
        setSpeechRate(DEFAULT_SPEECH_RATE);
        setSpeechPitch(DEFAULT_SPEECH_PITCH);
        setSentencePauseMs(DEFAULT_SENTENCE_PAUSE_MS);
        setScenePauseMs(DEFAULT_SCENE_PAUSE_MS);
        setMusicVolume(DEFAULT_MUSIC_VOLUME);
        setSfxVolume(DEFAULT_SFX_VOLUME);
      }
      setNotice("Proyek dan berkas render terkait sudah dihapus.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const isBusy = busy !== null;
  const renderActive = activeJob?.status === "queued" || activeJob?.status === "running";
  const editLocked = renderActive || isBusy;
  const logs = Array.isArray(activeJob?.logs)
    ? (activeJob?.logs as { lines?: string[] }).lines ?? []
    : [];

  return (
    <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-6">
        <div>
          <span className="inline-flex w-fit items-center rounded-full border border-sky-400/30 bg-sky-400/10 px-3 py-1 text-xs font-bold tracking-widest text-sky-300 uppercase">
            GerakKata · gratis &amp; self-hosted
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight sm:text-4xl">
            Satu ide, jadi video yang bergerak.
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            Buat storyboard dengan Gemini gratis, sunting narasi, lalu render MP4 bernarasi dengan subtitle sinkron.
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-3 text-xs text-slate-300">
          <div className="font-semibold text-slate-100">Antrean render</div>
          <div className="mt-1">
            {health ? (
              <>
                <span className="text-sky-300">{health.running} berjalan</span> · {health.queued} menunggu
              </>
            ) : (
              "Memuat status..."
            )}
          </div>
          {health && health.queued > 0 && health.running === 0 && (
            <div className="mt-2 text-amber-300">Jalankan <code>npm run worker</code> di terminal.</div>
          )}
        </div>
      </header>

      {error && (
        <div className="mb-6 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-6 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          {notice}
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-[360px_1fr]">
        <div className="space-y-6">
          <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <h2 className="text-lg font-bold">1. Mulai dari ide</h2>
            <form onSubmit={handleCreate} className="mt-4 space-y-4">
              <label className="block text-sm">
                <span className="font-medium text-slate-200">Ide atau skrip</span>
                <textarea
                  required
                  minLength={3}
                  rows={4}
                  value={form.inputText}
                  onChange={(e) => setForm({ ...form, inputText: e.target.value })}
                  placeholder="Contoh: Tips hemat listrik di rumah tanpa mengorbankan kenyamanan"
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                />
              </label>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <label className="block">
                  <span className="font-medium text-slate-200">Durasi target</span>
                  <select
                    value={form.durationSec}
                    onChange={(e) => setForm({ ...form, durationSec: Number(e.target.value) })}
                    className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-2"
                  >
                    {DURATIONS.map((d) => (
                      <option key={d} value={d}>{d} detik</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="font-medium text-slate-200">Rasio</span>
                  <select
                    value={form.aspectRatio}
                    onChange={(e) => setForm({ ...form, aspectRatio: e.target.value as "9:16" | "16:9" })}
                    className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-2"
                  >
                    <option value="9:16">9:16 (TikTok/Reels)</option>
                    <option value="16:9">16:9 (YouTube)</option>
                  </select>
                </label>
                <div className="block">
                  <label className="font-medium text-slate-200" htmlFor="create-tone">Gaya bahasa</label>
                  <select
                    id="create-tone"
                    value={form.tone}
                    onChange={(e) => setForm({ ...form, tone: e.target.value as Tone })}
                    className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-2"
                  >
                    {TONE_OPTIONS.map((option) => (
                      <option key={option.id} value={option.id}>{option.label}</option>
                    ))}
                  </select>
                  <span className="mt-1 block text-[11px] text-slate-500">{TONE_META[form.tone].description}</span>
                </div>
                <div className="block">
                  <label className="font-medium text-slate-200" htmlFor="create-voice">Suara</label>
                  <div className="mt-1.5 flex gap-1.5">
                    <select
                      id="create-voice"
                      value={form.voice}
                      onChange={(e) => setForm({ ...form, voice: e.target.value })}
                      className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2"
                    >
                      {VOICE_OPTIONS.map((option) => (
                        <option key={option.id} value={option.id}>{option.label}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => playVoiceSample(form.voice, DEFAULT_SPEECH_RATE, DEFAULT_SPEECH_PITCH)}
                      disabled={sampleVoiceBusy !== null}
                      className="flex-none rounded-lg border border-slate-700 px-2.5 py-2 text-xs font-semibold text-slate-200 hover:border-sky-400 disabled:opacity-50"
                    >
                      {sampleVoiceBusy === form.voice ? "Memuat..." : "Putar contoh"}
                    </button>
                  </div>
                  <span className="mt-1 block text-[11px] text-slate-500">{voiceDescription(form.voice)}</span>
                </div>
              </div>
              <div className="block text-sm">
                <span className="font-medium text-slate-200">
                  Gaya visual <span className="font-normal text-slate-500">({styleLabel(styles, form.style)})</span>
                </span>
                <StylePicker
                  idPrefix="create"
                  styles={styles}
                  value={form.style}
                  onChange={(nextStyle) => setForm({ ...form, style: nextStyle })}
                  disabled={busy !== null}
                />
              </div>
              <button
                type="submit"
                disabled={isBusy}
                className="w-full rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
              >
                {busy === "create" ? "Menyusun storyboard..." : "Buat storyboard"}
              </button>
            </form>
          </section>

          <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold">Proyek terakhir</h2>
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                disabled={isBusy}
                className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:border-sky-400 disabled:opacity-50"
              >
                {busy === "import" ? "Mengimpor..." : "Impor JSON"}
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportFile}
                className="hidden"
                aria-label="Impor storyboard JSON"
              />
            </div>
            <label className="mt-3 block text-xs text-slate-300">
              <span className="sr-only">Cari proyek</span>
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  searchRef.current = e.target.value;
                }}
                placeholder="Cari judul atau ide..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              />
            </label>
            {projects.length === 0 ? (
              <p className="mt-2 text-sm text-slate-400">
                {searchQuery.trim()
                  ? "Tidak ada proyek yang cocok dengan pencarian."
                  : "Belum ada proyek. Mulai dari ide di atas."}
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {projects.map((project) => (
                  <li key={project.id}>
                    <button
                      type="button"
                      onClick={() => requestSelectProject(project)}
                      className={`w-full rounded-lg border px-3 py-2 text-left text-sm transition ${
                        active?.id === project.id
                          ? "border-sky-400/60 bg-sky-400/10 text-slate-100"
                          : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-600"
                      }`}
                    >
                      <div className="truncate font-medium">{project.title}</div>
                      <div className="mt-0.5 text-xs text-slate-400">
                        {project.scenes.length} scene · {project.durationSec}s · {PROJECT_STATUS_LABELS[project.status] ?? project.status}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="space-y-6">
          {!active ? (
            <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center text-slate-400">
              Pilih proyek atau buat storyboard baru untuk mulai menyunting.
            </section>
          ) : (
            <>
              <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold">2. Editor storyboard</h2>
                    <p className="text-xs text-slate-400">
                      {editable.length} scene · {aspectRatio} · gaya {styleLabel(styles, style)} · bahasa {TONE_META[tone].label.toLowerCase()} · {voice}
                      {dirty && (
                        <span className="font-semibold text-amber-300"> · perubahan belum disimpan</span>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleExportProject}
                      disabled={isBusy}
                      className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-sky-400 disabled:opacity-50"
                    >
                      {busy === "export" ? "Mengekspor..." : "Ekspor JSON"}
                    </button>
                    <button
                      type="button"
                      onClick={handleDuplicateProject}
                      disabled={isBusy}
                      className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-sky-400 disabled:opacity-50"
                    >
                      {busy === "duplicate" ? "Menduplikat..." : "Duplikat proyek"}
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteProject}
                      disabled={isBusy || renderActive}
                      className="rounded-lg border border-rose-500/40 px-3 py-2 text-xs font-semibold text-rose-300 hover:border-rose-400 disabled:opacity-50"
                    >
                      {busy === "delete" ? "Menghapus..." : "Hapus proyek"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditable((prev) => [...prev, newScene(style)])}
                      disabled={isBusy || renderActive || editable.length >= 12}
                      className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold hover:border-slate-500 disabled:opacity-50"
                    >
                      + Tambah scene
                    </button>
                    <button
                      type="button"
                      onClick={handleSave}
                      disabled={isBusy || renderActive}
                      className="rounded-lg bg-slate-100 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-white disabled:opacity-50"
                    >
                      {busy === "save" ? "Menyimpan..." : "Simpan storyboard"}
                    </button>
                  </div>
                </div>

                <label className="mt-4 block text-sm">
                  <span className="font-medium text-slate-200">Judul proyek</span>
                  <input
                    value={title}
                    maxLength={120}
                    onChange={(e) => setTitle(e.target.value)}
                    disabled={editLocked}
                    className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                  />
                </label>

                <div className="mt-4 grid gap-3 rounded-xl border border-slate-800 bg-slate-950/50 p-4 sm:grid-cols-3">
                  <label className="block text-xs text-slate-300">
                    <span className="font-semibold">Rasio video</span>
                    <select
                      value={aspectRatio}
                      onChange={(e) => setAspectRatio(e.target.value as FormState["aspectRatio"])}
                      disabled={editLocked}
                      aria-label="Rasio video"
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-slate-100 disabled:opacity-50"
                    >
                      <option value="9:16">9:16 (TikTok/Reels)</option>
                      <option value="16:9">16:9 (YouTube)</option>
                    </select>
                  </label>
                  <label className="block text-xs text-slate-300">
                    <span className="font-semibold">Gaya bahasa</span>
                    <select
                      value={tone}
                      onChange={(e) => setTone(e.target.value as Tone)}
                      disabled={editLocked}
                      aria-label="Gaya bahasa"
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-slate-100 disabled:opacity-50"
                    >
                      {TONE_OPTIONS.map((option) => (
                        <option key={option.id} value={option.id}>{option.label}</option>
                      ))}
                    </select>
                  </label>
                  <div className="block text-xs text-slate-300">
                    <label className="font-semibold" htmlFor="editor-voice">Suara narasi</label>
                    <div className="mt-1 flex gap-1.5">
                      <select
                        id="editor-voice"
                        value={voice}
                        onChange={(e) => setVoice(e.target.value)}
                        disabled={editLocked}
                        aria-label="Suara narasi"
                        className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-slate-100 disabled:opacity-50"
                      >
                        {VOICE_OPTIONS.map((option) => (
                          <option key={option.id} value={option.id}>{option.label}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => playVoiceSample(voice, speechRate, speechPitch)}
                        disabled={sampleVoiceBusy !== null || isBusy}
                        className="flex-none rounded-lg border border-slate-700 px-2 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-sky-400 disabled:opacity-50"
                      >
                        {sampleVoiceBusy === voice ? "Memuat..." : "Putar contoh"}
                      </button>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">{voiceDescription(voice)}</p>
                  </div>
                  <p className="text-[11px] text-slate-500 sm:col-span-3">
                    Berlaku untuk render berikutnya; pratinjau, subtitle, dan orientasi menyesuaikan otomatis.
                  </p>
                </div>

                <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/50 p-4">
                  <div className="text-xs text-slate-300">
                    <span className="font-semibold">
                      Gaya visual <span className="font-normal text-slate-500">({styleLabel(styles, style)})</span>
                    </span>
                    <span className="ml-2 text-[11px] text-slate-500">
                      Warna, font, latar, gerak, transisi, subtitle, musik, dan efek suara mengikuti gaya.
                    </span>
                  </div>
                  <StylePicker
                    idPrefix="editor"
                    styles={styles}
                    value={style}
                    onChange={setStyle}
                    disabled={editLocked}
                  />
                </div>

                <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold tracking-wide text-slate-300 uppercase">Suara &amp; jeda</h3>
                    <span className="text-[11px] text-slate-500">
                      Kecepatan {speechRate >= 0 ? "+" : ""}{speechRate}% · Nada {speechPitch >= 0 ? "+" : ""}{speechPitch} Hz
                    </span>
                  </div>
                  <div className="mt-3 grid gap-4 sm:grid-cols-2">
                    <label className="block text-xs text-slate-300">
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-semibold">Kecepatan bicara</span>
                        <span className="text-slate-400">{speechRate >= 0 ? "+" : ""}{speechRate}%</span>
                      </span>
                      <input
                        type="range"
                        min={MIN_SPEECH_RATE}
                        max={MAX_SPEECH_RATE}
                        step={1}
                        value={speechRate}
                        onChange={(e) => setSpeechRate(Number(e.target.value))}
                        disabled={editLocked}
                        aria-label="Kecepatan bicara"
                        className="mt-2 w-full accent-sky-400 disabled:opacity-50"
                      />
                    </label>
                    <label className="block text-xs text-slate-300">
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-semibold">Nada suara</span>
                        <span className="text-slate-400">{speechPitch >= 0 ? "+" : ""}{speechPitch} Hz</span>
                      </span>
                      <input
                        type="range"
                        min={MIN_SPEECH_PITCH}
                        max={MAX_SPEECH_PITCH}
                        step={1}
                        value={speechPitch}
                        onChange={(e) => setSpeechPitch(Number(e.target.value))}
                        disabled={editLocked}
                        aria-label="Nada suara"
                        className="mt-2 w-full accent-sky-400 disabled:opacity-50"
                      />
                    </label>
                    <label className="block text-xs text-slate-300">
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-semibold">Jeda antar kalimat</span>
                        <span className="text-slate-400">{sentencePauseMs} ms</span>
                      </span>
                      <input
                        type="range"
                        min={MIN_SENTENCE_PAUSE_MS}
                        max={MAX_SENTENCE_PAUSE_MS}
                        step={25}
                        value={sentencePauseMs}
                        onChange={(e) => setSentencePauseMs(Number(e.target.value))}
                        disabled={editLocked}
                        aria-label="Jeda antar kalimat"
                        className="mt-2 w-full accent-sky-400 disabled:opacity-50"
                      />
                    </label>
                    <label className="block text-xs text-slate-300">
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-semibold">Jeda antar scene</span>
                        <span className="text-slate-400">{scenePauseMs} ms</span>
                      </span>
                      <input
                        type="range"
                        min={MIN_SCENE_PAUSE_MS}
                        max={MAX_SCENE_PAUSE_MS}
                        step={30}
                        value={scenePauseMs}
                        onChange={(e) => setScenePauseMs(Number(e.target.value))}
                        disabled={editLocked}
                        aria-label="Jeda antar scene"
                        className="mt-2 w-full accent-sky-400 disabled:opacity-50"
                      />
                    </label>
                  </div>
                  <p className="mt-2 text-[11px] text-slate-500">
                    Kecepatan dan nada dipakai untuk suara Edge maupun Google Translate. Jeda kalimat memotong narasi
                    per kalimat agar heningnya konsisten; subtitel tetap mengikuti audio nyata.
                  </p>
                  <details className="mt-3 rounded-lg border border-slate-800 bg-slate-900/40 p-3 text-xs text-slate-300">
                    <summary className="cursor-pointer font-semibold">
                      Kamus pengucapan TTS ({pronunciations.length} istilah)
                    </summary>
                    <p className="mt-2 text-[11px] text-slate-500">
                      Ganti cara baca istilah asing atau singkatan sebelum teks dikirim ke TTS. Angka, Rp, dan persen
                      dinormalisasi otomatis.
                    </p>
                    <div className="mt-3 space-y-2">
                      {pronunciations.map((entry, index) => (
                        <div key={index} className="flex items-center gap-2">
                          <input
                            value={entry.term}
                            onChange={(e) =>
                              setPronunciations((prev) =>
                                prev.map((item, i) => (i === index ? { ...item, term: e.target.value } : item)),
                              )
                            }
                            placeholder="Istilah"
                            maxLength={60}
                            aria-label={`Istilah pengucapan ${index + 1}`}
                            className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
                          />
                          <span className="text-slate-500">→</span>
                          <input
                            value={entry.replacement}
                            onChange={(e) =>
                              setPronunciations((prev) =>
                                prev.map((item, i) => (i === index ? { ...item, replacement: e.target.value } : item)),
                              )
                            }
                            placeholder="Dibaca"
                            maxLength={120}
                            aria-label={`Pengganti pengucapan ${index + 1}`}
                            className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
                          />
                          <button
                            type="button"
                            onClick={() => setPronunciations((prev) => prev.filter((_, i) => i !== index))}
                            aria-label={`Hapus istilah ${index + 1}`}
                            className="flex-none rounded-md border border-slate-700 px-2 py-1 text-slate-400 hover:border-rose-400 hover:text-rose-300"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPronunciations((prev) => [...prev, { term: "", replacement: "" }])}
                        disabled={pronunciations.length >= 200}
                        className="rounded-md border border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:border-sky-400 disabled:opacity-40"
                      >
                        + Tambah istilah
                      </button>
                      <button
                        type="button"
                        onClick={savePronunciationList}
                        disabled={pronunciationBusy}
                        className="rounded-md bg-slate-100 px-3 py-1 text-[11px] font-bold text-slate-950 hover:bg-white disabled:opacity-50"
                      >
                        {pronunciationBusy ? "Menyimpan..." : "Simpan kamus"}
                      </button>
                      {pronunciationNote && <span className="text-[11px] text-emerald-300">{pronunciationNote}</span>}
                    </div>
                  </details>
                </div>

                <div className="mt-4 grid gap-4 rounded-xl border border-slate-800 bg-slate-950/50 p-4 sm:grid-cols-2">
                  <label className="block text-xs text-slate-300">
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-semibold">Volume musik latar</span>
                      <span className="text-slate-400">
                        {musicVolume === 0 ? "Mati" : `${Math.round(musicVolume * 100)}%`}
                      </span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={musicVolume}
                      onChange={(e) => setMusicVolume(Number(e.target.value))}
                      disabled={editLocked}
                      aria-label="Volume musik latar"
                      className="mt-2 w-full accent-sky-400 disabled:opacity-50"
                    />
                  </label>
                  <label className="block text-xs text-slate-300">
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-semibold">Volume efek suara</span>
                      <span className="text-slate-400">
                        {sfxVolume === 0 ? "Mati" : `${Math.round(sfxVolume * 100)}%`}
                      </span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={sfxVolume}
                      onChange={(e) => setSfxVolume(Number(e.target.value))}
                      disabled={editLocked}
                      aria-label="Volume efek suara"
                      className="mt-2 w-full accent-sky-400 disabled:opacity-50"
                    />
                  </label>
                  <p className="text-[11px] text-slate-500 sm:col-span-2">
                    Disimpan bersama storyboard dan dipakai saat render. Suara narasi selalu penuh.
                  </p>
                </div>

                <div className="mt-5 space-y-4">
                  {editable.map((scene, index) => (
                    <div key={scene.key} className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-bold">
                          <span className="rounded bg-sky-400/15 px-2 py-0.5 text-xs text-sky-300">
                            Scene {index + 1}
                          </span>
                          <span>{TEMPLATE_LABELS[scene.templateId] ?? scene.templateId}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => moveScene(index, -1)}
                            disabled={editLocked || index === 0}
                            title="Pindah ke atas"
                            aria-label={`Naikkan scene ${index + 1}`}
                            className="rounded-md border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:border-sky-400 disabled:opacity-30"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            onClick={() => moveScene(index, 1)}
                            disabled={editLocked || index === editable.length - 1}
                            title="Pindah ke bawah"
                            aria-label={`Turunkan scene ${index + 1}`}
                            className="rounded-md border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:border-sky-400 disabled:opacity-30"
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRegenerateScene(index)}
                            disabled={editLocked || regeneratingKey !== null}
                            title="Tulis ulang scene ini dengan AI (template dan tone tetap)"
                            aria-label={`Regenerasi scene ${index + 1}`}
                            className="rounded-md border border-sky-500/40 px-2 py-1 text-xs font-semibold text-sky-300 hover:border-sky-400 disabled:opacity-30"
                          >
                            {regeneratingKey === scene.key ? "Meregenerasi..." : "Regenerasi"}
                          </button>
                          <button
                            type="button"
                            onClick={() => duplicateSceneAt(index)}
                            disabled={editLocked || editable.length >= 12}
                            title="Duplikat scene"
                            aria-label={`Duplikat scene ${index + 1}`}
                            className="rounded-md border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:border-sky-400 disabled:opacity-30"
                          >
                            Duplikat
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditable((prev) => prev.filter((_, i) => i !== index))}
                            disabled={editLocked || editable.length <= 2}
                            className="ml-1 text-xs text-rose-300 hover:underline disabled:opacity-40"
                          >
                            Hapus
                          </button>
                        </div>
                      </div>

                      <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
                        <div className="min-w-0">
                          <div className="grid gap-3 sm:grid-cols-2">
                            <label className="block text-xs text-slate-300">
                              <span className="font-semibold">Template</span>
                              <select
                                value={scene.templateId}
                                onChange={(e) => changeSceneTemplate(index, e.target.value)}
                                disabled={editLocked}
                                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-slate-100"
                              >
                                {Object.entries(TEMPLATE_LABELS).map(([id, label]) => (
                                  <option key={id} value={id}>{label}</option>
                                ))}
                              </select>
                            </label>
                            <label className="block text-xs text-slate-300">
                              <span className="font-semibold">Efek suara</span>
                              <select
                                value={scene.sfxCue}
                                onChange={(e) => updateScene(index, { sfxCue: e.target.value })}
                                disabled={editLocked}
                                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-slate-100"
                              >
                                {SFX_CUES.map((cue) => (
                                  <option key={cue} value={cue}>{SFX_LABELS[cue]}</option>
                                ))}
                              </select>
                            </label>
                          </div>

                          <label className="mt-3 block text-xs text-slate-300">
                            <span className="font-semibold">Narasi (dibacakan TTS)</span>
                            <textarea
                              rows={2}
                              maxLength={700}
                              value={scene.narration}
                              onChange={(e) => updateScene(index, { narration: e.target.value })}
                              disabled={editLocked}
                              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100"
                            />
                          </label>

                          <div className="mt-4 rounded-xl border border-slate-800 bg-slate-900/40 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-300">Gambar topik</span>
                              {scene.image?.fileName ? (
                                <span className="rounded-full bg-emerald-400/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                                  Gambar siap
                                </span>
                              ) : (
                                <span className="text-[10px] text-slate-500">Belum ada gambar</span>
                              )}
                            </div>
                            <div className="mt-2 flex gap-2">
                              <input
                                value={scene.image?.query ?? ""}
                                maxLength={100}
                                placeholder="Kata kunci gambar, mis. coffee beans"
                                aria-label={`Kata kunci gambar scene ${index + 1}`}
                                onChange={(e) => updateSceneImageQuery(index, e.target.value)}
                                disabled={editLocked || imageBusyKey === scene.key}
                                className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handleSearchSceneImage(index)}
                                disabled={
                                  editLocked ||
                                  imageBusyKey !== null ||
                                  !(scene.image?.query ?? "").trim()
                                }
                                className="flex-none rounded-lg border border-sky-500/40 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:border-sky-400 disabled:opacity-40"
                              >
                                {imageBusyKey === scene.key ? "Mencari..." : "Cari gambar"}
                              </button>
                              <label className="flex-none cursor-pointer rounded-lg border border-slate-600 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-sky-400 disabled:opacity-40">
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  disabled={editLocked || imageBusyKey !== null}
                                  onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (file) void handleUploadSceneImage(index, file);
                                    e.target.value = "";
                                  }}
                                />
                                Unggah
                              </label>
                              <button
                                type="button"
                                onClick={() => void handleGenerateSceneImage(index)}
                                disabled={editLocked || imageBusyKey !== null}
                                className="flex-none rounded-lg border border-violet-500/40 px-3 py-1.5 text-xs font-semibold text-violet-300 hover:border-violet-400 disabled:opacity-40"
                              >
                                {imageBusyKey === scene.key ? "Memproses..." : "Buat gambar"}
                              </button>
                            </div>
                            {imageSearch?.sceneKey === scene.key && (
                              <div className="mt-3 rounded-lg border border-sky-500/30 bg-slate-950/60 p-2.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-semibold text-sky-200">
                                    Pilihan gambar untuk &ldquo;{imageSearch.query}&rdquo;
                                  </span>
                                  <button
                                    type="button"
                                    onClick={closeImageSearch}
                                    className="text-[11px] text-slate-400 hover:text-slate-200"
                                  >
                                    Batal
                                  </button>
                                </div>
                                <p className="mt-1 text-[10px] text-slate-500">
                                  Klik gambar untuk pratinjau besar sebelum memakainya di scene.
                                </p>
                                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                                  {imageSearch.candidates.map((candidate) => (
                                    <div
                                      key={candidate.fileName}
                                      className="overflow-hidden rounded-lg border border-slate-700 bg-slate-900"
                                    >
                                      <button
                                        type="button"
                                        onClick={() => setImageLightbox({ image: candidate, sceneIndex: index })}
                                        className="block w-full cursor-zoom-in"
                                        title="Perbesar pratinjau gambar"
                                        aria-label={`Perbesar pratinjau gambar: ${candidate.alt ?? candidate.query}`}
                                      >
                                        <img
                                          src={`/api/images/${candidate.fileName}`}
                                          alt={candidate.alt ?? candidate.query}
                                          className="h-20 w-full object-cover"
                                        />
                                      </button>
                                      <div className="space-y-1 p-1.5 text-[10px]">
                                        <p className="truncate text-slate-300">
                                          {candidate.alt ?? candidate.query}
                                        </p>
                                        <p className="truncate text-slate-500">
                                          {candidate.source === "wikimedia" ? "Wikimedia" : "Openverse"}
                                          {candidate.license ? ` · ${candidate.license}` : ""}
                                        </p>
                                        <button
                                          type="button"
                                          onClick={() => chooseSceneImage(index, candidate)}
                                          disabled={editLocked}
                                          className="w-full rounded-md border border-sky-500/40 px-2 py-1 text-[10px] font-semibold text-sky-300 hover:border-sky-400 disabled:opacity-40"
                                        >
                                          Pakai gambar
                                        </button>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                            {scene.image?.fileName && (
                              <div className="mt-3 flex items-start gap-3">
                                <button
                                  type="button"
                                  onClick={() => setImageLightbox({ image: scene.image!, sceneIndex: null })}
                                  className="flex-none cursor-zoom-in rounded-md focus:outline-none focus:ring-2 focus:ring-sky-400"
                                  title="Perbesar pratinjau gambar"
                                  aria-label="Perbesar pratinjau gambar scene"
                                >
                                  <img
                                    src={`/api/images/${scene.image.fileName}`}
                                    alt={scene.image.alt ?? scene.image.query}
                                    className="h-16 w-24 rounded-md border border-slate-700 object-cover"
                                  />
                                </button>
                                <div className="min-w-0 flex-1 text-[11px] text-slate-400">
                                  <p className="truncate text-slate-300">
                                    {scene.image.alt ?? scene.image.query}
                                  </p>
                                  <p className="mt-0.5 text-[10px] text-slate-500">
                                    {scene.image.source === "wikimedia"
                                      ? "Wikimedia Commons"
                                      : scene.image.source === "upload"
                                        ? "Unggahan"
                                        : scene.image.source === "generated"
                                          ? "Gambar buatan"
                                          : "Openverse"}
                                    {scene.image.author ? ` · ${scene.image.author}` : ""}
                                    {scene.image.license ? ` · ${scene.image.license}` : ""}
                                  </p>
                                  <div className="mt-1.5 flex flex-wrap gap-2">
                                    {scene.image.sourceUrl && (
                                      <a
                                        href={scene.image.sourceUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="text-sky-300 hover:underline"
                                      >
                                        Sumber
                                      </a>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => removeSceneImage(index)}
                                      disabled={editLocked || imageBusyKey === scene.key}
                                      className="text-rose-300 hover:underline disabled:opacity-40"
                                    >
                                      Hapus gambar
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )}
                            <p className="mt-2 text-[10px] text-slate-500">
                              Dicari dari Openverse/Wikimedia Commons (gratis, tanpa API key), disimpan lokal,
                              dan bisa dipratinjau di kartu ini maupun Pratinjau langsung sebelum render. Kata
                              kunci bahasa Inggris memberi hasil terbaik.
                            </p>
                          </div>

                          <div className="mt-4 space-y-3">
                            {(TEMPLATE_FIELDS[scene.templateId] ?? []).map((field) => {
                              if (field.kind === "text") {
                                const value = textValue(scene.onScreenText, field.key);
                                const inputClass =
                                  "mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none";
                                return (
                                  <label key={field.key} className="block text-xs text-slate-300">
                                    <span className="font-semibold">
                                      {field.label}
                                      {field.optional ? <span className="font-normal text-slate-500"> (opsional)</span> : null}
                                    </span>
                                    {field.multiline ? (
                                      <textarea
                                        rows={2}
                                        maxLength={field.max}
                                        value={value}
                                        onChange={(e) => updateSceneText(index, field.key, e.target.value)}
                                        disabled={editLocked}
                                        className={inputClass}
                                      />
                                    ) : (
                                      <input
                                        maxLength={field.max}
                                        value={value}
                                        onChange={(e) => updateSceneText(index, field.key, e.target.value)}
                                        disabled={editLocked}
                                        className={inputClass}
                                      />
                                    )}
                                    <span className="mt-0.5 block text-[10px] text-slate-500">
                                      Maks. {field.max} karakter · {value.length} terpakai
                                    </span>
                                  </label>
                                );
                              }

                              const list = listValue(scene.onScreenText, field.key);
                              return (
                                <fieldset key={field.key} className="text-xs text-slate-300">
                                  <legend className="font-semibold">
                                    {field.label} <span className="font-normal text-slate-500">({list.length}/{field.max})</span>
                                  </legend>
                                  <div className="mt-1.5 space-y-2">
                                    {list.map((item, itemIndex) => (
                                      <div key={itemIndex} className="flex items-center gap-2">
                                        <span className="w-5 flex-none text-right text-[10px] text-slate-500">
                                          {itemIndex + 1}.
                                        </span>
                                        <input
                                          maxLength={field.maxLength}
                                          value={item}
                                          onChange={(e) =>
                                            updateSceneListItem(index, field.key, itemIndex, e.target.value)
                                          }
                                          disabled={editLocked}
                                          className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-100 focus:border-sky-400 focus:outline-none"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => removeSceneListItem(index, field, itemIndex)}
                                          disabled={editLocked || list.length <= field.min}
                                          title={`Hapus ${field.itemLabel}`}
                                          aria-label={`Hapus ${field.itemLabel} ${itemIndex + 1}`}
                                          className="flex-none rounded-md border border-slate-700 px-2 py-1 text-slate-400 hover:border-rose-400 hover:text-rose-300 disabled:opacity-30"
                                        >
                                          ×
                                        </button>
                                      </div>
                                    ))}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => addSceneListItem(index, field)}
                                    disabled={editLocked || list.length >= field.max}
                                    className="mt-2 rounded-md border border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:border-sky-400 disabled:opacity-40"
                                  >
                                    + Tambah {field.itemLabel}
                                  </button>
                                  <span className="mt-1 block text-[10px] text-slate-500">
                                    {field.min}–{field.max} item · maks. {field.maxLength} karakter per item
                                  </span>
                                </fieldset>
                              );
                            })}
                          </div>
                        </div>

                        <ScenePreview
                          sceneNumber={index + 1}
                          templateId={scene.templateId}
                          onScreenText={scene.onScreenText}
                          visualParams={scene.visualParams}
                          theme={style}
                          aspectRatio={aspectRatio}
                          image={scene.image}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold">3. Render &amp; pratinjau</h2>
                    <p className="text-xs text-slate-400">
                      Durasi final mengikuti panjang narasi TTS nyata; subtitle mengikuti kata yang dibacakan.
                      {" "}Musik {musicVolume === 0 ? "mati" : `${Math.round(musicVolume * 100)}%`} · SFX{" "}
                      {sfxVolume === 0 ? "mati" : `${Math.round(sfxVolume * 100)}%`}.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-end gap-3">
                    <label className="block text-xs text-slate-300">
                      <span className="font-semibold">Kualitas render</span>
                      <select
                        value={renderQuality}
                        onChange={(e) => setRenderQuality(e.target.value as "test" | "full")}
                        disabled={isBusy || renderActive}
                        className="mt-1 block rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-sm text-slate-100 disabled:opacity-50"
                      >
                        <option value="test">
                          Uji cepat ({resolutionFor(aspectRatio, "test")})
                        </option>
                        <option value="full">
                          Full HD ({resolutionFor(aspectRatio, "full")})
                        </option>
                      </select>
                    </label>
                    <button
                      type="button"
                      onClick={handleRender}
                      disabled={isBusy || renderActive}
                      className="rounded-lg bg-emerald-400 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-300 disabled:opacity-50"
                    >
                      {busy === "render"
                        ? "Memasukkan antrean..."
                        : activeJob?.status === "queued"
                          ? "Menunggu antrean..."
                          : activeJob?.status === "running"
                            ? "Sedang dirender..."
                            : "Render video"}
                    </button>
                  </div>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
                  >
                    {error}
                  </div>
                )}
                {notice && (
                  <div
                    role="status"
                    className="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200"
                  >
                    {notice}
                  </div>
                )}

                {activeJob?.status === "queued" && (
                  <p className="mt-3 text-xs text-amber-200/90">
                    Render masih menunggu di antrean.
                    {health && health.running === 0
                      ? " Pastikan worker berjalan (npm run worker) atau batalkan render."
                      : " Worker akan segera mengambil tugas ini."}
                  </p>
                )}

                {renderQuality === "full" && (
                  <p className="mt-3 text-xs text-amber-200/80">
                    Render Full HD memakan waktu lebih lama. Gunakan untuk hasil akhir setelah storyboard
                    selesai dicek dengan Uji cepat.
                  </p>
                )}

                {activeJob && (
                  <div className="mt-5 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="font-semibold">{STAGE_LABELS[activeJob.stage] ?? activeJob.stage}</span>
                      <div className="flex items-center gap-3">
                        <span className="text-xs text-slate-400">
                          {QUALITY_LABELS[activeJob.quality] ?? activeJob.quality} ·{" "}
                          {resolutionFor(activeJob.aspectRatio, activeJob.quality)}
                        </span>
                        {renderActive && (
                          <button
                            type="button"
                            onClick={() => handleCancel(activeJob.id)}
                            disabled={isBusy}
                            className="rounded-lg border border-amber-400/40 px-3 py-1 text-xs font-semibold text-amber-200 hover:bg-amber-400/10 disabled:opacity-50"
                          >
                            {busy === "cancel" ? "Membatalkan..." : "Batalkan render"}
                          </button>
                        )}
                        <span className="text-sky-300">{activeJob.progress}%</span>
                      </div>
                    </div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full transition-all ${
                          activeJob.status === "failed"
                            ? "bg-rose-500"
                            : activeJob.status === "canceled"
                              ? "bg-amber-400"
                              : "bg-sky-400"
                        }`}
                        style={{ width: `${activeJob.progress}%` }}
                      />
                    </div>
                    {activeJob.error && (
                      <p className="mt-3 text-sm text-rose-300">Error: {activeJob.error}</p>
                    )}
                    {logs.length > 0 && (
                      <details className="mt-3 text-xs text-slate-400">
                        <summary className="cursor-pointer">Log render ({logs.length})</summary>
                        <ul className="mt-2 space-y-1 font-mono">
                          {logs.map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {activeJob.status === "done" && activeJob.videoUrl && (
                      <div className="mt-4 space-y-3">
                        <video
                          controls
                          playsInline
                          src={activeJob.videoUrl}
                          className={`mx-auto max-h-[70vh] w-full rounded-xl border border-slate-700 bg-black ${
                            activeJob.aspectRatio === "16:9" ? "max-w-3xl" : "max-w-md"
                          }`}
                        />
                        <a
                          href={activeJob.videoUrl}
                          download={`gerakkata-${active.id}.mp4`}
                          className="inline-block rounded-lg border border-sky-400/40 px-4 py-2 text-xs font-bold text-sky-300 hover:bg-sky-400/10"
                        >
                          Unduh MP4
                        </a>
                      </div>
                    )}
                  </div>
                )}

                {active.recentJobs.length > 0 && (
                  <div className="mt-5 rounded-xl border border-slate-800 bg-slate-950/50 p-4">
                    <h3 className="text-xs font-bold tracking-wide text-slate-300 uppercase">Riwayat render</h3>
                    <ul className="mt-3 space-y-2">
                      {active.recentJobs.map((job) => (
                        <li
                          key={job.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs"
                        >
                          <span className="text-slate-300">
                            {formatJobTime(job.createdAt)} · {QUALITY_LABELS[job.quality] ?? job.quality} ·{" "}
                            {STAGE_LABELS[job.stage] ?? job.stage}
                            {job.status === "failed" || job.status === "canceled" ? ` · ${job.error ?? ""}` : ""}
                          </span>
                          {job.status === "done" && job.videoUrl ? (
                            <a
                              href={job.videoUrl}
                              download={`gerakkata-${active.id}-${job.id}.mp4`}
                              className="font-bold text-sky-300 hover:underline"
                            >
                              Unduh MP4
                            </a>
                          ) : (
                            <span className="text-slate-500">{job.status === "failed" ? "Gagal" : job.status === "canceled" ? "Dibatalkan" : `${job.progress}%`}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
      {imageLightbox && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pratinjau gambar topik"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setImageLightbox(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-100">
                  {imageLightbox.image.alt ?? imageLightbox.image.query}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  {imageLightbox.image.source === "wikimedia"
                    ? "Wikimedia Commons"
                    : imageLightbox.image.source === "upload"
                      ? "Unggahan"
                      : imageLightbox.image.source === "generated"
                        ? "Gambar buatan"
                        : "Openverse"}
                  {imageLightbox.image.author ? ` · ${imageLightbox.image.author}` : ""}
                  {imageLightbox.image.license ? ` · ${imageLightbox.image.license}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImageLightbox(null)}
                className="flex-none rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-slate-500"
              >
                Tutup
              </button>
            </div>
            <img
              src={`/api/images/${imageLightbox.image.fileName}`}
              alt={imageLightbox.image.alt ?? imageLightbox.image.query}
              className="mt-3 max-h-[65vh] w-full rounded-xl border border-slate-800 bg-black object-contain"
            />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              {imageLightbox.image.sourceUrl ? (
                <a
                  href={imageLightbox.image.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-sky-300 hover:underline"
                >
                  Lihat sumber gambar
                </a>
              ) : (
                <span />
              )}
              {imageLightbox.sceneIndex !== null && (
                <button
                  type="button"
                  onClick={() => {
                    if (imageLightbox.sceneIndex !== null) {
                      chooseSceneImage(imageLightbox.sceneIndex, imageLightbox.image);
                    }
                  }}
                  disabled={editLocked}
                  className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-4 py-2 text-xs font-semibold text-sky-200 hover:border-sky-400 disabled:opacity-40"
                >
                  Pakai gambar ini
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      <footer className="mt-10 border-t border-slate-800 pt-5 text-center text-[11px] text-slate-500">
        Teknik &amp; inspirasi gaya visual: <a href="https://github.com/lemomo-ai/lemo-opuscar" target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-300">Lemo-Opuscar oleh Lemomo (LemoLab)</a> — kode MIT; dokumen CC BY-NC tidak disalin.
        {" "}Lihat <code>THIRD_PARTY.md</code> untuk atribusi lengkap.
      </footer>
    </main>
  );
}
