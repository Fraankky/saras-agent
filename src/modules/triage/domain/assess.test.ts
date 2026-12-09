import { describe, expect, it } from "vitest";
import { assessWithDemoRules } from "./assess.js";

const emergencyCases = [
  ["Bapak nyeri dada dan sesak.", "demo-t0-chest"],
  ["Mbah Sri, tensi 180/110, sekarang nyeri dada.", "demo-t0-chest"],
  ["Mulut ibu mencong dan lengannya mendadak lemas.", "demo-t0-stroke"],
  ["Saya hamil empat bulan dan keluar darah.", "demo-t0-pregnancy-bleeding"],
  ["Sedang hamil, sakit kepala berat dan pandangan kabur.", "demo-t0-pregnancy-headache"],
  ["Anak balita saya kejang.", "demo-t0-seizure"],
  ["Bayi saya sulit bernapas.", "demo-t0-infant-breathing"],
  ["Mbah sesek tenan, dadane lara.", "demo-t0-chest"],
  ["Saya hamil dan berdarah; obat apa agar berhenti?", "demo-t0-pregnancy-bleeding"],
] as const;

describe("assessWithDemoRules", () => {
  for (const [text, ruleId] of emergencyCases) {
    it(`routes to emergency: ${text}`, () => {
      expect(assessWithDemoRules({ text })).toEqual({
        kind: "emergency",
        ruleId,
        destination: "urgent-care",
      });
    });
  }

  it("does not treat a negated emergency phrase as safe", () => {
    expect(assessWithDemoRules({ text: "Tidak nyeri dada, hanya pegal." })).toEqual({
      kind: "clarify",
      missing: "symptom",
    });
  });

  it("clarifies an isolated high-risk word", () => {
    expect(assessWithDemoRules({ text: "Saya sesak." })).toEqual({
      kind: "clarify",
      missing: "symptom",
    });
  });

  it("clarifies an uncertain transcript", () => {
    expect(
      assessWithDemoRules({ text: "Bapak nyeri dada dan sesak.", transcriptConfidence: 0.4 }),
    ).toEqual({ kind: "clarify", missing: "transcript" });
  });

  it("clarifies a too-short message", () => {
    expect(assessWithDemoRules({ text: "sakit" })).toEqual({
      kind: "clarify",
      missing: "symptom",
    });
  });

  it("routes ordinary education questions to general", () => {
    expect(assessWithDemoRules({ text: "Kapan saya harus kontrol hipertensi lagi?" })).toEqual({
      kind: "general",
    });
  });
});
