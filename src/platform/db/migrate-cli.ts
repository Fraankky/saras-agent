import { fileURLToPath } from "node:url";
import { loadEnv } from "../config/env.js";
import { runMigrations } from "./migrations.js";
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

  console.error(JSON.stringify({ event: "migrations.failed", name }));
  process.exitCode = 1;
});
