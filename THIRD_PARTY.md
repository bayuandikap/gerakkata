# Third-party notices and credits

GerakKata is a non-commercial, self-hosted project. This file records external
inspiration, services, and libraries used at runtime. Bundled media assets are
listed separately in `assets/LICENSES.md`.

## Lemo-Opuscar (technique study and style inspiration)

- Project: **Lemo-Opuscar** — © 2026 Lemomo (LemoLab).
- Repository studied as a reference for explainer-video grammar, style taxonomy,
  and motion direction ideas.
- **No source files, Markdown guides, demo films, or other files from that
  repository are copied into this repository or distributed with it.** The
  reference repository's Markdown documentation (`STYLE.md`, `DEMO.md`,
  `README.md`, etc.) is licensed **CC BY-NC 4.0** and is not copied, bundled,
  or sent to any LLM at runtime.
- Its code is MIT-licensed; if any code is ever reused directly, the original
  copyright notice and MIT permission notice must be preserved here before
  merging. At the time of writing, this project implements its own template
  renderer, style registry, and motion presets from scratch and only credits
  the project for conceptual inspiration.
- Reference project's demo films/stills are CC BY 4.0 and are not bundled;
  GerakKata's own style preview images and generated music/SFX are original
  project assets (see `assets/LICENSES.md`).
- Credit shown in the app: "Teknik & inspirasi gaya visual: Lemo-Opuscar oleh
  Lemomo (LemoLab) — kode MIT; dokumen CC BY-NC tidak disalin."

## Free / unofficial TTS services

GerakKata uses unofficial, key-less online text-to-speech services so the app
stays zero-cost. They are not official APIs, have no SLA, and can change or
rate-limit requests without notice.

### Microsoft Edge online TTS (`node-edge-tts`)

- Package: `node-edge-tts` 1.2.12, MIT license.
- Service: Microsoft Edge "Read Aloud" online TTS endpoint, unofficial and
  without an API key. The voice list currently returns two Indonesian voices:
  `id-ID-GadisNeural` and `id-ID-ArdiNeural`.
- Requirements/limits: internet access is required; voice names, availability,
  rate/pitch limits, and service terms are controlled by Microsoft and may
  change. Narration text is sent to Microsoft's service when rendering.
- Default provider, with optional local Piper fallback if `PIPER_BIN` and
  `PIPER_MODEL` are configured.

### Google Translate TTS endpoint (optional Indonesian voice)

- Endpoint: `https://translate.google.com/translate_tts` (unofficial,
  key-less, undocumented). Used behind the `TTSProvider` abstraction when the
  user selects the "Google Translate (perempuan)" voice
  (`id-ID-GoogleTranslate`).
- Limits/terms: around 200 characters per request (GerakKata splits narration
  into chunks and concatenates them locally); unofficial rate limits and
  captchas may apply; availability and voice output are not guaranteed and may
  be blocked or changed by Google at any time; narration text is sent to
  Google when this voice is selected. Intended only for personal,
  non-commercial use under Google's applicable terms. No API key, credit card,
  or paid quota is used. Edge TTS remains the default if this endpoint fails
  or is unavailable.
- Word timings for this provider are estimated per audio chunk (the endpoint
  returns no word boundaries), while Edge TTS uses real word-boundary events.

## Runtime libraries

| Package | Version | License | Purpose |
| --- | --- | --- | --- |
| `node-edge-tts` | 1.2.12 | MIT | Default online TTS client |
| `hyperframes` | 0.10.71 | Apache-2.0 | HTML/CSS/GSAP to MP4 renderer |
| `gsap` | 3.15.1 | Standard "No Charge" GSAP License (see `AGENTS.md`) | Motion in templates |
| `next` | 16.5.3 | MIT | Web app framework |
| `react` / `react-dom` | 19.3.1 | MIT | UI |
| `zod` | 4.6.7 | MIT | Validation |
| `prisma` / `@prisma/client` | 7.10.1 | Apache-2.0 | SQLite data layer |
| `tailwindcss` | 4.3.5 | MIT | Styling |
| `tsx` | 4.23.16 | MIT | Scripts/worker runtime |
| `vitest` | 5.1.2 | MIT | Tests |

## Fonts

System fonts installed via `scripts/setup.sh` (Noto Sans, Noto Serif, DejaVu
Sans/Serif/Mono families) are used via fallback; licenses are recorded in
`assets/LICENSES.md`. Any additional bundled font must have its license recorded
there before use.
