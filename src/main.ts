import { serve } from "@hono/node-server";
import type { ServerType } from "@hono/node-server";
import { createApp } from "./app.js";
import { EnvError, loadEnv } from "./platform/config/env.js";
import { checkDatabase, createDatabasePool } from "./platform/db/pool.js";

const main = async (): Promise<void> => {
  const env = loadEnv();
  const pool = createDatabasePool({
    connectionString: env.DATABASE_URL,
    max: env.DB_POOL_MAX,
  });
  const app = createApp({ checkDatabase: () => checkDatabase(pool) });

  const server: ServerType = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
    console.log(JSON.stringify({ event: "server.started", port: info.port, env: env.NODE_ENV }));
  });

  let closing = false;

  const close = async (signal: NodeJS.Signals): Promise<void> => {
    if (closing) {
      return;
    }

    closing = true;
    console.log(JSON.stringify({ event: "server.stopping", signal }));

    const { promise, resolve, reject } = Promise.withResolvers<void>();

    server.close((error) => (error ? reject(error) : resolve()));
    await promise;
    await pool.end();
  };

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      close(signal).catch((error: unknown) => {
        const name = error instanceof Error ? error.name : "UnknownError";

        console.error(JSON.stringify({ event: "server.close_failed", name }));
        process.exitCode = 1;
      });
    });
  }
};

main().catch((error: unknown) => {
  const name = error instanceof Error ? error.name : "UnknownError";
  const details = error instanceof EnvError ? { message: error.message } : {};

  console.error(JSON.stringify({ event: "server.start_failed", name, ...details }));
  process.exitCode = 1;
});
