import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import type { Intake } from "../../src/modules/conversations/contract.js";

const intake: Intake = {
  accept: async () => ({ status: "accepted", inboxId: "00000000-0000-0000-0000-000000000000" }),
};
import { checkDatabase } from "../../src/platform/db/pool.js";
import { createTestSchema } from "./support/database.js";

describe("readiness with PostgreSQL", () => {
  it("returns 200 when the real database answers", async () => {
    const database = await createTestSchema();

    try {
      const app = createApp({
        intake,
        telegramWebhookSecret: "test-telegram-secret",
        fonnteWebhookSecret: "test-fonnte-secret",
        checkDatabase: () => checkDatabase(database.pool),
      });
      const response = await app.request("/ready");

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ status: "ready", checks: { database: "ok" } });
    } finally {
      await database.drop();
    }
  });
});
