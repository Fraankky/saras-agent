# Operasi demo Sarasi

Dokumen ini untuk deployment satu server demo. Bukan pedoman produksi klinis.
Semua data harus sintetis sampai persetujuan, retensi, dan MoU tersedia.

## Deploy satu server

```bash
cp .env.production.example .env.production
# isi secret asli; nilai acak untuk DB harus URL-safe, mis. openssl rand -hex 32
docker compose -f compose.prod.yaml -f compose.demo.yaml \
  --env-file .env.production up -d --build
```

Perintah di atas adalah demo terkontrol dengan rule pack sintetis. Worker
`NODE_ENV=production` tanpa override menolak start sampai rule pack disetujui;
gunakan `compose.prod.yaml` saja hanya setelah persetujuan klinis.

API menjalankan migration checksum terlebih dahulu, lalu HTTP. Worker berjalan
sebagai proses terpisah dengan database yang sama. PostgreSQL memakai volume
`sarasi-pg`; backup dengan `pg_dump` sebelum upgrade.

Tidak ada reverse proxy/TLS di Compose ini. Tempatkan API di belakang reverse
proxy HTTPS yang membatasi ukuran/rate request dan tidak mengekspos database.
Console demo memakai cookie API key; hanya untuk demo terkontrol.

## Health dan pemulihan

- `GET /health` — liveness proses.
- `GET /ready` — PostgreSQL.
- Worker tidak punya healthcheck Compose; cek log `worker.started` dan
  `worker.stopping`. Restart worker aman karena klaim memakai lease/fencing.
- `docker compose -f compose.prod.yaml logs -f api worker`

## Retensi

`RETENTION_DAYS` (default 90) menjalankan purge harian dari worker untuk inbox
`processed`/`failed` yang lama (outbox ikut cascade) dan complaint signals lama.
`deleteMemberData(memberId)` menghapus memory anggota dan profil; belum ada
route publik untuk permintaan hapus. Kebijakan retensi final belum disetujui.

## Beban dan backpressure

`pnpm test` mencakup burst 100 pesan, klaim paralel, deduplikasi webhook, dan
rate limit. Pada mesin demo, burst 100 pesan sintetis selesai sekitar 1,4 detik
dengan 4 processor; ini ukuran pipeline lokal, bukan jaminan kanal produksi.
Jalankan ulang di mesin target dan catat p50/p95 sebelum demo.

Batas yang belum diuji pada beban nyata: throughput Telegram/Fonnte, latensi
STT/model, backlog Lens, dan efek Lens co-location. Jangan mengklaim angka
end-to-end kanal tanpa pengukuran tersebut.

## Evaluasi yang sudah dijalankan

- Golden set sintetis 60 kasus: T0 recall 1.0, non-emergency routing 1.0,
  refusal 1.0, citation grounding 1.0. Ini **deterministik**, bukan skor model
  atau validasi klinis.
- T0 sintetis 9 kasus melalui intake → triage → outbox → fake channel: 843 ms
  total (bukan latency kanal nyata).
- Queue burst 100 pesan: 1.392 ms di mesin demo.

## Yang belum terukur / belum ada

- Provider STT nyata, akurasi bahasa Jawa/Indonesia campuran, biaya voice.
- Model generatif/Agent, Studio, eval Lens, dan alert Lens.
- Biaya total per percakapan (model + STT/TTS + kanal); target `<Rp500` belum
  dibuktikan.
- Pengiriman tiket ke kanal kader, konsol produksi, pengulangan reminder harian.
- Validasi klinis red flag/teks darurat; rule pack masih `unapproved-demo`.

## Lens opsional

Isi `ANVIA_LENS_BASE_URL`, public key, dan secret key pada environment API dan
worker. Aplikasi mengekspor span OTLP `sarasi-api`/`sarasi-worker` dengan
metadata opak. Lens adalah stack terpisah (PostgreSQL/ClickHouse/Redis); ukur
RAM/CPU dan pastikan tidak menunda jalur T0. Konfigurasi alert dan verifikasi
UI belum dilakukan pada fase ini.