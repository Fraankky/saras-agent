import type { Pool } from "pg";
import type {
  ConsentGrant,
  ConsentPurpose,
  ConsentStore,
  HouseholdResolver,
  MemberContext,
  MemberResolution,
} from "../contract.js";

interface MemberRow {
  id: string;
  household_id: string;
  dusun: string;
  full_name: string;
  relation: string;
  language: "id" | "jv";
  sex: "female" | "male" | "other" | null;
  age_band: "0-4" | "5-17" | "18-59" | "60+" | "unknown";
  default_member_id: string | null;
  profile_consent: boolean;
  reminder_consent: boolean;
  escalation_consent: boolean;
}

const toContext = (row: MemberRow): MemberContext => ({
  id: row.id,
  householdId: row.household_id,
  dusun: row.dusun,
  name: row.full_name,
  relation: row.relation,
  language: row.language,
  sex: row.sex ?? "unknown",
  ageBand: row.age_band,
  profileConsent: row.profile_consent,
  reminderConsent: row.reminder_consent,
  escalationConsent: row.escalation_consent,
});

const normalize = (value: string): string =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const hasPhrase = (text: string, phrase: string): boolean => {
  const normalizedPhrase = normalize(phrase);

  if (normalizedPhrase.length === 0) {
    return false;
  }

  return ` ${normalize(text)} `.includes(` ${normalizedPhrase} `);
};

export const createHouseholdResolver = (pool: Pool): HouseholdResolver => ({
  async resolve(senderId, text): Promise<MemberResolution> {
    const result = await pool.query<MemberRow>(
      `
        SELECT
          m.id,
          m.household_id,
          h.dusun,
          m.full_name,
          m.relation,
          m.language,
          m.sex,
          CASE
            WHEN m.birth_date IS NULL THEN 'unknown'
            WHEN date_part('year', age(m.birth_date)) < 5 THEN '0-4'
            WHEN date_part('year', age(m.birth_date)) < 18 THEN '5-17'
            WHEN date_part('year', age(m.birth_date)) < 60 THEN '18-59'
            ELSE '60+'
          END AS age_band,
          hs.default_member_id,
          EXISTS (
            SELECT 1 FROM consents c
            WHERE c.member_id = m.id AND c.purpose = 'profile' AND c.revoked_at IS NULL
          ) AS profile_consent,
          EXISTS (
            SELECT 1 FROM consents c
            WHERE c.member_id = m.id AND c.purpose = 'reminder' AND c.revoked_at IS NULL
          ) AS reminder_consent,
          EXISTS (
            SELECT 1 FROM consents c
            WHERE c.member_id = m.id AND c.purpose = 'escalation' AND c.revoked_at IS NULL
          ) AS escalation_consent
        FROM household_senders hs
        JOIN household_members m ON m.household_id = hs.household_id
        JOIN households h ON h.id = m.household_id
        WHERE hs.sender_id = $1
        ORDER BY m.created_at, m.id
      `,
      [senderId],
    );

    if (result.rows.length === 0) {
      return { status: "no_household" };
    }

    const matched = result.rows.filter(
      (row) => hasPhrase(text, row.full_name) || hasPhrase(text, row.relation),
    );
    const candidates =
      matched.length > 0
        ? matched
        : result.rows.filter((row) => row.id === result.rows[0]?.default_member_id);

    if (candidates.length === 0) {
      const only = result.rows.length === 1 ? result.rows[0] : undefined;

      if (!only) {
        return { status: "ambiguous", candidateCount: result.rows.length };
      }

      if (!only.profile_consent) {
        return { status: "consent_required" };
      }

      return { status: "resolved", member: toContext(only) };
    }

    if (candidates.length > 1) {
      return { status: "ambiguous", candidateCount: candidates.length };
    }

    const member = candidates[0];

    if (!member) {
      return { status: "ambiguous", candidateCount: result.rows.length };
    }

    if (!member.profile_consent) {
      return { status: "consent_required" };
    }

    return { status: "resolved", member: toContext(member) };
  },
});

interface IdRow {
  id: string;
}

export const createConsentStore = (pool: Pool): ConsentStore => ({
  async grant(input: ConsentGrant): Promise<string> {
    const inserted = await pool.query<IdRow>(
      `
        INSERT INTO consents (member_id, purpose, document_version, granted_by_sender_id)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (member_id, purpose) WHERE revoked_at IS NULL DO NOTHING
        RETURNING id
      `,
      [input.memberId, input.purpose, input.documentVersion, input.grantedBySenderId],
    );
    const existing = inserted.rows[0]?.id
      ? inserted
      : await pool.query<IdRow>(
          `
            SELECT id FROM consents
            WHERE member_id = $1 AND purpose = $2 AND revoked_at IS NULL
            LIMIT 1
          `,
          [input.memberId, input.purpose],
        );
    const id = existing.rows[0]?.id;

    if (!id) {
      throw new Error("consent upsert returned no row");
    }

    return id;
  },

  async revoke(memberId, purpose: ConsentPurpose): Promise<boolean> {
    const result = await pool.query(
      `
        UPDATE consents
        SET revoked_at = now()
        WHERE member_id = $1 AND purpose = $2 AND revoked_at IS NULL
      `,
      [memberId, purpose],
    );

    return (result.rowCount ?? 0) > 0;
  },

  async senderIdsForMember(memberId): Promise<string[]> {
    const result = await pool.query<{ sender_id: string }>(
      `
        SELECT hs.sender_id
        FROM household_senders hs
        JOIN household_members m ON m.household_id = hs.household_id
        WHERE m.id = $1
        ORDER BY hs.sender_id
      `,
      [memberId],
    );

    return result.rows.map((row) => row.sender_id);
  },

  async has(memberId, purpose): Promise<boolean> {
    const result = await pool.query<{ present: boolean }>(
      `
        SELECT EXISTS (
          SELECT 1 FROM consents
          WHERE member_id = $1 AND purpose = $2 AND revoked_at IS NULL
        ) AS present
      `,
      [memberId, purpose],
    );

    return result.rows[0]?.present ?? false;
  },
});
