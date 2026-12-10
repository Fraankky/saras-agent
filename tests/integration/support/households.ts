import type { Pool } from "pg";

export interface SeedMember {
  name: string;
  relation: string;
  sex: "female" | "male" | "other";
  profileConsent?: boolean;
  reminderConsent?: boolean;
  escalationConsent?: boolean;
  default?: boolean;
}

export interface SeededHousehold {
  senderId: string;
  householdId: string;
  memberIds: Record<string, string>;
}

export const seedHousehold = async (
  pool: Pool,
  input: { senderExternalId: string; members: SeedMember[]; dusun?: string },
): Promise<SeededHousehold> => {
  const sender = await pool.query<{ id: string }>(
    "INSERT INTO senders (channel, external_id) VALUES ('telegram', $1) RETURNING id",
    [input.senderExternalId],
  );
  const senderId = sender.rows[0]?.id;

  if (!senderId) {
    throw new Error("sender seed failed");
  }

  const household = await pool.query<{ id: string }>(
    "INSERT INTO households (name, dusun) VALUES ($1, $2) RETURNING id",
    [`Household ${input.senderExternalId}`, input.dusun ?? "Sambirejo"],
  );
  const householdId = household.rows[0]?.id;

  if (!householdId) {
    throw new Error("household seed failed");
  }

  const memberIds: Record<string, string> = {};
  let defaultMemberId: string | null = null;

  for (const member of input.members) {
    const inserted = await pool.query<{ id: string }>(
      `
        INSERT INTO household_members (household_id, full_name, relation, sex)
        VALUES ($1, $2, $3, $4)
        RETURNING id
      `,
      [householdId, member.name, member.relation, member.sex],
    );
    const memberId = inserted.rows[0]?.id;

    if (!memberId) {
      throw new Error(`member seed failed: ${member.name}`);
    }

    memberIds[member.name] = memberId;

    if (member.default) {
      defaultMemberId = memberId;
    }

    for (const [purpose, enabled] of [
      ["profile", member.profileConsent ?? true],
      ["reminder", member.reminderConsent ?? false],
      ["escalation", member.escalationConsent ?? false],
    ] as const) {
      if (enabled) {
        await pool.query(
          `
            INSERT INTO consents (member_id, purpose, document_version, granted_by_sender_id)
            VALUES ($1, $2, 'test-v1', $3)
          `,
          [memberId, purpose, senderId],
        );
      }
    }
  }

  await pool.query(
    `
      INSERT INTO household_senders (sender_id, household_id, default_member_id)
      VALUES ($1, $2, $3)
    `,
    [senderId, householdId, defaultMemberId],
  );

  return { senderId, householdId, memberIds };
};
