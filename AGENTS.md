# AGENTS.md — GerakKata

## Project rules
- Single user, no auth, no payments in v1.
- Zero cost only: no paid APIs, no credit cards, no local LLM models on Cloud Shell.
- UI text and copy: **Bahasa Indonesia**. Code, identifiers, and comments: **English**.
- Development environment: Google Cloud Shell (2 vCPU, ~8 GB RAM, 5 GB persistent `$HOME`). No GPU.
- Always check `nproc`, `free -h`, `df -h` (via `bash scripts/check-env.sh`) before changing render settings.
- Render with **1 worker**; test at **540x960** (9:16) or **960x540** (16:9); use full resolution only for final output.
- HyperFrames refuses to render with < 1 GB free at its working directory. Author compositions and write temp renders under `/tmp/gerakkata` (overlay), then copy only the final MP4 into `$HOME/storage/renders`.
- Prisma + SQLite is the single source of truth; queue lives in SQLite, no Redis.
- LLM only selects approved templates and validated parameters; it **never** writes raw HTML or JS.
- Bundle GSAP locally for renders (`templates/` compositions reference local `gsap.min.js`, no CDN dependency).
- Pin every library version in `package.json`; read current docs before using any new API.
- Never commit `.env`, secrets, `node_modules/`, generated Prisma client, models, or rendered videos.
- Commit and push after every milestone.

## Milestones
- M1: hardcoded `title-hook` template -> MP4 via HyperFrames (proves toolchain)
- M2: TTS + audio sync + word-highlight subtitles
- M3: LLM storyboard generation + Zod validation + retry
- M4: Next.js UI (input, storyboard editor, progress, preview) + separate Node worker
- M5: all 7 templates, 3 themes, local music/SFX, end-to-end 60 s 9:16 output
- M6: job lifecycle and library management (cancel queued/running renders, render history, safe project delete with MP4 cleanup)
- M7: dedicated 16:9 landscape layouts for all 7 templates, themes, and orientation-aware subtitle scaling
- M8: structured per-template scene editor (no raw JSON) with live sandboxed GSAP scene previews
- M9: editor safety and ordering (dirty tracking, save-before-render, unsaved-change guards, scene reorder)
- M10: per-render quality selection (Uji cepat 540x960/960x540 vs Full HD 1080x1920/1920x1080) stored on each job and honored by the worker
- M11: project library search (title/idea) and safe project duplication into a fresh draft without render history
- M12: per-project background music and SFX volume controls (0-100%, mute at 0), dirty-tracked, stored with the storyboard, and applied by the worker
- M13: editable project settings after creation (aspect ratio, theme, voice), dirty-tracked and normalized across scenes, with per-job aspect-ratio snapshots for accurate render history
- M14: validated storyboard JSON export/import (download saved project snapshot, import as fresh draft after Zod validation and theme normalization)
- M15: per-scene duplication in the editor (deep-copied editable scene inserted below the original, capped at 12 scenes)
- M16: topic-related images per scene (LLM image query, free Openverse/Wikimedia fetch + local storage, editor search/remove controls, preview/render support across all 7 templates, persistence, transfer, duplication, and cleanup)
- M17: previewable topic-image candidates before render (multi-candidate search, thumbnail/lightbox preview, explicit pick, unused-candidate cleanup, and image enrichment on import)

## License notes
- HyperFrames: Apache 2.0 (`hyperframes` npm package).
- GSAP 3.15.1: Standard "No Charge" GSAP License (Webflow, effective 2025-04-30; last modified 2025-05-30). Free for commercial use, all plugins included. Restriction: no use inside no-code visual animation builders competing with Webflow, no removal of proprietary notices, no reverse engineering to build competing products. This app renders preset HTML templates and does not expose a visual animation builder. Official terms: https://gsap.com/community/standard-license
- `node-edge-tts` 1.2.12: MIT (default TTS provider; uses Microsoft Edge's free online TTS service without an API key, unofficial, requires internet).
- Asset sources and licenses are recorded in `assets/LICENSES.md`.

## Commands
```bash
bash scripts/check-env.sh
bash scripts/setup.sh
npm ci
npx prisma migrate deploy   # or npx prisma migrate dev in development
npm run render:m1
npm run dev                 # Web Preview on port 8080
npm run worker              # separate terminal, processes 1 job at a time
npm test
```

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
