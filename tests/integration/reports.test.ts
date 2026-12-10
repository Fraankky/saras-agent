import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { createKaderAuth } from "../../src/modules/access/persistence/kader.js";
import { createReportsService } from "../../src/modules/reports/application/reports.js";
import { createReportStore } from "../../src/modules/reports/persistence/reports.js";
import { createTestSchema, migrateTestSchema, type TestSchema } from "./support/database.js";
import { seedKader } from "./support/kader.js";

interface Harness {
  database: TestSchema;
  kaderA: Awaited<ReturnType<typeof seedKader>>;
  kaderB: Awaited<ReturnType<typeof seedKader>>;
  desa: Awaited<ReturnType<typeof seedKader>>;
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
  const desa = await seedKader(database.pool, {
    externalId: "desa",
    role: "desa",
    apiKey: "desa-key",
  });

  return { database, kaderA, kaderB, desa };
};

const insertSignal = async (
  database: TestSchema,
  values: { dusun: string; sex: string; count: number },
): Promise<void> => {
  for (let index = 0; index < values.count; index += 1) {
    await database.pool.query(
      `
        INSERT INTO complaint_signals (dusun, age_band, sex, category, red_flag, action)
        VALUES ($1, '60+', $2, 'demo-t0-chest', true, 'emergency')
      `,
      [values.dusun, values.sex],
    );
  }
};

describe("reports", () => {
  let harness: Harness;
  let reports: ReturnType<typeof createReportsService>;

  beforeEach(async () => {
    harness = await setup();
    reports = createReportsService(createReportStore(harness.database.pool));
  });

  afterEach(async () => {
    await harness.database.drop();
  });

  it("suppresses groups below five after combined filters", async () => {
    await insertSignal(harness.database, { dusun: "Sukamaju", sex: "female", count: 6 });
    await insertSignal(harness.database, { dusun: "Sukamaju", sex: "male", count: 3 });

    const combined = await reports.aggregate(harness.desa.actor, { period: "30d" });
    const byFemale = await reports.aggregate(harness.desa.actor, {
      period: "30d",
      sex: "female",
    });
    const byMale = await reports.aggregate(harness.desa.actor, {
      period: "30d",
      sex: "male",
    });

    expect(combined).toMatchObject({
      status: "ok",
      rows: [{ dusun: "Sukamaju", ageBand: "60+", category: "demo-t0-chest", count: 6 }],
    });
    expect(byFemale).toMatchObject({ status: "ok", rows: [{ count: 6 }] });
    expect(byMale).toMatchObject({ status: "ok", rows: [] });
  });

  it("scopes a kader to its dusun and rejects cross-dusun filters", async () => {
    await insertSignal(harness.database, { dusun: "Sukamaju", sex: "female", count: 5 });
    await insertSignal(harness.database, { dusun: "Sukamakmur", sex: "female", count: 5 });

    const own = await reports.aggregate(harness.kaderA.actor, { period: "30d" });
    const cross = await reports.aggregate(harness.kaderA.actor, {
      period: "30d",
      dusun: "Sukamakmur",
    });
    const other = await reports.aggregate(harness.kaderB.actor, { period: "30d" });

    expect(own).toMatchObject({ status: "ok", rows: [{ dusun: "Sukamaju" }] });
    expect(cross).toEqual({ status: "forbidden" });
    expect(other).toMatchObject({ status: "ok", rows: [{ dusun: "Sukamakmur" }] });
  });

  it("serves aggregate-only HTTP and validates period", async () => {
    await insertSignal(harness.database, { dusun: "Sukamaju", sex: "female", count: 5 });
    const app = createApp({
      intake: {
        accept: async () => ({
          status: "accepted",
          inboxId: "00000000-0000-0000-0000-000000000000",
        }),
      },
      telegramWebhookSecret: "test-telegram-secret",
      fonnteWebhookSecret: "test-fonnte-secret",
      reports: {
        service: reports,
        kaderAuth: createKaderAuth(harness.database.pool),
      },
      checkDatabase: async () => undefined,
    });

    const response = await app.request("/api/rekap?period=30d", {
      headers: { "x-sarasi-kader-key": harness.kaderA.apiKey },
    });
    const invalid = await app.request("/api/rekap?period=nope", {
      headers: { "x-sarasi-kader-key": harness.kaderA.apiKey },
    });
    const cross = await app.request("/api/rekap?period=30d&dusun=Sukamakmur", {
      headers: { "x-sarasi-kader-key": harness.kaderA.apiKey },
    });

    expect(response.status).toBe(200);
    expect((await response.json()) as { rows: unknown[] }).toMatchObject({
      suppressedBelow: 5,
      rows: [{ dusun: "Sukamaju", count: 5 }],
    });
    expect(invalid.status).toBe(400);
    expect(cross.status).toBe(403);
  });
});
