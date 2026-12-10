import { randomUUID } from "node:crypto";
import type { AppTracer } from "../../../platform/observability/app-tracer.js";
import type { Channel } from "../../access/contract.js";
import { ChannelDeliveryError, type ChannelSender } from "../../conversations/contract.js";
import type {
  ReminderOccurrenceStore,
  ReminderProcessor,
  ReminderProcessResult,
} from "../contract.js";

export interface ReminderProcessorDependencies {
  occurrences: ReminderOccurrenceStore;
  senders: Record<Channel, ChannelSender>;
  tracer: AppTracer;
  leaseSeconds: number;
  maxAttempts: number;
  backoffSeconds: number;
  consents?: { has(memberId: string, purpose: "reminder"): Promise<boolean> } | undefined;
}

const bodyFor = (kind: "medication" | "control", timeOfDay: string): string => {
  const time = timeOfDay.slice(0, 5);

  return kind === "medication"
    ? `Pengingat obat pukul ${time}. Konfirmasi setelah diminum. Dosis tidak diubah.`
    : `Pengingat kontrol pukul ${time}. Konfirmasi setelah dilakukan.`;
};

export const createReminderProcessor = (
  dependencies: ReminderProcessorDependencies,
): ReminderProcessor => ({
  async processOne(): Promise<ReminderProcessResult | null> {
    await dependencies.occurrences.recoverExpired(
      dependencies.leaseSeconds,
      dependencies.maxAttempts,
    );

    const claimToken = randomUUID();
    const job = await dependencies.occurrences.claim(
      claimToken,
      dependencies.leaseSeconds,
      dependencies.maxAttempts,
    );

    if (!job) {
      return null;
    }

    return dependencies.tracer.withSpan(
      "reminder.deliver",
      {
        "sarasi.channel": job.channel,
        "sarasi.reminder.kind": job.kind,
        "sarasi.attempt": job.attempts,
      },
      async (span) => {
        try {
          if (
            dependencies.consents &&
            !(await dependencies.consents.has(job.memberId, "reminder"))
          ) {
            await dependencies.occurrences.markCancelled(job.id, claimToken);
            span.setAttribute("sarasi.outcome", "cancelled");

            return {
              status: "cancelled" as const,
              occurrenceId: job.id,
              attempts: job.attempts,
            };
          }

          await dependencies.senders[job.channel].send({
            channel: job.channel,
            to: job.recipientExternalId,
            text: bodyFor(job.kind, job.timeOfDay),
          });

          const marked = await dependencies.occurrences.markSent(
            job.id,
            claimToken,
            dependencies.leaseSeconds,
          );

          if (!marked) {
            span.setAttribute("sarasi.outcome", "stale");

            return { status: "stale", occurrenceId: job.id };
          }

          span.setAttribute("sarasi.outcome", "sent");

          return { status: "sent", occurrenceId: job.id, attempts: job.attempts };
        } catch (error) {
          const errorName = error instanceof Error ? error.name : "UnknownError";
          const deliveryError = error instanceof ChannelDeliveryError ? error : null;
          const retryable =
            deliveryError === null ||
            deliveryError.httpStatus === undefined ||
            deliveryError.httpStatus === 429 ||
            deliveryError.httpStatus >= 500;
          const terminal = !retryable || job.attempts >= dependencies.maxAttempts;

          await dependencies.occurrences.markFailed({
            id: job.id,
            claimToken,
            leaseSeconds: dependencies.leaseSeconds,
            errorName,
            maxAttempts: dependencies.maxAttempts,
            backoffSeconds: dependencies.backoffSeconds,
            terminal,
          });
          span.setAttribute("sarasi.outcome", terminal ? "failed" : "retrying");

          return {
            status: terminal ? "failed" : "retrying",
            occurrenceId: job.id,
            attempts: job.attempts,
          };
        }
      },
    );
  },
});
