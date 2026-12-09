import { Pool } from "pg";

export interface DatabasePoolOptions {
  connectionString: string;
  max: number;
}

export const createDatabasePool = (options: DatabasePoolOptions): Pool => {
  const pool = new Pool({
    connectionString: options.connectionString,
    max: options.max,
    application_name: "sarasi",
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
  });

  pool.on("error", (error) => {
    console.error(JSON.stringify({ event: "db.pool_error", name: error.name }));
  });

  return pool;
};

export const checkDatabase = async (pool: Pool): Promise<void> => {
  const readinessQuery = { text: "SELECT 1", query_timeout: 2_000 };

  await pool.query(readinessQuery);
};
