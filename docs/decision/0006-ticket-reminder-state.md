# 0006 — State machine tiket dan reminder PR-3 (Proposed)

Status: Accepted — disetujui pengguna pada 2026-12-10

## Konteks

PR-3 menambahkan tiket kader, ACK, timeout SLA, reminder obat/kontrol, serta
retry/lease pada worker. Jalur ini menyentuh otorisasi, duplikasi, dan pengiriman
eksternal; kesalahan dapat membuat tiket ganda atau pengingat ganda. Model Quint
ditulis sebelum kode produksi.

## Keputusan yang diusulkan — tiket

- Satu tiket per `source_event_id`; retry/create duplikat mengembalikan tiket yang
  sama, bukan tiket kedua.
- Transisi `New → Acked → Resolved`; ACK/resolve bersifat compare-and-set dan
  tidak boleh menurunkan status.
- ACK hanya oleh aktor kader yang berwenang; resolve hanya oleh kader yang
  melakukan ACK/penanggung jawab. ACK duplikat aman.
- Eskalasi SLA hanya untuk tiket `New` setelah deadline; flag eskalasi historis
  tetap ada setelah ACK/resolve.

## Keputusan yang diusulkan — reminder

- Satu occurrence reminder per `(schedule_id, due_at)`; retry/klaim paralel tidak
  boleh mengirim occurrence yang sama dua kali.
- Pengiriman hanya jika consent pengingat aktif dan worker memegang lease/token
  yang valid; worker basi tidak boleh mengirim atau mengonfirmasi.
- Pencabutan consent membatalkan reminder `Scheduled`/`Leased`; riwayat
  `Sent`/`Confirmed` tetap tersimpan, tetapi tidak ada pekerjaan tertunda.
- Konfirmasi hanya setelah `Sent`, paling banyak sekali. Attempt dibatasi;
  kegagalan terminal tidak diklaim terkirim.

## Invariant (bahasa biasa)

1. **Satu tiket per event sumber**; tidak ada dua tiket untuk event yang sama.
2. **Tiket pasti terkait event**; status hanya bergerak maju.
3. **ACK/resolve paling banyak sekali**, dan resolve memerlukan ACK.
4. **ACK hanya kader berwenang**; resolve hanya oleh penanggung jawab.
5. **Eskalasi SLA hanya setelah deadline** dan tidak menghapus riwayat.
6. **Satu kirim per occurrence reminder**; retry tidak menggandakan.
7. **Kirim reminder memerlukan consent saat kirim** dan lease/token valid.
8. **Pencabutan consent tidak menyisakan reminder Scheduled/Leased.**
9. **Konfirmasi hanya setelah kirim**, paling banyak sekali.
10. **Attempt reminder dibatasi**; status akhir konsisten dengan hitungan kirim.

## Verifikasi saat ini

- `quint typecheck` — lulus untuk `specs/tickets.qnt` dan `specs/reminders.qnt`.
- `quint test` — 4 witness tiket + 4 witness reminder lulus.
- `quint run` 10.000 trace × 20 langkah — tanpa pelanggaran; seluruh observation
  tiket dan reminder tercapai.
- `quint verify --max-steps=4` (Apalache) — lulus untuk kedua modul.
- `pnpm verify:spec` menjalankan ketiga spec (ingress/outbox, tiket, reminder).

## Implementasi

- Tiket: `src/modules/tickets/` (contract, domain transition, persistence, HTTP).
  Unique `source_event_id`, transisi `new → acked → resolved`, RBAC dusun di
  query, expected-version CAS, event audit, dan eskalasi SLA.
- Reminder: `src/modules/reminders/` (contract, transition model, persistence,
  worker). Consent pengingat diperiksa di service, DB consent, dan sebelum
  kirim; occurrence unik per schedule (retry tidak membuat occurrence baru);
  klaim lease/token; retry/terminal; cancel saat consent pengingat dicabut;
  konfirmasi lewat chat (`confirmLatest`) setelah occurrence terkirim.
- T0 membuat tiket lewat alur aplikasi hanya jika anggota terkonfirmasi dan
  consent eskalasi aktif; kegagalan tiket tidak membatalkan respons darurat.
- ITF: `specs/tickets.qnt` + 5 trace, `specs/reminders.qnt` + 5 trace, replay di
  `tests/formal/`; `pnpm verify:spec` menjalankan tiga spec.
- Tests: 130 lulus, termasuk RBAC lintas dusun, create idempoten, CAS stale,
  SLA, reminder paralel/confirm/cancel, parsing jam, retry lintas waktu, dan
  T0 ticket.

## Rencana implementasi setelah disetujui

- `src/modules/tickets/` — contract, domain transition murni, persistence
  PostgreSQL dengan unique `source_event_id`, route `POST /api/tickets`,
  `GET /api/tickets/:id`, `POST /api/tickets/:id/ack`; RBAC dusun di query.
- `src/modules/reminders/` — jadwal, occurrence unik, worker claim/lease, consent
  gate, konfirmasi; tidak mengubah dosis.
- `outbox`/worker yang ada diperluas untuk tiket dan reminder; replay ITF untuk
  transisi tiket/reminder.
- Tiket T0 tetap dibuat oleh alur aplikasi, bukan tool agent.

## Konsekuensi

- Sampai status `Accepted`, tidak ada kode produksi tiket/reminder yang ditulis.
- Tiket/reminder yang gagal terminal harus terlihat di laporan/audit; tidak boleh
  dianggap terkirim.
- Verifikasi Apalache dibatasi 4 langkah; residual risk ditutup sebagian oleh
  10.000 trace acak dan replay ITF.