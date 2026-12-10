import { randomUUID } from "node:crypto";
import { trace } from "@opentelemetry/api";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSenderDirectory } from "../../src/modules/access/persistence/senders.js";
import { createIntake } from "../../src/modules/conversations/application/intake.js";
import { createInboxProcessor } from "../../src/modules/conversations/application/process-inbox.js";
import type { ChannelSender } from "../../src/modules/conversations/contract.js";
import { createInboxStore } from "../../src/modules/conversations/persistence/inbox.js";
import { createRateLimiter } from "../../src/modules/conversations/persistence/rate-limit.js";
import { createSessionStore } from "../../src/modules/conversations/persistence/sessions.js";
import {
  createConsentStore,
  createHouseholdResolver,
} from "../../src/modules/households/persistence/households.js";
import { createReminderProcessor } from "../../src/modules/reminders/application/process-reminders.js";
import type { ReminderService } from "../../src/modules/reminders/contract.js";
import {
  createReminderOccurrenceStore,
  createReminderService,
} from "../../src/modules/reminders/persistence/reminders.js";
import { createDemoTriage } from "../../src/modules/triage/domain/assess.js";
import { createAppTracer } from "../../src/platform/observability/app-tracer.js";
import { createTestSchema, migrateTestSchema, type TestSchema } from "./support/database.js";
import { seedHousehold } from "./support/households.js";

interface Harness {
  database: TestSchema;
  service: ReminderService;
  sender: { messages: string[]; sender: ChannelSender };
  h1: Awaited<ReturnType<typeof seedHousehold>>;
}

const insertInbox = async (
  database: TestSchema,
  senderId: string,
  externalId: string,
  text: string,
): Promise<string> => {
  const session = await database.pool.query<{ id: string }>(
    `
      INSERT INTO conversation_sessions (sender_id, channel)
      VALUES ($1, 'telegram')
      ON CONFLICT (sender_id, channel) DO UPDATE SET channel = conversation_sessions.channel
      RETURNING id
    `,
    [senderId],
  );
  const sessionId = session.rows[0]?.id;

  if (!sessionId) {
    throw new Error("session seed failed");
  }

  const inbox = await database.pool.query<{ id: string }>(
    `
      INSERT INTO inbox_messages
        (channel, external_message_id, sender_id, session_id, text, trace_id)
      VALUES ('telegram', $1, $2, $3, $4, $5)
      RETURNING id
    `,
    [externalId, senderId, sessionId, text, randomUUID()],
  );
  const inboxId = inbox.rows[0]?.id;

  if (!inboxId) {
    throw new Error("inbox seed failed");
  }

  return inboxId;
};

const setup = async (reminderConsent = true): Promise<Harness> => {
  const database = await createTestSchema();

  await migrateTestSchema(database.pool);
  const h1 = await seedHousehold(database.pool, {
    senderExternalId: "h1-sender",
    members: [
      {
        name: "Ibu Rina",
        relation: "ibu",
        sex: "female",
        default: true,
        reminderConsent,
      },
    ],
  });
  const messages: string[] = [];
  const sender: ChannelSender = {
    async send(message) {
      messages.push(message.text);
    },
  };
  const consents = createConsentStore(database.pool);
  const service = createReminderService(database.pool, consents);

  return { database, service, sender: { messages, sender }, h1 };
};

describe("reminders", () => {
  let harness: Harness;

  beforeEach(async () => {
    harness = await setup();
  });

  afterEach(async () => {
    await harness.database.drop();
  });

  it("parses noon and evening hours correctly", async () => {
    const noonInbox = await insertInbox(
      harness.database,
      harness.h1.senderId,
      "inbox-noon",
      "Tolong ingatkan obat saya jam dua belas.",
    );
    const noon = await harness.service.scheduleFromText({
      sourceInboxId: noonInbox,
      memberId: harness.h1.memberIds["Ibu Rina"] ?? "",
      senderId: harness.h1.senderId,
      channel: "telegram",
      recipientExternalId: "h1-sender",
      text: "Tolong ingatkan obat saya jam dua belas.",
    });

    expect(noon).toMatchObject({ status: "scheduled", timeOfDay: "12:00:00" });

    const eveningInbox = await insertInbox(
      harness.database,
      harness.h1.senderId,
      "inbox-evening",
      "Tolong ingatkan obat saya jam 7 malam.",
    );
    const evening = await harness.service.scheduleFromText({
      sourceInboxId: eveningInbox,
      memberId: harness.h1.memberIds["Ibu Rina"] ?? "",
      senderId: harness.h1.senderId,
      channel: "telegram",
      recipientExternalId: "h1-sender",
      text: "Tolong ingatkan obat saya jam 7 malam.",
    });

    expect(evening).toMatchObject({ status: "scheduled", timeOfDay: "19:00:00" });
  });

  it("keeps one occurrence when a retry crosses the requested time", async () => {
    let now = new Date("2026-12-10T06:59:00+07:00");
    const service = createReminderService(
      harness.database.pool,
      createConsentStore(harness.database.pool),
      () => now,
    );
    const inboxId = await insertInbox(
      harness.database,
      harness.h1.senderId,
      "inbox-drift",
      "Tolong ingatkan obat saya jam tujuh.",
    );
    const input = {
      sourceInboxId: inboxId,
      memberId: harness.h1.memberIds["Ibu Rina"] ?? "",
      senderId: harness.h1.senderId,
      channel: "telegram" as const,
      recipientExternalId: "h1-sender",
      text: "Tolong ingatkan obat saya jam tujuh.",
    };

    expect(await service.scheduleFromText(input)).toMatchObject({ status: "scheduled" });
    now = new Date("2026-12-10T07:01:00+07:00");
    expect(await service.scheduleFromText(input)).toMatchObject({ status: "already-scheduled" });
    expect(
      (await harness.database.pool.query("SELECT count(*)::int AS count FROM reminder_occurrences"))
        .rows[0],
    ).toEqual({ count: 1 });
  });

  it("schedules one occurrence from a consented reminder request", async () => {
    const inboxId = await insertInbox(
      harness.database,
      harness.h1.senderId,
      "inbox-1",
      "Tolong ingatkan obat saya tiap jam tujuh.",
    );
    const result = await harness.service.scheduleFromText({
      sourceInboxId: inboxId,
      memberId: harness.h1.memberIds["Ibu Rina"] ?? "",
      senderId: harness.h1.senderId,
      channel: "telegram",
      recipientExternalId: "h1-sender",
      text: "Tolong ingatkan obat saya tiap jam tujuh.",
    });

    expect(result).toMatchObject({
      status: "scheduled",
      timeOfDay: "07:00:00",
      kind: "medication",
    });
    expect(
      (await harness.database.pool.query("SELECT count(*)::int AS count FROM reminder_occurrences"))
        .rows[0],
    ).toEqual({ count: 1 });

    const duplicate = await harness.service.scheduleFromText({
      sourceInboxId: inboxId,
      memberId: harness.h1.memberIds["Ibu Rina"] ?? "",
      senderId: harness.h1.senderId,
      channel: "telegram",
      recipientExternalId: "h1-sender",
      text: "Tolong ingatkan obat saya tiap jam tujuh.",
    });

    expect(duplicate.status).toBe("already-scheduled");
    expect(
      (await harness.database.pool.query("SELECT count(*)::int AS count FROM reminder_occurrences"))
        .rows[0],
    ).toEqual({ count: 1 });
  });

  it("requires a time and reminder consent", async () => {
    const inboxId = await insertInbox(
      harness.database,
      harness.h1.senderId,
      "inbox-2",
      "Tolong ingatkan obat saya.",
    );

    expect(
      await harness.service.scheduleFromText({
        sourceInboxId: inboxId,
        memberId: harness.h1.memberIds["Ibu Rina"] ?? "",
        senderId: harness.h1.senderId,
        channel: "telegram",
        recipientExternalId: "h1-sender",
        text: "Tolong ingatkan obat saya.",
      }),
    ).toEqual({ status: "no-time" });

    const noConsent = await setup(false);
    const otherInbox = await insertInbox(
      noConsent.database,
      noConsent.h1.senderId,
      "inbox-3",
      "Tolong ingatkan obat saya jam tujuh.",
    );

    expect(
      await noConsent.service.scheduleFromText({
        sourceInboxId: otherInbox,
        memberId: noConsent.h1.memberIds["Ibu Rina"] ?? "",
        senderId: noConsent.h1.senderId,
        channel: "telegram",
        recipientExternalId: "h1-sender",
        text: "Tolong ingatkan obat saya jam tujuh.",
      }),
    ).toEqual({ status: "consent-required" });
    await noConsent.database.drop();
  });

  it("sends one reminder, confirms once, and cancels pending work on revocation", async () => {
    const inboxId = await insertInbox(
      harness.database,
      harness.h1.senderId,
      "inbox-4",
      "Tolong ingatkan obat saya jam tujuh.",
    );
    const memberId = harness.h1.memberIds["Ibu Rina"] ?? "";
    const scheduled = await harness.service.scheduleFromText({
      sourceInboxId: inboxId,
      memberId,
      senderId: harness.h1.senderId,
      channel: "telegram",
      recipientExternalId: "h1-sender",
      text: "Tolong ingatkan obat saya jam tujuh.",
    });

    if (!("occurrenceId" in scheduled)) {
      throw new Error("schedule failed");
    }

    await harness.database.pool.query(
      "UPDATE reminder_occurrences SET due_at = now() - interval '1 minute' WHERE id = $1",
      [scheduled.occurrenceId],
    );

    const tracer = createAppTracer(trace.getTracer("reminder-test"));
    const processor = createReminderProcessor({
      occurrences: createReminderOccurrenceStore(harness.database.pool),
      senders: { telegram: harness.sender.sender, wa: harness.sender.sender },
      tracer,
      leaseSeconds: 60,
      maxAttempts: 3,
      backoffSeconds: 0,
    });

    expect((await processor.processOne())?.status).toBe("sent");
    expect(harness.sender.messages).toHaveLength(1);
    expect(await processor.processOne()).toBeNull();
    expect(await harness.service.confirm(scheduled.occurrenceId, memberId)).toBe(true);
    expect(await harness.service.confirm(scheduled.occurrenceId, memberId)).toBe(false);

    const secondInbox = await insertInbox(
      harness.database,
      harness.h1.senderId,
      "inbox-5",
      "Tolong ingatkan kontrol saya jam delapan.",
    );
    const second = await harness.service.scheduleFromText({
      sourceInboxId: secondInbox,
      memberId,
      senderId: harness.h1.senderId,
      channel: "telegram",
      recipientExternalId: "h1-sender",
      text: "Tolong ingatkan kontrol saya jam delapan.",
    });

    if (!("occurrenceId" in second)) {
      throw new Error("second schedule failed");
    }

    expect(await harness.service.cancelForMember(memberId)).toBe(1);
    expect(
      (
        await harness.database.pool.query("SELECT status FROM reminder_occurrences WHERE id = $1", [
          second.occurrenceId,
        ])
      ).rows[0],
    ).toEqual({ status: "cancelled" });
  });

  it("wires reminder intent through the conversation processor", async () => {
    const tracer = createAppTracer(trace.getTracer("reminder-chat-test"));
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
      reminders: harness.service,
      tracer,
      leaseSeconds: 60,
      maxAttempts: 3,
      backoffSeconds: 0,
    });

    expect(
      (
        await intake.accept({
          channel: "telegram",
          externalMessageId: "update:reminder",
          senderExternalId: "h1-sender",
          text: "Tolong ingatkan obat saya tiap jam tujuh.",
          receivedAt: new Date(),
        })
      ).status,
    ).toBe("accepted");
    expect((await processor.processOne())?.status).toBe("processed");

    const outbox = await harness.database.pool.query<{ body: string }>(
      "SELECT body FROM outbox_messages ORDER BY seq DESC LIMIT 1",
    );

    expect(outbox.rows[0]?.body).toContain("Pengingat pukul 07:00");
    expect(
      (await harness.database.pool.query("SELECT count(*)::int AS count FROM reminder_schedules"))
        .rows[0],
    ).toEqual({ count: 1 });
  });
});
