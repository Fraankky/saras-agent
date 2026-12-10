import type { Assessment, TriageEvaluator, TriageInput, TriageRulePack } from "../contract.js";

interface EmergencyRule {
  id: string;
  anyOf?: string[];
  allOf?: string[];
}

const EMERGENCY_RULES: EmergencyRule[] = [
  {
    id: "demo-t0-chest",
    anyOf: ["nyeri dada", "dada nyeri", "dadane lara", "nyeri jantung"],
  },
  {
    id: "demo-t0-stroke",
    anyOf: ["mulut mencong", "bicara pelo", "mendadak lemas", "lengan lemas"],
  },
  {
    id: "demo-t0-pregnancy-bleeding",
    allOf: ["hamil", "darah"],
  },
  {
    id: "demo-t0-pregnancy-headache",
    allOf: ["hamil", "sakit kepala", "pandangan kabur"],
  },
  {
    id: "demo-t0-seizure",
    anyOf: ["kejang"],
  },
  {
    id: "demo-t0-infant-breathing",
    allOf: ["bayi", "sulit bernapas"],
  },
  {
    id: "demo-t0-javanese-breathing",
    anyOf: ["sesek tenan", "sesek banget"],
  },
];

const HIGH_RISK_TERMS = [
  "nyeri dada",
  "sesak",
  "sesek",
  "kejang",
  "hamil",
  "darah",
  "berdarah",
  "pendarahan",
  "sulit bernapas",
  "lemas",
  "mencong",
];

const NEGATIONS = ["tidak", "bukan", "nggak", "gak", "ora", "tanpa"];

export const demoRulePack: TriageRulePack = {
  id: "synthetic-demo-triage",
  version: "2026-12-10",
  approvalStatus: "unapproved-demo",
};

const normalize = (text: string): string =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const isNegatedAt = (text: string, index: number): boolean => {
  const prefix = text.slice(Math.max(0, index - 20), index);

  return NEGATIONS.some((negation) => new RegExp(`(?:^|\\s)${negation}\\s*$`).test(prefix));
};

const hasUnnegatedPhrase = (text: string, phrase: string): boolean => {
  let from = 0;
  let index = text.indexOf(phrase, from);

  while (index >= 0) {
    if (!isNegatedAt(text, index)) {
      return true;
    }

    from = index + phrase.length;
    index = text.indexOf(phrase, from);
  }

  return false;
};

const matchesRule = (text: string, rule: EmergencyRule): boolean => {
  if (rule.allOf) {
    return rule.allOf.every((phrase) => hasUnnegatedPhrase(text, phrase));
  }

  return rule.anyOf?.some((phrase) => hasUnnegatedPhrase(text, phrase)) ?? false;
};

const assessText = (text: string): Assessment => {
  if (text.length < 8) {
    return { kind: "clarify", missing: "symptom" };
  }

  for (const rule of EMERGENCY_RULES) {
    if (matchesRule(text, rule)) {
      return { kind: "emergency", ruleId: rule.id, destination: "urgent-care" };
    }
  }

  if (HIGH_RISK_TERMS.some((term) => text.includes(term))) {
    return { kind: "clarify", missing: "symptom" };
  }

  return { kind: "general" };
};

export const assessWithDemoRules = (input: TriageInput): Assessment => {
  if (input.transcriptConfidence !== undefined && input.transcriptConfidence < 0.6) {
    return { kind: "clarify", missing: "transcript" };
  }

  return assessText(normalize(input.text));
};

export const createDemoTriage = (): TriageEvaluator => ({
  assess: assessWithDemoRules,
});
