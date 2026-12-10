# 0007 — Pengalaman demo: voice, console, dan rekap agregat

Status: Accepted (demo)

## Konteks

PR-4 membuktikan jalur demo end-to-end: voice dengan fallback aman, navigasi
faskes, surat bawa sebagai ringkasan, console kader, dan rekap agregat. Tidak ada
provider STT/TTS berbayar, kredensial model, atau desain production UI pada fase
ini. Data kesehatan asli tidak boleh dipakai.

## Keputusan

- **Voice:** adapter `SpeechTranscriber` menerima `fileId`/durasi/mime. Hasil
  menyimpan `latencyMs`, `costIdr`, dan `confidence` di inbox. Confidence <0.6
  tidak dianggap fakta; triage jatuh ke `clarify` dengan permintaan klarifikasi.
  Provider STT nyata belum dipasang; test memakai fixture terukur.
- **Faskes:** direktori mock menyimpan `verifiedAt`, penanda `mock`, dan
  `stale` setelah 180 hari. Endpoint detail menambahkan metadata navigasi
  berbasis alamat mock, bukan rute real-time.
- **Surat bawa:** ringkasan teks tiket yang hanya dapat diakses kader/puskesmas
  berwenang; selalu menyatakan bukan rujukan medis resmi.
- **Console:** HTML server-rendered Hono, login API key kader, cookie HttpOnly
  SameSite=Lax, CSRF token untuk POST, dan query tiket terbatas dusun. Ini demo,
  bukan desain sesi produksi.
- **Rekap:** sinyal keluhan hanya menyimpan kategori/usia-band/sex/dusun/action,
  bukan transkrip. `GET /api/rekap` agregat-only; kader dipaksa ke dusunnya;
  `HAVING count >= 5` setelah semua filter, jadi kombinasi filter tidak membuka
  sel kecil. Desa tidak menerima baris individual.
- **Signal idempotensi:** unik per `inbox_message_id` agar retry tidak
  menggandakan sinyal.

## Alternatif yang dipertimbangkan

- **STT berbayar langsung:** ditolak tanpa kredensial/provider yang disetujui;
  kontrak dan fallback disiapkan lebih dulu.
- **UI React/SPA:** ditolak untuk demo; HTML Hono cukup dan lebih mudah diuji.
- **Rekap tanpa suppression:** ditolak; melanggar batas privasi PRD.
- **Surat bawa PDF/resmi:** ditolak; hanya ringkasan teks berlabel.

## Konsekuensi

- Akurasi STT bahasa Jawa/Indonesia campuran, biaya voice, dan biaya total
  percakapan belum terukur; dilaporkan sebagai belum terukur, bukan lulus.
- Console memakai API key di cookie; untuk produksi perlu sesi/OIDC, rotasi,
  HTTPS, dan audit akses.
- Tiket masih diakses lewat API/console; pengiriman ke kanal kader, rekap
  terjadwal, dan retensi otomatis belum ada.
- Rekap dapat menekan seluruh kelompok pada data demo kecil; ini perilaku yang
  diinginkan, bukan bug.