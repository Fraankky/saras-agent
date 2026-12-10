import type { Pool } from "pg";
import { hashKaderKey } from "../../../src/modules/access/persistence/kader.js";
import type { KaderActor } from "../../../src/modules/access/contract.js";

export interface SeededKader {
  actor: KaderActor;
  apiKey: string;
}

export const seedKader = async (
  pool: Pool,
  input: {
    externalId: string;
    role: "kader" | "puskesmas" | "desa";
    dusun?: string;
    apiKey: string;
  },
): Promise<SeededKader> => {
  const sender = await pool.query<{ id: string }>(
    "INSERT INTO senders (channel, external_id) VALUES ('telegram', $1) RETURNING id",
    [input.externalId],
  );
  const senderId = sender.rows[0]?.id;

  if (!senderId) {
    throw new Error("kader sender seed failed");
  }

  await pool.query("INSERT INTO kader_assignments (sender_id, role, dusun) VALUES ($1, $2, $3)", [
    senderId,
    input.role,
    input.dusun ?? null,
  ]);
  await pool.query("INSERT INTO kader_api_keys (key_hash, sender_id) VALUES ($1, $2)", [
    hashKaderKey(input.apiKey),
    senderId,
  ]);

  return {
    actor: { senderId, role: input.role, dusun: input.dusun ?? null },
    apiKey: input.apiKey,
  };
};
