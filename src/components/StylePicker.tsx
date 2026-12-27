"use client";

import { useMemo, useState } from "react";
import type { StyleCard } from "../lib/styles/schema";

interface StylePickerProps {
  styles: StyleCard[];
  value: string;
  onChange: (styleId: string) => void;
  disabled?: boolean;
  /** Unique prefix for search/filter control ids when two pickers are mounted. */
  idPrefix: string;
}

/**
 * Searchable, category-filtered style card picker shared by the create form
 * and editor settings. Previews are static PNGs pre-rendered by script.
 */
export default function StylePicker({ styles, value, onChange, disabled, idPrefix }: StylePickerProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Semua");

  const categories = useMemo(
    () => ["Semua", ...Array.from(new Set(styles.map((style) => style.category)))],
    [styles],
  );
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return styles.filter((style) => {
      if (category !== "Semua" && style.category !== category) return false;
      if (!q) return true;
      return `${style.label} ${style.category} ${style.description} ${style.tags.join(" ")}`
        .toLowerCase()
        .includes(q);
    });
  }, [styles, category, query]);

  return (
    <div className="mt-1.5 space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Cari gaya visual</span>
          <input
            id={`${idPrefix}-style-search`}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            disabled={disabled}
            placeholder="Cari gaya visual (mis. retro, serif, gelap)..."
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none disabled:opacity-50"
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter kategori gaya">
        {categories.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setCategory(item)}
            disabled={disabled}
            aria-pressed={category === item}
            className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-50 ${
              category === item
                ? "border-sky-400 bg-sky-400/15 text-sky-200"
                : "border-slate-700 text-slate-300 hover:border-slate-500"
            }`}
          >
            {item}
          </button>
        ))}
      </div>
      {filtered.length === 0 ? (
        <p className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs text-slate-400">
          Tidak ada gaya visual yang cocok. Coba kata kunci atau kategori lain.
        </p>
      ) : (
        <div
          className="grid max-h-[420px] grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3"
          role="radiogroup"
          aria-label="Gaya visual"
        >
          {filtered.map((style) => {
            const selected = style.id === value;
            return (
              <button
                key={style.id}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={`Gaya ${style.label} (${style.category})`}
                title={style.description}
                onClick={() => onChange(style.id)}
                disabled={disabled}
                className={`group overflow-hidden rounded-xl border text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${
                  selected
                    ? "border-sky-400 bg-sky-400/10 ring-1 ring-sky-400/60"
                    : "border-slate-700 bg-slate-950/60 hover:border-slate-500"
                }`}
              >
                <div className="flex aspect-[9/16] items-center justify-center overflow-hidden bg-slate-950">
                  {/* Static previews live in public/styles and are generated from the real templates. */}
                  <img
                    src={style.previewUrl}
                    alt={style.previewAlt}
                    loading="lazy"
                    width={270}
                    height={480}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="space-y-0.5 p-2">
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-xs font-bold text-slate-100">{style.label}</span>
                    {selected && <span className="text-[10px] font-bold text-sky-300">Dipilih</span>}
                  </div>
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    {style.category}
                  </div>
                  <p className="line-clamp-2 text-[10px] leading-snug text-slate-400">{style.description}</p>
                </div>
              </button>
            );
          })}
        </div>
      )}
      {disabled && (
        <p className="text-[10px] text-slate-500">Gaya visual terkunci selama render aktif.</p>
      )}
    </div>
  );
}
