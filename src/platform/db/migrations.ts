import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Pool, PoolClient } from "pg";

const MIGRATION_FILE = /^(\d{4}_[a-z0-9_]+)\.sql$/;
const LEDGER_TABLE = "schema_migrations";
const ADVISORY_LOCK_KEY = 4_812_337_001;

export interface MigrationRunResult {
  applied: string[];
  skipped: string[];
}

export interface MigrationRunnerOptions {
  directory: string;
}

export class MigrationError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "MigrationError";
  }
}

interface MigrationFile {
  version: string;
  sql: string;
  checksum: string;
}

const checksum = (sql: string): string => createHash("sha256").update(sql, "utf8").digest("hex");

const readAppliedMigrations = async (client: PoolClient): Promise<Map<string, string>> => {
  const result = await client.query<{ version: string; checksum: string }>(
    `SELECT version, checksum FROM ${LEDGER_TABLE}`,
  );

  return new Map(result.rows.map((row) => [row.version, row.checksum]));
};

const listMigrationFiles = async (directory: string): Promise<MigrationFile[]> => {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: MigrationFile[] = [];

  for (const entry of entries) {
    if (!entry.isFile()) {
      continue;
    }

    const match = MIGRATION_FILE.exec(entry.name);

    if (!match) {
      if (entry.name.endsWith(".sql")) {
        throw new MigrationError(`Invalid migration filename: ${entry.name}`);
      }

      continue;
    }

    const sql = await readFile(join(directory, entry.name), "utf8");

    files.push({
      version: entry.name.slice(0, -".sql".length),
      sql,
      checksum: checksum(sql),
    });
  }

  files.sort((left, right) => {
    if (left.version < right.version) {
      return -1;
    }

    if (left.version > right.version) {
      return 1;
    }

    return 0;
  });

  return files;
};

const assertNoDrift = (applied: Map<string, string>, files: MigrationFile[]): void => {
  const available = new Set(files.map((file) => file.version));

  for (const file of files) {
    const recorded = applied.get(file.version);

    if (recorded !== undefined && recorded !== file.checksum) {
      throw new MigrationError(`Checksum mismatch for applied migration ${file.version}`);
    }
  }

  for (const version of applied.keys()) {
    if (!available.has(version)) {
      throw new MigrationError(
        `Applied migration ${version} is missing from the migrations directory`,
      );
    }
  }
};

const applyMigration = async (client: PoolClient, file: MigrationFile): Promise<void> => {
  await client.query("BEGIN");

  try {
    await client.query(file.sql);
    await client.query(`INSERT INTO ${LEDGER_TABLE} (version, checksum) VALUES ($1, $2)`, [
      file.version,
      file.checksum,
    ]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);

    const causeName = error instanceof Error ? error.name : "UnknownError";

    throw new MigrationError(`Migration ${file.version} failed (${causeName})`, { cause: error });
  }
};

export const runMigrations = async (
  pool: Pool,
  options: MigrationRunnerOptions,
): Promise<MigrationRunResult> => {
  const client = await pool.connect();
  const applied: string[] = [];
  const skipped: string[] = [];

  try {
    await client.query("SELECT pg_advisory_lock($1)", [ADVISORY_LOCK_KEY]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS ${LEDGER_TABLE} (
        version text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const files = await listMigrationFiles(options.directory);
    const recorded = await readAppliedMigrations(client);

    assertNoDrift(recorded, files);

    for (const file of files) {
      if (recorded.has(file.version)) {
        skipped.push(file.version);

        continue;
      }

      await applyMigration(client, file);
      recorded.set(file.version, file.checksum);
      applied.push(file.version);
    }

    return { applied, skipped };
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [ADVISORY_LOCK_KEY]).catch(() => undefined);
    client.release();
  }
};
