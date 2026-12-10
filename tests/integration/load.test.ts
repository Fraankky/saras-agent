import { trace } from "@opentelemetry/api";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createInboxProcessor } from "../../src/modules/conversations/application/process-inbox.js";
import { createInboxStore } from "../../src/modules/conversations/persistence/inbox.js";
import { createDemoTriage } from "../../src/modules/triage/domain/assess.js";
import { createAppTracer } from "../../src/platform/observability/app-tracer.js";
import { createTestSchema, migrateTestSchema, type TestSchema } from "./support/database.js";

describe("queue drain smoke", () => {
  let database: TestSchema;

  beforeEach(async () => {
    database = await createTestSchema();
    await migrateTestSchema(database.pool);
  });

  afterEach(async () => {
    await database.drop();
  });

  it("drains a 100-message burst without losing or duplicating inbox work", async () => {
    await database.pool.query(`
      WITH inserted_senders AS (
        INSERT INTO senders (channel, external_id)
        SELECT 'telegram', 'load-' || generate_series
        FROM generate_series(1, 100)
        RETURNING id, external_id
      ),
      inserted_sessions AS (
        INSERT INTO conversation_sessions (sender_id, channel)
        SELECT id, 'telegram' FROM inserted_senders
        RETURNING id, sender_id
      )
      INSERT INTO inbox_messages
        (channel, external_message_id, sender_id, session_id, text, trace_id)
      SELECT
        'telegram',
        'load-update-' || s.external_id,
        s.id,
        sess.id,
        'Bapak nyeri dada dan sesak.',
        gen_random_uuid()
      FROM inserted_senders s
      JOIN inserted_sessions sess ON sess.sender_id = s.id
    `);

    const tracer = createAppTracer(trace.getTracer("load-test"));
    const inbox = createInboxStore(database.pool);
    const processors = Array.from({ length: 4 }, () =>
      createInboxProcessor({
        inbox,
        triage: createDemoTriage(),
        tracer,
        leaseSeconds: 60,
        maxAttempts: 3,
        backoffSeconds: 0,
      }),
    );
    const startedAt = Date.now();

    await Promise.all(
      processors.map(async (processor) => {
        while ((await processor.processOne()) !== null) {
          // Drain until no work remains.
        }
      }),
    );

    const elapsedMs = Date.now() - startedAt;
    const processed = await database.pool.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM inbox_messages WHERE status = 'processed'",
    );
    const outbox = await database.pool.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM outbox_messages",
    );

    console.log(JSON.stringify({ metric: "queue_burst", messages: 100, elapsedMs }));

    expect(processed.rows[0]?.count).toBe(100);
    expect(outbox.rows[0]?.count).toBe(100);
    expect(elapsedMs).toBeLessThan(30_000);
  }, 60_000);
});
