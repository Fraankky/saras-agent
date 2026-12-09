# Arsitektur — modular monolith Sarasi

Keputusan: satu backend **Hono di Node.js** pada satu server demo; modul disusun menurut kemampuan produk. PostgreSQL menyimpan data operasional, memory, inbox/outbox, dan jadwal kerja. Worker berjalan sebagai proses terpisah di server yang sama. Studio hanya untuk development; Lens adalah stack observabilitas terpisah, meski dapat ditempatkan pada server demo yang sama bila kapasitasnya terbukti memadai. Dasar keputusan: [`docs/decision/0001-module-driven-monolith.md`](decision/0001-module-driven-monolith.md).

```text
Telegram webhook ───┐
Fonnte webhook ──────┤→ Hono/adapters → inbox → conversation worker
Console & API ───────┘                         │
                           access + households → triage (aturan)
                                                  ├─ emergency → warga + tickets
                                                  ├─ clarify   → warga
                                                  └─ general   → education (Anvia)
                                                                   ├─ knowledge
                                                                   ├─ facilities
                                                                   └─ memory
                                               → response policy → outbox → channel
                                      events → reports / audit / reminders

App + Agent + Worker ── trace berkorelasi ──→ Lens
Studio (proses lokal) ── agent yang sama ──→ pemeriksaan manual
```

## Struktur folder target (dibuat bertahap)

```text
.
├─ AGENTS.md
├─ GLOSSARY.md
├─ PRD_Sambirejo_Sarasi.md
├─ docs/
│  ├─ SPEC.md
│  ├─ ARCHITECTURE.md
│  ├─ CODE_PATTERNS.md
│  ├─ ANVIA.md
│  ├─ AGENT_RAG_EVAL.md
│  ├─ EXECUTION_PLAN.md
│  └─ decision/
├─ src/
│  ├─ main.ts                        # komposisi Hono, webhook, API, console
│  ├─ worker.ts                      # proses job; tidak memulai HTTP
│  ├─ studio.ts                      # entry point development saja
│  ├─ modules/
│  │  ├─ access/                     # pengirim, identitas kanal, peran kader
│  │  ├─ households/                 # anggota, profil, consent
│  │  ├─ conversations/              # orkestrasi satu pesan, sesi, respons
│  │  ├─ triage/                     # aturan keselamatan awal
│  │  ├─ education/                  # Anvia Agent, sitasi, kebijakan respons
│  │  ├─ facilities/                 # direktori dan jadwal mock
│  │  ├─ tickets/                    # eskalasi, ACK, penutupan
│  │  ├─ reminders/                  # jadwal pengingat dan konfirmasi
│  │  └─ reports/                    # sinyal keluhan dan agregasi
│  ├─ adapters/
│  │  ├─ channels/{telegram,fonnte}/ # webhook, media, pengiriman
│  │  ├─ speech/                     # transkripsi; TTS jika dipakai
│  │  └─ memory/                     # store Anvia pada PostgreSQL
│  ├─ platform/
│  │  ├─ db/                         # pool, transaksi, migrasi
│  │  ├─ jobs/                       # inbox/outbox, claim, retry, scheduler
│  │  ├─ security/                   # rate limit, verifikasi, redaksi
│  │  └─ observability/              # trace, metrik, korelasi Lens
│  └─ ui/console/                    # halaman demo kader/puskesmas
├─ tests/
│  ├─ integration/                   # Hono, PostgreSQL, kanal mock, worker
│  ├─ e2e/                           # lintas kanal dan console demo
│  └─ eval/                          # golden set sintetis + Lens reporter
├─ specs/                            # Quint untuk state machine terpilih
├─ knowledge/                        # sumber terkurasi + versi; belum diisi
└─ ops/                              # compose, reverse proxy, CI saat diperlukan
```

Setiap `src/modules/<nama>/` tumbuh sesuai kebutuhan, bukan template kosong yang dibuat sekaligus:

```text
<modul>/
├─ contract.ts       # interface publik: commands/queries dan tipe hasil
├─ domain/           # aturan murni, state transition, invariant
├─ application/      # use case, orkestrasi, transaksi melalui dependensi
├─ persistence/      # schema dan query milik modul
├─ http/             # endpoint Hono bila modul memiliki endpoint publik
└─ *.test.ts         # unit test dekat perilaku yang diuji
```

Contoh: `tickets` memerlukan `domain`, `application`, `persistence`, dan `http`; `triage` mungkin cukup `contract.ts` dan `domain/`. Data puskesmas-mock berada di `facilities`; route tiket/ACK dimiliki `tickets`, bukan sebuah layanan mock kedua. Transport webhook hanya ada di `adapters/channels`; ia memanggil interface `conversations`, bukan membuka tabel `tickets`. Struktur ini **module-driven**, tetapi satu deployable: menambah modul tidak berarti menambah microservice.

## Aturan ketergantungan

1. `domain/` hanya bergantung pada tipe nilai dan fungsi murni; tidak mengimpor Hono, Anvia, SQL, clock nyata, atau SDK kanal.
2. `application/` menerima dependensi lewat interface kecil. Modul lain hanya mengimpor `contract.ts` atau memakai event yang terdokumentasi; tidak mengakses `persistence/` modul tetangga.
3. `persistence/`, `http/`, `adapters/`, dan `ui/console/` adalah adapter di seam modul; komposisi ada di `main.ts`, `worker.ts`, dan `studio.ts`.
4. `platform/` hanya menyimpan mekanisme lintas modul (transaksi, queue, observability, keamanan transport), bukan kebijakan klinis atau aturan tiket. Hindari modul `shared` yang berubah menjadi tempat semua logika.
5. `conversations` memanggil interface `triage`, `households`, `education`, `facilities`, dan `tickets`; `reports` mengonsumsi sinyal pascaproses. Dependensi tidak boleh berputar balik ke `conversations`.

Kontrak dan aturan impor ini menjadi dasar konfigurasi `oxlint` layer/vendor boundaries. Preset upstream harus disesuaikan dengan pohon `src/modules/**`, bukan diterapkan mentah pada struktur React/UI yang berbeda.

## Alur masuk, pemrosesan, dan pengiriman

1. Hono memeriksa metode, ukuran body, signature/token webhook sesuai kanal, dan schema payload. Sistem membuat kunci unik `(channel, external_message_id)` di inbox; redelivery mengembalikan ACK tanpa memproses ulang. Tidak semua kanal mendukung bentuk autentikasi yang sama; adapter mengimplementasikan validasi spesifiknya.
2. Worker memproses inbox dengan klaim atomik. Kapasitas tahap **triage untuk semua pesan** dipisahkan dari antrean pekerjaan model yang lebih lambat; hasil `emergency` langsung menuju outbox prioritas tinggi. Pesan dari sesi yang sama diurutkan/di-serialize. ACK HTTP berarti pesan **tersimpan untuk diproses**, bukan berarti sudah terkirim ke warga.
3. `access` mengidentifikasi pengirim; `households` memilih anggota yang dibicarakan dan lingkup consent. Jika ambigu, minta klarifikasi sebelum memuat riwayat individu.
4. `triage` menilai teks asli/transkrip menggunakan aturan yang disetujui. Pada indikasi darurat, buat instruksi cepat dan rencana eskalasi; pada ketidakpastian, gunakan fallback aman. Edukasi menggunakan Anvia hanya untuk jalur yang memenuhi syarat.
5. `education` mengambil potongan pedoman berprovenance, data faskes melalui query, dan profil yang diizinkan. Keluaran agent diperiksa terhadap sitasi dan kebijakan respons sebelum dimasukkan ke outbox.
6. Pengiriman memakai retry terbatas sesuai respons kanal; status terkirim/gagal tercatat. Kegagalan salah satu tujuan tidak menggugurkan tujuan lainnya. Event interaksi yang layak dicatat diproyeksikan menjadi `reports`.

Voice: adapter mengambil audio berukuran/durasi terbatas → transkripsi → catat tingkat keyakinan/kegagalan → alur yang sama. Simpan media sementara seminimal mungkin; hasil STT tidak dianggap fakta pasti untuk red flag.

## Data, konkurensi, dan privasi

| Pemilik | Data yang dimiliki | Aturan utama |
| --- | --- | --- |
| `access` | pengirim, tautan kanal, assignment kader | Kanal tidak menyamakan identitas pasien; RBAC dusun diterapkan di query. |
| `households` | rumah tangga, anggota, versi consent, profil | Penghapusan/pencabutan menjalar ke pengingat, akses sesi, dan data yang relevan. |
| `conversations` | inbox, identitas sesi, hasil interaksi | Keunikan pesan, urutan sesi, pemrosesan ulang aman. |
| `education` | referensi sumber dan versi retrieval | Dokumen terkurasi dipisah dari data personal; retrieval bukan sumber data live. |
| `tickets` | tiket, perubahan status, pengiriman eskalasi | Unique `source_event_id`; transisi bersyarat/atomik. |
| `reminders` | jadwal dan attempt pengiriman | Unique kejadian pengingat per jadwal dan waktu. |
| `reports` | sinyal keluhan internal, hasil agregat | Baris mentah sensitif; suppression kelompok `<5` termasuk filter gabungan. |

Satu database dapat memiliki schema/tabel milik modul masing-masing. Konsistensi lintas modul yang membutuhkan efek samping menggunakan **transaksi + outbox**; jangan mengandalkan pengiriman pesan sebagai bagian atomik dari transaksi SQL. Job diambil dengan `FOR UPDATE SKIP LOCKED`/mekanisme klaim setara; at-least-once delivery menuntut idempotensi pada setiap consumer. Memory Anvia berisi riwayat percakapan dengan scope sesi terotorisasi, bukan profil kesehatan yang otoritatif.

## Operasional satu server

- Hono, worker, PostgreSQL, reverse proxy HTTPS, dan bila sumber daya cukup stack Lens dijalankan sebagai proses/container terpisah. Ekspos hanya endpoint yang dibutuhkan publik; Studio tetap bind ke localhost.
- Hono dan worker berbagi database, **bukan** state memory proses. Restart worker harus aman bagi job yang belum selesai. Kapasitas triage, pengiriman prioritas, dan pengolahan model harus diukur terpisah agar lonjakan model tidak menunda respons darurat. Simpan secrets di environment/secret store, bukan repo.
- Lens self-hosted memakai infrastruktur penyimpanan sendiri (berdasarkan dokumentasi Lens: PostgreSQL, ClickHouse, Redis), terpisah dari PostgreSQL aplikasi. Uji kapasitas mesin sebelum memutuskan co-location; kontainer Lens tidak boleh membuat respons darurat terhambat.
- Instrumentasi aplikasi mengukur request, waktu antre, triage, transkripsi, query, model, delivery, backlog, error, dan biaya non-model; tautkan ke trace Lens dengan ID korelasi. Trace `safe` tidak memuat isi sensitif secara otomatis, dan metadata tetap harus bebas data pribadi.

Rincian aturan implementasi ada di [`CODE_PATTERNS.md`](CODE_PATTERNS.md) dan urutan pengerjaannya di [`EXECUTION_PLAN.md`](EXECUTION_PLAN.md).
