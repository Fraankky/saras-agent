import { fileURLToPath } from "node:url";
import { EnvError, loadEnv } from "../config/env.js";
import { MigrationError, runMigrations } from "./migrations.js";
import { createDatabasePool } from "./pool.js";

const migrationsDirectory = fileURLToPath(new URL("../../../migrations/", import.meta.url));

const main = async (): Promise<void> => {
  const env = loadEnv();
  const pool = createDatabasePool({ connectionString: env.DATABASE_URL, max: 2 });

  try {
    const result = await runMigrations(pool, { directory: migrationsDirectory });

    console.log(
      JSON.stringify({
        event: "migrations.completed",
        applied: result.applied.length,
        skipped: result.skipped.length,
      }),
    );
  } finally {
    await pool.end();
  }
};

main().catch((error: unknown) => {
  const name = error instanceof Error ? error.name : "UnknownError";
  const details =
    error instanceof EnvError || error instanceof MigrationError ? { message: error.message } : {};

  console.error(JSON.stringify({ event: "migrations.failed", name, ...details }));
  process.exitCode = 1;
});
