import type { Pool } from "pg";
import type { RateLimitDecision, RateLimiter } from "../domain/ports.js";

interface RateLimitRow {
  count: number;
  retry_after: number;
}

export const createRateLimiter = (pool: Pool): RateLimiter => ({
  async consume({ channel, senderId, max, windowSeconds }): Promise<RateLimitDecision> {
    const result = await pool.query<RateLimitRow>(
      `
        WITH current_window AS (
          SELECT to_timestamp(
            floor(extract(epoch FROM now()) / $3::double precision) * $3::double precision
          ) AS window_start
        ),
        upsert AS (
          INSERT INTO rate_limit_windows (channel, sender_id, window_start, count)
          SELECT $1, $2, window_start, 1 FROM current_window
          ON CONFLICT (channel, sender_id, window_start)
          DO UPDATE SET count = rate_limit_windows.count + 1
          RETURNING window_start, count
        )
        SELECT
          count,
          GREATEST(
            0,
            ceil(
              extract(epoch FROM (
                window_start + make_interval(secs => $3::double precision) - now()
              ))
            )
          )::int AS retry_after
        FROM upsert
      `,
      [channel, senderId, windowSeconds],
    );
    const row = result.rows[0];

    if (!row) {
      throw new Error("rate limit upsert returned no row");
    }

    return {
      allowed: row.count <= max,
      retryAfterSeconds: row.retry_after,
    };
  },
});
