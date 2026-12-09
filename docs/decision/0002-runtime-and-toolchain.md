# 0002 — Runtime Node.js, Hono, pnpm, dan oxc

Status: Accepted

## Konteks

Rencana eksekusi mengunci Node.js + Hono + TypeScript + PostgreSQL dengan pnpm
untuk satu demo satu server. Fondasi harus dapat diuji tanpa menyalakan proses
HTTP nyata, membedakan liveness dari readiness, dan menegakkan batas modul
sebelum modul pertama dibuat. CI harus menjalankan pemeriksaan yang sama dengan
lokal, termasuk integrasi PostgreSQL.

## Keputusan

- **Runtime:** Node.js 22 LTS. TypeScript 5.9, ESM (`"type": "module"`), mode
  `NodeNext`, dan specifier relatif berakhiran `.js`. Build `tsc` ke `dist/`;
  aplikasi dijalankan dengan `node dist/main.js`.
- **HTTP:** Hono 5 dengan `@hono/node-server`. `createApp()` menerima dependensi
  (saat ini `checkDatabase`) sehingga route dapat diuji dengan `app.request()`
  tanpa port atau pool nyata.
- **Database:** PostgreSQL 16 melalui `pg.Pool`. Belum ada ORM; SQL tinggal di
  `src/platform/db/` dan `src/modules/*/persistence/`. Migration runner dimiliki
  aplikasi (lihat ADR 0003).
- **Package manager:** pnpm 12. Build script yang diizinkan dicatat eksplisit
  di `pnpm-workspace.yaml` (`allowBuilds`), bukan diizinkan global.
- **Test:** Vitest 5 untuk unit dan integrasi. Test integrasi membuat schema
  PostgreSQL sementara dan tidak memakai database produksi.
- **Lint/format:** `oxlint` + `oxfmt` dengan plugin `zstack`. Baseline
  correctness/suspicious/perf dipertahankan, aturan UI dimatikan karena ini
  backend, dan `zstack/layer-boundaries`/`vendor-boundaries` disesuaikan dengan
  `src/modules`, `src/adapters`, `src/platform`, serta composition root.
  `zstack/no-comments` dimatikan agar invariant keselamatan dapat ditulis dekat
  kodenya; rationale produk tetap tinggal di `docs/`.
- **CI:** GitHub Actions, Node 22, pnpm, service PostgreSQL 16; urutan
  `format:check → lint → typecheck → test → build`, lalu unit test plugin
  `tooling/oxlint` dengan Bun.

## Alternatif yang dipertimbangkan

- **Bun sebagai runtime:** ditolak untuk fase ini karena rencana mengunci Node +
  Hono dan ekosistem `pg`/worker lebih mudah diprediksi. Bun hanya dipakai untuk
  test plugin lint upstream.
- **Express/Fastify:** Hono memberi `Request`/`Response` standar dan
  `app.request()` untuk test tanpa server.
- **Drizzle/ORM sejak awal:** ditunda. Query dan transaksi eksplisit lebih mudah
  diaudit untuk deduplikasi, RBAC dusun, dan outbox; ORM dapat ditambahkan di
  balik interface persistence bila terbukti mengurangi kesalahan.
- **ESLint/Prettier:** oxlint/oxfmt dipilih sesuai rencana eksekusi dan plugin
  batas arsitektur yang sudah tersedia.
- **Mode bundler tanpa ekstensi `.js`:** ditolak karena output Node ESM harus
  dapat dijalankan langsung tanpa bundler tambahan.

## Konsekuensi

- Semua impor relatif di `src/` dan `tests/` memakai akhiran `.js`.
- Penambahan modul atau seam baru harus disertai pembaruan graph di
  `.oxlintrc.json`; test dikecualikan dari aturan layer/vendor.
- Migration runner dan ledger adalah kode milik aplikasi, bukan tool eksternal
  (ADR 0003).
- `bun test tooling/oxlint` memerlukan Bun dan binary `oxlint` dari
  `node_modules`; harness vendored diarahkan ke binary tersebut agar tidak
  bergantung pada script `bun lint` global.
- Node 22.18+ diperlukan untuk `Promise.withResolvers` dan type stripping lokal
  yang dipakai tooling; runtime produksi tetap hasil build.