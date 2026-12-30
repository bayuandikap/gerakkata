# GerakKata

Pembuat video motion-graphics bernarasi dari satu kalimat atau skrip. Gratis, self-hosted, tanpa layanan berbayar. Antarmuka Bahasa Indonesia.

> **Status: Milestone 16 + v2** — 7 template HTML/CSS/GSAP untuk 9:16 dan 16:9 dengan gambar topik per scene, 9 gaya visual berbasis data (3 gaya lama + 6 gaya baru dengan warna, font, latar, gerak, transisi, subtitle, musik, dan SFX berbeda), pemilih gaya berkartu dengan pratinjau statis, pencarian & filter kategori, TTS Bahasa Indonesia alami (2 suara Edge + 1 suara Google Translate opsional, kecepatan/nada/jeda, normalisasi teks & kamus pelafalan), teks narasi bergaya bahasa sehari-hari dengan 4 nada (santai/edukatif/promosi/formal), regenerasi per scene, editor storyboard terstruktur per template dengan pratinjau langsung, pengaman perubahan belum disimpan, urutan & duplikat scene, pengaturan rasio/gaya/suara/volume musik & SFX per proyek, ekspor/impor storyboard JSON dengan validasi, render otomatis menyimpan draf, antrean SQLite + worker terpisah, render MP4 9:16/16:9 dengan pilihan kualitas per render (Uji cepat/Full HD), kelola render (batalkan, riwayat, hapus proyek + MP4), pencarian proyek, duplikat proyek untuk variasi, dan subtitle yang menyesuaikan orientasi.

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

# 9. Jalankan aplikasi (M4/M5, dua terminal)
npm run dev       # Terminal 1: Web Preview di port 8080
npm run worker    # Terminal 2: memproses 1 render job per waktu dari SQLite

# 10. Uji M5 end-to-end satu perintah (CLI, Gemini + render)
npm run render:m5 -- "Cara membuat kopi tubruk nikmat di rumah" --duration 60 --style bold --quality full
# --quality test = 540x960 lebih cepat; --quality full = 1080x1920
# Pakai storyboard JSON yang sudah ada:
npm run render:m5 -- --file storage/storyboards/<file>.json --quality full
```

Kunci Gemini gratis: https://aistudio.google.com/apikey (tanpa kartu kredit). Simpan di `.env` sebagai `GEMINI_API_KEY`; jangan pernah commit `.env`. Model default: `gemini-3.5-flash-lite` (free tier; `gemini-2.5-flash` sudah tidak tersedia untuk pengguna baru).

Alur UI: buka **Web Preview port 8080** → masukkan ide → **Buat storyboard** → sunting narasi dan teks layar lewat kolom terstruktur sesuai template (judul, poin daftar, langkah, angka, kutipan, dll.) sambil melihat **Pratinjau langsung** tiap scene → atur urutan scene dengan **↑/↓** → **Simpan storyboard** atau langsung **Render video** (perubahan yang belum disimpan otomatis disimpan lebih dulu; bila isian belum valid render dibatalkan) → pantau progres → putar/unduh MP4. Indikator **perubahan belum disimpan** muncul saat ada suntingan, dan aplikasi meminta konfirmasi sebelum berpindah proyek, membuat storyboard baru, atau menutup tab. Pratinjau memakai template HTML/CSS/GSAP yang sama dengan hasil render di iframe sandbox, dengan GSAP lokal tanpa CDN, dan otomatis menolak isian yang belum valid. Render yang masih menunggu/berjalan bisa dibatalkan lewat **Batalkan render**; **Riwayat render** menyimpan 5 render terakhir per proyek, dan **Hapus proyek** menghapus proyek beserta MP4 terkait (ditolak saat render aktif). Pastikan `npm run worker` aktif di terminal kedua; bila worker tidak berjalan, tugas antrean yang telanjur dibuat otomatis digagalkan setelah 2 menit agar tombol **Render video** tidak terkunci, dan pesan galat/sukses juga tampil tepat di bagian render.

Kualitas render dipilih per render di bagian **3. Render & pratinjau**: **Uji cepat** (540x960 / 960x540, default) untuk mengecek storyboard, atau **Full HD** (1080x1920 / 1920x1080) untuk output akhir. Pilihan kualitas tersimpan di setiap job dan ditampilkan di riwayat render. Nilai `RENDER_QUALITY` di `.env` hanya menjadi default bila kualitas tidak dikirim. Semua template punya tata letak khusus lanskap 16:9 (grid desain 960x540) selain potret 9:16 (540x960), dan subtitle menyesuaikan ukuran serta margin bawah untuk masing-masing orientasi. HyperFrames memakai tier `draft` untuk `test` dan `delivery` untuk `full`. Musik latar dan SFX dibuat lokal dengan FFmpeg (CC0, lihat `assets/LICENSES.md`): gaya lama memakai `assets/music/gerakkata-ambient.mp3` dan `assets/sfx/{pop,whoosh,ding,impact,transition}.mp3`, sedangkan gaya baru memakai trek suasana masing-masing (`acoustic`, `chalk`, `swiss`, `riso`, `neon`, `data`) dan set SFX di `assets/sfx/<set>/`. Pratinjau gaya statis ada di `public/styles/` dan dapat dibuat ulang dengan `npx tsx scripts/generate-style-previews.ts`; aset audio gaya dengan `node scripts/generate-style-assets.mjs`.

Daftar proyek punya kolom **Cari judul atau ide...** untuk mencari proyek lama, dan tombol **Duplikat proyek** menyalin storyboard tersimpan menjadi draf baru tanpa riwayat render—praktis untuk membuat variasi tanpa mengubah proyek asli. Jika ada suntingan yang belum disimpan, aplikasi meminta konfirmasi karena duplikat diambil dari versi tersimpan.

Setiap scene punya gambar topik yang dicari otomatis saat storyboard dibuat (atau diregenerasi) lewat Openverse dan Wikimedia Commons—sumber gratis tanpa API key. LLM hanya mengusulkan kata kunci bahasa Inggris yang konkret; server mengunduh gambar berlisensi komersial ke `storage/images/` dan menyimpan metadata atribusinya (sumber, penulis, lisensi) bersama scene di SQLite. Di editor, kartu scene menampilkan **Gambar topik** dengan kolom kata kunci, tombol **Cari gambar**, pratinjau kecil, tautan sumber, dan **Hapus gambar**; perubahan kata kunci/gambar ikut dilacak sebagai perubahan belum disimpan. **Cari gambar** mengunduh beberapa kandidat sekaligus agar bisa dipratinjau di kartu scene (klik untuk memperbesar) dan dipilih lewat **Pakai gambar** sebelum render; kandidat yang tidak dipakai dibersihkan otomatis. Gambar yang sudah dipilih juga bisa diperbesar dari thumbnail-nya. Pratinjau langsung dan render memakai gambar lokal yang sama (disalin ke folder kerja HyperFrames), gambar juga ikut tersalin saat duplikat scene/proyek, ekspor/impor JSON (impor juga melengkapi gambar sebelum proyek dibuka), dan dibersihkan dari `storage/images/` bila tidak dipakai lagi. Worker juga berusaha melengkapi gambar untuk scene lama yang belum punya berkas gambar.

Setiap kartu scene punya tombol **Duplikat** untuk menyalin scene tepat di bawah aslinya—termasuk template, narasi, teks layar, efek suara, dan parameter visual—sebagai salinan mandiri yang bisa disunting terpisah. Batas maksimal tetap 12 scene.

Setiap scene juga mendukung **gambar terkait** (opsional): unggah berkas sendiri (JPG/PNG/WebP/GIF, maks. 5 MB), gunakan **Unduh otomatis** dari sumber gratis (Openverse/Wikimedia), atau **Buat gambar AI** (Gemini/Pollinations gratis, tanpa kunci berbayar). Klik **Pratinjau** atau gambar mini untuk memperbesar gambar, dan **Hapus gambar** untuk melepasnya dari scene sekaligus membersihkan berkas tersimpan bila tidak dipakai scene lain. Gambar yang dipilih ikut tampil di pratinjau langsung dan disalin ke komposisi saat render.

Storyboard juga bisa dipindahkan lewat JSON: tombol **Ekspor JSON** di editor mengunduh versi tersimpan proyek (judul, ide, pengaturan, volume, dan seluruh scene), sedangkan **Impor JSON** di daftar proyek memvalidasi berkas dengan Zod lalu membuat proyek draf baru tanpa riwayat render. Impor menolak berkas rusak, format/versi yang tidak dikenal, atau data di luar batas aman; bila ada suntingan belum disimpan, aplikasi meminta konfirmasi sebelum mengekspor versi tersimpan atau beralih ke hasil impor.

Di editor, **Rasio video**, **Gaya visual**, **Suara narasi**, dan **Nada bahasa** bisa diubah kapan saja tanpa membuat ulang storyboard. Gaya visual dipilih lewat kartu bergambar pratinjau dengan pencarian dan filter kategori (Bersih, Berani, Tenang, Papan Tulis, Papan Kapur, Swiss Grid, Risograph, Neon Malam, Data Story); setiap gaya mengatur warna, font, latar, tempo/easing gerak, transisi, tampilan subtitle, suasana musik, dan set SFX. Menambah gaya baru cukup menambahkan satu berkas JSON di `src/lib/styles/data/` tanpa mengubah pipeline. Perubahan rasio langsung mengubah pratinjau dan tata letak template (9:16/16:9), perubahan gaya diterapkan ke semua scene saat disimpan, dan suara baru dipakai pada render berikutnya. Semua perubahan ini ikut dilacak sebagai perubahan belum disimpan. Setiap job render menyimpan snapshot rasio video sendiri, jadi riwayat render lama tetap menampilkan label resolusi yang akurat meskipun proyek diubah ke rasio lain.

Narasi memakai TTS Bahasa Indonesia alami: pilih suara (Gadis/Ardi dari Edge TTS, atau Google Translate opsional), atur kecepatan, nada, jeda antarkalimat, dan jeda antarsegmen, serta suntikkan daftar pelafalan (mis. singkatan/angka) di panel pengaturan suara. Teks dinormalisasi sebelum dibaca (angka, mata uang Rp, persen, singkatan) dan audio dinormalisasi kenyaringannya (`loudnorm`) dengan musik yang otomatis meredup saat narasi berbicara. Saat membuat storyboard, pilih nada bahasa (Santai/Edukatif/Promosi/Formal); prompt menolak frasa klise dan data karangan, dan tiap scene punya tombol **Regenerasi** untuk menulis ulang draf scene itu saja tanpa menyimpan otomatis.

Di editor, slider **Volume musik latar** (default 18%) dan **Volume efek suara** (default 45%) bisa diatur dari 0% (mati) sampai 100%, disimpan bersama storyboard, dan dipakai worker saat render; suara narasi selalu penuh. Perubahan volume ikut terdeteksi sebagai perubahan belum disimpan dan tersimpan otomatis sebelum render.

`storage/` berisi database SQLite, gambar topik (`storage/images/`), dan hasil render; tidak masuk git. `scripts/setup.sh` menginstal `ffmpeg`, font, dan dependensi Chromium, lalu mengunduh `chrome-headless-shell` untuk HyperFrames ke `$HOME/.cache/hyperframes`. Jalankan ulang `scripts/setup.sh` setelah sesi Cloud Shell baru karena perubahan sistem di luar `$HOME` tidak persisten. `npm run worker` kini memeriksa `ffmpeg`, `ffprobe`, dan `chrome-headless-shell` lebih dulu lewat `scripts/ensure-render-deps.sh` dan otomatis menjalankan `scripts/setup.sh` bila ada yang hilang, jadi Anda tidak perlu mengingat langkah setup manual di sesi baru.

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
scripts/render-m2.ts   # uji TTS + subtitle + musik
scripts/render-m5.ts   # render end-to-end M5 (Gemini → SQLite → pipeline)
scripts/generate-style-assets.mjs # buat ulang musik & SFX gaya (FFmpeg, CC0)
scripts/generate-style-previews.ts # buat ulang pratinjau gaya di public/styles
templates/             # 7 komposisi HTML/CSS/GSAP (LLM tidak pernah menulis ini)
assets/                # musik & SFX lokal (CC0), catatan lisensi
prisma/schema.prisma   # Project, Scene, RenderJob
src/app/               # Next.js App Router (UI Bahasa Indonesia + API routes)
src/components/        # komponen klien editor & pratinjau
src/worker/            # worker Node terpisah (1 job per waktu)
src/lib/jobs/          # antrean SQLite atomik
src/lib/render/        # pipeline render worker (TTS → HyperFrames → FFmpeg)
src/lib/styles/        # registry gaya berbasis data JSON + runtime CSS/GSAP
public/styles/         # pratinjau PNG statis tiap gaya
storage/               # DB + render output (gitignored)
```
