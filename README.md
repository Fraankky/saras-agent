# Sarasi — Sambirejo

Pendamping kesehatan warga Desa Sambirejo untuk demo GSDI 2026. Sarasi
menerima pesan Telegram/WhatsApp, melakukan triage tanda bahaya, memberi
edukasi bersitasi, mengingatkan obat/kontrol, menavigasi faskes, dan
meneruskan tiket ke kader/puskesmas. Sarasi bukan dokter: tidak mendiagnosis,
meresepkan, atau menetapkan dosis.

Status: **PR-3 tiket + pengingat**. Yang sudah ada: webhook dua kanal,
deduplikasi, rate limit, triage T0, outbox/worker, consent/anggota, edukasi
bersitasi, faskes mock, memori Anvia, tiket kader dengan RBAC dusun/ACK/SLA,
dan reminder dengan consent/lease/konfirmasi. Belum ada UI console, pengiriman
tiket ke kanal kader, pengulangan reminder harian, Agent model/Studio, atau
deploy. Dokumen kebutuhan: [`PRD_Sambirejo_Sarasi.md`](PRD_Sambirejo_Sarasi.md),
perilaku yang dapat diuji: [`docs/SPEC.md`](docs/SPEC.md), rencana fase:
[`docs/EXECUTION_PLAN.md`](docs/EXECUTION_PLAN.md).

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
GET  /health             liveness
GET  /ready              readiness PostgreSQL
```

Fonnte tidak menandatangani webhook; demo memakai shared secret di header/query
dan mencocokkan `device`. Kredensial di body tidak pernah diterima sebagai bukti
identitas. Produksi WA harus memakai Meta Cloud API dengan signature
verification, bukan pola ini.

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
- Sumber pengetahuan saat ini fixture sintetis; belum ada persetujuan klinis
  atau kurasi sumber resmi.
- Tiket, reminder, RBAC dusun, retensi, dan penghapusan menyeluruh menyusul pada
  fase berikutnya.