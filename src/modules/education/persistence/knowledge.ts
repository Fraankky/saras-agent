import type { Pool } from "pg";
import type { Evidence, KnowledgeStore } from "../contract.js";

interface EvidenceRow {
  document_id: string;
  version: string;
  section: string;
  body: string;
  title: string;
  publisher: string;
}

export const createKnowledgeStore = (pool: Pool): KnowledgeStore => ({
  async search(terms, limit): Promise<Evidence[]> {
    const sanitized = terms
      .flatMap((term) => {
        const clean = term.toLowerCase().replace(/[^a-z0-9]/g, "");

        return clean.length >= 3 ? [clean] : [];
      })
      .slice(0, 8);

    if (sanitized.length === 0) {
      return [];
    }

    const query = sanitized.join(" | ");
    const result = await pool.query<EvidenceRow>(
      `
        SELECT
          c.document_id,
          c.version,
          c.section,
          c.body,
          d.title,
          d.publisher
        FROM knowledge_chunks c
        JOIN knowledge_documents d
          ON d.document_id = c.document_id AND d.version = c.version
        WHERE c.approval_status = 'approved'
          AND d.approval_status = 'approved'
          AND c.tsv @@ to_tsquery('simple', $1)
        ORDER BY ts_rank(c.tsv, to_tsquery('simple', $1)) DESC, c.document_id, c.section
        LIMIT $2
      `,
      [query, limit],
    );

    return result.rows.map((row) => ({
      documentId: row.document_id,
      version: row.version,
      section: row.section,
      title: row.title,
      publisher: row.publisher,
      body: row.body,
    }));
  },
});
