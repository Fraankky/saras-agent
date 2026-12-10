import type { Pool } from "pg";
import type {
  ClaimedInbox,
  CompleteInboxInput,
  FailJobInput,
  InboxStore,
  InsertInboxInput,
} from "../domain/ports.js";
import type { Channel } from "../../access/contract.js";

interface IdRow {
  id: string;
}

interface ClaimedInboxRow {
  id: string;
  seq: string;
  sender_id: string;
  channel: Channel;
  sender_external_id: string;
  session_id: string;
  text: string;
  trace_id: string;
  traceparent: string | null;
  attempts: number;
  transcript_confidence: number | null;
}

export const createInboxStore = (pool: Pool): InboxStore => ({
  async findByExternalId(channel, externalMessageId) {
    const result = await pool.query<IdRow>(
      "SELECT id FROM inbox_messages WHERE channel = $1 AND external_message_id = $2",
      [channel, externalMessageId],
    );

    return result.rows[0] ?? null;
  },

  async insert(input: InsertInboxInput) {
    const result = await pool.query<IdRow>(
      `
        INSERT INTO inbox_messages
          (channel, external_message_id, sender_id, session_id, text, trace_id, traceparent,
           input_kind, transcript_confidence, transcription_latency_ms, transcription_cost_idr)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        ON CONFLICT (channel, external_message_id) DO NOTHING
        RETURNING id
      `,
      [
        input.channel,
        input.externalMessageId,
        input.senderId,
        input.sessionId,
        input.text,
        input.traceId,
        input.traceparent,
        input.inputKind,
        input.transcriptConfidence,
        input.transcriptionLatencyMs,
        input.transcriptionCostIdr,
      ],
    );

    return result.rows[0] ?? null;
  },

  async recoverExpired(leaseSeconds, maxAttempts) {
    const result = await pool.query(
      `
        UPDATE inbox_messages
        SET status = 'failed',
            last_error_name = 'lease_expired',
            claim_token = NULL,
            claimed_at = NULL
        WHERE status = 'processing'
          AND claimed_at < now() - make_interval(secs => $1::double precision)
          AND attempts >= $2
      `,
      [leaseSeconds, maxAttempts],
    );

    return result.rowCount ?? 0;
  },

  async claim(claimToken, leaseSeconds, maxAttempts): Promise<ClaimedInbox | null> {
    const result = await pool.query<ClaimedInboxRow>(
      `
        WITH candidate AS (
          SELECT m.id
          FROM inbox_messages m
          WHERE (
              (m.status = 'pending' AND m.next_attempt_at <= now())
              OR (
                m.status = 'processing'
                AND m.claimed_at < now() - make_interval(secs => $2::double precision)
              )
            )
            AND m.attempts < $3
            AND NOT EXISTS (
              SELECT 1
              FROM inbox_messages earlier
              WHERE earlier.session_id = m.session_id
                AND earlier.seq < m.seq
                AND earlier.status IN ('pending', 'processing')
            )
          ORDER BY m.seq
          FOR UPDATE SKIP LOCKED
          LIMIT 1
        )
        UPDATE inbox_messages m
        SET status = 'processing',
            claim_token = $1,
            claimed_at = now(),
            attempts = m.attempts + 1
        FROM candidate c
        WHERE m.id = c.id
        RETURNING
          m.id,
          m.seq,
          m.sender_id,
          m.channel,
          m.session_id,
          m.text,
          m.trace_id,
          m.traceparent,
          m.attempts,
          m.transcript_confidence,
          (SELECT s.external_id FROM senders s WHERE s.id = m.sender_id) AS sender_external_id
      `,
      [claimToken, leaseSeconds, maxAttempts],
    );
    const row = result.rows[0];

    if (!row) {
      return null;
    }

    return {
      id: row.id,
      sequence: Number(row.seq),
      senderId: row.sender_id,
      channel: row.channel,
      senderExternalId: row.sender_external_id,
      sessionId: row.session_id,
      text: row.text,
      traceId: row.trace_id,
      traceparent: row.traceparent,
      attempts: row.attempts,
      transcriptConfidence:
        row.transcript_confidence === null ? null : Number(row.transcript_confidence),
    };
  },

  async completeWithOutbox(input: CompleteInboxInput): Promise<string | null> {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const updated = await client.query<IdRow>(
        `
          UPDATE inbox_messages
          SET status = 'processed',
              processed_at = now(),
              claim_token = NULL,
              claimed_at = NULL
          WHERE id = $1
            AND claim_token = $2
            AND status = 'processing'
            AND claimed_at > now() - make_interval(secs => $3::double precision)
          RETURNING id
        `,
        [input.inboxId, input.claimToken, input.leaseSeconds],
      );

      if (updated.rowCount !== 1) {
        await client.query("ROLLBACK");

        return null;
      }

      const outbox = await client.query<IdRow>(
        `
          INSERT INTO outbox_messages
            (inbox_message_id, session_id, channel, recipient_external_id, body, priority, trace_id, traceparent)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
          ON CONFLICT (inbox_message_id) DO UPDATE
            SET inbox_message_id = EXCLUDED.inbox_message_id
          RETURNING id
        `,
        [
          input.inboxId,
          input.sessionId,
          input.channel,
          input.recipientExternalId,
          input.body,
          input.priority,
          input.traceId,
          input.traceparent,
        ],
      );

      await client.query("COMMIT");

      return outbox.rows[0]?.id ?? null;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);

      throw error;
    } finally {
      client.release();
    }
  },

  async fail(input: FailJobInput): Promise<void> {
    await pool.query(
      `
        UPDATE inbox_messages
        SET status = CASE WHEN attempts >= $4 THEN 'failed' ELSE 'pending' END,
            next_attempt_at = CASE
              WHEN attempts >= $4 THEN next_attempt_at
              ELSE now() + make_interval(secs => $5::double precision * attempts)
            END,
            claim_token = NULL,
            claimed_at = NULL,
            last_error_name = $3
        WHERE id = $1
          AND claim_token = $2
          AND status = 'processing'
          AND claimed_at > now() - make_interval(secs => $6::double precision)
      `,
      [
        input.id,
        input.claimToken,
        input.errorName,
        input.maxAttempts,
        input.backoffSeconds,
        input.leaseSeconds,
      ],
    );
  },
});
