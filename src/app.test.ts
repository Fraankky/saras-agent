import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app.js";

describe("createApp", () => {
  it("answers liveness without touching the database", async () => {
    const checkDatabase = vi.fn(async () => {
      throw new Error("database is down");
    });
    const app = createApp({ checkDatabase });

    const response = await app.request("/health");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
    expect(checkDatabase).not.toHaveBeenCalled();
  });

  it("reports readiness when the database answers", async () => {
    const app = createApp({ checkDatabase: async () => undefined });

    const response = await app.request("/ready");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ready", checks: { database: "ok" } });
  });

  it("reports not-ready without leaking the database error", async () => {
    const app = createApp({
      checkDatabase: async () => {
        throw new Error("password authentication failed for user sarasi");
      },
    });

    const response = await app.request("/ready");
    const body = await response.text();

    expect(response.status).toBe(503);
    expect(JSON.parse(body)).toEqual({ status: "not_ready", checks: { database: "down" } });
    expect(body).not.toContain("password");
  });

  it("returns a JSON 404 for unknown routes", async () => {
    const app = createApp({ checkDatabase: async () => undefined });

    const response = await app.request("/missing");

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not_found" });
  });
});
