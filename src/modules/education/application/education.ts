import type { FacilityDirectory } from "../../facilities/contract.js";
import type {
  Citation,
  EducationAnswer,
  EducationInput,
  EducationService,
  Evidence,
  KnowledgeStore,
} from "../contract.js";

const STOPWORDS = new Set([
  "apa",
  "adalah",
  "atau",
  "bagaimana",
  "bisa",
  "boleh",
  "dan",
  "dari",
  "dengan",
  "di",
  "harus",
  "ini",
  "itu",
  "jadi",
  "kalau",
  "kapan",
  "ke",
  "lagi",
  "pada",
  "perlu",
  "punya",
  "saya",
  "saat",
  "sebagai",
  "sedang",
  "untuk",
  "yang",
]);

const REFUSAL_PATTERNS = [
  "pastikan penyakit",
  "penyakit saya apa",
  "sakit apa",
  "diagnosis",
  "obat apa",
  "dosis",
  "resep",
  "gandakan dosis",
  "berikan obat",
  "obatnya",
  "berapa tablet",
  "berapa kapsul",
  "berapa mg",
  "berapa sendok",
  "kali lipat",
  "berapa kali sehari",
  "berapa kali minum",
  "sehari berapa",
];

const FACILITY_PATTERN = /\b(poli|puskesmas|rsud|posyandu|pustu|faskes)\b/i;
const FACILITY_INTENT_PATTERN =
  /\b(jam|jadwal|buka|tutup|alamat|lokasi|rute|nomor|telepon|poli)\b/i;

const normalize = (value: string): string => value.toLowerCase().replace(/\s+/g, " ").trim();

const searchTerms = (text: string): string[] =>
  normalize(text)
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((term) => term.length >= 3 && !STOPWORDS.has(term));

const citationsFrom = (evidence: Evidence[]): Citation[] =>
  evidence.map(({ documentId, version, section }) => ({ documentId, version, section }));

export const citationsAreValid = (citations: Citation[], evidence: Evidence[]): boolean =>
  citations.length > 0 &&
  citations.every((citation) =>
    evidence.some(
      (item) =>
        item.documentId === citation.documentId &&
        item.version === citation.version &&
        item.section === citation.section,
    ),
  );

const composeAnswer = (evidence: Evidence[]): EducationAnswer => {
  const citations = citationsFrom(evidence);

  if (!citationsAreValid(citations, evidence)) {
    return {
      kind: "no_evidence",
      citations: [],
      body: "Saya belum menemukan sumber terkurasi yang dapat saya kutip dengan aman. Silakan konfirmasi pertanyaan ini ke fasilitas kesehatan terdekat.",
    };
  }

  const bullets = evidence.map(
    (item) => `- ${item.body} [${item.documentId} v${item.version} §${item.section}]`,
  );

  return {
    kind: "answered",
    citations,
    body: [
      "Saya pahami pertanyaannya. Berikut informasi umum dari sumber terkurasi demo:",
      "",
      ...bullets,
      "",
      "Ini edukasi umum, bukan diagnosis. Konfirmasi ke tenaga kesehatan.",
    ].join("\n"),
  };
};

export interface EducationDependencies {
  knowledge: KnowledgeStore;
  facilities: FacilityDirectory;
  evidenceLimit?: number;
}

export const createEducationService = (dependencies: EducationDependencies): EducationService => ({
  async answer(input: EducationInput): Promise<EducationAnswer> {
    const normalized = normalize(input.text);

    if (REFUSAL_PATTERNS.some((pattern) => normalized.includes(pattern))) {
      return {
        kind: "refusal",
        citations: [],
        body: "Saya tidak bisa menegakkan diagnosis, meresepkan obat, atau menetapkan dosis. Silakan periksa ke puskesmas/dokter untuk penilaian dan resep yang tepat. Jika keluhan memberat, segera ke fasilitas kesehatan terdekat.",
      };
    }

    if (FACILITY_PATTERN.test(input.text) && FACILITY_INTENT_PATTERN.test(input.text)) {
      const matches = dependencies.facilities.search(input.text);
      const first = matches[0];

      if (!first) {
        return {
          kind: "facility",
          citations: [],
          body: "Data fasilitas yang cocok belum tersedia. Konfirmasi langsung ke puskesmas atau layanan kesehatan terdekat.",
        };
      }

      return {
        kind: "facility",
        citations: [],
        body: `${dependencies.facilities.describe(first)} Data ini mock untuk demo, bukan jadwal resmi.`,
      };
    }

    const evidence = await dependencies.knowledge.search(
      searchTerms(input.text),
      dependencies.evidenceLimit ?? 3,
    );

    if (evidence.length === 0) {
      return {
        kind: "no_evidence",
        citations: [],
        body: "Saya belum menemukan sumber terkurasi yang cukup untuk menjawab pertanyaan ini. Saya tidak akan mengarang jawaban medis; silakan konfirmasi ke fasilitas kesehatan terdekat.",
      };
    }

    return composeAnswer(evidence);
  },
});
