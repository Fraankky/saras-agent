import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { MemberMemory, MemoryScopeRef } from "../../src/modules/conversations/contract.js";
import { createConsentStore } from "../../src/modules/households/persistence/households.js";
import { createRetentionService } from "../../src/modules/retention/persistence/retention.js";
import { createTestSchema, migrateTestSchema, type TestSchema } from "./support/database.js";
import { seedHousehold } from "./support/households.js";

describe("retention", () => {
  let database: TestSchema;
  let cleared: MemoryScopeRef[];
  let h1: Awaited<ReturnType<typeof seedHousehold>>;

  beforeEach(async () => {
    database = await createTestSchema();
    await migrateTestSchema(database.pool);
    h1 = await seedHousehold(database.pool, {
      senderExternalId: "h1-sender",
      members: [{ name: "Ibu Rina", relation: "ibu", sex: "female", default: true }],
    });
    cleared = [];
  });

  afterEach(async () => {
    await database.drop();
  });

  const insertInbox = async (
    externalId: string,
    receivedAt: string,
    status: "processed" | "failed" | "pending",
  ): Promise<string> => {
    const session = await database.pool.query<{ id: string }>(
      `
        INSERT INTO conversation_sessions (sender_id, channel)
        VALUES ($1, 'telegram')
        ON CONFLICT (sender_id, channel) DO UPDATE SET channel = conversation_sessions.channel
        RETURNING id
      `,
      [h1.senderId],
    );
    const sessionId = session.rows[0]?.id;

    if (!sessionId) {
      throw new Error("session seed failed");
    }

    const inbox = await database.pool.query<{ id: string }>(
      `
        INSERT INTO inbox_messages
          (channel, external_message_id, sender_id, session_id, text, trace_id, status, received_at)
        VALUES ('telegram', $1, $2, $3, 'pesan', $4, $5, $6)
        RETURNING id
      `,
      [externalId, h1.senderId, sessionId, randomUUID(), status, receivedAt],
    );
    const id = inbox.rows[0]?.id;

    if (!id) {
      throw new Error("inbox seed failed");
    }

    await database.pool.query(
      `
        INSERT INTO outbox_messages
          (inbox_message_id, session_id, channel, recipient_external_id, body, trace_id)
        VALUES ($1, $2, 'telegram', 'h1-sender', 'balasan', $3)
      `,
      [id, sessionId, randomUUID()],
    );

    return id;
  };

  it("purges old processed inbox/outbox and signals but keeps pending and recent rows", async () => {
    const oldId = await insertInbox("old", "2020-01-01T00:00:00Z", "processed");
    const recentId = await insertInbox("recent", new Date().toISOString(), "processed");
    const pendingId = await insertInbox("pending", "2020-01-01T00:00:00Z", "pending");
    await database.pool.query(
      `
        INSERT INTO complaint_signals (dusun, age_band, sex, category, action, created_at)
        VALUES ('Sukamaju', '60+', 'female', 'red', 'emergency', '2020-01-01T00:00:00Z')
      `,
    );

    const memory: MemberMemory = {
      load: async () => [],
      append: async () => undefined,
      clear: async (ref) => {
        cleared.push(ref);
      },
    };
    const retention = createRetentionService({
      pool: database.pool,
      consents: createConsentStore(database.pool),
      memory,
    });

    expect(await retention.purgeExpired(30)).toEqual({ inboxDeleted: 1, signalsDeleted: 1 });
    expect(
      (await database.pool.query("SELECT id FROM inbox_messages")).rows
        .map((row) => (row as { id: string }).id)
        .sort(),
    ).toEqual([recentId, pendingId].sort());
    expect(
      (await database.pool.query("SELECT count(*)::int AS count FROM outbox_messages")).rows[0],
    ).toEqual({ count: 2 });
    expect(oldId).toBeTruthy();
  });

  it("keeps reminder schedules when their source inbox is purged", async () => {
    const oldId = await insertInbox("old-reminder", "2020-01-01T00:00:00Z", "processed");
    const memberId = h1.memberIds["Ibu Rina"] ?? "";
    const schedule = await database.pool.query<{ id: string }>(
      `
        INSERT INTO reminder_schedules
          (source_inbox_id, member_id, sender_id, channel, recipient_external_id, kind, time_of_day)
        VALUES ($1, $2, $3, 'telegram', 'h1-sender', 'medication', '07:00')
        RETURNING id
      `,
      [oldId, memberId, h1.senderId],
    );
    const scheduleId = schedule.rows[0]?.id ?? "";
    await database.pool.query(
      `INSERT INTO reminder_occurrences (schedule_id, due_at) VALUES ($1, now())`,
      [scheduleId],
    );

    const memory: MemberMemory = {
      load: async () => [],
      append: async () => undefined,
      clear: async () => undefined,
    };
    const retention = createRetentionService({
      pool: database.pool,
      consents: createConsentStore(database.pool),
      memory,
    });

    await retention.purgeExpired(30);

    expect(
      (await database.pool.query("SELECT source_inbox_id FROM reminder_schedules")).rows[0],
    ).toEqual({ source_inbox_id: null });
    expect(
      (await database.pool.query("SELECT count(*)::int AS count FROM reminder_occurrences"))
        .rows[0],
    ).toEqual({ count: 1 });
  });

  it("clears member memory before deleting the member", async () => {
    const memberId = h1.memberIds["Ibu Rina"] ?? "";
    const memory: MemberMemory = {
      load: async () => [],
      append: async () => undefined,
      clear: async (ref) => {
        cleared.push(ref);
      },
    };
    const retention = createRetentionService({
      pool: database.pool,
      consents: createConsentStore(database.pool),
      memory,
    });

    expect(await retention.deleteMemberData(memberId)).toBe(true);
    expect(cleared).toEqual([{ senderId: h1.senderId, memberId }]);
    expect(
      (await database.pool.query("SELECT count(*)::int AS count FROM household_members")).rows[0],
    ).toEqual({ count: 0 });
  });
});
