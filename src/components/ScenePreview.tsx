"use client";

import { useEffect, useState } from "react";
import type { SceneImageDto } from "../lib/api/types";

interface ScenePreviewProps {
  sceneNumber: number;
  templateId: string;
  onScreenText: Record<string, unknown>;
  visualParams: Record<string, unknown>;
  theme: string;
  aspectRatio: string;
  image?: SceneImageDto | null;
}

/**
 * Live, sandboxed preview of one scene using the same HTML/CSS/GSAP template
 * as the render pipeline. Requests are debounced and aborted on new edits.
 */
export default function ScenePreview({
  sceneNumber,
  templateId,
  onScreenText,
  visualParams,
  theme,
  aspectRatio,
  image,
}: ScenePreviewProps) {
  const [html, setHtml] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const isLandscape = aspectRatio === "16:9";
  const width = isLandscape ? 320 : 216;
  const height = isLandscape ? 180 : 384;
  const payload = JSON.stringify({
    templateId,
    onScreenText,
    visualParams: { ...visualParams, theme },
    aspectRatio,
    image: image ?? null,
  });

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const response = await fetch("/api/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
          signal: controller.signal,
        });
        if (!alive) return;
        if (!response.ok) {
          setError("Isian scene belum valid. Lengkapi kolom wajib dan periksa batas karakternya.");
          return;
        }
        const nextHtml = (await response.text()).replaceAll(
          'src="/api/images/',
          `src="${window.location.origin}/api/images/`,
        );
        if (!alive) return;
        setError(null);
        setHtml(nextHtml);
      } catch (err) {
        if (!alive || (err as Error).name === "AbortError") return;
        setError("Pratinjau gagal dimuat.");
      } finally {
        if (alive) setLoading(false);
      }
    }, 350);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [payload]);

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
        <span>Pratinjau langsung</span>
        {loading && <span className="text-sky-300 normal-case">memperbarui...</span>}
      </div>
      <div
        className="box-content flex items-center justify-center overflow-hidden rounded-xl border border-slate-700 bg-black"
        style={{ width, height }}
      >
        {error ? (
          <p className="px-3 text-center text-[11px] leading-relaxed text-amber-200">{error}</p>
        ) : html ? (
          <iframe
            title={`Pratinjau scene ${sceneNumber}`}
            srcDoc={html}
            width={width}
            height={height}
            sandbox="allow-scripts"
            className="block border-0"
          />
        ) : (
          <p className="text-[11px] text-slate-500">Memuat pratinjau...</p>
        )}
      </div>
    </div>
  );
}
