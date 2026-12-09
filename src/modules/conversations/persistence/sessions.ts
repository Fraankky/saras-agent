import type { Pool } from "pg";
import type { SessionStore } from "../domain/ports.js";

interface SessionRow {
  id: string;
}

export const createSessionStore = (pool: Pool): SessionStore => ({
  async ensure(senderId, channel): Promise<{ id: string }> {
    const result = await pool.query<SessionRow>(
      `
        INSERT INTO conversation_sessions (sender_id, channel)
        VALUES ($1, $2)
        ON CONFLICT (sender_id, channel)
        DO UPDATE SET channel = conversation_sessions.channel
        RETURNING id
      `,
      [senderId, channel],
    );
    const row = result.rows[0];

    if (!row) {
      throw new Error("session upsert returned no row");
    }

    return row;
  },
});
