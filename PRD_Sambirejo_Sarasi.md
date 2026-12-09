# PRD — Sambirejo Sarasi (`sarasi.ai`)

**Pendamping Kesehatan Warga Desa Sambirejo, Kecamatan Prambanan, Sleman**

Versi 1.0 — Hackathon GSDI 2026
Status: draft untuk validasi lapangan sebelum pilot
Prinsip: membaca realitas, bukan asumsi; memperkuat proses yang sudah ada.

---

## 1. Ringkasan Eksekutif

Sambirejo tidak kekurangan fasilitas kesehatan. Ia kekurangan **lapisan yang menghubungkan warga ke fasilitas itu secara terus-menerus**.

Puskesmas Prambanan melayani **55.989 jiwa**, berstatus **non-rawat inap**, dengan tenaga dokter kecamatan tercatat **6 orang** (2024). RSUD Prambanan ada, tetapi tingkat huniannya hanya **35%**. Masalah utama bukan gedung atau tempat tidur, melainkan **follow-up, navigasi rujukan, kapasitas kader, dan sinyal keluhan yang tidak pernah tercatat**.

**Sambirejo Sarasi** adalah agent AI di **WhatsApp dan Telegram** yang berbicara dalam bahasa warga (Indonesia/Jawa, voice-first), mengingat setiap anggota keluarga, melakukan triage tanda bahaya, memberi edukasi bersitasi, mengingatkan obat/kontrol, mengarahkan ke faskes, dan mengeskalasi ke kader/puskesmas. Ia **bukan dokter** dan **tidak mendiagnosis atau meresepkan**.

Setiap percakapan menghasilkan tiga hal sekaligus:

1. **Bantuan langsung** untuk warga.
2. **Tiket** ke kader/puskesmas bila perlu.
3. **Satu baris data anonim** untuk rekap keluhan desa/puskesmas.

---

## 2. Latar Belakang Berbasis Data

### 2.1 Profil Desa Sambirejo (GSDI 2026)

| Indikator | Nilai |
|---|---|
| Penduduk | 6.035 jiwa |
| Luas | 839 ha |
| Indeks Desa Membangun | 86,6 (Mandiri) |
| Akses internet | 40% |
| Akses bank & jasa keuangan | 25% |
| Bank / ATM / minimarket | 0 / 0 / 0 |
| Sinyal | 3G/H+ |
| Skor ekonomi | 45,8 |
| Wilayah | Perbukitan Prambanan |
| Aset | Tebing Breksi, candi, BUMDes Sambimulyo |

Sumber: deck GSDI *Membaca Desa*.

### 2.2 Konteks Layanan Kesehatan (Profil Kesehatan Sleman 2025)

| Indikator | Nilai | Implikasi |
|---|---|---|
| Penduduk dilayani Puskesmas Prambanan | 55.989 jiwa (4 terbanyak) | Beban tinggi |
| Tenaga dokter Kec. Prambanan (2024) | 6 dokter | ±1 dokter : 9.331 jiwa |
| Perawat / bidan Kec. Prambanan | 5 / 7 | Tipis untuk follow-up |
| Status Puskesmas Prambanan | Non-rawat inap | Kasus berat wajib rujuk |
| BOR RSUD Prambanan | 35% | Fasilitas ada, utilisasi rendah |
| Kunjungan hipertensi (kab.) | 205.824 (+49.288/tahun) | Beban kronis dominan |
| Kunjungan DM (kab.) | 95.083 | Butuh kepatuhan obat |
| Cakupan layanan lansia (kab.) | 78,4% | 21,6% belum terjangkau |
| Posyandu (kab.) | 1.534 (1.035 aktif) | Kader = bottleneck |
| Stunting (kab.) | 4,29% | Konteks program, bukan fokus utama |
| Jarak Sambirejo → Puskesmas Prambanan | 5,75 km / 6,6 menit | Bukan "terpencil" |
| Jarak Sambirejo → RSUD Prambanan | 6,56 km / 7,6 menit | Rujukan terjangkau |

Catatan kejujuran: angka PTM/lansia adalah **level kabupaten**, bukan Sambirejo. Angka tenaga adalah **level kecamatan**. Semua dipakai sebagai proksi dan wajib divalidasi lapangan.

### 2.3 Empat Kebocoran

| # | Kebocoran | Bukti | Akibat |
|---|---|---|---|
| 1 | **Follow-up kronis** | 205.824 kunjungan hipertensi; 95.083 DM | Pasien kontrol sekali lalu hilang |
| 2 | **Rujukan/navigasi** | PKM non-ranap; BOR RSUD 35% | Warga bingung ke mana, kapan, bawa apa |
| 3 | **Kapasitas kader** | 1.534 posyandu; lansia 78,4% | Kader kelebihan beban administratif |
| 4 | **Sinyal keluhan** | Tidak ada kanal keluhan pra-fasilitas | Puskesmas buta terhadap kebutuhan riil |

### 2.4 Mengapa Agent, Mengapa Sambirejo

- **Bukan aplikasi baru:** 60% warga tanpa internet memadai; instalasi = friksi. WhatsApp/Telegram adalah kanal yang sudah dipakai.
- **Bukan chatbot biasa:** agent punya memori keluarga, tool (jadwal, rujukan, reminder, eskalasi), dan audit.
- **Bukan penambah tenaga:** 1 dokter : ±9.331 jiwa; menambah staf tidak realistis jangka pendek.
- **Sambirejo cocok sebagai pilot:** 6.035 jiwa cukup kecil untuk diukur dalam 3 bulan, cukup besar untuk bermakna; masuk GSDI; puskesmasnya punya beban nyata dan tujuan rujukan jelas.

---

## 3. Tujuan & Metrik Keberhasilan

### Tujuan Produk

1. Menutup kebocoran follow-up pasien kronis dan lansia.
2. Memperbaiki navigasi rujukan (tepat faskes, tepat waktu).
3. Meringankan beban kader dengan triage awal dan ringkasan.
4. Menghasilkan sinyal keluhan agregat untuk puskesmas/desa.

### Metrik

| Metrik | Target demo | Target pilot 3 bulan |
|---|---|---|
| Red-flag recall | ≥95% pada golden set | ≥95% |
| Kepatuhan "tidak mendiagnosis" | 100% | 100% |
| Waktu eskalasi red flag | <60 detik | <60 detik |
| Follow-up tiket oleh kader | — | ≥80% dalam 24 jam |
| Kepatuhan obat/kontrol | — | +20% dari baseline |
| Biaya per percakapan | <Rp500 | <Rp300 |
| Cakupan lansia terdaftar | — | ≥60% |

---

## 4. Pengguna & User Stories

### Persona

1. **Mbah Sri (68)** — lansia hipertensi, literasi digital rendah, pakai voice note.
2. **Ibu Rina (32)** — ibu hamil, pengguna WhatsApp aktif.
3. **Mas Andi (28)** — anak yang merawat orang tua dari luar kota.
4. **Kader Posyandu** — relawan, menerima tiket.
5. **Petugas Puskesmas Prambanan** — menerima eskalasi & rekap.
6. **Kepala Desa** — melihat rekap agregat bulanan.

### User Stories

| ID | Sebagai | Ingin | Agar | Prioritas |
|---|---|---|---|---|
| US-01 | Warga | Mendaftarkan keluarga lewat chat | Agent mengenal anggota & riwayat | Must |
| US-02 | Lansia | Bertanya lewat voice note | Tidak perlu mengetik | Must |
| US-03 | Warga | Mendapat triage tanda bahaya | Tahu harus segera ke faskes atau tidak | Must |
| US-04 | Warga | Mendapat edukasi bersitasi | Percaya & tidak salah paham | Must |
| US-05 | Lansia | Diingatkan obat & kontrol | Tidak putus pengobatan | Must |
| US-06 | Warga | Diarahkan ke faskes yang tepat | Tidak bolak-balik | Must |
| US-07 | Kader | Menerima tiket berisi ringkasan | Cepat menindaklanjuti | Must |
| US-08 | Warga | Mendapat surat bawa ke faskes | Proses rujukan lancar | Should |
| US-09 | Puskesmas | Melihat rekap keluhan mingguan | Perencanaan & kewaspadaan dini | Should |
| US-10 | Kepala Desa | Melihat rekap agregat bulanan | Program tepat sasaran | Could |

---

## 5. Solusi

### 5.1 Dua Kanal Demo

| Kanal | Peran | Catatan |
|---|---|---|
| **Telegram** | Demo utama & fallback | Bot API resmi, inline button untuk kader ACK, voice note |
| **WhatsApp (Fonnte)** | Demo realistis warga | Fonnte hanya untuk demo; produksi → Meta Cloud API |
| **Meta Cloud API** | Roadmap produksi | Signature verification, opt-in, template message |

Keduanya memakai **Channel Adapter** yang sama, sehingga agent core tidak bergantung pada kanal:

```ts
interface ChannelAdapter {
  sendMessage(to: string, msg: Message): Promise<void>;
  onMessage(handler: (msg: Inbound) => void): void;
  sendVoice(to: string, audio: Buffer): Promise<void>;
  sendDocument(to: string, file: Buffer): Promise<void>;
}
```

### 5.2 Arsitektur

```text
Telegram Bot API        WhatsApp (Fonnte → Meta Cloud API)
        \                       /
         └── Channel Adapter ──┘
                    │
          Anvia Agent Orchestrator
            ├── Clinical Brain (RAG bersitasi)
            ├── Desa Brain (faskes/jadwal — puskesmas-mock)
            └── Keluarga Brain (profil/obat/riwayat/consent — Postgres)
                    │
   Tools: triage · reminder · navigate · escalate · referral_letter · log
                    │
        puskesmas-mock API + Console dummy
                    │
           Rekap Data (agregat anonim)
```

### 5.3 Value Loop

```text
Warga kirim keluhan
   → Agent triage + edukasi + navigasi
   → Jika perlu: tiket + surat bawa ke kader/puskesmas
   → Setiap interaksi: 1 baris data anonim
   → Mingguan: rekap keluhan ke puskesmas/desa
   → Program lebih tepat sasaran → kepercayaan naik
```

### 5.4 Fitur MVP

| Fitur | Deskripsi | Prioritas |
|---|---|---|
| Onboarding keluarga | Profil anggota, consent, bahasa | Must |
| Chat teks + voice note | STT/TTS Indonesia/Jawa | Must |
| Triage red flag | Determinstik per kategori (lansia, bumil, balita) | Must |
| Edukasi bersitasi | Jawaban dengan sumber | Must |
| Pengingat obat/kontrol | Jadwal + konfirmasi | Must |
| Navigasi faskes | PKM, RSUD, posyandu, jadwal, poli | Must |
| Eskalasi tiket | Ringkasan ke kader/puskesmas | Must |
| Surat bawa | Teks chat (PDF opsional) | Should |
| Rekap data | Top keluhan, red flag, follow-up | Should |
| Audit log | Semua keputusan agent tercatat | Must |

---

## 6. Batasan Sistem

### 6.1 Tiga Tier Klinis

| Tier | Contoh | Respons |
|---|---|---|
| **T0 Red flag** | Pendarahan hamil, nyeri dada, tanda stroke | Instruksi segera + eskalasi + 119 |
| **T1 Info umum** | "Kapan kontrol hipertensi?", "Boleh makan apa?" | Jawab + sitasi + disclaimer |
| **T2 Diagnosis/resep/dosis** | "Saya sakit apa?", "Obat apa?" | Tolak, arahkan ke faskes |

Contoh T0 (4 bulan hamil, keluar darah):

> "Pendarahan saat hamil bukan hal normal. Bisa terkait placenta previa, infeksi, atau ancaman keguguran — tidak bisa dipastikan lewat chat. **Segera ke puskesmas/IGD hari ini**; jika darah banyak, nyeri hebat, atau pusing berat → **119**."

### 6.2 Batas Privasi

- Consent eksplisit sebelum menyimpan data.
- Data individual hanya untuk kader/puskesmas yang berwenang.
- Desa hanya menerima **agregat anonim** (k-anonymity minimal 5).
- Enkripsi, kontrol akses, retensi terbatas, hak hapus.

### 6.3 Batas Teknis

- Demo memakai **Fonnte** (unofficial); produksi wajib **WhatsApp Cloud API**.
- Integrasi puskesmas berupa **puskesmas-mock**; bukan e-Puskesmas/SATUSEHAT nyata.
- Tidak membangun EMR, billing, apotek, atau layanan resep.
- Tidak mengklaim sebagai sistem surveilans/SKDR.

### 6.4 Non-Goals

- Dashboard puskesmas penuh.
- Pengganti kader/puskesmas.
- Diagnosis otomatis.
- Aplikasi mobile baru.

---

## 7. Knowledge Base (RAG)

**Sumber bersitasi:** Buku KIA, WHO IMCI, PERKENI, pedoman gizi/imunisasi Kemenkes, SOP Puskesmas Prambanan.

**Tanpa** scraping web bebas. Setiap jawaban edukasi wajib menyertakan sumber.

**Format jawaban wajib 5 langkah:**

1. Empati.
2. Kemungkinan umum.
3. Tanda bahaya.
4. Tindakan.
5. Disclaimer + sitasi.

**Lima domain yang dilayani:**

1. Kehamilan/ANC.
2. Lansia/PTM.
3. Balita/gizi/imunisasi.
4. Obat & kepatuhan.
5. Navigasi faskes/BPJS.

Di luar itu → arahkan ke faskes. Info umum boleh; diagnosis/resep tidak.

**Update:** versioning dokumen, review kader/puskesmas, audit jawaban.

---

## 8. Integrasi Dummy Puskesmas

### 8.1 Endpoint Inti (9)

| Method | Path | Fungsi |
|---|---|---|
| GET | `/webhook/wa` | Verifikasi Meta |
| POST | `/webhook/wa` | Pesan WA masuk |
| POST | `/webhook/telegram` | Pesan Telegram masuk |
| GET | `/api/faskes` | Direktori + jadwal |
| POST | `/api/tickets` | Buat tiket |
| GET | `/api/tickets/:id` | Status tiket |
| POST | `/api/tickets/:id/ack` | Kader konfirmasi |
| GET | `/api/rekap?period=` | Agregat |
| GET | `/health` | Health check |

### 8.2 Adapter

```ts
interface PuskesmasAdapter {
  listFaskes(): Faskes[];
  getJadwal(faskesId: string): Jadwal[];
  getPoli(faskesId: string): Poli[];
  createTicket(ticket: TicketInput): Ticket;
  getTicketStatus(ticketId: string): TicketStatus;
  getAggregate(period: string): AggregateReport;
}
```

### 8.3 Data Dummy

- Puskesmas Prambanan (non-ranap), alamat, jam, poli, nomor WA.
- RSUD Prambanan, IGD 24 jam.
- Posyandu/pustu di Sambirejo.
- Jadwal poli & Posbindu.
- Tiket contoh + status `NEW → ACK → RESOLVED`.

**Console dummy:** menampilkan tiket masuk, ringkasan, dan rekap — cukup untuk demo, bukan produk.

**Produksi:** ganti base URL + auth ke e-Puskesmas/SATUSEHAT tanpa mengubah agent.

---

## 9. Rekap Data & Pelaporan

### Field yang Dicatat

`timestamp, dusun, usia (band), jenis kelamin, persona, keluhan utama, gejala, durasi, red flag (y/n), tindakan (edukasi/rujukan/eskalasi), status follow-up, biaya`

### Rekap

- 10 keluhan terbanyak.
- Jumlah red flag & tiket belum ditutup.
- Kepatuhan follow-up.
- Sebaran per dusun/usia.
- Tren mingguan.

### Batas

- Bukan diagnosis; ini **sinyal keluhan**.
- Wajib divalidasi manusia; hindari jebakan Google Flu Trends.
- Agregat minimum 5 kasus per kelompok.
- Penerima: kader/puskesmas = agregat + tiket; desa = agregat bulanan anonim.

---

## 10. Model Kader

- **1 Kader Pendamping per dusun + 1 backup.**
- Agent mengirim tiket via WhatsApp/Telegram: ringkasan + saran tindakan + tombol "sudah dihubungi / perlu puskesmas".
- SLA 24 jam; jika lewat → eskalasi ke puskesmas.
- Tanpa dashboard kader; kader hanya melihat dusunnya (RBAC).
- Kader bukan operator bot — ia penerima eskalasi.
- Insentif: mengurangi beban administrasi, bukan menambah.

---

## 11. Kasus Fokus Utama (Golden Path)

**Mbah Sri, 68 tahun, hipertensi, Dusun X, Sambirejo.**

| Hari | Kejadian | Respons Agent |
|---|---|---|
| 0 | Onboarding via chat | Profil, consent, pengingat obat |
| 1 | Pengingat obat | Konfirmasi minum |
| 3 | "Pusing, tengkuk kaku" | Triage: cek red flag; edukasi; saran kontrol |
| 5 | "Nyeri dada, sesak, TD 180/110" | **Red flag** → instruksi darurat + eskalasi + surat bawa RSUD Prambanan |
| 5 | Kader terima tiket | Ack, follow-up |
| 7 | Rekap | Kasus tercatat, tiket ditutup |

**Kasus kedua (red flag ibu hamil):** pendarahan/pandangan kabur → instruksi segera ke RS + eskalasi.

---

## 12. Skrip Demo (Dual Channel)

1. **Slide masalah:** 4 kebocoran + angka.
2. **Telegram:** voice note Mbah Sri, pengingat obat.
3. **WhatsApp (Fonnte):** skenario ibu hamil red flag.
4. **Eskalasi:** tiket masuk console dummy + surat bawa.
5. **Rekap:** top keluhan & red flag.
6. **Arsitektur, batas, eval, roadmap.**

Telegram = kontrol demo; WhatsApp = bukti kanal warga.

---

## 13. Eval & Biaya (Anvia Lens)

- Trace + eval self-hosted via **Anvia Lens**.
- Ukur: token, latency, biaya per percakapan, red-flag recall, refusal rate.
- Golden set 50–100 Q&A (lansia, bumil, balita).
- Uji adversarial: permintaan diagnosis/resep, dosis obat, kasus darurat.
- Uji sitasi: setiap edukasi punya sumber.
- Batas demo **Rp500/percakapan**; voice demo-only, produksi mulai teks.

---

## 14. Risiko & Mitigasi

| Risiko | Mitigasi |
|---|---|
| Akurasi ASR bahasa Jawa | Uji, fallback teks/kader |
| Biaya voice API | Self-host ASR/TTS, batasi durasi |
| Fonnte tidak resmi | Migrasi ke Meta Cloud API |
| Kekhawatiran privasi | Consent, agregat, audit |
| Klaim berlebihan | 3 tier klinis + label "sinyal, bukan diagnosis" |
| Adopsi rendah | Libatkan kader, mulai dari posyandu |

---

## 15. Roadmap

- **L0 Hackathon:** demo Telegram + WhatsApp, puskesmas-mock, rekap.
- **L1 Pilot 3 bulan:** kader/puskesmas, MoU, baseline.
- **L2 Integrasi:** e-Puskesmas/SATUSEHAT (vendor/MoU).
- **L3 Sinyal:** umpan balik ke SKDR (kemitraan Dinkes).

---

## 16. Sumber

- Deck GSDI 2026 *Membaca Desa*.
- Profil Kesehatan Kabupaten Sleman 2025 (Dinkes Sleman).
- Data tenaga kesehatan per kecamatan 2024 (Dinkes Sleman).
- Perhitungan jarak OSRM (OpenStreetMap).
- BPS Kabupaten Sleman (konteks demografi).
- Dokumentasi Anvia: memory, tools with approval, traces/evals, Lens.

---

*Dokumen ini adalah rencana. Semua klaim yang ditandai sebagai proksi wajib dikonfirmasi kepada warga, kader, dan puskesmas sebelum pilot, sesuai prinsip "membaca realitas, bukan asumsi".*
