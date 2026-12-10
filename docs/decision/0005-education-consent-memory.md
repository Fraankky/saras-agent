# 0005 — Edukasi deterministik, consent, dan memori Anvia untuk PR-2

Status: Accepted (demo)

## Konteks

PR-2 harus membuktikan pemisahan anggota, consent, pencarian pedoman bersitasi,
navigasi faskes, dan memori lintas restart. Tidak ada kredensial model, Studio,
atau Lens yang tersedia pada fase ini. Jawaban model bebas menambah risiko
halusinasi sitasi; demo lebih aman jika jawaban disusun langsung dari potongan
sumber `approved`.

## Keputusan

- **Composer deterministik:** `education` mengambil maksimal tiga potongan
  `knowledge_chunks` berstatus `approved`, menyusun jawaban dari teks potongan
  tersebut, dan menempelkan `documentId`, `version`, `section` di setiap klaim.
  Tidak ada panggilan model pada demo/eval saat ini.
- **Validator sitasi:** `citationsAreValid` memeriksa setiap sitasi terhadap
  evidence yang benar-benar diterima pada run itu. Bila kosong/tidak valid,
  jawaban jatuh ke `no_evidence`, bukan mengarang sumber.
- **Refusal deterministik:** permintaan diagnosis, resep, obat, atau dosis
  ditolak sebelum retrieval. T0 tetap diputuskan triage dan tidak melewati
  education.
- **Faskes:** direktori mock dengan `verifiedAt`, penanda `mock`, dan `stale`
  setelah 180 hari; jadwal kedaluwarsa tidak ditebak.
- **Consent:** profil/riwayat, pengingat, dan eskalasi adalah purpose terpisah.
  Resolver anggota menolak nomor bersama yang ambigu, lintas kanal tanpa
  tautan, dan anggota yang consent profilnya dicabut.
- **Memori:** `@anvia/memory-postgres` menyimpan riwayat per
  `senderId`+`memberId` hanya setelah consent profil aktif. Adapter menyediakan
  `load`, `append` idempoten per inbox, dan `clear`. Tabel memory dikelola
  `store.ensure()` adapter, bukan migration runner.
- **Model/agent path:** `@anvia/core` terpasang sebagai fondasi, tetapi Agent
  model dan Studio belum diaktifkan tanpa kredensial. Jawaban model nanti wajib
  melewati validator sitasi yang sama; kegagalan validasi jatuh ke fallback.

## Alternatif yang dipertimbangkan

- **Model generatif sekarang:** ditolak untuk demo tanpa kredensial dan tanpa
  eval Lens; risiko sitasi palsu lebih tinggi daripada manfaatnya.
- **Menyimpan memory sebelum consent:** ditolak; melanggar batas SPEC.
- **Vector search:** ditunda; PostgreSQL FTS cukup untuk 3–5 dokumen sintetis.
- **Membuat tabel memory sendiri:** ditolak; memakai kontrak adapter Anvia agar
  versioned/idempotent writes dan compaction tersedia saat agent diaktifkan.

## Konsekuensi

- Jawaban demo terbatas pada isi sumber sintetis; tidak ada klaim medis baru.
- Eval yang dijalankan adalah test deterministik; hasil Lens/Studio belum
  terukur dan tidak boleh diklaim lulus.
- Saat model diaktifkan, `education` harus memakai evidence yang sama dan
  validator ini; jangan menambah jalur kedua tanpa eval.
- Retention/penghapusan memory mengikuti consent dan kebijakan retensi yang
  belum ditetapkan; `clear` tersedia untuk pencabutan.