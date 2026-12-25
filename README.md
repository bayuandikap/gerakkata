# GerakKata

Pembuat video motion-graphics bernarasi dari satu kalimat atau skrip. Gratis, self-hosted, tanpa layanan berbayar. Antarmuka Bahasa Indonesia.

> **Status: Milestone 4** — antarmuka web Bahasa Indonesia (input, editor storyboard, progress, pratinjau MP4) + worker Node terpisah yang memproses antrean SQLite satu job per waktu.

## Prasyarat
- Google Cloud Shell (Node.js >= 22.19, `npm`, akses `sudo` untuk `apt-get`)
- Tidak butuh GPU
- Ruang `$HOME` yang persisten (5 GB); hanya `$HOME` yang bertahan antar sesi

## Setup dari nol di Cloud Shell

```bash
# 1. Kloning repositori private (ganti URL repo Anda)
git clone <PRIVATE_REPO_URL> "$HOME/gerakkata"
cd "$HOME/gerakkata"

# 2. Cek sumber daya sebelum mengatur opsi render
bash scripts/check-env.sh

# 3. Pasang ulang paket sistem (idempoten; jalankan ulang di sesi Cloud Shell baru)
bash scripts/setup.sh

# 4. Pasang dependensi Node dan buat klien Prisma
npm ci
npx prisma migrate dev --name init

# 5. Salin contoh konfigurasi (isi GEMINI_API_KEY hanya bila sudah tersedia)
cp .env.example .env

# 6. Uji toolchain M1: satu template hardcoded → MP4 540x960
npm run render:m1
ffprobe -hide_banner storage/renders/m1-test.mp4

# 7. Uji M2: TTS (node-edge-tts, butuh internet) + musik + subtitle word-highlight
npm test
npm run render:m2
ffprobe -hide_banner storage/renders/m2-test.mp4

# 8. Uji M3: storyboard generator (butuh GEMINI_API_KEY gratis di .env)
npm run storyboard:generate -- "Tips hemat listrik di rumah"
# Tanpa API key, uji alur validasi + retry dengan provider demo:
npm run storyboard:generate -- "Tips hemat listrik di rumah" --demo

# 9. Uji M4: jalankan web UI (Terminal 1) dan worker (Terminal 2)
npm run dev       # Web Preview di port 8080
npm run worker    # memproses 1 render job per waktu dari SQLite
```

Kunci Gemini gratis: https://aistudio.google.com/apikey (tanpa kartu kredit). Simpan di `.env` sebagai `GEMINI_API_KEY`; jangan pernah commit `.env`. Model default: `gemini-3.5-flash-lite` (free tier; `gemini-2.5-flash` sudah tidak tersedia untuk pengguna baru).

Buka **Web Preview port 8080**: masukkan ide → **Buat storyboard** → sunting narasi/teks layar di editor → **Simpan storyboard** → **Render video** → pantau progres lalu putar/unduh MP4 di halaman yang sama. Pastikan `npm run worker` aktif di terminal kedua; bila antrean menumpuk tanpa worker, UI akan mengingatkan.

`storage/` berisi database SQLite dan hasil render; tidak masuk git. `scripts/setup.sh` menginstal `ffmpeg`, font, dan dependensi Chromium, lalu mengunduh `chrome-headless-shell` untuk HyperFrames ke `$HOME/.cache/hyperframes`. Jalankan ulang `scripts/setup.sh` setelah sesi Cloud Shell baru karena perubahan sistem di luar `$HOME` tidak persisten.

### Catatan ruang disk di Cloud Shell
Pemisahan `$HOME` hanya 4,8 GB (terpakai ~3,9 GB oleh environment + `node_modules`), sementara HyperFrames menolak render bila ruang bebas di direktori kerja < 1 GB. Karena itu komposisi dan file sementara render dibuat di `/tmp/gerakkata` (overlay ~29 GB bebas), lalu MP4 final disalin ke `storage/renders/` di `$HOME`. Untuk render penuh, jalankan `npm cache clean --force` bila perlu dan pastikan `bash scripts/check-env.sh` menunjukkan ruang bebas yang cukup.

## Lisensi
- HyperFrames: Apache 2.0.
- GSAP: Standard "No Charge" GSAP License (Webflow) — gratis untuk penggunaan komersial; rincian di `AGENTS.md`.
- Sumber dan lisensi aset musik/SFX/font dicatat di `assets/LICENSES.md`.

## Struktur ringkas
```text
scripts/check-env.sh   # nproc, free -h, df -h, cek tooling
scripts/setup.sh       # reinstall paket sistem (idempoten)
scripts/render-m1.ts   # uji render template hardcoded
templates/             # HTML/CSS/GSAP template (LLM tidak pernah menulis ini)
prisma/schema.prisma   # Project, Scene, RenderJob
src/app/               # Next.js App Router (UI Bahasa Indonesia + API routes)
src/components/        # komponen klien editor & pratinjau
src/worker/            # worker Node terpisah (1 job per waktu)
src/lib/jobs/          # antrean SQLite atomik
src/lib/render/        # pipeline render worker (TTS → HyperFrames → FFmpeg)
storage/               # DB + render output (gitignored)
```
