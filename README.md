# Sarasi — Sambirejo

Pendamping kesehatan warga Desa Sambirejo untuk demo GSDI 2026. Sarasi
menerima pesan Telegram/WhatsApp, melakukan triage tanda bahaya, memberi
edukasi bersitasi, mengingatkan obat/kontrol, menavigasi faskes, dan
meneruskan tiket ke kader/puskesmas. Sarasi bukan dokter: tidak mendiagnosis,
meresepkan, atau menetapkan dosis.

Status: **PR-5 kesiapan demo**. Jalur demo lengkap tersedia: webhook dua
kanal, voice dengan fallback, triage T0, outbox/worker, consent/anggota,
edukasi bersitasi, faskes/navigasi, memori, tiket/RBAC/SLA, reminder, console,
rekap agregat, retensi, dan deployment Compose satu server. Belum ada provider
STT/model nyata, pengiriman tiket ke kanal kader, pengulangan reminder harian,
Lens terpasang, atau persetujuan klinis. Mulai dari
[`docs/OPERATIONS.md`](docs/OPERATIONS.md) untuk deployment dan batas metrik.

Dokumen: [`PRD_Sambirejo_Sarasi.md`](PRD_Sambirejo_Sarasi.md),
[`docs/SPEC.md`](docs/SPEC.md), [`docs/EXECUTION_PLAN.md`](docs/EXECUTION_PLAN.md).

## Prasyarat

- Node.js 22.18+
- pnpm 12
- PostgreSQL 16 (Docker Compose disediakan)
- Bun 1.4 hanya untuk unit test plugin `tooling/oxlint`
- Quint 0.35 + Java 21 untuk verifikasi spec (opsional untuk menjalankan API)

## Menjalankan

```bash
cp .env.example .env
docker compose up -d
pnpm install
pnpm db:migrate
pnpm dev            # API webhook + health
pnpm worker         # proses triage/outbox; butuh token kanal
```

Skrip `dev`, `worker`, `start`, `db:migrate`, dan `pnpm test` memuat `.env` bila
ada. `pnpm worker` memerlukan `TELEGRAM_BOT_TOKEN` dan `FONNTE_TOKEN`; API tetap
bisa menerima webhook tanpa token pengiriman.

Webhook:

```text
POST /webhook/telegram   X-Telegram-Bot-Api-Secret-Token: <TELEGRAM_WEBHOOK_SECRET>
POST /webhook/wa         X-Sarasi-Webhook-Secret: <FONNTE_WEBHOOK_SECRET> atau ?secret=
GET  /api/faskes         direktori + jam mock, verifiedAt, stale
POST /api/tickets        internal token; idempotent sourceEventId
GET  /api/tickets/:id    kader/puskesmas sesuai dusun
POST /api/tickets/:id/ack
POST /api/tickets/:id/resolve
GET  /api/tickets/:id/carry-note
GET  /api/rekap?period=  agregat; kader hanya dusunnya; kelompok <5 ditekan
GET  /console            console demo kader (login API key + CSRF)
GET  /health             liveness
GET  /ready              readiness PostgreSQL
```

Fonnte tidak menandatangani webhook; demo memakai shared secret di header/query
dan mencocokkan `device`. Kredensial di body tidak pernah diterima sebagai bukti
identitas. Produksi WA harus memakai Meta Cloud API dengan signature
verification, bukan pola ini.

## Deploy demo

```bash
cp .env.production.example .env.production
# demo terkontrol (rule sintetis belum disetujui):
docker compose -f compose.prod.yaml -f compose.demo.yaml   --env-file .env.production up -d --build
```

Worker produksi menolak rule pack yang belum disetujui; override demo eksplisit
di atas hanya untuk data sintetis. Baca [`docs/OPERATIONS.md`](docs/OPERATIONS.md) untuk health, backup, retensi,
beban, dan metrik yang belum terukur.

## Checks

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test                 # unit + PostgreSQL + ITF replay
pnpm build
pnpm verify:spec          # Quint typecheck/test/run/verify
pnpm traces:generate      # regenerate specs/traces dengan seed tetap
bun test tooling/oxlint
```

`pnpm test` memakai `TEST_DATABASE_URL` dari `.env`/environment dan membuat
schema PostgreSQL sementara. `pnpm verify:spec` membutuhkan Quint; Apalache
dibatasi 5 langkah karena state-space lebih dalam melewati batas waktu mesin
demo. Sepuluh trace ITF deterministik disimpan di `specs/traces/` dan direplay
terhadap model transisi TypeScript.

## Struktur

```text
src/app.ts                         komposisi route Hono
src/main.ts                        entry point API
src/worker.ts                      proses triage + delivery
src/adapters/channels/             webhook dan sender Telegram/Fonnte
src/modules/access/                identitas pengirim kanal
src/modules/conversations/         intake, inbox, outbox, delivery, memory port
src/modules/households/            anggota, tautan pengirim, consent
src/modules/education/             retrieval, sitasi, refusal, composer demo
src/modules/facilities/            direktori dan jadwal mock
src/modules/tickets/               tiket, RBAC dusun, ACK/resolve, SLA
src/modules/reminders/             jadwal, occurrence, lease, konfirmasi
src/modules/reports/               sinyal keluhan + agregasi/suppression
src/ui/console/                    console demo kader/puskesmas
src/adapters/speech/               kontrak STT; provider nyata belum dipasang
src/modules/triage/                aturan demo + gate persetujuan
src/adapters/memory/               Anvia Postgres memory adapter
src/platform/config/               validasi environment
src/platform/db/                   pool PostgreSQL + migration runner
src/platform/observability/        OTel/Lens tracer dan konteks
src/platform/security/             verifikasi shared secret
migrations/                        migrasi SQL forward-only
specs/                             model Quint + trace ITF
tooling/oxlint/                    plugin aturan arsitektur module-driven
tests/integration/                 PostgreSQL, webhook, T0, delivery
```

Batas impor ditegakkan `zstack/layer-boundaries` dan
`zstack/vendor-boundaries` di [`.oxlintrc.json`](.oxlintrc.json).

## Batas keselamatan dan demo

- Rule pack triage saat ini `unapproved-demo`; `pnpm worker` menolak start pada
  `NODE_ENV=production` sampai ada rule pack berstatus `approved`. Teks darurat
  dan aturan gejala belum disetujui klinis.
- Hanya fixture sintetis. Jangan commit secret, data kesehatan asli, atau audio
  warga.
- Pengiriman eksternal bersifat at-least-once attempt. Satu outbox logis dapat
  terkirim ulang jika respons kanal hilang setelah pengiriman berhasil.
- Lens adalah stack terpisah. Aplikasi mengekspor span OTLP bila
  `ANVIA_LENS_BASE_URL`/public/secret key diisi; verifikasi UI Lens belum
  dijalankan tanpa deployment dan kredensial Lens.
- Edukasi demo disusun langsung dari potongan sumber `approved`; tidak ada
  panggilan model, sehingga tidak ada klaim kualitas model. Agent model,
  Studio, dan eval Lens belum diaktifkan tanpa kredensial/infrastruktur.
- Consent disimpan per purpose dan dapat dicabut lewat service; belum ada alur
  onboarding/consent di chat. Memori hanya ditulis setelah consent profil aktif.
- Tiket T0 hanya dibuat bila anggota terkonfirmasi dan consent eskalasi aktif.
  Pengiriman tiket ke kanal kader/console belum ada; saat ini lewat API tiket.
- Reminder dari chat membuat satu occurrence pada jam yang disebut. Konfirmasi
  warga lewat chat didukung; pengulangan harian dan pengingat obat berulang
  belum ada. Worker mengirim occurrence jatuh tempo.
- Voice memakai kontrak `SpeechTranscriber`; demo/test memakai fixture terukur.
  Provider STT nyata belum dipilih, sehingga akurasi bahasa Jawa/Indonesia dan
  biaya suara belum terukur. Confidence <0.6 selalu jatuh ke klarifikasi.
- Rekap hanya agregat; kader dibatasi dusun; kelompok <5 ditekan setelah filter.
  Worker menjalankan purge retensi harian; penghapusan anggota tersedia lewat service.
- Biaya total per percakapan (model + STT/TTS + kanal) belum terukur karena
  provider berbayar belum dikonfigurasi; kolom biaya STT dicatat per pesan.
- Golden set 60 kasus sintetis: T0 recall deterministik 1.0, refusal 1.0,
  citation grounding 1.0. Ini bukan skor model/klinis; lihat OPERATIONS.
- Sumber pengetahuan saat ini fixture sintetis; belum ada persetujuan klinis
  atau kurasi sumber resmi.
- Tiket, reminder, RBAC dusun, dan retensi dasar sudah tersedia; penghapusan
  menyeluruh dan kebijakan retensi final masih memerlukan persetujuan operasional.