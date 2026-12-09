# Anvia untuk Sarasi — panduan kerja bergaya skill

**Gunakan saat:** merancang atau mengubah agent, tools, memory, retrieval, Studio, Lens, atau evaluasi Sarasi. **Sumber kebenaran API:** [indeks dokumentasi Anvia](https://docs.anvia.dev/llms.txt) dan halaman paket yang dipakai; dokumen ini mencatat keputusan aplikasi, bukan salinan spesifikasi SDK. Cek kompatibilitas versi setiap paket secara terpisah sebelum memasang/mengupgrade ([versi Anvia](https://docs.anvia.dev/packages/compatibility-and-versioning.html)).

Untuk korpus awal, daftar tools dan 28 kasus evaluasi sintetis **sebelum agent dibuat**, lanjutkan ke [`AGENT_RAG_EVAL.md`](AGENT_RAG_EVAL.md).

## 1. Pilih kemampuan Anvia sesuai masalah

| Kebutuhan Sarasi | Kemampuan | Yang tetap dimiliki aplikasi |
| --- | --- | --- |
| Edukasi dan pemanggilan tool | `@anvia/core` Agent + adapter model | Triage klinis, izin, identitas, validasi akhir, pengiriman. |
| Riwayat obrolan lintas restart | `@anvia/memory-postgres` dengan session scope | Consent, otorisasi sesi, retensi/hapus, profil keluarga yang otoritatif. |
| Dokumen pedoman | Context aplikasi atau knowledge/retrieval Anvia | Seleksi/versi sumber, provenance sitasi, izin, fallback tanpa sumber. |
| Telegram | `@anvia/telegram` bila cocok dengan adapter kanal Hono | Verifikasi webhook, pemetaan ke identitas Sarasi, deduplikasi di inbox. |
| Debug agent saat development | `@anvia/studio` | Fixture sintetis dan entry point lokal yang tidak terekspos ke warga. |
| Trace, cost model, eval | `@anvia/lens` | Trace tahap aplikasi, biaya voice/kanal, audit produk, kebijakan data. |

Keputusan awal: **satu Agent edukasi**, bukan multi-agent untuk setiap “brain”. `@anvia/durable`, graph RAG, MCP, dan vector store belum diperlukan hanya karena tersedia. Tambahkan saat kebutuhan/hasil evaluasi membenarkan kompleksitasnya.

## 2. Bangun agent setelah jalur keselamatan

1. Proses webhook dan consent di aplikasi Hono; jalankan triage aturan sebelum `agent.generate()`/`agent.stream()`.
2. Instruksi Agent berisi peran dan batas perilaku yang stabil. Ambil data anggota, pedoman, dan faskes melalui interface dengan pemeriksaan akses per request. Batasi jumlah giliran/tool/timeout.
3. Tool baca hanya memberi data minimum; hak akses berasal dari actor yang diverifikasi Hono, bukan argumen hasil karangan model. Tiket darurat dibuat oleh alur aplikasi, bukan keputusan tool agent yang bisa terlewat.
4. Keluaran agent harus melewati validator: domain yang diizinkan, tanpa diagnosis/resep/dosis, referensi sitasi benar-benar berasal dari bukti yang diambil. Jika bukti tak cukup, arahkan ke faskes.

Rujukan: [Agent dan tools](https://docs.anvia.dev/llms-agents.txt), [context](https://docs.anvia.dev/sdk/agents/context.html), [guardrails](https://docs.anvia.dev/sdk/guardrails.html). Guardrails model melengkapi tetapi tidak mengganti otorisasi dan aturan darurat yang deterministik.

## 3. Bedakan memory, knowledge, dan data live

```text
Memory: chat sebelumnya → membantu kelanjutan percakapan
Profil/consent: tabel aplikasi → fakta warga yang berwenang dan bisa diubah
Knowledge: pedoman terversi → bukti untuk jawaban bersitasi
Tool fasilitas: query operasional → jadwal/kontak terbaru
```

Memory Anvia aktif ketika Agent diberi store dan run diberi session scope (`sessionId`, `userId`). Adapter resmi PostgreSQL mendukung penyimpanan persisten. Tentukan sesi dari pengirim + kanal + anggota terkonfirmasi; cek hak akses **sebelum** membentuk scope. Ringkasan/compaction adalah optimisasi konteks, bukan sumber kebenaran. Untuk dua writer pada sesi yang sama, proses berurutan dan evaluasi [versioned memory writes](https://docs.anvia.dev/sdk/memory/versioned-writes.html). Retensi, clear, dan penghapusan data terkait tetap tanggung jawab aplikasi ([memory](https://docs.anvia.dev/features/memory.html)).

Mulai dengan korpus kecil pedoman yang telah disetujui, metadata `(documentId, version, section, approvalStatus)`, dan PostgreSQL full-text search. Sajikan hasil melalui context/tool aplikasi yang dibatasi; uji hit rate dan provenance. Jika perlu pencarian semantik, pertimbangkan `@anvia/pgvector` dan ingestion di luar request path. Vector index bukan data live dan jangan mengindeks data kesehatan warga hanya untuk mempermudah retrieval. Rujukan: [knowledge/RAG](https://docs.anvia.dev/features/knowledge-and-rag.html), [panduan retrieval](https://docs.anvia.dev/llms-rag.txt).

## 4. Uji dengan Studio

`@anvia/studio` berjalan di proses Node.js development terpisah. Entry point `src/studio.ts` mengimpor **factory/instance Agent yang sama** dengan backend, lalu mendaftarkannya ke Studio yang bind localhost. Uji percakapan, jalur tool, memory, serta apa yang sebenarnya diterima model di retrieval log. State default Studio berada di memori proses dan hilang ketika restart; itu bukan bukti pengiriman webhook atau pengujian persistensi produksi.

Gunakan fixture sintetis: lansia hipertensi, bumil red flag, permintaan dosis, anggota keluarga ambigu, retrieval kosong. Untuk setiap kegagalan, identifikasi apakah konteks tidak terambil, model mengabaikan bukti, tool gagal, atau validator aplikasi menolak. Rujukan: [setup Studio](https://docs.anvia.dev/studio/install-and-setup.html), [retrieval evidence](https://docs.anvia.dev/studio/knowledge/retrieval-evidence.html).

## 5. Telusuri dan evaluasi dengan Lens

- Konfigurasikan satu Lens client/observer saat proses start, gunakan nama alur/ID opak konsisten, dan flush/close saat shutdown. Hubungkan trace Agent dengan span tahap Hono/worker melalui instrumentasi aplikasi dan trace ID; konfirmasi T0 yang melewati agent tetap terlihat.
- Gunakan `captureMode: "safe"` sebagai default. Mode ini tidak otomatis menangkap isi prompt/jawaban, **tetapi metadata yang aplikasi isi sendiri tetap terkirim**. Pisahkan project dan atur akses/retensi; jangan masukkan nama, nomor telepon, audio, atau isi keluhan ke tag.
- Ukur p50/p95 end-to-end dan tiap tahap, tool failure, token dan biaya model, antrean, pengiriman tiket, serta error pengiriman. Tambahkan metrik aplikasi untuk biaya ASR/TTS dan kanal; biaya Lens saja tidak membuktikan batas biaya PRD.
- Jalankan golden set berversi memakai eval suite dengan kasus T0, refusal, sitasi, dan negatif/ambigu; tautkan hasil ke trace. Kasus *invalid* tidak dihitung lolos. Pemeriksaan aturan deterministic tetap diuji dengan unit/integrasi; judge model dipakai hanya untuk kriteria yang benar-benar membutuhkannya.

Rujukan: [setup Lens](https://docs.anvia.dev/lens/install-and-setup.html), [trace context](https://docs.anvia.dev/lens/connect/anvia/trace-context.html), [capture/privacy](https://docs.anvia.dev/lens/connect/anvia/capture-and-privacy.html), [evaluations](https://docs.anvia.dev/lens/evaluations.html), [panduan eval untuk agent](https://docs.anvia.dev/llms-evals.txt). Lens self-hosted merupakan stack tersendiri; ukur sumber daya sebelum menaruhnya bersama aplikasi pada satu server demo.

## 6. Pemeriksaan sebelum perubahan dianggap selesai

1. Ada tes aturan murni untuk cabang keselamatan dan integrasi database untuk izin/duplikasi bila area tersebut berubah.
2. Studio memperlihatkan tool dan bukti retrieval yang tepat untuk skenario yang disentuh.
3. Eval Lens membandingkan kasus kritis terhadap baseline; telusuri seluruh kegagalan dan nilai invalid.
4. Trace sintetis cabang umum **dan cabang T0** muncul dengan ID korelasi, tanpa data kesehatan pribadi di metadata.
5. Unit biaya lengkap termasuk komponen di luar model; status delivery tercatat, bukan disimpulkan dari run Agent yang selesai.

## Keterkaitan dengan skill coding-agent

Dokumen ini adalah **rujukan project** bagi pengembang/agent, bukan skill klinis yang dimuat oleh bot warga dan bukan duplikasi skill Anvia resmi. Skill coding-agent pihak ketiga dipasang terpusat sesuai [`EXECUTION_PLAN.md`](EXECUTION_PLAN.md); jika memerlukan contoh API baru, buka dokumentasi Anvia terkini sebelum menulis kode.
