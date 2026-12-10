import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import type { Intake } from "../../src/modules/conversations/contract.js";
import { createFacilityDirectory } from "../../src/modules/facilities/domain/mock-facilities.js";

const intake: Intake = {
  accept: async () => ({ status: "accepted", inboxId: "00000000-0000-0000-0000-000000000000" }),
};

const app = createApp({
  intake,
  telegramWebhookSecret: "test-telegram-secret",
  fonnteWebhookSecret: "test-fonnte-secret",
  facilities: createFacilityDirectory(),
  checkDatabase: async () => undefined,
});

describe("GET /api/faskes", () => {
  it("returns mock facilities with verification dates and stale markers", async () => {
    const response = await app.request("/api/faskes");
    const body = (await response.json()) as {
      source: string;
      facilities: { name: string; verifiedAt: string; mock: boolean; stale: boolean }[];
    };

    expect(response.status).toBe(200);
    expect(body.source).toBe("mock");
    expect(
      body.facilities.find((facility) => facility.name === "Puskesmas Prambanan"),
    ).toMatchObject({
      mock: true,
      stale: false,
    });
    expect(
      body.facilities.find((facility) => facility.name === "Posyandu Sambirejo"),
    ).toMatchObject({
      stale: true,
    });
  });

  it("returns one facility with navigation metadata and 404 otherwise", async () => {
    const detail = await app.request("/api/faskes/pkm-prambanan");
    const missing = await app.request("/api/faskes/not-found");

    expect(detail.status).toBe(200);
    expect(await detail.json()).toMatchObject({
      source: "mock",
      facility: { name: "Puskesmas Prambanan", mock: true, stale: false },
      navigation: { address: expect.stringContaining("Prambanan") },
    });
    expect(missing.status).toBe(404);
  });

  it("filters facilities by query", async () => {
    const response = await app.request("/api/faskes?q=poli");
    const body = (await response.json()) as { facilities: { name: string }[] };

    expect(body.facilities.some((facility) => facility.name === "Puskesmas Prambanan")).toBe(true);
    expect(body.facilities.some((facility) => facility.name === "Posyandu Sambirejo")).toBe(false);
  });
});
