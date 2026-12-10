import type { Pool } from "pg";
import type { KaderActor } from "../../access/contract.js";
import type {
  AcknowledgeInput,
  AcknowledgeResult,
  CreateTicketInput,
  CreateTicketResult,
  ResolveInput,
  ResolveResult,
  Ticket,
  TicketService,
  TicketStatus,
} from "../contract.js";

interface TicketRow {
  id: string;
  source_event_id: string;
  destination_dusun: string;
  summary: string;
  status: TicketStatus;
  assignee_sender_id: string | null;
  version: number;
  created_at: Date;
  acked_at: Date | null;
  resolved_at: Date | null;
  sla_due_at: Date;
  escalated_at: Date | null;
}

const toTicket = (row: TicketRow): Ticket => ({
  id: row.id,
  sourceEventId: row.source_event_id,
  destinationDusun: row.destination_dusun,
  summary: row.summary,
  status: row.status,
  assigneeSenderId: row.assignee_sender_id,
  version: row.version,
  createdAt: row.created_at.toISOString(),
  ackedAt: row.acked_at?.toISOString() ?? null,
  resolvedAt: row.resolved_at?.toISOString() ?? null,
  slaDueAt: row.sla_due_at.toISOString(),
  escalatedAt: row.escalated_at?.toISOString() ?? null,
});

const ticketColumns = `
  id, source_event_id, destination_dusun, summary, status, assignee_sender_id, version,
  created_at, acked_at, resolved_at, sla_due_at, escalated_at
`;

const selectTicket = async (pool: Pool, id: string): Promise<TicketRow | null> => {
  const result = await pool.query<TicketRow>(`SELECT ${ticketColumns} FROM tickets WHERE id = $1`, [
    id,
  ]);

  return result.rows[0] ?? null;
};

export const createTicketService = (pool: Pool): TicketService => ({
  async create(input: CreateTicketInput): Promise<CreateTicketResult> {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");
      const inserted = await client.query<{ id: string; created: boolean }>(
        `
          INSERT INTO tickets
            (source_event_id, member_id, household_id, destination_dusun, summary)
          VALUES ($1, $2, $3, $4, $5)
          ON CONFLICT (source_event_id)
          DO UPDATE SET source_event_id = EXCLUDED.source_event_id
          RETURNING id, (xmax = 0) AS created
        `,
        [
          input.sourceEventId,
          input.memberId ?? null,
          input.householdId ?? null,
          input.destinationDusun,
          input.summary,
        ],
      );
      const row = inserted.rows[0];

      if (!row) {
        throw new Error("ticket upsert returned no row");
      }

      if (row.created) {
        await client.query(
          "INSERT INTO ticket_events (ticket_id, event_type) VALUES ($1, 'created')",
          [row.id],
        );
      }

      await client.query("COMMIT");

      return { id: row.id, created: row.created };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);

      throw error;
    } finally {
      client.release();
    }
  },

  async acknowledge(input: AcknowledgeInput): Promise<AcknowledgeResult> {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");
      const updated = await client.query<TicketRow>(
        `
          UPDATE tickets t
          SET status = 'acked',
              assignee_sender_id = $2,
              acked_at = now(),
              version = version + 1
          WHERE t.id = $1
            AND t.status = 'new'
            AND EXISTS (
              SELECT 1 FROM kader_assignments ka
              WHERE ka.sender_id = $2
                AND ka.active
                AND ka.role = 'kader'
                AND ka.dusun = t.destination_dusun
            )
            AND ($3::int IS NULL OR t.version = $3)
          RETURNING ${ticketColumns}
        `,
        [input.ticketId, input.actor.senderId, input.expectedVersion ?? null],
      );
      const row = updated.rows[0];

      if (row) {
        await client.query(
          "INSERT INTO ticket_events (ticket_id, event_type, actor_sender_id) VALUES ($1, 'acked', $2)",
          [row.id, input.actor.senderId],
        );
        await client.query("COMMIT");

        return "acknowledged";
      }

      await client.query("ROLLBACK");

      const ticket = await selectTicket(pool, input.ticketId);

      if (!ticket) {
        return "not-found";
      }

      if (input.expectedVersion !== undefined && ticket.version !== input.expectedVersion) {
        return "conflict";
      }

      if (ticket.status !== "new" && ticket.assignee_sender_id === input.actor.senderId) {
        return "already-acknowledged";
      }

      return "forbidden";
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);

      throw error;
    } finally {
      client.release();
    }
  },

  async resolve(input: ResolveInput): Promise<ResolveResult> {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");
      const updated = await client.query<TicketRow>(
        `
          UPDATE tickets t
          SET status = 'resolved',
              resolved_at = now(),
              version = version + 1
          WHERE t.id = $1
            AND t.status = 'acked'
            AND (
              t.assignee_sender_id = $2
              OR EXISTS (
                SELECT 1 FROM kader_assignments ka
                WHERE ka.sender_id = $2 AND ka.active AND ka.role = 'puskesmas'
              )
            )
            AND ($3::int IS NULL OR t.version = $3)
          RETURNING ${ticketColumns}
        `,
        [input.ticketId, input.actor.senderId, input.expectedVersion ?? null],
      );
      const row = updated.rows[0];

      if (row) {
        await client.query(
          "INSERT INTO ticket_events (ticket_id, event_type, actor_sender_id) VALUES ($1, 'resolved', $2)",
          [row.id, input.actor.senderId],
        );
        await client.query("COMMIT");

        return "resolved";
      }

      await client.query("ROLLBACK");

      const ticket = await selectTicket(pool, input.ticketId);

      if (!ticket) {
        return "not-found";
      }

      if (input.expectedVersion !== undefined && ticket.version !== input.expectedVersion) {
        return "conflict";
      }

      if (
        ticket.status === "resolved" &&
        (ticket.assignee_sender_id === input.actor.senderId || input.actor.role === "puskesmas")
      ) {
        return "already-resolved";
      }

      return "forbidden";
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);

      throw error;
    } finally {
      client.release();
    }
  },

  async getForActor(ticketId: string, actor: KaderActor): Promise<Ticket | null> {
    const result = await pool.query<TicketRow>(
      `
        SELECT ${ticketColumns}
        FROM tickets t
        WHERE t.id = $1
          AND (
            EXISTS (
              SELECT 1 FROM kader_assignments ka
              WHERE ka.sender_id = $2 AND ka.active AND ka.role = 'puskesmas'
            )
            OR EXISTS (
              SELECT 1 FROM kader_assignments ka
              WHERE ka.sender_id = $2
                AND ka.active
                AND ka.role = 'kader'
                AND ka.dusun = t.destination_dusun
            )
          )
      `,
      [ticketId, actor.senderId],
    );
    const row = result.rows[0];

    return row ? toTicket(row) : null;
  },

  async listForActor(actor: KaderActor, limit = 50): Promise<Ticket[]> {
    const result = await pool.query<TicketRow>(
      `
        SELECT ${ticketColumns}
        FROM tickets t
        WHERE (
          EXISTS (
            SELECT 1 FROM kader_assignments ka
            WHERE ka.sender_id = $1 AND ka.active AND ka.role = 'puskesmas'
          )
          OR EXISTS (
            SELECT 1 FROM kader_assignments ka
            WHERE ka.sender_id = $1
              AND ka.active
              AND ka.role = 'kader'
              AND ka.dusun = t.destination_dusun
          )
        )
        ORDER BY t.created_at DESC
        LIMIT $2
      `,
      [actor.senderId, limit],
    );

    return result.rows.map(toTicket);
  },

  async carryNote(ticketId: string, actor: KaderActor): Promise<string | null> {
    const ticket = await this.getForActor(ticketId, actor);

    if (!ticket) {
      return null;
    }

    return [
      "SURAT BAWA (ringkasan untuk dibawa, bukan rujukan medis resmi)",
      `Tiket: ${ticket.id}`,
      `Tujuan: ${ticket.destinationDusun}`,
      `Status: ${ticket.status}`,
      `Ringkasan keluhan: ${ticket.summary}`,
      "Harap konfirmasi ke tenaga kesehatan; surat ini bukan diagnosis atau rujukan resmi.",
    ].join("\n");
  },

  async escalateOverdue(): Promise<string[]> {
    const result = await pool.query<{ id: string }>(
      `
        WITH overdue AS (
          UPDATE tickets
          SET escalated_at = now(),
              version = version + 1
          WHERE status = 'new'
            AND sla_due_at < now()
            AND escalated_at IS NULL
          RETURNING id
        ),
        logged AS (
          INSERT INTO ticket_events (ticket_id, event_type)
          SELECT id, 'sla_escalated' FROM overdue
        )
        SELECT id FROM overdue
      `,
    );

    return result.rows.map((row) => row.id);
  },
});
