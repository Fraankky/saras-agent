import { randomUUID } from "node:crypto";
import { trace } from "@opentelemetry/api";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { createKaderAuth } from "../../src/modules/access/persistence/kader.js";
import { createSenderDirectory } from "../../src/modules/access/persistence/senders.js";
import { createIntake } from "../../src/modules/conversations/application/intake.js";
import { createInboxProcessor } from "../../src/modules/conversations/application/process-inbox.js";
import { createInboxStore } from "../../src/modules/conversations/persistence/inbox.js";
import { createRateLimiter } from "../../src/modules/conversations/persistence/rate-limit.js";
import { createSessionStore } from "../../src/modules/conversations/persistence/sessions.js";
import { createHouseholdResolver } from "../../src/modules/households/persistence/households.js";
import { createTicketService } from "../../src/modules/tickets/persistence/tickets.js";
import { createDemoTriage } from "../../src/modules/triage/domain/assess.js";
import { createAppTracer } from "../../src/platform/observability/app-tracer.js";
import { createTestSchema, migrateTestSchema, type TestSchema } from "./support/database.js";
import { seedHousehold } from "./support/households.js";
import { seedKader } from "./support/kader.js";

interface Harness {
  database: TestSchema;
  h1: Awaited<ReturnType<typeof seedHousehold>>;
  kaderA: Awaited<ReturnType<typeof seedKader>>;
  kaderB: Awaited<ReturnType<typeof seedKader>>;
}

const setup = async (): Promise<Harness> => {
  const database = await createTestSchema();

  await migrateTestSchema(database.pool);
  const h1 = await seedHousehold(database.pool, {
    senderExternalId: "h1-sender",
    dusun: "Sukamaju",
    members: [
      {
        name: "Bapak Surya",
        relation: "bapak",
        sex: "male",
        escalationConsent: true,
      },
      { name: "Ibu Rina", relation: "ibu", sex: "female", default: true },
    ],
  });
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

  return { database, h1, kaderA, kaderB };
};

describe("tickets", () => {
  let harness: Harness;

  beforeEach(async () => {
    harness = await setup();
  });

  afterEach(async () => {
    await harness.database.drop();
  });

  it("creates one ticket per source event", async () => {
    const tickets = createTicketService(harness.database.pool);
    const first = await tickets.create({
      sourceEventId: "event-1",
      destinationDusun: "Sukamaju",
      summary: "T0 chest pain",
    });
    const second = await tickets.create({
      sourceEventId: "event-1",
      destinationDusun: "Sukamaju",
      summary: "retry",
    });

    expect(first.created).toBe(true);
    expect(second).toEqual({ id: first.id, created: false });
    expect(
      (await harness.database.pool.query("SELECT count(*)::int AS count FROM tickets")).rows[0],
    ).toEqual({ count: 1 });
  });

  it("scopes reads, ACK, and resolve to the assigned dusun", async () => {
    const tickets = createTicketService(harness.database.pool);
    const created = await tickets.create({
      sourceEventId: "event-scope",
      destinationDusun: "Sukamaju",
      summary: "T0",
    });

    expect(await tickets.getForActor(created.id, harness.kaderA.actor)).not.toBeNull();
    expect(await tickets.getForActor(created.id, harness.kaderB.actor)).toBeNull();
    expect(await tickets.acknowledge({ ticketId: created.id, actor: harness.kaderB.actor })).toBe(
      "forbidden",
    );
    expect(await tickets.acknowledge({ ticketId: created.id, actor: harness.kaderA.actor })).toBe(
      "acknowledged",
    );
    expect(await tickets.acknowledge({ ticketId: created.id, actor: harness.kaderA.actor })).toBe(
      "already-acknowledged",
    );
    expect(await tickets.resolve({ ticketId: created.id, actor: harness.kaderA.actor })).toBe(
      "resolved",
    );
    expect(await tickets.resolve({ ticketId: created.id, actor: harness.kaderA.actor })).toBe(
      "already-resolved",
    );
  });

  it("rejects a stale expected version", async () => {
    const tickets = createTicketService(harness.database.pool);
    const created = await tickets.create({
      sourceEventId: "event-version",
      destinationDusun: "Sukamaju",
      summary: "T0",
    });

    expect(
      await tickets.acknowledge({
        ticketId: created.id,
        actor: harness.kaderA.actor,
        expectedVersion: 99,
      }),
    ).toBe("conflict");
  });

  it("escalates only overdue unacknowledged tickets", async () => {
    const tickets = createTicketService(harness.database.pool);
    const created = await tickets.create({
      sourceEventId: "event-sla",
      destinationDusun: "Sukamaju",
      summary: "T0",
    });

    await harness.database.pool.query(
      "UPDATE tickets SET sla_due_at = now() - interval '1 minute' WHERE id = $1",
      [created.id],
    );

    expect(await tickets.escalateOverdue()).toEqual([created.id]);
    expect(await tickets.escalateOverdue()).toEqual([]);
  });

  it("serves the HTTP contract with internal create and kader keys", async () => {
    const app = createApp({
      intake: {
        accept: async () => ({ status: "accepted", inboxId: randomUUID() }),
      },
      telegramWebhookSecret: "test-telegram-secret",
      fonnteWebhookSecret: "test-fonnte-secret",
      tickets: {
        service: createTicketService(harness.database.pool),
        kaderAuth: createKaderAuth(harness.database.pool),
        internalToken: "test-internal-secret",
      },
      checkDatabase: async () => undefined,
    });
    const createResponse = await app.request("/api/tickets", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-sarasi-internal-token": "test-internal-secret",
      },
      body: JSON.stringify({
        sourceEventId: "http-event",
        destinationDusun: "Sukamaju",
        summary: "T0",
      }),
    });
    const created = (await createResponse.json()) as { id: string };

    expect(createResponse.status).toBe(201);

    const read = await app.request(`/api/tickets/${created.id}`, {
      headers: { "x-sarasi-kader-key": harness.kaderA.apiKey },
    });

    expect(read.status).toBe(200);

    const cross = await app.request(`/api/tickets/${created.id}`, {
      headers: { "x-sarasi-kader-key": harness.kaderB.apiKey },
    });

    expect(cross.status).toBe(404);

    const ack = await app.request(`/api/tickets/${created.id}/ack`, {
      method: "POST",
      headers: { "x-sarasi-kader-key": harness.kaderA.apiKey },
    });

    expect(ack.status).toBe(200);
    expect(await ack.json()).toEqual({ result: "acknowledged" });

    const resolve = await app.request(`/api/tickets/${created.id}/resolve`, {
      method: "POST",
      headers: { "x-sarasi-kader-key": harness.kaderA.apiKey },
    });

    expect(resolve.status).toBe(200);
    expect(await resolve.json()).toEqual({ result: "resolved" });

    const note = await app.request(`/api/tickets/${created.id}/carry-note`, {
      headers: { "x-sarasi-kader-key": harness.kaderA.apiKey },
    });

    expect(note.status).toBe(200);
    expect((await note.json()) as { note: string }).toMatchObject({
      note: expect.stringContaining("bukan rujukan medis resmi"),
    });
  });

  it("creates a T0 ticket only with escalation consent", async () => {
    const tracer = createAppTracer(trace.getTracer("ticket-test"));
    const inbox = createInboxStore(harness.database.pool);
    const intake = createIntake({
      senders: createSenderDirectory(harness.database.pool),
      sessions: createSessionStore(harness.database.pool),
      inbox,
      rateLimiter: createRateLimiter(harness.database.pool),
      tracer,
      rateLimitMax: 100,
      rateLimitWindowSeconds: 60,
    });
    const processor = createInboxProcessor({
      inbox,
      triage: createDemoTriage(),
      households: createHouseholdResolver(harness.database.pool),
      tickets: createTicketService(harness.database.pool),
      tracer,
      leaseSeconds: 60,
      maxAttempts: 3,
      backoffSeconds: 0,
    });

    expect(
      (
        await intake.accept({
          channel: "telegram",
          externalMessageId: "update:t0",
          senderExternalId: "h1-sender",
          text: "Bapak nyeri dada dan sesak.",
          receivedAt: new Date(),
        })
      ).status,
    ).toBe("accepted");
    expect((await processor.processOne())?.status).toBe("processed");

    const rows = await harness.database.pool.query<{ destination_dusun: string; count: number }>(
      "SELECT destination_dusun, count(*)::int AS count FROM tickets GROUP BY destination_dusun",
    );

    expect(rows.rows).toEqual([{ destination_dusun: "Sukamaju", count: 1 }]);
  });
});
