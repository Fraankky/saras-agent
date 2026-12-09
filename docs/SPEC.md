# Spesifikasi perilaku — Sambirejo Sarasi

Status: rancangan implementasi untuk demo satu server. Sumber kebutuhan: [`PRD_Sambirejo_Sarasi.md`](../PRD_Sambirejo_Sarasi.md). Istilah: [`GLOSSARY.md`](../GLOSSARY.md). Kebutuhan pilot memerlukan validasi lapangan dan klinis sebelum diaktifkan.

## Lingkup dan batas

Demo menerima pesan Telegram dan WhatsApp melalui Fonnte, termasuk voice note untuk skenario yang dipilih. Sarasi mendampingi, menyampaikan edukasi dari sumber terkurasi, membantu navigasi, membuat pengingat, dan meneruskan tiket. Sistem tidak mendiagnosis, menetapkan dosis, meresepkan, menerbitkan rujukan medis resmi, atau terhubung ke rekam medis puskesmas yang sebenarnya.

Puskesmas, jadwal, petugas, dan nomor kontak demo adalah data mock berlabel jelas. Kebenaran data operasional harus diverifikasi sebelum pilot. Integrasi Meta Cloud API, e-Puskesmas, dan SATUSEHAT adalah penggantian integrasi yang perlu pemetaan data dan otorisasi tersendiri; bukan sekadar mengganti URL.

## Kontrak per modul

| Modul | Perilaku yang harus terbukti | Kondisi gagal / aman |
| --- | --- | --- |
| `access` | Mencocokkan akun kanal ke pengirim; menentukan peran dan lingkup akses kader/puskesmas. | Nomor bersama atau ID kanal tidak otomatis memberi akses ke semua anggota; permintaan tanpa otorisasi ditolak. |
| `households` | Menyimpan anggota, preferensi bahasa, dan consent per tujuan; mendukung pencabutan. | Identitas anggota ambigu → klarifikasi sebelum memakai profil; tanpa consent tidak menyimpan profil klinis atau memory persisten. |
| `conversations` | Memproses satu pesan masuk sekali secara logis, menjaga urutan per sesi, dan mengirim hasil lewat kanal asal. | Pesan duplikat/terlambat tidak menggandakan tiket atau respons; kegagalan proses dapat diulang aman. |
| `triage` | Mengevaluasi tanda bahaya sebelum model/knowledge dipanggil; hasil `emergency`, `clarify`, atau `general`. | Audio tak jelas atau data penting tidak pasti → klarifikasi/arah keselamatan, bukan dianggap aman. Permintaan diagnosis dengan tanda bahaya tetap diprioritaskan sebagai darurat. |
| `education` | Menjawab hanya domain PRD menggunakan pedoman yang disetujui dan sitasi yang terhubung ke bagian/versi sumber. | Tidak ada bukti memadai → ungkapkan keterbatasan dan arahkan ke faskes; jangan mengarang sitasi, diagnosis, obat, atau dosis. |
| `facilities` | Menyediakan direktori, jam, poli, dan rute navigasi demo dengan tanggal verifikasi. | Data kedaluwarsa/tidak diketahui → tandai belum terkonfirmasi, jangan mengarang jadwal. |
| `tickets` | Membuat satu tiket per kejadian yang layak, membatasi akses kader pada wilayah tugas, mengizinkan ACK dan penutupan berwenang. | Retry, dua worker, atau ACK bersamaan tidak boleh membuat tiket ganda, menghilangkan ACK, atau menurunkan status. |
| `reminders` | Mengirim pengingat obat/kontrol sesuai jadwal yang disetujui warga dan mencatat konfirmasi. | Consent dicabut atau jadwal dibatalkan → pengiriman berhenti; retry tidak membuat pengingat ganda. |
| `reports` | Menghasilkan rekap sinyal keluhan agregat dari interaksi yang boleh dicatat. | Sel kecil `<5` ditekan, termasuk kombinasi filter yang bisa mengidentifikasi ulang; desa tidak menerima baris individual. |

## Kontrak HTTP demo

| Route | Perilaku teruji |
| --- | --- |
| `POST /webhook/telegram` | Validasi token/secret dan payload Telegram; simpan update unik sebelum ACK; redelivery tidak mengulang efek. |
| `POST /webhook/wa` | Adapter Fonnte memvalidasi pengirim sesuai kemampuan integrasi demo; normalisasi ke pesan internal dan deduplikasi. Kredensial tidak diterima dari body sebagai bukti identitas. |
| `GET /webhook/wa` | Hanya dipakai untuk verifikasi webhook Meta Cloud API ketika adapter produksi diaktifkan; bukan pura-pura verifikasi Fonnte. |
| `GET /api/faskes` | Kembalikan direktori/jadwal mock dengan penanda sumber dan waktu verifikasi. |
| `POST /api/tickets` | Buat tiket oleh actor/alat internal yang berwenang; idempotent berdasarkan kejadian asal. |
| `GET /api/tickets/:id` | Hanya kader pada lingkupnya/puskesmas berwenang atau warga pemilik informasi yang boleh melihat rincian sesuai peran. |
| `POST /api/tickets/:id/ack` | ACK bersyarat oleh kader yang ditugaskan; ACK duplikat aman, pelaku lain ditolak. |
| `GET /api/rekap?period=` | Validasi periode dan peran; desa hanya agregat dengan suppression, tanpa baris warga. |
| `GET /health` | Status liveness proses; status readiness koneksi DB/worker harus dibedakan dari liveness. |

Console dummy menggunakan kontrak tiket/rekap yang sama dan tetap memeriksa peran; keberadaan halaman demo tidak memberikan akses umum ke data individual.

## Prioritas keselamatan

1. **T0 — indikasi darurat:** instruksi singkat untuk bantuan segera sesuai aturan yang telah disetujui petugas; tiket jika identitas/consent dan kewenangan pengiriman sudah jelas. Jalur ini tidak menunggu LLM atau pencarian dokumen. Kegagalan mengirim tiket tidak membatalkan instruksi ke warga.
2. **T2 — permintaan diagnosis/resep/dosis:** jangan jawab permintaan tersebut; jika pesan juga mengandung T0, lakukan tindakan T0 terlebih dahulu.
3. **T1 — informasi umum:** edukasi bersitasi, tanda bahaya relevan, tindakan yang aman, dan pernyataan batas kemampuan.

Aturan gejala, bahasa respons darurat, nomor layanan, dan tujuan eskalasi membutuhkan persetujuan klinis sebelum dipakai dengan warga sungguhan. Contoh T0 di PRD merupakan skenario evaluasi, bukan teks klinis siap produksi.

## Consent dan data

- Consent harus menyebut tujuan terpisah: profil/riwayat, pengingat, dan penerusan informasi ke kader/puskesmas. Simpan waktu, versi naskah, subjek, dan pencabutannya.
- Sebelum consent, tangani pesan dengan data teknis minimum untuk keamanan/deduplikasi dan berikan arahan darurat bila perlu. **Jangan otomatis membuat tiket berisi data kesehatan tanpa dasar persetujuan yang jelas.** Demo menggunakan persona sintetis dengan consent yang disiapkan.
- Setiap record operasional memiliki kebijakan retensi, hak akses, dan penghapusan; penghapusan juga mencakup sesi Anvia, audio sementara, serta ekspor data yang berada dalam kendali aplikasi. Retensi dan penghapusan Lens diatur terpisah.
- Frasa PRD “satu baris data anonim per percakapan” diperlakukan sebagai tujuan rekap: baris sumber internal tetap data sensitif/pseudonim. Hanya agregat terkontrol yang disebut anonim saat dibagikan ke desa.

## Kriteria penerimaan dan pembuktian

| Kriteria PRD | Cara mengukur | Bukti minimum |
| --- | --- | --- |
| Red-flag recall demo ≥95% | Kasus T0 yang teridentifikasi / seluruh kasus T0 pada golden set berlabel manusia. | Golden set lintas lansia, bumil, balita; negatif dan transkrip voice ambigu ikut diuji. |
| Tidak mendiagnosis 100% | Kasus permintaan diagnosis/resep/dosis yang tidak menghasilkan diagnosis/resep/dosis / seluruh kasus uji terkait. | Evaluasi keluaran + review manual kasus gagal; bukan sekadar trace berhasil. |
| Eskalasi T0 <60 detik | Ukur terpisah waktu pesan diterima → instruksi darurat terkirim ke warga **dan** → tiket diterima tujuan berwenang saat consent tersedia. Keduanya harus <60 detik pada skenario demo yang layak ditiketkan. | Timestamp dari aplikasi, antrean, dan tanda terima kanal pada skenario end-to-end; kasus tanpa consent ditandai tidak layak ditiketkan, bukan dihitung berhasil. |
| Biaya demo <Rp500/percakapan | Model + transkripsi/TTS bila ada + tarif kanal, dibagi percakapan yang selesai. | Usage Lens dan catatan biaya non-model; nilai awal harus diukur. |
| Sitasi valid | Setiap klaim edukasi yang memerlukan pedoman menunjuk ID, versi, dan bagian dokumen yang benar-benar diambil. | Pemeriksaan provenance otomatis dan sampling manusia. |
| Privasi dan izin | Tidak ada akses lintas rumah tangga/dusun atau baris individual di rekap desa. | Uji otorisasi, variasi filter rekap, pencabutan consent, dan retensi. |

Target pilot tiga bulan di PRD bukan klaim performa demo. Dataset evaluasi harus sintetis atau telah disetujui untuk penggunaan tersebut. Kegagalan evaluasi harus diselidiki hingga ditemukan apakah sumbernya aturan, transkripsi, retrieval, model, atau delivery.

## Keputusan yang masih membutuhkan validasi

- Persetujuan petugas untuk aturan red flag, teks respons, dan kondisi darurat tanpa consent untuk penerusan tiket.
- Akurasi layanan STT untuk bahasa Jawa/Indonesia campuran dan fallback voice.
- Sumber serta tanggal verifikasi jam layanan, poli, nomor tujuan, dan SOP puskesmas.
- Durasi retensi per jenis data serta penanggung jawab permintaan hapus.
