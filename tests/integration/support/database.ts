import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { runMigrations } from "../../../src/platform/db/migrations.js";
import { Client, Pool } from "pg";

export const migrationsDirectory = fileURLToPath(new URL("../../../migrations/", import.meta.url));

export const migrateTestSchema = async (pool: Pool): Promise<void> => {
  await runMigrations(pool, { directory: migrationsDirectory });
};

export interface TestSchema {
  schema: string;
  pool: Pool;
  drop: () => Promise<void>;
}

const requireTestDatabaseUrl = (): string => {
  const url = process.env.TEST_DATABASE_URL;

  if (!url) {
    throw new Error("TEST_DATABASE_URL is required for PostgreSQL integration tests");
  }

  return url;
};

export const createPoolForSchema = (schema: string): Pool => {
  const connectionString = requireTestDatabaseUrl();

  return new Pool({
    connectionString,
    max: 4,
    options: `-c search_path=${schema},public`,
  });
};

export const createTestSchema = async (): Promise<TestSchema> => {
  const connectionString = requireTestDatabaseUrl();
  const schema = `test_${randomUUID().replaceAll("-", "")}`;
  const admin = new Client({ connectionString });

  await admin.connect();

  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
  } catch (error) {
    await admin.end();

    throw error;
  }

  const pool = createPoolForSchema(schema);

  return {
    schema,
    pool,
    drop: async () => {
      await pool.end();

      try {
        await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      } finally {
        await admin.end();
      }
    },
  };
};
