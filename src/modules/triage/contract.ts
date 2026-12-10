export type Assessment =
  | { kind: "emergency"; ruleId: string; destination: "urgent-care" }
  | { kind: "clarify"; missing: "symptom" | "transcript" }
  | { kind: "general" };

export interface TriageInput {
  text: string;
  transcriptConfidence?: number | undefined;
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

export class TriageApprovalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TriageApprovalError";
  }
}

export const assertTriageRulePackUsable = (
  pack: TriageRulePack,
  nodeEnv: "development" | "test" | "production",
): void => {
  if (nodeEnv === "production" && pack.approvalStatus !== "approved") {
    throw new TriageApprovalError("Triage rule pack is not clinically approved");
  }
};
