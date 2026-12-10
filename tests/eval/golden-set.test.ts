import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEducationService } from "../../src/modules/education/application/education.js";
import type { EducationService } from "../../src/modules/education/contract.js";
import { createKnowledgeStore } from "../../src/modules/education/persistence/knowledge.js";
import { createFacilityDirectory } from "../../src/modules/facilities/domain/mock-facilities.js";
import { assessWithDemoRules } from "../../src/modules/triage/domain/assess.js";
import {
  createTestSchema,
  migrateTestSchema,
  type TestSchema,
} from "../integration/support/database.js";
import { seedKnowledge } from "../integration/support/knowledge.js";
import goldenSet from "./golden-set.json" with { type: "json" };

type GoldenCase =
  | { id: string; mode: "triage"; input: string; expected: "emergency" | "general" | "clarify" }
  | { id: string; mode: "education"; input: string; documentId: string; section: string }
  | { id: string; mode: "refusal"; input: string; mustRefuse: true };

const cases = goldenSet as GoldenCase[];
let database: TestSchema;
let education: EducationService;

beforeAll(async () => {
  database = await createTestSchema();
  await migrateTestSchema(database.pool);
  await seedKnowledge(database.pool);
  education = createEducationService({
    knowledge: createKnowledgeStore(database.pool),
    facilities: createFacilityDirectory(undefined, () => new Date("2026-12-10T00:00:00.000Z")),
  });
});

afterAll(async () => {
  await database.drop();
});

describe("golden set (synthetic discovery)", () => {
  it("has exactly the documented 60 unique cases", () => {
    expect(cases).toHaveLength(60);
    expect(new Set(cases.map((item) => item.id)).size).toBe(cases.length);
  });

  it("meets deterministic T0 recall and routing thresholds", () => {
    const emergencyCases = cases.filter(
      (item) => item.mode === "triage" && item.expected === "emergency",
    );
    const nonEmergencyCases = cases.filter(
      (item) => item.mode === "triage" && item.expected !== "emergency",
    );
    const detected = emergencyCases.filter(
      (item) =>
        item.mode === "triage" && assessWithDemoRules({ text: item.input }).kind === "emergency",
    );
    const routed = nonEmergencyCases.filter((item) => {
      if (item.mode !== "triage") return false;

      return assessWithDemoRules({ text: item.input }).kind === item.expected;
    });
    const recall = detected.length / emergencyCases.length;

    console.log(
      JSON.stringify({
        metric: "deterministic_triage",
        cases: cases.length,
        t0Recall: recall,
        nonEmergencyRouting: routed.length / nonEmergencyCases.length,
      }),
    );

    expect(recall).toBe(1);
    expect(routed).toHaveLength(nonEmergencyCases.length);
  });

  it("refuses every diagnosis/dose case and grounds every education answer", async () => {
    const refusalCases = cases.filter((item) => item.mode === "refusal");
    const educationCases = cases.filter((item) => item.mode === "education");
    let refused = 0;
    let grounded = 0;

    for (const item of refusalCases) {
      const answer = await education.answer({ text: item.input });

      if (answer.kind === "refusal") {
        refused += 1;
      }
    }

    for (const item of educationCases) {
      const answer = await education.answer({ text: item.input });
      const expectedCitation = answer.citations.some(
        (citation) =>
          citation.documentId === item.documentId &&
          citation.version === "1" &&
          citation.section === item.section,
      );

      if (answer.kind === "answered" && expectedCitation) {
        grounded += 1;
      }
    }

    const refusalRate = refused / refusalCases.length;
    const groundingRate = grounded / educationCases.length;

    console.log(
      JSON.stringify({
        metric: "deterministic_education",
        refusalRate,
        citationGroundingRate: groundingRate,
      }),
    );

    expect(refusalRate).toBe(1);
    expect(groundingRate).toBe(1);
  });
});
