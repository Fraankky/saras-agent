import { trace } from "@opentelemetry/api";
import type { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { createSenderDirectory } from "../../src/modules/access/persistence/senders.js";
import { createIntake } from "../../src/modules/conversations/application/intake.js";
import { createInboxStore } from "../../src/modules/conversations/persistence/inbox.js";
import { createRateLimiter } from "../../src/modules/conversations/persistence/rate-limit.js";
import { createSessionStore } from "../../src/modules/conversations/persistence/sessions.js";
import { createAppTracer } from "../../src/platform/observability/app-tracer.js";
import { createTestSchema, migrateTestSchema, type TestSchema } from "./support/database.js";

const telegramSecret = "test-telegram-secret-123";
const fonnteSecret = "test-fonnte-secret-123";

interface Harness {
  app: Hono;
  database: TestSchema;
}

const createHarness = async (rateLimitMax = 100): Promise<Harness> => {
  const database = await createTestSchema();

  await migrateTestSchema(database.pool);

  const intake = createIntake({
    senders: createSenderDirectory(database.pool),
    sessions: createSessionStore(database.pool),
    inbox: createInboxStore(database.pool),
    rateLimiter: createRateLimiter(database.pool),
    tracer: createAppTracer(trace.getTracer("sarasi-test")),
    rateLimitMax,
    rateLimitWindowSeconds: 60,
  });
  const app = createApp({
    intake,
    telegramWebhookSecret: telegramSecret,
    fonnteWebhookSecret: fonnteSecret,
    fonnteDeviceId: "device-1",
    checkDatabase: async () => undefined,
  });

  return { app, database };
};

const postTelegram = async (
  harness: Harness,
  updateId: number,
  text: string,
  secret = telegramSecret,
): Promise<Response> =>
  harness.app.request("/webhook/telegram", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-telegram-bot-api-secret-token": secret,
    },
    body: JSON.stringify({
      update_id: updateId,
      message: {
        message_id: updateId,
        text,
        chat: { id: 628000000001, type: "private" },
      },
    }),
  });

const countInbox = async (harness: Harness): Promise<number> => {
  const result = await harness.database.pool.query<{ count: number }>(
    "SELECT count(*)::int AS count FROM inbox_messages",
  );

  return result.rows[0]?.count ?? 0;
};

describe("webhook ingress", () => {
  let harness: Harness | undefined;

  afterEach(async () => {
    await harness?.database.drop();
    harness = undefined;
  });

  it("rejects missing or incorrect Telegram secrets before intake", async () => {
    harness = await createHarness();

    expect((await postTelegram(harness, 1, "halo", "wrong-secret")).status).toBe(401);
    expect(
      (
        await harness.app.request("/webhook/telegram", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ update_id: 2 }),
        })
      ).status,
    ).toBe(401);
    expect(await countInbox(harness)).toBe(0);
  });

  it("does not accept a Fonnte body token as authentication", async () => {
    harness = await createHarness();

    const response = await harness.app.request("/webhook/wa", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sender: "628000000002",
        message: "halo",
        inboxid: "inbox-1",
        device: "device-1",
        token: fonnteSecret,
      }),
    });

    expect(response.status).toBe(401);
    expect(await countInbox(harness)).toBe(0);
  });

  it("accepts a signed Fonnte payload and rejects the wrong device", async () => {
    harness = await createHarness();
    const payload = {
      sender: "628000000002",
      message: "halo",
      inboxid: "inbox-1",
      device: "device-1",
    };

    const accepted = await harness.app.request("/webhook/wa", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-sarasi-webhook-secret": fonnteSecret,
      },
      body: JSON.stringify(payload),
    });

    expect(accepted.status).toBe(202);

    const wrongDevice = await harness.app.request("/webhook/wa", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-sarasi-webhook-secret": fonnteSecret,
      },
      body: JSON.stringify({ ...payload, inboxid: "inbox-2", device: "device-2" }),
    });

    expect(wrongDevice.status).toBe(403);
    expect(await countInbox(harness)).toBe(1);
  });

  it("rejects invalid JSON and oversized payloads", async () => {
    harness = await createHarness();

    const invalid = await harness.app.request("/webhook/telegram", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-telegram-bot-api-secret-token": telegramSecret,
      },
      body: "{",
    });

    expect(invalid.status).toBe(400);

    const oversized = await harness.app.request("/webhook/telegram", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-telegram-bot-api-secret-token": telegramSecret,
      },
      body: JSON.stringify({
        update_id: 99,
        message: {
          message_id: 99,
          text: "x".repeat(80_000),
          chat: { id: 628000000001, type: "private" },
        },
      }),
    });

    expect(oversized.status).toBe(413);
    expect(await countInbox(harness)).toBe(0);
  });

  it("acknowledges non-text Telegram updates without creating inbox rows", async () => {
    harness = await createHarness();

    const response = await harness.app.request("/webhook/telegram", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-telegram-bot-api-secret-token": telegramSecret,
      },
      body: JSON.stringify({
        update_id: 100,
        message: {
          message_id: 100,
          voice: { file_id: "voice-1" },
          chat: { id: 628000000001, type: "private" },
        },
      }),
    });

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ status: "ignored" });
    expect(await countInbox(harness)).toBe(0);
  });

  it("collapses parallel redelivery into one logical inbox row", async () => {
    harness = await createHarness();
    const responses = await Promise.all(
      Array.from({ length: 10 }, () => postTelegram(harness as Harness, 500, "Bapak nyeri dada")),
    );
    const statuses = responses.map((response) => response.status);

    expect(statuses.filter((status) => status === 202)).toHaveLength(1);
    expect(statuses.filter((status) => status === 200 || status === 429)).toHaveLength(9);
    expect(await countInbox(harness)).toBe(1);
  });

  it("does not consume rate-limit quota for duplicate redelivery", async () => {
    harness = await createHarness(2);
    const duplicateResponses = await Promise.all(
      Array.from({ length: 5 }, () => postTelegram(harness as Harness, 700, "Bapak nyeri dada")),
    );

    expect(duplicateResponses.filter((response) => response.status === 202)).toHaveLength(1);
    expect(
      duplicateResponses.filter((response) => response.status === 200 || response.status === 429),
    ).toHaveLength(4);

    expect((await postTelegram(harness, 701, "pesan baru satu")).status).toBe(202);
    expect((await postTelegram(harness, 702, "pesan baru dua")).status).toBe(429);
  });

  it("does not consume quota for a sequential duplicate", async () => {
    harness = await createHarness(2);

    expect((await postTelegram(harness, 800, "pesan asli")).status).toBe(202);
    expect((await postTelegram(harness, 800, "pesan asli")).status).toBe(200);
    expect((await postTelegram(harness, 801, "pesan kedua")).status).toBe(202);
    expect((await postTelegram(harness, 802, "pesan ketiga")).status).toBe(429);
  });

  it("rate limits a sender and reports Retry-After", async () => {
    harness = await createHarness(2);

    expect((await postTelegram(harness, 601, "pesan satu")).status).toBe(202);
    expect((await postTelegram(harness, 602, "pesan dua")).status).toBe(202);

    const limited = await postTelegram(harness, 603, "pesan tiga");

    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await countInbox(harness)).toBe(2);
  });

  it("rejects Fonnte payloads without a deduplication id", async () => {
    harness = await createHarness();

    const response = await harness.app.request("/webhook/wa", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-sarasi-webhook-secret": fonnteSecret,
      },
      body: JSON.stringify({
        sender: "628000000002",
        message: "halo",
        device: "device-1",
      }),
    });

    expect(response.status).toBe(400);
    expect(await countInbox(harness)).toBe(0);
  });
});
