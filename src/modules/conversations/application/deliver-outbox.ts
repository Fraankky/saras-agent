import { randomUUID } from "node:crypto";
import type { AppTracer } from "../../../platform/observability/app-tracer.js";
import type { Channel } from "../../access/contract.js";
import type { ChannelSender, DeliveryResult, OutboxDelivery } from "../contract.js";
import type { OutboxStore } from "../domain/ports.js";

export interface OutboxDeliveryDependencies {
  outbox: OutboxStore;
  senders: Record<Channel, ChannelSender>;
  tracer: AppTracer;
  leaseSeconds: number;
  maxAttempts: number;
  backoffSeconds: number;
}

export const createOutboxDelivery = (dependencies: OutboxDeliveryDependencies): OutboxDelivery => ({
  async deliverOne(): Promise<DeliveryResult | null> {
    await dependencies.outbox.recoverExpired(dependencies.leaseSeconds, dependencies.maxAttempts);

    const claimToken = randomUUID();
    const job = await dependencies.outbox.claim(
      claimToken,
      dependencies.leaseSeconds,
      dependencies.maxAttempts,
    );

    if (!job) {
      return null;
    }

    return dependencies.tracer.withSpan(
      "outbox.deliver",
      {
        "sarasi.channel": job.channel,
        "sarasi.trace_id": job.traceId,
        "sarasi.attempt": job.attempts,
        "sarasi.priority": job.priority,
      },
      async (span) => {
        try {
          await dependencies.senders[job.channel].send({
            channel: job.channel,
            to: job.recipientExternalId,
            text: job.body,
          });

          const marked = await dependencies.outbox.markSent(job.id, claimToken);

          if (!marked) {
            span.setAttribute("sarasi.outcome", "stale");

            return { status: "stale", outboxId: job.id };
          }

          span.setAttribute("sarasi.outcome", "sent");

          return { status: "sent", outboxId: job.id, attempts: job.attempts };
        } catch (error) {
          const errorName = error instanceof Error ? error.name : "UnknownError";
          const exhausted = job.attempts >= dependencies.maxAttempts;

          await dependencies.outbox.markFailed({
            id: job.id,
            claimToken,
            errorName,
            maxAttempts: dependencies.maxAttempts,
            backoffSeconds: dependencies.backoffSeconds,
          });
          span.setAttribute("sarasi.outcome", exhausted ? "failed" : "retrying");

          return {
            status: exhausted ? "failed" : "retrying",
            outboxId: job.id,
            attempts: job.attempts,
          };
        }
      },
      job.traceparent,
    );
  },
});
