import { randomUUID } from "node:crypto";
import type { AppTracer } from "../../../platform/observability/app-tracer.js";
import type { Channel } from "../../access/contract.js";
import {
  ChannelDeliveryError,
  type ChannelSender,
  type DeliveryResult,
  type OutboxDelivery,
} from "../contract.js";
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

          const marked = await dependencies.outbox.markSent(
            job.id,
            claimToken,
            dependencies.leaseSeconds,
          );

          if (!marked) {
            span.setAttribute("sarasi.outcome", "stale");

            return { status: "stale", outboxId: job.id };
          }

          span.setAttribute("sarasi.outcome", "sent");

          return { status: "sent", outboxId: job.id, attempts: job.attempts };
        } catch (error) {
          const errorName = error instanceof Error ? error.name : "UnknownError";
          const deliveryError = error instanceof ChannelDeliveryError ? error : null;
          const httpStatus = deliveryError?.httpStatus;
          const retryable = httpStatus === undefined || httpStatus === 429 || httpStatus >= 500;
          const exhausted = job.attempts >= dependencies.maxAttempts;
          const terminal = !retryable || exhausted;
          const backoffSeconds = Math.max(
            dependencies.backoffSeconds * job.attempts,
            deliveryError?.retryAfterSeconds ?? 0,
          );

          await dependencies.outbox.markFailed({
            id: job.id,
            claimToken,
            leaseSeconds: dependencies.leaseSeconds,
            errorName,
            maxAttempts: dependencies.maxAttempts,
            backoffSeconds,
            terminal,
          });
          span.setAttribute("sarasi.outcome", terminal ? "failed" : "retrying");

          return {
            status: terminal ? "failed" : "retrying",
            outboxId: job.id,
            attempts: job.attempts,
          };
        }
      },
      job.traceparent,
    );
  },
});
