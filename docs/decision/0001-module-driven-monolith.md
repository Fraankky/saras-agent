# 0001 — Modular monolith untuk demo Sarasi

Status: Accepted

## Konteks

Demo membutuhkan dua kanal, respons keselamatan cepat, tiket, reminder, rekap, dan evaluasi. Satu server tersedia; pemisahan layanan sejak awal menambah deployment, jaringan, dan konsistensi data, sementara menaruh seluruh logika di route Hono membuat perubahan sulit dilokalkan.

## Keputusan

Gunakan satu aplikasi Hono di Node.js dengan proses worker terpisah pada server yang sama. Atur kode menurut modul kemampuan (`access`, `households`, `conversations`, `triage`, `education`, `facilities`, `tickets`, `reminders`, `reports`). Setiap modul mengekspos interface publik kecil; transport, database, dan SDK Anvia adalah adapter. PostgreSQL adalah sumber data operasional; Lens memiliki stack terpisah untuk telemetry.

## Alternatif yang dipertimbangkan

- Microservice per “brain”: menambah biaya operasi dan koordinasi transaksi sebelum ada kebutuhan skala yang terbukti.
- Struktur global `controllers/services/repositories`: mudah dimulai tetapi tanggung jawab tiket, consent, dan laporan tersebar ke banyak folder.
- Satu proses Hono tanpa worker: pekerjaan pengingat/retry dan webhook lambat menjadi rapuh saat restart.

## Konsekuensi

- Satu deployable backend dan database memudahkan demo, dengan komposisi dan test melalui kontrak modul.
- Dibutuhkan disiplin impor lintas modul dan idempotensi inbox/outbox meski hanya satu mesin.
- Memisahkan modul menjadi layanan nanti membutuhkan kontrak integrasi baru dan migrasi data; struktur ini tidak menjanjikan ekstraksi otomatis.
- Lens dapat diletakkan di mesin yang sama hanya setelah kebutuhan CPU/RAM dan dampaknya terhadap latensi diuji.
