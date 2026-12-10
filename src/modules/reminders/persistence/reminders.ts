import type { Pool } from "pg";
import type { ConsentStore } from "../../households/contract.js";
import type {
  ClaimedReminder,
  ReminderKind,
  ReminderOccurrenceStore,
  ReminderService,
  ScheduleReminderInput,
  ScheduleReminderResult,
} from "../contract.js";

const WORD_HOURS: Record<string, number> = {
  satu: 1,
  dua: 2,
  tiga: 3,
  empat: 4,
  lima: 5,
  enam: 6,
  tujuh: 7,
  delapan: 8,
  sembilan: 9,
  sepuluh: 10,
  sebelas: 11,
  "dua belas": 12,
};

const pad = (value: number): string => String(value).padStart(2, "0");

const parseTime = (text: string): string | null => {
  const normalized = text.toLowerCase();
  const numeric = normalized.match(/\bjam\s*(\d{1,2})(?::(\d{2}))?/);
  let hour: number | null = null;
  let minute = 0;

  if (numeric) {
    hour = Number(numeric[1]);
    minute = Number(numeric[2] ?? "0");
  } else {
    const word = Object.keys(WORD_HOURS)
      .sort((left, right) => right.length - left.length)
      .find((candidate) => new RegExp(`\\bjam\\s+${candidate}\\b`).test(normalized));

    if (word) {
      hour = WORD_HOURS[word] ?? null;
    }
  }

  if (hour === null || minute < 0 || minute > 59) {
    return null;
  }

  if (/\b(sore|malam)\b/.test(normalized) && hour < 12) {
    hour += 12;
  }

  if (hour < 0 || hour > 23) {
    return null;
  }

  return `${pad(hour)}:${pad(minute)}:00`;
};

const kindOf = (text: string): ReminderKind =>
  /\b(kontrol|periksa)\b/i.test(text) ? "control" : "medication";

const dueAtFor = (timeOfDay: string, now: Date): Date => {
  const [hourText, minuteText] = timeOfDay.split(":");
  const due = new Date(now);

  due.setHours(Number(hourText), Number(minuteText), 0, 0);

  if (due.getTime() <= now.getTime()) {
    due.setDate(due.getDate() + 1);
  }

  return due;
};

export const createReminderService = (
  pool: Pool,
  consents: ConsentStore,
  clock: () => Date = () => new Date(),
): ReminderService => ({
  async scheduleFromText(input: ScheduleReminderInput): Promise<ScheduleReminderResult> {
    if (!(await consents.has(input.memberId, "reminder"))) {
      return { status: "consent-required" };
    }

    const timeOfDay = parseTime(input.text);

    if (!timeOfDay) {
      return { status: "no-time" };
    }

    const kind = kindOf(input.text);
    const now = clock();
    const dueAt = dueAtFor(timeOfDay, now);
    const client = await pool.connect();

    try {
      await client.query("BEGIN");
      const schedule = await client.query<{ id: string; created: boolean }>(
        `
          INSERT INTO reminder_schedules
            (source_inbox_id, member_id, sender_id, channel, recipient_external_id, kind, time_of_day)
          VALUES ($1, $2, $3, $4, $5, $6, $7)
          ON CONFLICT (source_inbox_id)
          DO UPDATE SET source_inbox_id = EXCLUDED.source_inbox_id
          RETURNING id, (xmax = 0) AS created, time_of_day::text AS time_of_day
        `,
        [
          input.sourceInboxId,
          input.memberId,
          input.senderId,
          input.channel,
          input.recipientExternalId,
          kind,
          timeOfDay,
        ],
      );
      const scheduleRow = schedule.rows[0] as
        | { id: string; created: boolean; time_of_day: string }
        | undefined;

      if (!scheduleRow) {
        throw new Error("reminder schedule upsert returned no row");
      }

      let occurrenceId: string | undefined;

      if (scheduleRow.created) {
        const occurrence = await client.query<{ id: string }>(
          `
            INSERT INTO reminder_occurrences (schedule_id, due_at)
            VALUES ($1, $2)
            RETURNING id
          `,
          [scheduleRow.id, dueAt.toISOString()],
        );

        occurrenceId = occurrence.rows[0]?.id;
      } else {
        const existing = await client.query<{ id: string }>(
          "SELECT id FROM reminder_occurrences WHERE schedule_id = $1 ORDER BY due_at LIMIT 1",
          [scheduleRow.id],
        );

        occurrenceId = existing.rows[0]?.id;
      }

      if (!occurrenceId) {
        throw new Error("reminder occurrence upsert returned no row");
      }

      await client.query("COMMIT");

      return {
        status: scheduleRow.created ? "scheduled" : "already-scheduled",
        scheduleId: scheduleRow.id,
        occurrenceId,
        timeOfDay: scheduleRow.time_of_day.slice(0, 8),
        kind,
      };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);

      throw error;
    } finally {
      client.release();
    }
  },

  async confirm(occurrenceId, memberId): Promise<boolean> {
    const result = await pool.query(
      `
        UPDATE reminder_occurrences o
        SET status = 'confirmed', confirmed_at = now()
        FROM reminder_schedules s
        WHERE o.id = $1
          AND o.schedule_id = s.id
          AND s.member_id = $2
          AND o.status = 'sent'
      `,
      [occurrenceId, memberId],
    );

    return (result.rowCount ?? 0) > 0;
  },

  async confirmLatest(memberId): Promise<boolean> {
    const result = await pool.query(
      `
        UPDATE reminder_occurrences o
        SET status = 'confirmed', confirmed_at = now()
        FROM reminder_schedules s
        WHERE o.schedule_id = s.id
          AND s.member_id = $1
          AND o.status = 'sent'
          AND o.id = (
            SELECT o2.id
            FROM reminder_occurrences o2
            JOIN reminder_schedules s2 ON s2.id = o2.schedule_id
            WHERE s2.member_id = $1 AND o2.status = 'sent'
            ORDER BY o2.sent_at DESC
            LIMIT 1
          )
      `,
      [memberId],
    );

    return (result.rowCount ?? 0) > 0;
  },

  async cancelForMember(memberId): Promise<number> {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");
      await client.query(
        "UPDATE reminder_schedules SET active = false WHERE member_id = $1 AND active",
        [memberId],
      );
      const cancelled = await client.query(
        `
          UPDATE reminder_occurrences o
          SET status = 'cancelled', claim_token = NULL, claimed_at = NULL
          FROM reminder_schedules s
          WHERE o.schedule_id = s.id
            AND s.member_id = $1
            AND o.status IN ('scheduled', 'leased')
        `,
        [memberId],
      );

      await client.query("COMMIT");

      return cancelled.rowCount ?? 0;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);

      throw error;
    } finally {
      client.release();
    }
  },
});

export const createReminderOccurrenceStore = (pool: Pool): ReminderOccurrenceStore => ({
  async recoverExpired(leaseSeconds, maxAttempts) {
    const result = await pool.query(
      `
        UPDATE reminder_occurrences o
        SET status = CASE
              WHEN s.active = false THEN 'cancelled'
              WHEN o.attempts >= $2 THEN 'failed'
              ELSE 'scheduled'
            END,
            last_error_name = CASE
              WHEN s.active = false THEN 'consent_revoked'
              WHEN o.attempts >= $2 THEN 'lease_expired'
              ELSE last_error_name
            END,
            claim_token = NULL,
            claimed_at = NULL
        FROM reminder_schedules s
        WHERE o.schedule_id = s.id
          AND o.status = 'leased'
          AND o.claimed_at < now() - make_interval(secs => $1::double precision)
      `,
      [leaseSeconds, maxAttempts],
    );

    return result.rowCount ?? 0;
  },

  async claim(claimToken, leaseSeconds, maxAttempts): Promise<ClaimedReminder | null> {
    const result = await pool.query<{
      id: string;
      attempts: number;
      kind: ReminderKind;
      time_of_day: string;
      channel: "telegram" | "wa";
      recipient_external_id: string;
      member_id: string;
    }>(
      `
        WITH candidate AS (
          SELECT o.id
          FROM reminder_occurrences o
          JOIN reminder_schedules s ON s.id = o.schedule_id
          WHERE s.active
            AND o.next_attempt_at <= now()
            AND (
              (o.status = 'scheduled' AND o.due_at <= now())
              OR (
                o.status = 'leased'
                AND o.claimed_at < now() - make_interval(secs => $2::double precision)
              )
            )
            AND o.attempts < $3
          ORDER BY o.due_at
          FOR UPDATE SKIP LOCKED
          LIMIT 1
        )
        UPDATE reminder_occurrences o
        SET status = 'leased',
            claim_token = $1,
            claimed_at = now(),
            attempts = o.attempts + 1
        FROM candidate c, reminder_schedules s
        WHERE o.id = c.id AND s.id = o.schedule_id
        RETURNING
          o.id,
          o.attempts,
          s.kind,
          s.time_of_day::text AS time_of_day,
          s.channel,
          s.recipient_external_id,
          s.member_id
      `,
      [claimToken, leaseSeconds, maxAttempts],
    );
    const row = result.rows[0];

    return row
      ? {
          id: row.id,
          kind: row.kind,
          timeOfDay: row.time_of_day,
          channel: row.channel,
          recipientExternalId: row.recipient_external_id,
          memberId: row.member_id,
          attempts: row.attempts,
        }
      : null;
  },

  async markCancelled(id, claimToken): Promise<boolean> {
    const result = await pool.query(
      `
        UPDATE reminder_occurrences
        SET status = 'cancelled',
            claim_token = NULL,
            claimed_at = NULL
        WHERE id = $1 AND claim_token = $2 AND status = 'leased'
      `,
      [id, claimToken],
    );

    return result.rowCount === 1;
  },

  async markSent(id, claimToken, leaseSeconds): Promise<boolean> {
    const result = await pool.query(
      `
        UPDATE reminder_occurrences
        SET status = 'sent',
            sent_at = now(),
            claim_token = NULL,
            claimed_at = NULL
        WHERE id = $1
          AND claim_token = $2
          AND status = 'leased'
          AND claimed_at > now() - make_interval(secs => $3::double precision)
      `,
      [id, claimToken, leaseSeconds],
    );

    return result.rowCount === 1;
  },

  async markFailed(input): Promise<void> {
    await pool.query(
      `
        UPDATE reminder_occurrences
        SET status = CASE
              WHEN $7 OR attempts >= $4 THEN 'failed'
              ELSE 'scheduled'
            END,
            next_attempt_at = CASE
              WHEN $7 OR attempts >= $4 THEN next_attempt_at
              ELSE now() + make_interval(secs => $5::double precision * attempts)
            END,
            last_error_name = $3,
            claim_token = NULL,
            claimed_at = NULL
        WHERE id = $1
          AND claim_token = $2
          AND status = 'leased'
          AND claimed_at > now() - make_interval(secs => $6::double precision)
      `,
      [
        input.id,
        input.claimToken,
        input.errorName,
        input.maxAttempts,
        input.backoffSeconds,
        input.leaseSeconds,
        input.terminal ?? false,
      ],
    );
  },
});
