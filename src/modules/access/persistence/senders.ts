import type { Pool } from "pg";
import type { Channel, SenderDirectory, SenderRecord } from "../contract.js";

interface SenderRow {
  id: string;
  channel: Channel;
  external_id: string;
  role: "citizen";
}

export const createSenderDirectory = (pool: Pool): SenderDirectory => ({
  async ensureSender({ channel, externalId }): Promise<SenderRecord> {
    const result = await pool.query<SenderRow>(
      `
        INSERT INTO senders (channel, external_id)
        VALUES ($1, $2)
        ON CONFLICT (channel, external_id)
        DO UPDATE SET external_id = senders.external_id
        RETURNING id, channel, external_id, role
      `,
      [channel, externalId],
    );
    const row = result.rows[0];

    if (!row) {
      throw new Error("sender upsert returned no row");
    }

    return {
      id: row.id,
      channel: row.channel,
      externalId: row.external_id,
      role: row.role,
    };
  },
});
