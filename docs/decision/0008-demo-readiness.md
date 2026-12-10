# 0008 — Kesiapan demo satu server

Status: Accepted (demo)

## Konteks

PR-5 harus membuktikan deployment satu server, retensi, beban, golden set, dan
batas metrik. Tidak ada provider STT/model berbayar, Lens terpasang, atau
persetujuan klinis. Klaim yang tidak terukur harus tetap dilaporkan.

## Keputusan

- **Deployment:** Docker multi-stage Node 22 + Compose `compose.prod.yaml` untuk
  PostgreSQL, API, dan worker. API menjalankan migration sebelum HTTP. Reverse
  proxy/TLS diserahkan ke operator.
- **Retensi:** purge harian worker untuk inbox `processed`/`failed` dan complaint
  signals lebih tua dari `RETENTION_DAYS` (default 90). Penghapusan anggota
  tersedia lewat service: memory per sender dibersihkan lalu profil dihapus.
- **Beban:** burst 100 pesan sintetis + klaim paralel diuji; hasil lokal dicatat
  sebagai pipeline, bukan throughput kanal.
- **Golden set:** 60 kasus sintetis berlabel untuk triage, refusal, dan sitasi.
  Skor deterministik dilaporkan; bukan skor model dan bukan validasi klinis.
- **Metrik:** hanya angka yang dijalankan dicatat. Biaya total, STT nyata,
  latency kanal, Lens alert, dan recall klinis final tetap belum terukur.
- **Scope:** tidak menambah provider baru atau mengklaim target PRD tercapai
  tanpa bukti.

## Konsekuensi

- Demo dapat dijalankan dengan `docker compose -f compose.prod.yaml`.
- Kegagalan/provider yang tidak tersedia dilaporkan di README/OPERATIONS, bukan
  dianggap lulus.
- Sebelum pilot: ganti fixture, setujui aturan klinis/teks darurat, ukur STT,
  model, kanal, Lens, retensi, dan lakukan uji beban pada mesin target.