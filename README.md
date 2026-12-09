# Sarasi — Sambirejo

Pendamping kesehatan warga Desa Sambirejo untuk demo GSDI 2026. Sarasi
menerima pesan Telegram/WhatsApp, melakukan triage tanda bahaya, memberi
edukasi bersitasi, mengingatkan obat/kontrol, menavigasi faskes, dan
meneruskan tiket ke kader/puskesmas. Sarasi bukan dokter: tidak mendiagnosis,
meresepkan, atau menetapkan dosis.

Status: **PR-0 fondasi**. Belum ada fitur yang menghadap warga, aturan klinis
yang disetujui, atau data nyata. Dokumen kebutuhan ada di
[`PRD_Sambirejo_Sarasi.md`](PRD_Sambirejo_Sarasi.md), perilaku yang dapat diuji
di [`docs/SPEC.md`](docs/SPEC.md), dan urutan fase di
[`docs/EXECUTION_PLAN.md`](docs/EXECUTION_PLAN.md).

## Prasyarat

- Node.js 22.18+
- pnpm 12
- Docker (PostgreSQL 16 lokal) atau PostgreSQL 16 yang dapat diakses
- Bun 1.4 hanya untuk unit test plugin `tooling/oxlint` (bukan runtime aplikasi)

## Menjalankan

```bash
cp .env.example .env
docker compose up -d
pnpm install
pnpm db:migrate
pnpm dev
```

Skrip `dev`, `start`, `db:migrate`, dan `pnpm test` memuat `.env` bila ada.

Liveness: `GET http://localhost:3000/health`. Readiness (termasuk PostgreSQL):
`GET http://localhost:3000/ready`. Keduanya sengaja berbeda: liveness tidak
boleh gagal hanya karena database sedang tidak tersedia.

## Checks

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test            # memakai TEST_DATABASE_URL dari .env
pnpm build
bun test tooling/oxlint
```

`pnpm test` menjalankan unit test dan integrasi PostgreSQL. Test integrasi
membuat schema sementara yang terisolasi, sehingga `TEST_DATABASE_URL` boleh
menunjuk database demo yang sama.

## Struktur

```text
src/app.ts                    komposisi route Hono (health/readiness)
src/main.ts                   entry point proses HTTP
src/platform/config/          validasi environment
src/platform/db/              pool PostgreSQL dan migration runner
migrations/                   migrasi SQL forward-only milik modul
tooling/oxlint/               plugin aturan arsitektur module-driven
tests/integration/            PostgreSQL, migrasi, readiness
docs/                         SPEC, arsitektur, pola kode, ADR, eval
```

Modul kemampuan (`access`, `households`, `conversations`, `triage`,
`education`, `facilities`, `tickets`, `reminders`, `reports`) ditambahkan pada
fase pemiliknya, bukan sebagai folder kosong. Batas impor ditegakkan
`zstack/layer-boundaries` dan `zstack/vendor-boundaries` di
[`.oxlintrc.json`](.oxlintrc.json).

## Batas demo

Hanya fixture sintetis. Aturan red flag, teks darurat, sumber edukasi, retensi,
dan tujuan eskalasi memerlukan persetujuan petugas berwenang sebelum dipakai
dengan warga sungguhan. Jangan commit secret, data kesehatan asli, atau rekaman
audio warga.
