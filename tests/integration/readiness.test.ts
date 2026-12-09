import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { checkDatabase } from "../../src/platform/db/pool.js";
import { createTestSchema } from "./support/database.js";

describe("readiness with PostgreSQL", () => {
  it("returns 200 when the real database answers", async () => {
    const database = await createTestSchema();

    try {
      const app = createApp({ checkDatabase: () => checkDatabase(database.pool) });
      const response = await app.request("/ready");

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ status: "ready", checks: { database: "ok" } });
    } finally {
      await database.drop();
    }
  });
});
