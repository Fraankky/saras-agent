import type { Pool } from "pg";
import type { ClaimedOutbox, FailJobInput, OutboxStore } from "../domain/ports.js";
import type { Channel } from "../../access/contract.js";

interface ClaimedOutboxRow {
  id: string;
  channel: Channel;
  recipient_external_id: string;
  body: string;
  priority: "normal" | "emergency";
  trace_id: string;
  traceparent: string | null;
  attempts: number;
}

export const createOutboxStore = (pool: Pool): OutboxStore => ({
  async recoverExpired(leaseSeconds, maxAttempts) {
    const result = await pool.query(
      `
        UPDATE outbox_messages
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

  async claim(claimToken, leaseSeconds, maxAttempts): Promise<ClaimedOutbox | null> {
    const result = await pool.query<ClaimedOutboxRow>(
      `
        WITH candidate AS (
          SELECT o.id
          FROM outbox_messages o
          WHERE (
              (o.status = 'pending' AND o.next_attempt_at <= now())
              OR (
                o.status = 'processing'
                AND o.claimed_at < now() - make_interval(secs => $2::double precision)
              )
            )
            AND o.attempts < $3
            AND NOT EXISTS (
              SELECT 1
              FROM outbox_messages earlier
              WHERE earlier.session_id = o.session_id
                AND earlier.seq < o.seq
                AND earlier.status IN ('pending', 'processing')
            )
          ORDER BY CASE o.priority WHEN 'emergency' THEN 0 ELSE 1 END, o.seq
          FOR UPDATE SKIP LOCKED
          LIMIT 1
        )
        UPDATE outbox_messages o
        SET status = 'processing',
            claim_token = $1,
            claimed_at = now(),
            attempts = o.attempts + 1
        FROM candidate c
        WHERE o.id = c.id
        RETURNING
          o.id,
          o.channel,
          o.recipient_external_id,
          o.body,
          o.priority,
          o.trace_id,
          o.traceparent,
          o.attempts
      `,
      [claimToken, leaseSeconds, maxAttempts],
    );
    const row = result.rows[0];

    if (!row) {
      return null;
    }

    return {
      id: row.id,
      channel: row.channel,
      recipientExternalId: row.recipient_external_id,
      body: row.body,
      priority: row.priority,
      traceId: row.trace_id,
      traceparent: row.traceparent,
      attempts: row.attempts,
    };
  },

  async markSent(id, claimToken, leaseSeconds): Promise<boolean> {
    const result = await pool.query(
      `
        UPDATE outbox_messages
        SET status = 'sent',
            sent_at = now(),
            claim_token = NULL,
            claimed_at = NULL
        WHERE id = $1
          AND claim_token = $2
          AND status = 'processing'
          AND claimed_at > now() - make_interval(secs => $3::double precision)
      `,
      [id, claimToken, leaseSeconds],
    );

    return result.rowCount === 1;
  },

  async markFailed(input: FailJobInput): Promise<void> {
    await pool.query(
      `
        UPDATE outbox_messages
        SET status = CASE
              WHEN $6 OR attempts >= $4 THEN 'failed'
              ELSE 'pending'
            END,
            next_attempt_at = CASE
              WHEN $6 OR attempts >= $4 THEN next_attempt_at
              ELSE now() + make_interval(secs => $5::double precision * attempts)
            END,
            claim_token = NULL,
            claimed_at = NULL,
            last_error_name = $3
        WHERE id = $1
          AND claim_token = $2
          AND status = 'processing'
          AND claimed_at > now() - make_interval(secs => $7::double precision)
      `,
      [
        input.id,
        input.claimToken,
        input.errorName,
        input.maxAttempts,
        input.backoffSeconds,
        input.terminal ?? false,
        input.leaseSeconds,
      ],
    );
  },
});
