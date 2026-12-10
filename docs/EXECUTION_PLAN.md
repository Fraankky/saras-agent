# Rencana eksekusi — satu fase, satu PR

Status: remote [`Fraankky/saras-agent`](https://github.com/Fraankky/saras-agent.git) dengan base `main`. PR-0 sampai PR-4 sudah merged. PR-5 (deployment, retensi, beban, golden set) diimplementasikan pada branch fase dan menunggu review/merge. Urutan implementasi harus mengikuti [`SPEC.md`](SPEC.md), [`ARCHITECTURE.md`](ARCHITECTURE.md), dan [`CODE_PATTERNS.md`](CODE_PATTERNS.md); PRD tetap sumber kebutuhan produk.

## Catatan pelaksanaan PR-5 (branch, menunggu review)

- Compose satu server: PostgreSQL + API + worker; API migration sebelum HTTP.
- Retensi worker harian untuk inbox/signal lama; service hapus anggota + memory.
- Burst 100 pesan sintetis lulus; ukuran pipeline, bukan throughput kanal.
- Golden set 60 kasus deterministik: T0 recall 1.0, refusal 1.0, grounding 1.0;
  bukan skor model atau validasi klinis.
- STT/model/Lens/biaya nyata tetap belum terukur dan dilaporkan sebagai batas.

## Catatan pelaksanaan PR-4 (merged)

- Voice: kontrak STT + metadata latency/biaya/confidence; confidence rendah
  jatuh ke klarifikasi; provider nyata belum dipasang.
- Faskes: detail + metadata navigasi mock; surat bawa berupa ringkasan teks
  berlabel bukan rujukan resmi.
- Console demo: login API key kader + CSRF; hanya tiket dalam dusun.
- Rekap: agregat-only, kader dibatasi dusun, suppression `<5` setelah filter.
- Belum ada biaya model/kanal nyata, pengiriman tiket ke kanal kader, atau
  pengulangan reminder harian.

## Catatan pelaksanaan PR-3 (merged)

- Tiket: unique source event, RBAC dusun, ACK/resolve CAS, audit event, SLA.
- Reminder: consent purpose terpisah, occurrence unik, lease/fencing, retry,
  konfirmasi, cancel saat consent pengingat dicabut.
- T0 membuat tiket hanya dengan consent eskalasi; kegagalan tiket tidak
  membatalkan respons darurat.
- Quint tiket/reminder lulus; 5 ITF trace per model direplay.
- Belum ada pengiriman tiket ke kanal kader/console, pengulangan reminder
  harian, atau route konfirmasi warga; dicatat sebagai batas PR-4/PR-5.

## Catatan pelaksanaan PR-2 (merged)

- `households`: anggota, tautan pengirim, consent purpose terpisah, resolver
  ambigu/lintas kanal, pencabutan profil.
- `education`: retrieval FTS hanya potongan `approved`, composer deterministik
  berbasis potongan, validator sitasi, refusal diagnosis/resep/dosis, dan
  fallback tanpa bukti. Tidak ada panggilan model pada demo/eval ini.
- `facilities`: direktori mock dengan `verifiedAt`, penanda mock, dan stale.
- Memori `@anvia/memory-postgres` per pengirim+anggota, hanya setelah consent
  profil; `clear` tersedia untuk pencabutan.
- Studio/Agent model/Lens belum diaktifkan tanpa kredensial; hasilnya belum
  terukur dan tidak diklaim lulus.

## Catatan pelaksanaan PR-1 (merged)

- Modul `access`, `conversations`, `triage`; webhook teks Telegram/Fonnte dengan
  shared secret, deduplikasi unik, rate limit per pengirim, dan batas body.
- Triage T0 sintetis berjalan tanpa model; rule pack `unapproved-demo` ditolak
  pada `NODE_ENV=production`. Sembilan kasus T0 sintetis diuji lewat intake,
  proses, dan delivery; tiket belum dibuat (PR-3).
- Inbox/outbox/lease dimodelkan di `specs/ingress_outbox.qnt`, disetujui
  pengguna, dan direplay lewat ITF. Spec lulus typecheck/test/10.000 run;
  Apalache lulus 5 langkah, 6 langkah melewati batas waktu dan dicatat sebagai
  residual risk.
- Trace OTel dengan korelasi intake → triage → delivery diekspor ke Lens bila
  kredensial diisi. Verifikasi UI Lens belum dilakukan (infrastruktur/kredensial
  belum tersedia); ini dilaporkan sebagai belum terukur, bukan lulus.
- Checks: `format:check`, `lint`, `typecheck`, `test`, `build`, `verify:spec`,
  dan `bun test tooling/oxlint`.

## Catatan pelaksanaan PR-0

- Runtime dan toolchain dikunci di [`decision/0002-runtime-and-toolchain.md`](decision/0002-runtime-and-toolchain.md): Node.js 22, Hono 5, TypeScript ESM, pnpm 12, PostgreSQL 16, Vitest, oxlint/oxfmt, GitHub Actions.
- Migration runner dan kebijakan forward-only dicatat di [`decision/0003-migrations.md`](decision/0003-migrations.md). Belum ada tabel domain; inbox menyusul di PR-1.
- Audit skill global terhadap `indrazm/personal-skills` (commit `f77783b`) memasang `engineering-decision`, `quint-spec-verification`, `agent-instruction-audit`, `agent-tool-audit`, dan `optimize-ci`; `oxlint-setup` diperbarui karena versi lama belum memiliki `layer-boundaries`/`vendor-boundaries`. Skill tidak disalin ke folder proyek.
- Checks PR-0: `format:check`, `lint`, `typecheck`, `test` (unit + PostgreSQL), `build`, dan `bun test tooling/oxlint`.
- Persetujuan klinis, teks T0, kurasi sumber, retensi, serta keputusan deploy/Lens tetap belum ada dan tetap menjadi gate fase terkait.

## Persiapan sekali sebelum fase implementasi

1. Tentukan URL repo GitHub, base branch, dan akses push/PR. Jaga file produk yang sudah ada (`PRD_*`), tetapi jangan commit konfigurasi agent lokal (`.agents/`, `skills-lock.json`) atau PDF hasil generate; semuanya sudah masuk `.gitignore`. Instalasi skill tetap global dan tidak disalin ke repo. Tidak ada PR tanpa remote GitHub dan kredensial yang berfungsi.
2. Kunci keputusan runtime: **Node.js + Hono**, PostgreSQL, TypeScript, satu server demo; pilih package manager `pnpm` untuk aplikasi. Bun hanya dibutuhkan bila menjalankan unit test plugin JS dari skill oxlint upstream; sesuaikan command skill Bun-centric ke `pnpm exec oxlint`/`pnpm exec oxfmt` tanpa mengubah cakupan rules. Simpan keputusan pada ADR jika trade-off berubah.
3. Audit skill yang sudah terpasang sebelum menginstal dari [indrazm/personal-skills](https://github.com/indrazm/personal-skills). Pasang secara **global** hanya nama yang dipilih; `code-review`, `create-pr`, dan `oxlint-setup` sudah ada secara global dan mungkin berbeda revisi. Skill `create-pr` bergantung pada **`changes-verification`**, jadi tambahkan sebagai dependensi kesembilan. Jangan membuat salinan skill per proyek atau mengganti versi lama tanpa membandingkan isinya.
4. Tinjau resource server untuk Hono, worker, PostgreSQL, reverse proxy, dan Lens (yang membawa stack penyimpanan sendiri). Jika co-location Lens mengganggu jalur darurat, pisahkan deployment Lens tanpa mengubah kontrak aplikasi.
5. Tetapkan pemilik validasi aturan klinis, teks T0, kondisi eskalasi tanpa consent, data faskes mock, dan retensi. Sampai disetujui, hanya data sintetis dan demo terkendali.

## Fase dan bukti selesai

| PR | Perubahan terfokus | Bukti penerimaan |
| --- | --- | --- |
| **PR-0: docs + fondasi** | Dokumen dan ADR, Git/CI, Hono + TypeScript, PostgreSQL/migrasi, oxc lint/format dan kontrak impor module-driven. | Skrip format/lint/typecheck/test/build berjalan; status repo dan checks terekam. Dokumentasi tidak otomatis membuktikan fitur kesehatan. |
| **PR-1: ingress + keselamatan** | Modul `access`, `conversations`, `triage`; webhook teks dua kanal dengan autentikasi/deduplikasi, kapasitas triage terpisah dari model, respons template darurat, trace intake/triage/delivery. | Uji paralel duplikat, kasus T0 tanpa model, pengiriman dan latensi, reject payload/rate limit, trace cabang T0 di Lens. Aturan klinis menunggu persetujuan. |
| **PR-2: keluarga + edukasi** | `households`, consent, sesi Anvia Postgres, `education`, `facilities` mock, pencarian pedoman terkurasi dan sitasi. Dahulukan fixture/ekspektasi di [`AGENT_RAG_EVAL.md`](AGENT_RAG_EVAL.md). | Pemisahan anggota, akses lintas kanal, pencabutan consent, sitasi tak ada/tidak valid, diagnosis/refusal, eval Lens dan pemeriksaan Studio. |
| **PR-3: tindak lanjut** | `tickets`, `reminders`, outbox/worker, ACK kader, timeout SLA dan retry. Model Quint untuk invariant state sebelum implementasi. | Spesifikasi Quint lulus dan invariant disetujui pengguna; replay trace ke transisi TypeScript, uji race/restart/lease, tanpa tiket atau reminder ganda. |
| **PR-4: pengalaman demo** | Voice terukur, navigasi faskes, surat bawa sebagai ringkasan, console dummy Hono, `reports` agregat. | STT ambigu fallback, RBAC dusun, suppression `<5` setelah filter gabungan, skenario dua kanal dan biaya total. |
| **PR-5: kesiapan demo** | Deployment satu server, pengujian beban/backpressure, retensi/penghapusan, alert/rekap Lens, golden set lengkap dan dokumentasi operasi. | Red-flag recall ≥95% di golden set, larangan diagnosis 100% pada kasus uji, instruksi T0 **dan** tiket yang layak masing-masing <60 detik end-to-end, biaya <Rp500/percakapan demo **terukur**; kegagalan/ketidakpastian dilaporkan, bukan dianggap lulus. |

Fase bukan janji bahwa semua pemeriksaan akan lulus tanpa iterasi. Jika hasil belum memenuhi kriteria, perbaiki dalam fase yang sama sebelum PR. PR-1 membuktikan **respons awal T0**, sementara pengiriman tiket end-to-end baru selesai pada PR-3; jangan gunakan fase antara sebagai layanan warga. Bila satu PR menjadi terlalu besar, pecah berdasarkan perilaku end-to-end tanpa memutus kontrak keselamatan.

## Loop wajib pada setiap fase

```text
1. Baca SPEC/ADR/modul yang relevan → tulis kriteria penerimaan + tes yang membuktikannya
2. Untuk stateful berisiko: Quint spec → typecheck/test/run/verify
   → presentasikan invariant dan minta persetujuan pengguna SEBELUM menulis logika produksi
3. Implementasi kecil pada modul pemilik + adapter; jalankan tes unit/integrasi/eval terkait
4. Jalankan checks lokal yang sama dengan CI; tangani temuan review
5. Commit perubahan fase yang disetujui → jalankan changes-verification pada HEAD final
6. Push branch dan create-pr → pantau CI/temuan PR → selesaikan sampai green
7. Catat PR URL, SHA, hasil cek, keputusan, dan pekerjaan fase berikutnya
```

`create-pr` dari repo skill mewajibkan receipt `changes-verification` pada **commit HEAD akhir**. Jika kode berubah setelah verifikasi, commit lalu jalankan verifikasi ulang. Review dilakukan dengan `code-review` independen; perbaikan temuan wajib diuji ulang. Jangan menggabungkan PR atau mengklaim checks lulus hanya berdasarkan rancangan.

Checks aplikasi yang ditargetkan setelah scaffold tersedia:

```text
pnpm lint           → oxlint --deny-warnings .
pnpm format:check   → oxfmt --check .
pnpm typecheck      → tsc --noEmit
pnpm test           → unit + integrasi relevan (PostgreSQL saat dibutuhkan)
pnpm build          → build Node.js target
```

Konfigurasi `oxlint-setup` menggunakan rule correctness/suspicious/perf serta rule batas modul/vendor yang **disesuaikan** dengan `src/modules`, `src/adapters`, dan `src/platform`. Rule UI/atom dari preset lain tidak dipaksakan. Jika custom plugin upstream digunakan, jalankan juga `bun test tooling/oxlint` di lokal dan CI. Bukti regresi klinis/model berasal dari suite eval dan tidak digantikan lint/typecheck.

## Pemetaan skill ke fase

| Skill dari `indrazm/personal-skills` | Penggunaan |
| --- | --- |
| `engineering-decision` | Catat trade-off yang diterima/diganti di `docs/decision/` (mulai PR-0). |
| `oxlint-setup` | Bootstrap PR-0 dan adaptasi aturan arsitektur module-driven. |
| `quint-spec-verification` | PR-3, atau PR-1 bila logika inbox/outbox/lease sudah membutuhkan state machine; persetujuan invariant adalah gate. |
| `agent-instruction-audit` | Audit eksplisit setelah Agent `education` ada pada PR-2; gunakan kriteria yang relevan untuk bot kesehatan. |
| `agent-tool-audit` | Audit eksplisit tool Anvia yang benar-benar dibuat pada PR-2/PR-3. |
| `code-review` | Review independen sebelum PR setiap fase. |
| `changes-verification` + `create-pr` | Gate commit-bound dan pembuatan PR setiap fase yang siap. |
| `optimize-ci` | Jalankan audit terpisah setelah ada riwayat run CI yang cukup; ukur p50/p95 sebelum mengoptimalkan. Bukan gate kosong pada PR-0. |

Skill audit instruction/tool ditulis untuk Anvia Agent umum dan sebagian contoh membahas coding agent; yang dinilai untuk Sarasi adalah tool authorization, provenance, batas tindakan, konteks, biaya, dan safety klinis. Hindari mendorong bot kesehatan menjadi agent otonom yang mengubah data tanpa pengawasan.

## Pengukuran, bukan asumsi

| Risiko | Instrumentasi dan pembuktian |
| --- | --- |
| N+1 SQL | Hitung query per request dan lakukan uji ukuran data meningkat; profil `EXPLAIN` query rekap/tiket. |
| Race / duplikasi | Jalankan dua request/worker paralel, retry setelah timeout, replay Quint, audit constraint unique dan state. |
| Rate limiting / overload | Burst per pengirim/kanal, ukur queue wait, prioritas T0, fallback dan delivery outcome. |
| Memory bocor | Uji pengirim/anggota/kanal silang, cabut consent, cek akses sesi dan retensi. |
| Trace hilang / PHI bocor | Cari trace untuk T0 dan T1 lewat ID korelasi; cek tag/metadata Lens dengan kasus sintetis. |
| Biaya | Gabungkan usage model Lens dengan biaya STT/TTS dan kanal per percakapan selesai. |

Status keputusan belum final: kapasitas mesin Lens, layanan model/STT, pemilik persetujuan klinis dan teks T0, sumber terkurasi, serta kebijakan retensi. Repo dan base branch sudah tersedia; deploy/push tetap mengikuti gate review, checks, dan merge manusia pada setiap fase.
