import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { createKaderAuth } from "../../src/modules/access/persistence/kader.js";
import { createReportsService } from "../../src/modules/reports/application/reports.js";
import { createReportStore } from "../../src/modules/reports/persistence/reports.js";
import { createTicketService } from "../../src/modules/tickets/persistence/tickets.js";
import { createTestSchema, migrateTestSchema, type TestSchema } from "./support/database.js";
import { seedKader } from "./support/kader.js";

interface Harness {
  database: TestSchema;
  kaderA: Awaited<ReturnType<typeof seedKader>>;
  kaderB: Awaited<ReturnType<typeof seedKader>>;
  app: ReturnType<typeof createApp>;
  ownTicketId: string;
  otherTicketId: string;
}

const setup = async (): Promise<Harness> => {
  const database = await createTestSchema();

  await migrateTestSchema(database.pool);
  const kaderA = await seedKader(database.pool, {
    externalId: "kader-a",
    role: "kader",
    dusun: "Sukamaju",
    apiKey: "kader-a-key",
  });
  const kaderB = await seedKader(database.pool, {
    externalId: "kader-b",
    role: "kader",
    dusun: "Sukamakmur",
    apiKey: "kader-b-key",
  });
  const tickets = createTicketService(database.pool);
  const own = await tickets.create({
    sourceEventId: "own-event",
    destinationDusun: "Sukamaju",
    summary: "Tiket dusun sendiri dengan nyeri dada",
  });
  const other = await tickets.create({
    sourceEventId: "other-event",
    destinationDusun: "Sukamakmur",
    summary: "Tiket dusun lain rahasia",
  });
  const reports = createReportsService(createReportStore(database.pool));
  const kaderAuth = createKaderAuth(database.pool);
  const app = createApp({
    intake: {
      accept: async () => ({ status: "accepted", inboxId: "00000000-0000-0000-0000-000000000000" }),
    },
    telegramWebhookSecret: "test-telegram-secret",
    fonnteWebhookSecret: "test-fonnte-secret",
    tickets: { service: tickets, kaderAuth, internalToken: "test-internal-secret" },
    reports: { service: reports, kaderAuth },
    checkDatabase: async () => undefined,
  });

  return { database, kaderA, kaderB, app, ownTicketId: own.id, otherTicketId: other.id };
};

const cookieValue = (setCookies: string[], name: string): string | undefined => {
  const match = setCookies
    .map((cookie) => cookie.split(";")[0] ?? "")
    .find((cookie) => cookie.startsWith(`${name}=`));

  return match?.slice(name.length + 1);
};

describe("console demo", () => {
  let harness: Harness;

  beforeEach(async () => {
    harness = await setup();
  });

  afterEach(async () => {
    await harness.database.drop();
  });

  it("logs in and shows only the kader's own tickets", async () => {
    const loginPage = await harness.app.request("/console");
    const loginCookies = loginPage.headers.getSetCookie();
    const loginCsrf = cookieValue(loginCookies, "sarasi_csrf");

    expect(loginCsrf).toBeTruthy();

    const login = await harness.app.request("/console/login", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        Cookie: `sarasi_csrf=${loginCsrf}`,
      },
      body: `apiKey=${encodeURIComponent(harness.kaderA.apiKey)}&csrf=${encodeURIComponent(loginCsrf ?? "")}`,
    });

    expect(login.status).toBe(303);

    const cookies = login.headers.getSetCookie();
    const key = cookieValue(cookies, "sarasi_kader_key");
    const csrf = cookieValue(cookies, "sarasi_csrf");

    expect(key).toBeTruthy();
    expect(csrf).toBeTruthy();

    const dashboard = await harness.app.request("/console", {
      headers: {
        Cookie: `sarasi_kader_key=${key}; sarasi_csrf=${csrf}`,
      },
    });
    const html = await dashboard.text();

    expect(dashboard.status).toBe(200);
    expect(html).toContain("Tiket dusun sendiri");
    expect(html).not.toContain("Tiket dusun lain rahasia");
  });

  it("acks with CSRF and rejects a missing CSRF token", async () => {
    const cookies = `sarasi_kader_key=${harness.kaderA.apiKey}; sarasi_csrf=test-csrf`;

    const rejected = await harness.app.request(`/console/tickets/${harness.ownTicketId}/ack`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        Cookie: cookies,
      },
      body: "csrf=wrong",
    });

    expect(rejected.status).toBe(403);

    const accepted = await harness.app.request(`/console/tickets/${harness.ownTicketId}/ack`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        Cookie: cookies,
      },
      body: "csrf=test-csrf",
    });

    expect(accepted.status).toBe(303);
    expect(
      (
        await harness.database.pool.query("SELECT status FROM tickets WHERE id = $1", [
          harness.ownTicketId,
        ])
      ).rows[0],
    ).toEqual({ status: "acked" });
  });
});
