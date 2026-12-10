import type { Pool } from "pg";
import type { AgeBand, ReportRow, SignalSex } from "../contract.js";
import type { ReportStore } from "../domain/ports.js";

interface ReportRowDb {
  dusun: string;
  age_band: AgeBand;
  sex: SignalSex;
  category: string;
  count: number;
}

export const createReportStore = (pool: Pool): ReportStore => ({
  async record(signal): Promise<void> {
    await pool.query(
      `
        INSERT INTO complaint_signals
          (inbox_message_id, member_id, dusun, age_band, sex, category, red_flag, action)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (inbox_message_id) WHERE inbox_message_id IS NOT NULL DO NOTHING
      `,
      [
        signal.inboxMessageId ?? null,
        signal.memberId ?? null,
        signal.dusun,
        signal.ageBand,
        signal.sex,
        signal.category,
        signal.redFlag,
        signal.action,
      ],
    );
  },

  async aggregate(range, filter): Promise<ReportRow[]> {
    const result = await pool.query<ReportRowDb>(
      `
        SELECT
          dusun,
          age_band,
          sex,
          category,
          count(*)::int AS count
        FROM complaint_signals
        WHERE created_at >= $1
          AND created_at < $2
          AND ($3::text IS NULL OR dusun = $3)
          AND ($4::text IS NULL OR age_band = $4)
          AND ($5::text IS NULL OR sex = $5)
        GROUP BY dusun, age_band, sex, category
        HAVING count(*) >= 5
        ORDER BY count DESC, dusun, age_band, sex, category
        LIMIT 200
      `,
      [range.start, range.end, filter.dusun ?? null, filter.ageBand ?? null, filter.sex ?? null],
    );

    return result.rows.map((row) => ({
      dusun: row.dusun,
      ageBand: row.age_band,
      sex: row.sex,
      category: row.category,
      count: row.count,
    }));
  },
});
