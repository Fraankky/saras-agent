# Sarasi — Sambirejo

Pendamping kesehatan warga Desa Sambirejo untuk demo GSDI 2026. Sarasi
menerima pesan Telegram/WhatsApp, melakukan triage tanda bahaya, memberi
edukasi bersitasi, mengingatkan obat/kontrol, menavigasi faskes, dan
meneruskan tiket ke kader/puskesmas. Sarasi bukan dokter: tidak mendiagnosis,
meresepkan, atau menetapkan dosis.

Status: **PR-1 ingress + keselamatan**. Yang sudah ada: webhook teks dua kanal,
deduplikasi inbox, rate limit per pengirim yang tidak menghabiskan kuota untuk redelivery, triage T0 sintetis tanpa model,
outbox + worker dengan lease/fencing, respons darurat, dan trace korelasi.
Belum ada consent, profil keluarga, edukasi bersitasi, tiket, reminder, atau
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
src/modules/conversations/         intake, inbox, outbox, delivery
src/modules/triage/                aturan demo + gate persetujuan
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
- Consent, retensi, tiket, reminder, edukasi, dan RBAC dusun menyusul pada fase
  berikutnya.