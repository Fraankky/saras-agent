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
import {
  createConsentStore,
  createHouseholdResolver,
} from "./modules/households/persistence/households.js";
import { createReminderProcessor } from "./modules/reminders/application/process-reminders.js";
import { createReportsService } from "./modules/reports/application/reports.js";
import { createRetentionService } from "./modules/retention/persistence/retention.js";
import { createReportStore } from "./modules/reports/persistence/reports.js";
import {
  createReminderOccurrenceStore,
  createReminderService,
} from "./modules/reminders/persistence/reminders.js";
import { createTicketService } from "./modules/tickets/persistence/tickets.js";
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
  const consents = createConsentStore(pool);
  const reminders = createReminderService(pool, consents);
  const tickets = createTicketService(pool);
  const reports = createReportsService(createReportStore(pool));
  const retention = createRetentionService({ pool, consents, memory });
  const processor = createInboxProcessor({
    inbox: createInboxStore(pool),
    triage: createDemoTriage(),
    households: createHouseholdResolver(pool),
    tickets,
    reminders,
    reports,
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
  const reminderProcessor = createReminderProcessor({
    occurrences: createReminderOccurrenceStore(pool),
    senders,
    tracer: telemetry.tracer,
    leaseSeconds: env.OUTBOX_LEASE_SECONDS,
    maxAttempts: env.OUTBOX_MAX_ATTEMPTS,
    backoffSeconds: 5,
    consents,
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
  let lastSlaCheck = 0;
  let lastRetentionCheck = 0;

  const stop = (): void => {
    stopping = true;
  };

  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  console.log(JSON.stringify({ event: "worker.started", env: env.NODE_ENV }));

  try {
    while (!stopping) {
      let worked = false;
      const now = Date.now();

      if (now - lastRetentionCheck >= 24 * 60 * 60 * 1_000) {
        try {
          const purged = await retention.purgeExpired(env.RETENTION_DAYS);

          lastRetentionCheck = now;
          console.log(JSON.stringify({ event: "retention.purged", ...purged }));
        } catch (error) {
          const name = error instanceof Error ? error.name : "UnknownError";

          console.error(JSON.stringify({ event: "retention.failed", name }));
        }
      }

      if (now - lastSlaCheck >= 60_000) {
        lastSlaCheck = now;

        try {
          const escalated = await tickets.escalateOverdue();

          if (escalated.length > 0) {
            console.log(
              JSON.stringify({ event: "tickets.sla_escalated", count: escalated.length }),
            );
          }
        } catch (error) {
          const name = error instanceof Error ? error.name : "UnknownError";

          console.error(JSON.stringify({ event: "tickets.sla_failed", name }));
        }
      }

      try {
        const processed = await processor.processOne();

        worked = processed !== null;
      } catch (error) {
        const name = error instanceof Error ? error.name : "UnknownError";

        console.error(JSON.stringify({ event: "worker.process_failed", name }));
      }

      try {
        const reminder = await reminderProcessor.processOne();

        worked = worked || reminder !== null;

        if (reminder?.status === "failed") {
          console.error(
            JSON.stringify({
              event: "worker.reminder_terminal",
              occurrenceId: reminder.occurrenceId,
              attempts: reminder.attempts,
            }),
          );
        }
      } catch (error) {
        const name = error instanceof Error ? error.name : "UnknownError";

        console.error(JSON.stringify({ event: "worker.reminder_failed", name }));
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
