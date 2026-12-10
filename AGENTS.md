# Petunjuk kerja Sarasi

- Baca `PRD_Sambirejo_Sarasi.md` untuk kebutuhan; `GLOSSARY.md` untuk istilah; `docs/SPEC.md` untuk perilaku yang dapat diuji.
- Sebelum mengubah backend, baca `docs/ARCHITECTURE.md` dan `docs/CODE_PATTERNS.md`; tempatkan perilaku pada `src/modules/<kemampuan>/` pemiliknya, dengan adapter dan platform terpisah.
- Untuk Anvia/memory/RAG/Studio/Lens, baca `docs/ANVIA.md`; untuk rancangan agent, kurasi sumber, tools, dan eval demo baca `docs/AGENT_RAG_EVAL.md`. Verifikasi API pada dokumentasi Anvia terkini.
- Ikuti fase, gate pengujian, review, dan syarat PR di `docs/EXECUTION_PLAN.md`; keputusan yang berubah dicatat di `docs/decision/`.
- Repo ini publik: jangan commit `.env`, PDF hasil generate, `.agents/`, `skills-lock.json`, receipt verifikasi, atau artefak lokal lain. Semua sudah ditutup `.gitignore`; skill agent dipasang global, bukan disalin ke repo.
