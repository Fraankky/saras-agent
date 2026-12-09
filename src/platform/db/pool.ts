import { Pool } from "pg";

export interface DatabasePoolOptions {
  connectionString: string;
  max: number;
}

export const createDatabasePool = (options: DatabasePoolOptions): Pool =>
  new Pool({
    connectionString: options.connectionString,
    max: options.max,
    application_name: "sarasi",
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
  });

export const checkDatabase = async (pool: Pool): Promise<void> => {
  await pool.query("SELECT 1");
};
