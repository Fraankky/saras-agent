import type { Pool } from "pg";
import type { RateLimitDecision, RateLimiter } from "../domain/ports.js";

interface RateLimitRow {
  consumed: boolean;
  duplicate: boolean;
  count: number | null;
  retry_after: number;
}

export const createRateLimiter = (pool: Pool): RateLimiter => ({
  async consume({
    channel,
    senderId,
    externalMessageId,
    max,
    windowSeconds,
  }): Promise<RateLimitDecision> {
    const result = await pool.query<RateLimitRow>(
      `
        WITH current_window AS (
          SELECT to_timestamp(
            floor(extract(epoch FROM now()) / $3::double precision) * $3::double precision
          ) AS window_start
        ),
        inserted_event AS (
          INSERT INTO rate_limit_events (channel, sender_id, external_message_id, window_start)
          SELECT $1, $2, $4, window_start FROM current_window
          ON CONFLICT (channel, sender_id, external_message_id) DO NOTHING
          RETURNING window_start
        ),
        increment AS (
          INSERT INTO rate_limit_windows (channel, sender_id, window_start, count)
          SELECT $1, $2, window_start, 1 FROM inserted_event
          ON CONFLICT (channel, sender_id, window_start)
          DO UPDATE SET count = rate_limit_windows.count + 1
          RETURNING count
        )
        SELECT
          EXISTS (SELECT 1 FROM inserted_event) AS consumed,
          EXISTS (
            SELECT 1
            FROM inbox_messages
            WHERE channel = $1 AND external_message_id = $4
          ) AS duplicate,
          COALESCE(
            (SELECT count FROM increment),
            (
              SELECT windows.count
              FROM rate_limit_windows windows, current_window
              WHERE windows.channel = $1
                AND windows.sender_id = $2
                AND windows.window_start = current_window.window_start
            )
          ) AS count,
          GREATEST(
            0,
            ceil(
              extract(epoch FROM (
                (SELECT window_start FROM current_window)
                + make_interval(secs => $3::double precision)
                - now()
              ))
            )
          )::int AS retry_after
      `,
      [channel, senderId, windowSeconds, externalMessageId],
    );
    const row = result.rows[0];

    if (!row) {
      throw new Error("rate limit upsert returned no row");
    }

    const count = row.count ?? 0;
    const allowed = row.consumed ? count <= max : row.duplicate;

    return {
      allowed,
      consumed: row.consumed,
      retryAfterSeconds: row.retry_after,
    };
  },

  async release({ channel, senderId, externalMessageId }): Promise<void> {
    await pool.query(
      `
        DELETE FROM rate_limit_events
        WHERE channel = $1 AND sender_id = $2 AND external_message_id = $3
      `,
      [channel, senderId, externalMessageId],
    );
  },
});
