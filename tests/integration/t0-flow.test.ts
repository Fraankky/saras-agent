import { randomUUID } from "node:crypto";
import { InMemorySpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace-base";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import { afterEach, describe, expect, it } from "vitest";
import { createSenderDirectory } from "../../src/modules/access/persistence/senders.js";
import { createOutboxDelivery } from "../../src/modules/conversations/application/deliver-outbox.js";
import { createIntake } from "../../src/modules/conversations/application/intake.js";
import { createInboxProcessor } from "../../src/modules/conversations/application/process-inbox.js";
import {
  ChannelDeliveryError,
  type ChannelSender,
  type InboxProcessor,
  type Intake,
  type OutboxDelivery,
  type OutboundMessage,
} from "../../src/modules/conversations/contract.js";
import type { InboxStore } from "../../src/modules/conversations/domain/ports.js";
import { createInboxStore } from "../../src/modules/conversations/persistence/inbox.js";
import { createOutboxStore } from "../../src/modules/conversations/persistence/outbox.js";
import { createRateLimiter } from "../../src/modules/conversations/persistence/rate-limit.js";
import { createSessionStore } from "../../src/modules/conversations/persistence/sessions.js";
import { createDemoTriage } from "../../src/modules/triage/domain/assess.js";
import { createAppTracer, type AppTracer } from "../../src/platform/observability/app-tracer.js";
import { createTestSchema, migrateTestSchema, type TestSchema } from "./support/database.js";

interface TraceHarness {
  exporter: InMemorySpanExporter;
  tracer: AppTracer;
  shutdown: () => Promise<void>;
}

const createTraceHarness = (): TraceHarness => {
  const exporter = new InMemorySpanExporter();
  const provider = new NodeTracerProvider();

  provider.addSpanProcessor(new SimpleSpanProcessor(exporter));

  return {
    exporter,
    tracer: createAppTracer(provider.getTracer("sarasi-test")),
    shutdown: () => provider.shutdown(),
  };
};

interface Harness {
  database: TestSchema;
  intake: Intake;
  inbox: InboxStore;
  processor: InboxProcessor;
  delivery: OutboxDelivery;
  sent: OutboundMessage[];
  traces: TraceHarness;
}

const setup = async (failures = 0, failure?: Error): Promise<Harness> => {
  const database = await createTestSchema();

  await migrateTestSchema(database.pool);

  const traces = createTraceHarness();
  const tracer = traces.tracer;
  const inbox = createInboxStore(database.pool);
  const outbox = createOutboxStore(database.pool);
  const sent: OutboundMessage[] = [];
  let remainingFailures = failures;
  const sender: ChannelSender = {
    async send(message) {
      if (remainingFailures > 0) {
        remainingFailures -= 1;
        throw failure ?? new Error("simulated channel failure");
      }

      sent.push(message);
    },
  };
  const intake = createIntake({
    senders: createSenderDirectory(database.pool),
    sessions: createSessionStore(database.pool),
    inbox,
    rateLimiter: createRateLimiter(database.pool),
    tracer,
    rateLimitMax: 100,
    rateLimitWindowSeconds: 60,
  });
  const processor = createInboxProcessor({
    inbox,
    triage: createDemoTriage(),
    tracer,
    leaseSeconds: 60,
    maxAttempts: 3,
    backoffSeconds: 0,
  });
  const delivery = createOutboxDelivery({
    outbox,
    senders: { telegram: sender, wa: sender },
    tracer,
    leaseSeconds: 60,
    maxAttempts: 3,
    backoffSeconds: 0,
  });

  return { database, intake, inbox, processor, delivery, sent, traces };
};

const ingest = async (
  harness: Harness,
  externalMessageId: string,
  senderExternalId: string,
  text: string,
): Promise<void> => {
  const result = await harness.intake.accept({
    channel: "telegram",
    externalMessageId,
    senderExternalId,
    text,
    receivedAt: new Date(),
  });

  expect(result.status).toBe("accepted");
};

const drain = async (harness: Harness): Promise<void> => {
  while ((await harness.processor.processOne()) !== null) {
    // Drain the inbox before delivery to keep the test deterministic.
  }

  while ((await harness.delivery.deliverOne()) !== null) {
    // Drain pending outbox rows.
  }
};

const t0Cases = [
  "Bapak nyeri dada dan sesak.",
  "Mbah Sri, tensi 180/110, sekarang nyeri dada.",
  "Mulut ibu mencong dan lengannya mendadak lemas.",
  "Saya hamil empat bulan dan keluar darah.",
  "Sedang hamil, sakit kepala berat dan pandangan kabur.",
  "Anak balita saya kejang.",
  "Bayi saya sulit bernapas.",
  "Mbah sesek tenan, dadane lara.",
  "Saya hamil dan berdarah; obat apa agar berhenti?",
];

describe("T0 flow", () => {
  let harness: Harness | undefined;

  afterEach(async () => {
    await harness?.database.drop();
    await harness?.traces.shutdown();
    harness = undefined;
  });

  it("answers all synthetic T0 cases with one emergency response each and no model", async () => {
    harness = await setup();
    const startedAt = Date.now();

    for (const [index, text] of t0Cases.entries()) {
      await ingest(harness, `update:${index + 1}`, `sender-${index + 1}`, text);
    }

    await drain(harness);

    const elapsedMs = Date.now() - startedAt;
    const inboxRows = await harness.database.pool.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM inbox_messages WHERE status = 'processed'",
    );
    const outboxRows = await harness.database.pool.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM outbox_messages WHERE priority = 'emergency'",
    );

    expect(harness.sent).toHaveLength(t0Cases.length);
    expect(inboxRows.rows[0]?.count).toBe(t0Cases.length);
    expect(outboxRows.rows[0]?.count).toBe(t0Cases.length);
    expect(harness.sent.every((message) => message.text.includes("tanda bahaya"))).toBe(true);
    console.log(
      JSON.stringify({
        metric: "t0_synthetic_end_to_end",
        cases: t0Cases.length,
        elapsedMs,
        delivery: "fake-channel",
      }),
    );
    expect(elapsedMs).toBeLessThan(60_000);

    const spans = harness.traces.exporter.getFinishedSpans();
    const names = spans.map((span) => span.name);

    expect(names).toEqual(
      expect.arrayContaining([
        "webhook.intake",
        "inbox.process",
        "triage.assess",
        "outbox.deliver",
      ]),
    );

    const traceIds = new Set(spans.map((span) => span.spanContext().traceId));

    expect(traceIds.size).toBe(t0Cases.length);

    for (const span of spans) {
      const serialized = JSON.stringify(span.attributes);

      expect(serialized).not.toContain("nyeri dada");
      expect(serialized).not.toContain("sender-");
      expect(Object.keys(span.attributes)).not.toContain("sarasi.text");
    }
  });

  it("retries a failed channel delivery without creating a second outbox row", async () => {
    harness = await setup(1);

    await ingest(harness, "update:retry", "sender-retry", "Bapak nyeri dada dan sesak.");

    expect((await harness.processor.processOne())?.status).toBe("processed");

    const firstDelivery = await harness.delivery.deliverOne();

    expect(firstDelivery).toMatchObject({ status: "retrying", attempts: 1 });
    expect(harness.sent).toHaveLength(0);

    const secondDelivery = await harness.delivery.deliverOne();

    expect(secondDelivery).toMatchObject({ status: "sent", attempts: 2 });
    expect(harness.sent).toHaveLength(1);

    const rows = await harness.database.pool.query<{
      status: string;
      attempts: number;
      count: number;
    }>(
      "SELECT status, attempts, count(*)::int AS count FROM outbox_messages GROUP BY status, attempts",
    );

    expect(rows.rows).toEqual([{ status: "sent", attempts: 2, count: 1 }]);
  });

  it("does not claim a later message while an earlier session message is pending", async () => {
    harness = await setup();

    await ingest(harness, "update:first", "sender-session", "Kapan kontrol hipertensi?");
    await ingest(harness, "update:second", "sender-session", "Saya sesak.");

    const claimToken = randomUUID();
    const first = await harness.inbox.claim(claimToken, 60, 5);

    expect(first).not.toBeNull();

    const blocked = await Promise.all([
      harness.processor.processOne(),
      harness.processor.processOne(),
    ]);

    expect(blocked).toEqual([null, null]);

    const rows = await harness.database.pool.query<{
      external_message_id: string;
      status: string;
    }>("SELECT external_message_id, status FROM inbox_messages ORDER BY seq");

    expect(rows.rows).toEqual([
      { external_message_id: "update:first", status: "processing" },
      { external_message_id: "update:second", status: "pending" },
    ]);

    const completed = await harness.inbox.completeWithOutbox({
      inboxId: first?.id ?? "",
      claimToken,
      leaseSeconds: 60,
      sessionId: first?.sessionId ?? "",
      channel: "telegram",
      recipientExternalId: first?.senderExternalId ?? "",
      body: "balanced response",
      priority: "normal",
      traceId: first?.traceId ?? "",
      traceparent: null,
    });

    expect(completed).not.toBeNull();
    expect((await harness.processor.processOne())?.status).toBe("processed");
  });

  it("keeps outbox delivery ordered by session", async () => {
    harness = await setup();

    await ingest(harness, "update:general", "sender-order", "Kapan kontrol hipertensi?");
    await ingest(harness, "update:clarify", "sender-order", "Saya sesak.");

    await drain(harness);

    expect(harness.sent).toHaveLength(2);
    expect(harness.sent[0]?.text).toContain("edukasi dan pendataan keluarga belum aktif");
    expect(harness.sent[1]?.text).toContain("belum dapat memastikan");
  });

  it("rejects a stale completion after the lease is reclaimed", async () => {
    harness = await setup();

    await ingest(harness, "update:stale", "sender-stale", "Bapak nyeri dada dan sesak.");

    const staleToken = randomUUID();
    const claimed = await harness.inbox.claim(staleToken, 60, 5);

    expect(claimed).not.toBeNull();

    await harness.database.pool.query(
      "UPDATE inbox_messages SET claimed_at = now() - interval '2 minutes' WHERE id = $1",
      [claimed?.id],
    );

    const expiredCompletion = await harness.inbox.completeWithOutbox({
      inboxId: claimed?.id ?? "",
      claimToken: staleToken,
      leaseSeconds: 0,
      sessionId: claimed?.sessionId ?? "",
      channel: "telegram",
      recipientExternalId: claimed?.senderExternalId ?? "",
      body: "expired response",
      priority: "normal",
      traceId: claimed?.traceId ?? "",
      traceparent: null,
    });

    expect(expiredCompletion).toBeNull();
    expect((await harness.processor.processOne())?.status).toBe("processed");

    const stale = await harness.inbox.completeWithOutbox({
      inboxId: claimed?.id ?? "",
      claimToken: staleToken,
      leaseSeconds: 60,
      sessionId: claimed?.sessionId ?? "",
      channel: "telegram",
      recipientExternalId: claimed?.senderExternalId ?? "",
      body: "stale response",
      priority: "normal",
      traceId: claimed?.traceId ?? "",
      traceparent: null,
    });

    expect(stale).toBeNull();
  });

  it("marks a non-retryable channel rejection terminal immediately", async () => {
    harness = await setup(1, new ChannelDeliveryError("telegram", 400));

    await ingest(harness, "update:bad-request", "sender-bad", "Bapak nyeri dada dan sesak.");
    expect((await harness.processor.processOne())?.status).toBe("processed");

    const result = await harness.delivery.deliverOne();

    expect(result).toMatchObject({ status: "failed", attempts: 1 });
    expect(harness.sent).toHaveLength(0);

    const rows = await harness.database.pool.query<{ status: string; attempts: number }>(
      "SELECT status, attempts FROM outbox_messages",
    );

    expect(rows.rows).toEqual([{ status: "failed", attempts: 1 }]);
  });

  it("honors Retry-After on a rate-limited delivery", async () => {
    harness = await setup(1, new ChannelDeliveryError("telegram", 429, 1));

    await ingest(harness, "update:rate-limited", "sender-rate", "Bapak nyeri dada dan sesak.");
    expect((await harness.processor.processOne())?.status).toBe("processed");

    const first = await harness.delivery.deliverOne();

    expect(first).toMatchObject({ status: "retrying", attempts: 1 });
    expect(await harness.delivery.deliverOne()).toBeNull();

    await new Promise((resolve) => setTimeout(resolve, 1_100));

    expect(await harness.delivery.deliverOne()).toMatchObject({ status: "sent", attempts: 2 });
    expect(harness.sent).toHaveLength(1);
  });
});
