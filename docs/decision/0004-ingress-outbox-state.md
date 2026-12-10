# 0004 — State machine inbox/outbox PR-1 (Proposed)

Status: Accepted — disetujui pengguna pada 2026-12-10

## Konteks

Jalur T0 harus menyimpan pesan sebelum ACK, memprosesnya tanpa model, dan
mengirim balasan darurat walau worker restart. Di PR-1 belum ada tiket atau
reminder, tetapi balasan T0 tetap memerlukan antrean yang tahan crash. Model
Quint di [`specs/ingress_outbox.qnt`](../../specs/ingress_outbox.qnt) membatasi
perilaku yang diizinkan sebelum kode TypeScript ditulis.

## Keputusan yang diusulkan

- Inbox memiliki kunci unik `(channel, external_message_id)`; redelivery tidak
  membuat pesan logis kedua.
- Satu pesan yang selesai triage menghasilkan tepat satu baris outbox; tidak ada
  outbox tanpa inbox selesai.
- Klaim memakai lease dan token fencing. Worker dengan lease kedaluwarsa atau
  token lama tidak boleh menyelesaikan pekerjaan.
- Inbox diproses berurutan per sesi. Pesan berikutnya tidak diklaim selama pesan
  sebelumnya masih `pending`/`processing`.
- Outbox dikirim berurutan per sesi. Balasan berikutnya hanya boleh tercatat
  terkirim setelah balasan sebelumnya terkirim, mati, atau pesan sebelumnya
  gagal terminal.
- Percobaan dibatasi. Pesan/outbox yang gagal terminal tidak memblokir sesi
  selamanya, tetapi tidak pernah dianggap terkirim.
- Pengiriman eksternal bersifat at-least-once attempt; aplikasi mencatat paling
  banyak satu status `sent` per outbox. Duplikasi kirim eksternal setelah respons
  kanal hilang tetap mungkin dan harus ditangani di adapter/kanal, bukan
  diklaim sebagai exactly-once.

## Invariant (bahasa biasa)

1. **Satu pesan logis per ID kanal.** Duplikat tidak menambah inbox atau efek.
2. **Satu balasan logis per inbox selesai.** Outbox ada jika dan hanya jika inbox
   berstatus selesai.
3. **Inbox selesai paling banyak sekali.** Token/lease mencegah worker basi.
4. **Pengiriman tercatat paling banyak sekali.** Status `sent` dan hitungan
   delivery konsisten.
5. **Urutan sesi inbox.** Pesan selesai hanya jika pesan sebelumnya di sesi yang
   sama selesai atau gagal terminal.
6. **Urutan sesi outbox.** Balasan terkirim hanya jika balasan sebelumnya
   terkirim, mati, atau pesan sebelumnya gagal terminal.
7. **Batas percobaan.** Attempt inbox/outbox tidak melebihi batas.

## Verifikasi saat ini

- `quint typecheck specs/ingress_outbox.qnt` — lulus.
- `quint test specs/ingress_outbox.qnt` — 5 witness lulus.
- `quint run --max-samples=10000 --max-steps=20` — tidak ada pelanggaran;
  observasi duplikat, reclaim lease, retry delivery, delivered, dan failed
  semuanya tercapai.
- `quint verify --max-steps=5` (Apalache) — lulus, 97 detik.
- `quint verify --max-steps=6` melewati batas 10 menit pada mesin ini dan
  dihentikan. Itu bukan bukti penuh untuk seluruh kedalaman; residual risk
  dicatat dan ditutup sebagian oleh 10.000 trace acak sampai 20 langkah serta
  replay ITF setelah implementasi. Model-check 4 langkah tidak boleh diklaim
  sebagai bukti tak terbatas.

## Implementasi

- Model transisi TypeScript ada di
  `src/modules/conversations/domain/inbox-state.ts`; nama action dan invariant
  dipetakan 1:1 dari `specs/ingress_outbox.qnt`.
- Persistence PostgreSQL ada di `src/modules/conversations/persistence/` dan
  menegakkan guard yang sama secara atomik: unique inbox, unique outbox per
  inbox, `FOR UPDATE SKIP LOCKED`, lease via `claimed_at`, token klaim,
  `NOT EXISTS` untuk urutan sesi, dan batas attempt.
- Replay ITF ada di `tests/formal/ingress-outbox.trace.test.ts`; sepuluh trace
  deterministik disimpan di `specs/traces/`. Replay membuktikan model transisi
  TypeScript mengikuti spec. Perilaku SQL paralel/race diuji terpisah di
  `tests/integration/t0-flow.test.ts`; keduanya diperlukan.
- Verifikasi spec: `pnpm verify:spec` (typecheck, 5 witness, 10.000 trace acak,
  Apalache 5 langkah) dan `pnpm traces:generate`.

## Konsekuensi

- Implementasi TypeScript harus memakai transisi yang sama dan diuji dengan
  replay ITF, bukan hanya unit test buatan tangan.
- Outbox menambah tabel dan worker pada PR-1. PR-3 memperluas dengan tiket,
  reminder, retry SLA, dan pengukuran beban; tidak membuat mekanisme antrean
  kedua.
- Sampai status ADR ini `Accepted`, tidak ada kode produksi inbox/outbox/lease
  yang ditulis.