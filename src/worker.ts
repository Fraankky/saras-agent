import { createFonnteSender } from "./adapters/channels/fonnte/sender.js";
import { createPostgresMemberMemory } from "./adapters/memory/postgres-memory.js";
import { createTelegramSender } from "./adapters/channels/telegram/sender.js";
import type { Channel } from "./modules/access/contract.js";
import { createOutboxDelivery } from "./modules/conversations/application/deliver-outbox.js";
import { createInboxProcessor } from "./modules/conversations/application/process-inbox.js";
import type { ChannelSender } from "./modules/conversations/contract.js";
import { createEducationService } from "./modules/education/application/education.js";
import { createKnowledgeStore } from "./modules/education/persistence/knowledge.js";
import { createFacilityDirectory } from "./modules/facilities/domain/mock-facilities.js";
import { createHouseholdResolver } from "./modules/households/persistence/households.js";
import { createInboxStore } from "./modules/conversations/persistence/inbox.js";
import { createOutboxStore } from "./modules/conversations/persistence/outbox.js";
import {
  assertTriageRulePackUsable,
  TriageApprovalError,
  type TriageRulePack,
} from "./modules/triage/contract.js";
import { createDemoTriage, demoRulePack } from "./modules/triage/domain/assess.js";
import { loadEnv, requireEnvValue, EnvError } from "./platform/config/env.js";
import { createDatabasePool } from "./platform/db/pool.js";
import { createTelemetry } from "./platform/observability/telemetry.js";

const delay = (milliseconds: number): Promise<void> => {
  const { promise, resolve } = Promise.withResolvers<void>();

  setTimeout(resolve, milliseconds);

  return promise;
};

const main = async (): Promise<void> => {
  const env = loadEnv();
  const rulePack: TriageRulePack = demoRulePack;

  assertTriageRulePackUsable(rulePack, env.NODE_ENV);

  const telemetry = createTelemetry({
    baseUrl: env.ANVIA_LENS_BASE_URL,
    publicKey: env.ANVIA_LENS_PUBLIC_KEY,
    secretKey: env.ANVIA_LENS_SECRET_KEY,
    serviceName: env.ANVIA_LENS_SERVICE_NAME ?? "sarasi-worker",
    environment: env.ANVIA_LENS_ENVIRONMENT ?? env.NODE_ENV,
  });
  const pool = createDatabasePool({
    connectionString: env.DATABASE_URL,
    max: env.DB_POOL_MAX,
  });
  const senders: Record<Channel, ChannelSender> = {
    telegram: createTelegramSender({
      token: requireEnvValue(env.TELEGRAM_BOT_TOKEN, "TELEGRAM_BOT_TOKEN"),
    }),
    wa: createFonnteSender({ token: requireEnvValue(env.FONNTE_TOKEN, "FONNTE_TOKEN") }),
  };
  const memory = await createPostgresMemberMemory(pool);
  const processor = createInboxProcessor({
    inbox: createInboxStore(pool),
    triage: createDemoTriage(),
    households: createHouseholdResolver(pool),
    education: createEducationService({
      knowledge: createKnowledgeStore(pool),
      facilities: createFacilityDirectory(),
    }),
    memory,
    tracer: telemetry.tracer,
    leaseSeconds: env.INBOX_LEASE_SECONDS,
    maxAttempts: env.INBOX_MAX_ATTEMPTS,
    backoffSeconds: 5,
  });
  const delivery = createOutboxDelivery({
    outbox: createOutboxStore(pool),
    senders,
    tracer: telemetry.tracer,
    leaseSeconds: env.OUTBOX_LEASE_SECONDS,
    maxAttempts: env.OUTBOX_MAX_ATTEMPTS,
    backoffSeconds: 5,
  });
  let stopping = false;

  const stop = (): void => {
    stopping = true;
  };

  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  console.log(JSON.stringify({ event: "worker.started", env: env.NODE_ENV }));

  try {
    while (!stopping) {
      let worked = false;

      try {
        const processed = await processor.processOne();

        worked = processed !== null;
      } catch (error) {
        const name = error instanceof Error ? error.name : "UnknownError";

        console.error(JSON.stringify({ event: "worker.process_failed", name }));
      }

      try {
        const delivered = await delivery.deliverOne();

        worked = worked || delivered !== null;

        if (delivered?.status === "failed") {
          console.error(
            JSON.stringify({
              event: "worker.delivery_terminal",
              outboxId: delivered.outboxId,
              attempts: delivered.attempts,
            }),
          );
        }
      } catch (error) {
        const name = error instanceof Error ? error.name : "UnknownError";

        console.error(JSON.stringify({ event: "worker.delivery_failed", name }));
      }

      if (!worked) {
        await delay(env.WORKER_POLL_MS);
      }
    }
  } finally {
    console.log(JSON.stringify({ event: "worker.stopping" }));
    await telemetry.shutdown();
    await pool.end();
  }
};

main().catch((error: unknown) => {
  const name = error instanceof Error ? error.name : "UnknownError";
  const details =
    error instanceof EnvError || error instanceof TriageApprovalError
      ? { message: error.message }
      : {};

  console.error(JSON.stringify({ event: "worker.start_failed", name, ...details }));
  process.exitCode = 1;
});
