# 0003 — Migrasi SQL forward-only dengan checksum dan advisory lock

Status: Accepted

## Konteks

Satu PostgreSQL dipakai bersama oleh API Hono dan worker. Demo berjalan di satu
server, tetapi restart, dua proses yang mencoba migrate bersamaan, dan migration
yang diedit setelah diterapkan tetap mungkin terjadi. ORM belum dipilih, dan
tabel harus dimiliki modul yang membutuhkannya, bukan dibuat sekaligus.

## Keputusan

- Migrasi berupa file SQL biasa di `migrations/`, dinamai
  `NNNN_slug.sql` (contoh `0001_inbox.sql`).
- Runner membuat ledger `schema_migrations(version, checksum, applied_at)`.
  Checksum SHA-256 dihitung dari isi file.
- Satu PostgreSQL advisory lock memegang seluruh proses migrate, sehingga dua
  proses/instance tidak menerapkan file yang sama bersamaan.
- Setiap file berjalan dalam transaksi sendiri bersama insert ledger. File gagal
  di-rollback dan tidak dicatat.
- Runner berhenti bila checksum migrasi yang sudah diterapkan berubah, atau bila
  versi yang tercatat tidak ada lagi di direktori. Tidak ada mode `--force`.
- Tidak ada down migration. Perbaikan dilakukan dengan migrasi baru.
- Setiap modul menambahkan migrasinya pada fase yang membutuhkan tabel tersebut.

## Alternatif yang dipertimbangkan

- **node-pg-migrate / Drizzle Kit:** menambah dependensi dan format migrasi yang
  belum dibutuhkan. Runner kecil ini dapat diganti nanti tanpa mengubah kontrak
  aplikasi, asalkan ledger dan checksum dipertahankan.
- **Auto-create tabel dari kode aplikasi:** ditolak; DDL tersembunyi menyulitkan
  audit dan race saat dua proses start.
- **Advisory lock per file:** lock per run lebih sederhana dan mencegah dua
  runner membaca ledger yang sama sebelum file pertama selesai.

## Konsekuensi

- Mengedit migrasi yang sudah diterapkan selalu menjadi error; buat file baru.
- Database yang tertinggal akan menerima migrasi pending; database yang memiliki versi ledger di luar direktori migrasi akan menolak start migrate.
- `pnpm db:migrate` aman dijalankan berulang dan aman dijalankan bersamaan.
- PR-0 hanya mengirim runner dan ledger; belum ada tabel domain. Tabel pertama
  menyusul pada fase pemiliknya (inbox pada PR-1).