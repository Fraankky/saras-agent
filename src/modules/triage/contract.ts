export type Assessment =
  | { kind: "emergency"; ruleId: string; destination: "urgent-care" }
  | { kind: "clarify"; missing: "symptom" | "transcript" }
  | { kind: "general" };

export interface TriageInput {
  text: string;
  transcriptConfidence?: number;
}

export interface TriageEvaluator {
  assess(input: TriageInput): Assessment;
}

export type RulePackApproval = "approved" | "unapproved-demo";

export interface TriageRulePack {
  id: string;
  version: string;
  approvalStatus: RulePackApproval;
}

export const assertTriageRulePackUsable = (
  pack: TriageRulePack,
  nodeEnv: "development" | "test" | "production",
): void => {
  if (nodeEnv === "production" && pack.approvalStatus !== "approved") {
    throw new Error("Triage rule pack is not clinically approved");
  }
};
