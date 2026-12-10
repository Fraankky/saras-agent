import { serve } from "@hono/node-server";
import type { ServerType } from "@hono/node-server";
import { createApp } from "./app.js";
import { createKaderAuth } from "./modules/access/persistence/kader.js";
import { createSenderDirectory } from "./modules/access/persistence/senders.js";
import { createReportsService } from "./modules/reports/application/reports.js";
import { createReportStore } from "./modules/reports/persistence/reports.js";
import { createTicketService } from "./modules/tickets/persistence/tickets.js";
import { createFacilityDirectory } from "./modules/facilities/domain/mock-facilities.js";
import { createIntake } from "./modules/conversations/application/intake.js";
import { createInboxStore } from "./modules/conversations/persistence/inbox.js";
import { createRateLimiter } from "./modules/conversations/persistence/rate-limit.js";
import { createSessionStore } from "./modules/conversations/persistence/sessions.js";
import { loadEnv, requireEnvValue, EnvError } from "./platform/config/env.js";
import { checkDatabase, createDatabasePool } from "./platform/db/pool.js";
import { createTelemetry } from "./platform/observability/telemetry.js";

const main = async (): Promise<void> => {
  const env = loadEnv();
  const telegramWebhookSecret = requireEnvValue(
    env.TELEGRAM_WEBHOOK_SECRET,
    "TELEGRAM_WEBHOOK_SECRET",
  );
  const fonnteWebhookSecret = requireEnvValue(env.FONNTE_WEBHOOK_SECRET, "FONNTE_WEBHOOK_SECRET");
  const telemetry = createTelemetry({
    baseUrl: env.ANVIA_LENS_BASE_URL,
    publicKey: env.ANVIA_LENS_PUBLIC_KEY,
    secretKey: env.ANVIA_LENS_SECRET_KEY,
    serviceName: env.ANVIA_LENS_SERVICE_NAME ?? "sarasi-api",
    environment: env.ANVIA_LENS_ENVIRONMENT ?? env.NODE_ENV,
  });
  const pool = createDatabasePool({
    connectionString: env.DATABASE_URL,
    max: env.DB_POOL_MAX,
  });
  const intake = createIntake({
    senders: createSenderDirectory(pool),
    sessions: createSessionStore(pool),
    inbox: createInboxStore(pool),
    rateLimiter: createRateLimiter(pool),
    tracer: telemetry.tracer,
    rateLimitMax: env.RATE_LIMIT_MAX,
    rateLimitWindowSeconds: env.RATE_LIMIT_WINDOW_SECONDS,
  });
  const internalApiSecret = env.INTERNAL_API_SECRET;
  const kaderAuth = createKaderAuth(pool);
  const app = createApp({
    checkDatabase: () => checkDatabase(pool),
    intake,
    telegramWebhookSecret,
    fonnteWebhookSecret,
    fonnteDeviceId: env.FONNTE_DEVICE_ID,
    facilities: createFacilityDirectory(),
    tickets: internalApiSecret
      ? {
          service: createTicketService(pool),
          kaderAuth,
          internalToken: internalApiSecret,
        }
      : undefined,
    reports: {
      service: createReportsService(createReportStore(pool)),
      kaderAuth,
    },
  });

  if (!telemetry.enabled) {
    console.log(JSON.stringify({ event: "telemetry.disabled" }));
  }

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
    await telemetry.shutdown();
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
