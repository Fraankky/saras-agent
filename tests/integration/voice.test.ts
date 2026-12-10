import { trace } from "@opentelemetry/api";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import type { SpeechTranscriber } from "../../src/adapters/speech/contract.js";
import { createSenderDirectory } from "../../src/modules/access/persistence/senders.js";
import { createIntake } from "../../src/modules/conversations/application/intake.js";
import { createInboxProcessor } from "../../src/modules/conversations/application/process-inbox.js";
import { createInboxStore } from "../../src/modules/conversations/persistence/inbox.js";
import { createRateLimiter } from "../../src/modules/conversations/persistence/rate-limit.js";
import { createSessionStore } from "../../src/modules/conversations/persistence/sessions.js";
import { createDemoTriage } from "../../src/modules/triage/domain/assess.js";
import { createAppTracer } from "../../src/platform/observability/app-tracer.js";
import { createTestSchema, migrateTestSchema, type TestSchema } from "./support/database.js";

describe("voice ingress", () => {
  let database: TestSchema;
  let transcriptionCalls = 0;
  let app: ReturnType<typeof createApp>;
  let processor: ReturnType<typeof createInboxProcessor>;

  beforeEach(async () => {
    database = await createTestSchema();
    await migrateTestSchema(database.pool);

    transcriptionCalls = 0;
    const speech: SpeechTranscriber = {
      async transcribe(input) {
        transcriptionCalls += 1;

        return {
          text: "Bapak nyeri dada dan sesak.",
          confidence: input.fileId === "high" ? 0.92 : 0.35,
          provider: "fixture-stt",
          latencyMs: 45,
          costIdr: 12,
        };
      },
    };
    const tracer = createAppTracer(trace.getTracer("voice-test"));
    const inbox = createInboxStore(database.pool);
    const intake = createIntake({
      senders: createSenderDirectory(database.pool),
      sessions: createSessionStore(database.pool),
      inbox,
      rateLimiter: createRateLimiter(database.pool),
      tracer,
      rateLimitMax: 100,
      rateLimitWindowSeconds: 60,
    });
    processor = createInboxProcessor({
      inbox,
      triage: createDemoTriage(),
      tracer,
      leaseSeconds: 60,
      maxAttempts: 3,
      backoffSeconds: 0,
    });
    app = createApp({
      intake,
      speech,
      telegramWebhookSecret: "test-telegram-secret",
      fonnteWebhookSecret: "test-fonnte-secret",
      checkDatabase: async () => undefined,
    });
  });

  afterEach(async () => {
    await database.drop();
  });

  const postVoice = async (updateId: number, fileId: string): Promise<Response> =>
    app.request("/webhook/telegram", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-telegram-bot-api-secret-token": "test-telegram-secret",
      },
      body: JSON.stringify({
        update_id: updateId,
        message: {
          message_id: updateId,
          voice: { file_id: fileId, duration: 3, mime_type: "audio/ogg" },
          chat: { id: 628000000001, type: "private" },
        },
      }),
    });

  it("stores measured transcript metadata and falls back when confidence is low", async () => {
    const response = await postVoice(1, "low");

    expect(response.status).toBe(202);

    const inbox = await database.pool.query<{
      input_kind: string;
      transcript_confidence: string;
      transcription_latency_ms: number;
      transcription_cost_idr: string;
    }>(
      "SELECT input_kind, transcript_confidence, transcription_latency_ms, transcription_cost_idr FROM inbox_messages",
    );

    expect(inbox.rows[0]).toMatchObject({
      input_kind: "voice",
      transcription_latency_ms: 45,
    });
    expect(Number(inbox.rows[0]?.transcript_confidence)).toBeCloseTo(0.35, 3);
    expect(Number(inbox.rows[0]?.transcription_cost_idr)).toBe(12);

    expect((await processor.processOne())?.status).toBe("processed");

    const outbox = await database.pool.query<{ body: string }>(
      "SELECT body FROM outbox_messages ORDER BY seq DESC LIMIT 1",
    );

    expect(outbox.rows[0]?.body).toContain("belum dapat memastikan");
  });

  it("ignores group voice notes and does not transcribe redelivery twice", async () => {
    const group = await app.request("/webhook/telegram", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-telegram-bot-api-secret-token": "test-telegram-secret",
      },
      body: JSON.stringify({
        update_id: 3,
        message: {
          message_id: 3,
          voice: { file_id: "high", duration: 3, mime_type: "audio/ogg" },
          chat: { id: -1001, type: "group" },
        },
      }),
    });

    expect(group.status).toBe(202);
    expect(await group.json()).toEqual({ status: "ignored" });
    expect(transcriptionCalls).toBe(0);

    expect((await postVoice(4, "high")).status).toBe(202);
    expect((await postVoice(4, "high")).status).toBe(200);
    expect(transcriptionCalls).toBe(1);
  });

  it("routes a confident T0 voice transcript to emergency", async () => {
    expect((await postVoice(2, "high")).status).toBe(202);
    expect((await processor.processOne())?.status).toBe("processed");

    const outbox = await database.pool.query<{ body: string }>(
      "SELECT body FROM outbox_messages ORDER BY seq DESC LIMIT 1",
    );

    expect(outbox.rows[0]?.body).toContain("tanda bahaya");
  });
});
