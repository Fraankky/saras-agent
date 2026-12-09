import { describe, expect, it } from "vitest";
import { assertTriageRulePackUsable, type TriageRulePack } from "./contract.js";

const unapproved: TriageRulePack = {
  id: "synthetic",
  version: "test",
  approvalStatus: "unapproved-demo",
};

describe("assertTriageRulePackUsable", () => {
  it("blocks an unapproved rule pack in production", () => {
    expect(() => assertTriageRulePackUsable(unapproved, "production")).toThrow(
      "not clinically approved",
    );
  });

  it("allows the demo pack outside production", () => {
    expect(() => assertTriageRulePackUsable(unapproved, "development")).not.toThrow();
    expect(() => assertTriageRulePackUsable(unapproved, "test")).not.toThrow();
  });

  it("allows an approved pack in production", () => {
    expect(() =>
      assertTriageRulePackUsable({ ...unapproved, approvalStatus: "approved" }, "production"),
    ).not.toThrow();
  });
});
