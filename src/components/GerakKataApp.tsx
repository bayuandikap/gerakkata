"use client";

import { useCallback, useEffect, useState } from "react";
import type { EditableScene, JobDto, ProjectDto } from "../lib/api/types";

const DURATIONS = [30, 60, 90] as const;
const THEMES = [
  { id: "clean", label: "Bersih" },
  { id: "bold", label: "Berani" },
  { id: "calm", label: "Tenang" },
] as const;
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
const TEMPLATE_JSON_HINT: Record<string, string> = {
  "title-hook": '{"headline": "...", "subheadline": "..."}',
  "bullet-list": '{"headline": "...", "items": ["...", "..."]}',
  "big-number": '{"headline": "...", "number": "26°C", "caption": "..."}',
  comparison: '{"headline": "...", "leftLabel": "...", "rightLabel": "...", "leftPoints": ["..."], "rightPoints": ["..."]}',
  timeline: '{"headline": "...", "steps": ["...", "..."]}',
  quote: '{"quote": "...", "author": "..."}',
  outro: '{"headline": "...", "cta": "..."}',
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

interface FormState {
  inputText: string;
  durationSec: number;
  aspectRatio: "9:16" | "16:9";
  style: "clean" | "bold" | "calm";
  voice: string;
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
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

function toEditableScenes(project: ProjectDto): EditableScene[] {
  return project.scenes.map((scene, index) => ({
    key: `${project.id}-${index}`,
    templateId: scene.templateId,
    narration: scene.narration,
    onScreenTextJson: JSON.stringify(scene.onScreenText, null, 2),
    visualParams: scene.visualParams,
    sfxCue: scene.sfxCue,
  }));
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

function newScene(): EditableScene {
  return {
    key: `new-${Date.now()}`,
    templateId: "bullet-list",
    narration: "Tambahkan narasi yang dibacakan untuk scene ini.",
    onScreenTextJson: JSON.stringify(
      { headline: "Poin penting", items: ["Pertama", "Kedua"] },
      null,
      2,
    ),
    visualParams: { theme: "clean" },
    sfxCue: "none",
  };
}

export default function GerakKataApp() {
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [active, setActive] = useState<ProjectDto | null>(null);
  const [editable, setEditable] = useState<EditableScene[]>([]);
  const [title, setTitle] = useState("");
  const [form, setForm] = useState<FormState>({
    inputText: "",
    durationSec: 60,
    aspectRatio: "9:16",
    style: "clean",
    voice: "id-ID-GadisNeural",
  });
  const [busy, setBusy] = useState<"create" | "save" | "render" | "cancel" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [health, setHealth] = useState<{ queued: number; running: number } | null>(null);
  const [sceneErrors, setSceneErrors] = useState<Record<number, string>>({});

  const refreshProjects = useCallback(async () => {
    const data = await apiFetch<{ projects: ProjectDto[] }>("/api/projects");
    setProjects(data.projects);
    return data.projects;
  }, []);

  const selectProject = useCallback((project: ProjectDto) => {
    setActive(project);
    setEditable(toEditableScenes(project));
    setTitle(project.title);
    setSceneErrors({});
    setError(null);
    setNotice(null);
  }, []);

  useEffect(() => {
    refreshProjects().then((list) => {
      if (list.length > 0) selectProject(list[0]);
    }).catch((err: Error) => setError(err.message));
  }, [refreshProjects, selectProject]);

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

  // Poll the active job while queued or running.
  const activeJob: JobDto | null = active?.latestJob ?? null;
  const activeJobId = activeJob?.id;
  const activeJobStatus = activeJob?.status;
  useEffect(() => {
    if (!activeJobId || (activeJobStatus !== "queued" && activeJobStatus !== "running")) return;
    const timer = window.setInterval(async () => {
      try {
        const data = await apiFetch<{ job: JobDto }>(`/api/jobs/${activeJobId}`);
        setActive((prev) => (prev ? withJob(prev, data.job) : prev));
        if (["done", "failed", "canceled"].includes(data.job.status)) {
          window.clearInterval(timer);
          if (data.job.status === "done") setNotice("Video selesai dibuat. Selamat menonton!");
          if (data.job.status === "failed") setNotice(null);
          if (data.job.status === "canceled") setNotice("Render dibatalkan.");
          refreshProjects().catch(() => undefined);
        }
      } catch (err) {
        setError((err as Error).message);
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [activeJobId, activeJobStatus, refreshProjects]);

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    setBusy("create");
    setError(null);
    setNotice(null);
    try {
      const data = await apiFetch<{ project: ProjectDto; attempts: number }>("/api/projects", {
        method: "POST",
        body: JSON.stringify(form),
      });
      await refreshProjects();
      selectProject(data.project);
      setNotice(`Storyboard dibuat dalam ${data.attempts} percobaan. Periksa atau sunting sebelum render.`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function updateScene(index: number, patch: Partial<EditableScene>) {
    setEditable((prev) => prev.map((scene, i) => (i === index ? { ...scene, ...patch } : scene)));
  }

  async function handleSave() {
    if (!active) return;
    setBusy("save");
    setError(null);
    setNotice(null);
    const issues: Record<number, string> = {};
    const scenes = [];
    for (let i = 0; i < editable.length; i++) {
      const scene = editable[i];
      try {
        const onScreenText = JSON.parse(scene.onScreenTextJson);
        scenes.push({
          id: `scene-${i + 1}`,
          templateId: scene.templateId,
          narration: scene.narration,
          onScreenText,
          visualParams: { ...scene.visualParams, theme: String(scene.visualParams.theme ?? active.style) },
          sfxCue: scene.sfxCue,
        });
      } catch {
        issues[i] = "Teks layar harus berupa JSON yang valid.";
      }
    }
    if (Object.keys(issues).length > 0) {
      setSceneErrors(issues);
      setError("Ada scene dengan format JSON yang belum benar.");
      setBusy(null);
      return;
    }
    setSceneErrors({});
    try {
      const data = await apiFetch<{ project: ProjectDto }>(`/api/projects/${active.id}`, {
        method: "PUT",
        body: JSON.stringify({ title, scenes }),
      });
      setActive(data.project);
      setEditable(toEditableScenes(data.project));
      await refreshProjects();
      setNotice("Storyboard tersimpan.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function handleRender() {
    if (!active) return;
    setBusy("render");
    setError(null);
    setNotice(null);
    try {
      const data = await apiFetch<{ job: JobDto }>(`/api/projects/${active.id}/render`, {
        method: "POST",
      });
      setActive((prev) => (prev ? withJob(prev, data.job) : prev));
      setNotice("Render masuk antrean. Pastikan worker berjalan (npm run worker).");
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
      const data = await apiFetch<{ job: JobDto }>(`/api/jobs/${jobId}/cancel`, { method: "POST" });
      setActive((prev) => (prev ? withJob(prev, data.job) : prev));
      setNotice("Render dibatalkan. Kamu bisa menyunting dan merender ulang.");
      refreshProjects().catch(() => undefined);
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
                <label className="block">
                  <span className="font-medium text-slate-200">Tema</span>
                  <select
                    value={form.style}
                    onChange={(e) => setForm({ ...form, style: e.target.value as FormState["style"] })}
                    className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-2"
                  >
                    {THEMES.map((t) => (
                      <option key={t.id} value={t.id}>{t.label}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="font-medium text-slate-200">Suara</span>
                  <select
                    value={form.voice}
                    onChange={(e) => setForm({ ...form, voice: e.target.value })}
                    className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-2"
                  >
                    <option value="id-ID-GadisNeural">Gadis (perempuan)</option>
                    <option value="id-ID-ArdiNeural">Ardi (laki-laki)</option>
                  </select>
                </label>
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
            <h2 className="text-lg font-bold">Proyek terakhir</h2>
            {projects.length === 0 ? (
              <p className="mt-2 text-sm text-slate-400">Belum ada proyek. Mulai dari ide di atas.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {projects.map((project) => (
                  <li key={project.id}>
                    <button
                      type="button"
                      onClick={() => selectProject(project)}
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
                      {active.scenes.length} scene · {active.aspectRatio} · tema {active.style} · {active.voice}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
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
                      onClick={() => setEditable((prev) => [...prev, newScene()])}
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
                    onChange={(e) => setTitle(e.target.value)}
                    disabled={renderActive}
                    className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                  />
                </label>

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
                        <button
                          type="button"
                          onClick={() => setEditable((prev) => prev.filter((_, i) => i !== index))}
                          disabled={isBusy || renderActive || editable.length <= 2}
                          className="text-xs text-rose-300 hover:underline disabled:opacity-40"
                        >
                          Hapus
                        </button>
                      </div>

                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <label className="block text-xs text-slate-300">
                          <span className="font-semibold">Template</span>
                          <select
                            value={scene.templateId}
                            onChange={(e) => updateScene(index, { templateId: e.target.value })}
                            disabled={renderActive}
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
                            disabled={renderActive}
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
                          value={scene.narration}
                          onChange={(e) => updateScene(index, { narration: e.target.value })}
                          disabled={renderActive}
                          className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100"
                        />
                      </label>

                      <label className="mt-3 block text-xs text-slate-300">
                        <span className="font-semibold">Teks layar (JSON sesuai template)</span>
                        <textarea
                          rows={3}
                          value={scene.onScreenTextJson}
                          onChange={(e) => updateScene(index, { onScreenTextJson: e.target.value })}
                          disabled={renderActive}
                          className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100"
                        />
                        <span className="mt-1 block text-[11px] text-slate-500">
                          Contoh: {TEMPLATE_JSON_HINT[scene.templateId] ?? ""}
                        </span>
                        {sceneErrors[index] && (
                          <span className="mt-1 block text-rose-300">{sceneErrors[index]}</span>
                        )}
                      </label>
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
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleRender}
                    disabled={isBusy || renderActive}
                    className="rounded-lg bg-emerald-400 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-300 disabled:opacity-50"
                  >
                    {busy === "render" ? "Memasukkan antrean..." : "Render video"}
                  </button>
                </div>

                {activeJob && (
                  <div className="mt-5 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="font-semibold">{STAGE_LABELS[activeJob.stage] ?? activeJob.stage}</span>
                      <div className="flex items-center gap-3">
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
                          className="mx-auto max-h-[70vh] w-full max-w-md rounded-xl border border-slate-700 bg-black"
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
                            {formatJobTime(job.createdAt)} · {STAGE_LABELS[job.stage] ?? job.stage}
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
    </main>
  );
}
