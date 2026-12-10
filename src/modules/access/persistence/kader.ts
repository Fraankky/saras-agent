import { createHash } from "node:crypto";
import type { Pool } from "pg";
import type { KaderActor, KaderAuth } from "../contract.js";

interface ActorRow {
  sender_id: string;
  role: "kader" | "puskesmas" | "desa";
  dusun: string | null;
}

export const hashKaderKey = (apiKey: string): string =>
  createHash("sha256").update(apiKey, "utf8").digest("hex");

export const createKaderAuth = (pool: Pool): KaderAuth => ({
  async authenticate(apiKey): Promise<KaderActor | null> {
    const keyHash = hashKaderKey(apiKey);
    const result = await pool.query<ActorRow>(
      `
        SELECT ka.sender_id, ka.role, ka.dusun
        FROM kader_api_keys k
        JOIN kader_assignments ka ON ka.sender_id = k.sender_id
        WHERE k.key_hash = $1 AND k.active AND ka.active
        LIMIT 1
      `,
      [keyHash],
    );
    const row = result.rows[0];

    return row ? { senderId: row.sender_id, role: row.role, dusun: row.dusun } : null;
  },
});
