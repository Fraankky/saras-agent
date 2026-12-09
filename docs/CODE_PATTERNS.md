# Pola kode dan verifikasi

Baca bersama [`ARCHITECTURE.md`](ARCHITECTURE.md) dan [`SPEC.md`](SPEC.md). Pola di sini adalah kontrak rancangan; contoh TypeScript bersifat ilustratif sampai paket, skema, dan implementasi dibuat.

## Modul yang dalam, interface yang kecil

Satu modul menyembunyikan aturan, query, transaksi, dan retry di balik interface yang menjelaskan perilaku. Nama folder `domain`, `application`, `persistence`, dan `http` hanya dibuat ketika ada isinya. Hindari satu file pass-through per operasi dan ekspor semua tabel melalui barrel.

```ts
// src/modules/tickets/contract.ts — kontrak yang dipakai modul lain
type TicketId = string;
type EventId = string;

export interface TicketCommands {
  createEmergency(input: {
    sourceEventId: EventId;
    memberId: string;
    destinationId: string;
    summary: string;
  }): Promise<TicketId>; // retry dengan sourceEventId sama mengembalikan tiket yang sama

  acknowledge(input: {
    ticketId: TicketId;
    actorId: string;
    expectedVersion: number;
  }): Promise<"acknowledged" | "already-acknowledged" | "conflict" | "forbidden">;
}
```

`tickets` sendiri memeriksa assignment kader dan transisi status saat `acknowledge`; route tidak boleh hanya memeriksa bahwa pengguna sudah login. Untuk modul lain, expose proyeksi yang diperlukan, bukan objek database internal.

## Validasi di batas sistem

- Adapter kanal menerima input `unknown`, memeriksa autentikasi webhook pada body mentah bila kanal memerlukannya, membatasi ukuran/tipe media, lalu mem-parse ke bentuk `InboundMessage` yang tervalidasi. Semua webhook menggunakan logika intake yang sama.
- Hono route membaca actor dari autentikasi server; ID/peran/dusun dari body atau argumen agent bukan sumber otorisasi. Sanitasi input bukan pengganti RBAC di query dan command.
- `domain/` menerima tipe tervalidasi dan mengembalikan keputusan eksplisit. Ia tidak mengirim pesan, mencatat PHI ke log, atau memanggil LLM.
- Tool Anvia memeriksa izin di handler setiap kali dipanggil. Tool pengambilan data bersifat terbatas, hanya mengembalikan field yang dibutuhkan model. Efek samping kritis seperti tiket darurat dikendalikan aplikasi, bukan semata pilihan agent.

## Triage, identity, dan consent

```ts
type Assessment =
  | { kind: "emergency"; ruleId: string; destination: "urgent-care" }
  | { kind: "clarify"; missing: "member" | "symptom" | "transcript" }
  | { kind: "general"; domain: "anc" | "ptm" | "child" | "medication" | "facility" };
```

Aturan triage adalah fungsi murni atas input yang telah dinormalisasi, versi aturan, dan fakta yang **sudah dikonfirmasi**. Pola teks saja tidak cukup membuktikan keselamatan klinis: kasus yang ambigu harus jatuh ke `clarify`/fallback aman. Jika permintaan dosis sekaligus berisi tanda bahaya, cabang `emergency` didahulukan. Penambahan aturan klinis memerlukan persetujuan pemilik klinis, golden set, dan uji regresi.

Satu pengirim dapat mewakili beberapa anggota; identitas sesi terdiri dari pengirim terautentikasi, kanal, dan anggota yang dikonfirmasi. Profil lintas kanal boleh dipakai hanya setelah identitas dan consent diperiksa lagi. Saat consent dicabut, batalkan job terjadwal dan hentikan akses sesi; lakukan proses retensi/penghapusan sesuai SPEC.

## Transaksi, inbox/outbox, dan race

```text
Webhook → validasi → INSERT inbox(channel, external_id) UNIQUE → ACK
Worker  → claim pekerjaan atomik → cek identitas/triage
        → BEGIN → simpan hasil + tiket unik + outbox → COMMIT
        → sender mengirim outbox → simpan delivery attempt
```

- Kunci deduplikasi diturunkan dari ID pesan kanal, bukan timestamp baru. `UNIQUE` database adalah pertahanan akhir terhadap dua webhook/worker yang berlomba.
- Status tiket memakai transisi bersyarat (`NEW → ACK → RESOLVED`, dan jalur eskalasi SLA yang terdokumentasi) dengan versi/compare-and-swap. ACK duplikat aman, ACK terlambat tidak mengembalikan tiket selesai ke `NEW`.
- Outbox memberi *at-least-once attempt*, bukan jaminan pengiriman tepat sekali ke platform eksternal. Simpan kunci pengiriman, status attempt, dan metadata respons; tangani kemungkinan respons kanal hilang setelah pengiriman berhasil.
- Worker mengklaim pekerjaan dengan transaksi dan lock yang bisa pulih setelah crash (`SKIP LOCKED`/lease); ketika lease habis, penyelesaian worker lama tidak boleh menimpa hasil worker baru. Per sesi percakapan diproses terurut agar dua append memory tidak saling mengacaukan; gunakan kemampuan versioned/idempotent writes Anvia bila sesuai store yang dipilih.
- `specs/` memakai Quint hanya untuk state machine berisiko: deduplikasi + outbox, transisi tiket/ACK, retry + lease pengingat. Buktikan invariant dan replay trace model ke transisi produksi. Ketersampaian pesan dalam 60 detik tetap dibuktikan lewat tes integrasi/latensi nyata.

## Query, N+1, dan indeks

Untuk satu request, ambil identitas pengirim, anggota relevan, consent, dan preferensi dengan query terarah/batch. Daftar tiket/rekap tidak menjalankan query di dalam loop per baris. Isolasi dusun ada di kondisi SQL, bukan filter di memori setelah membaca semua tiket. Indeks mengikuti pola akses nyata: keunikan pesan, `(session_id, created_at)`, `(destination_id, status, created_at)`, dan job `(state, due_at)`; verifikasi melalui `EXPLAIN (ANALYZE, BUFFERS)` pada data sintetis yang cukup besar.

Metrik per request: jumlah query, durasi query, latensi p50/p95/p99 per tahap, antrean dan retry, jumlah pesan duplikat, serta respons kanal yang gagal. Tes integrasi perlu mendeteksi pertumbuhan jumlah query saat jumlah tiket/anggota meningkat, bukan mengunci angka yang belum diukur.

## Rate limit dan backpressure

1. Reverse proxy membatasi ukuran/kecepatan request tak tepercaya; adapter memverifikasi kanal sebelum kerja mahal.
2. Inbox mendeteksi redelivery; kemudian kuota per pengirim/kanal membatasi model dan transkripsi. Batasi ukuran/durasi audio, `maxTurns`, waktu tool, dan konkurensi worker. Ambang awal berada di konfigurasi, ditentukan lewat uji beban dan biaya.
3. Jalur darurat memakai antrean prioritas serta respons template cepat tanpa menunggu model. Kegagalan/penolakan karena trafik tinggi menghasilkan perilaku eksplisit yang diukur, bukan pesan kesehatan yang diam-diam hilang.
4. Patuhi batas kirim dan `Retry-After` kanal; retry dengan backoff dan jitter. Respons HTTP webhook saat beban/galat mengikuti kontrak masing-masing kanal agar tidak menciptakan badai redelivery.

## Anvia, retrieval, dan observabilitas

- Instruksi agent stabil: peran pendamping, domain, batas diagnosis, gaya jawaban. Fakta dinamis (profil, sumber, jam layanan) dimuat melalui context/tool yang terotorisasi per run, bukan disalin ke instruksi global.
- Memory Anvia adalah histori. Tabel keluarga dan consent tetap otoritatif. Dokumen pedoman kecil dapat dicari dengan PostgreSQL full-text search dan disajikan sebagai context aplikasi; `pgvector` hanya bila evaluasi menemukan kegagalan retrieval yang perlu pencarian semantik.
- Sitasi membawa `documentId`, `version`, `section`, serta teks bukti yang dikirim ke model. Validasi referensi terhadap hasil retrieval yang diterima dalam run tersebut; bila tidak cocok, jawab dengan fallback aman.
- Setiap cabang menghasilkan trace/korelasi: webhook, queue wait, triage, STT, retrieval, agent, tool, validasi, tiket, delivery. Gunakan Lens observer untuk Anvia dan instrumentasi aplikasi untuk tahap di luar agent; verifikasi jejak T0 yang melewati agent tetap terlihat di Lens.
- `captureMode: "safe"` sebagai bawaan; tag/metadata memakai ID opak dan kategori rendah kardinalitas, bukan nomor telepon, transkrip, atau isi keluhan. Trace dan log bukan sumber audit keputusan produk.

## Bukti pengujian yang diperlukan

| Jenis | Bukti perilaku |
| --- | --- |
| Unit | Triage, transisi tiket, consent, suppression agregat; input negatif/ambigu. |
| Integrasi PostgreSQL | Webhook duplikat dan paralel, transaksi-outbox, ACK tidak sah, worker crash/reclaim, sesi bersamaan, query count. |
| End-to-end kanal mock | T0 merespons tanpa model, tiket yang layak sampai kader, konfirmasi reminder, rekap tidak membuka sel kecil. |
| Eval Anvia + Lens | Golden set red flag/refusal/sitasi; lihat trace kasus gagal, pisahkan metric invalid dari pass. |
| Operasional | Burst/rate limit, durasi pengiriman T0, backlog, pemulihan worker, biaya percakapan termasuk kanal/voice. |

Perintah checks dan mekanisme PR terdapat di [`EXECUTION_PLAN.md`](EXECUTION_PLAN.md).
