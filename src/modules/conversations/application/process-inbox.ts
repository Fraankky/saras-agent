import { randomUUID } from "node:crypto";
import type { AppTracer } from "../../../platform/observability/app-tracer.js";
import type { TriageEvaluator } from "../../triage/contract.js";
import type { InboxProcessor, ProcessResult } from "../contract.js";
import type { InboxStore } from "../domain/ports.js";
import { replyFor } from "./replies.js";

export interface InboxProcessorDependencies {
  inbox: InboxStore;
  triage: TriageEvaluator;
  tracer: AppTracer;
  leaseSeconds: number;
  maxAttempts: number;
  backoffSeconds: number;
}

export const createInboxProcessor = (dependencies: InboxProcessorDependencies): InboxProcessor => ({
  async processOne(): Promise<ProcessResult | null> {
    await dependencies.inbox.recoverExpired(dependencies.leaseSeconds, dependencies.maxAttempts);

    const claimToken = randomUUID();
    const job = await dependencies.inbox.claim(
      claimToken,
      dependencies.leaseSeconds,
      dependencies.maxAttempts,
    );

    if (!job) {
      return null;
    }

    return dependencies.tracer.withSpan(
      "inbox.process",
      {
        "sarasi.channel": job.channel,
        "sarasi.trace_id": job.traceId,
        "sarasi.attempt": job.attempts,
      },
      async (span) => {
        try {
          const assessment = await dependencies.tracer.withSpan(
            "triage.assess",
            { "sarasi.channel": job.channel, "sarasi.trace_id": job.traceId },
            async (triageSpan) => {
              const result = dependencies.triage.assess({ text: job.text });

              triageSpan.setAttribute("sarasi.triage.kind", result.kind);

              if (result.kind === "emergency") {
                triageSpan.setAttribute("sarasi.triage.rule", result.ruleId);
              }

              return result;
            },
          );
          const reply = replyFor(assessment);

          span.setAttribute("sarasi.triage.kind", assessment.kind);

          const outboxId = await dependencies.inbox.completeWithOutbox({
            inboxId: job.id,
            claimToken,
            leaseSeconds: dependencies.leaseSeconds,
            sessionId: job.sessionId,
            channel: job.channel,
            recipientExternalId: job.senderExternalId,
            body: reply.body,
            priority: reply.priority,
            traceId: job.traceId,
            traceparent: span.traceparent,
          });

          if (!outboxId) {
            span.setAttribute("sarasi.outcome", "stale");

            return { status: "stale", inboxId: job.id };
          }

          span.setAttribute("sarasi.outbox_id", outboxId);
          span.setAttribute("sarasi.outcome", "processed");

          return {
            status: "processed",
            inboxId: job.id,
            outboxId,
            triage: assessment.kind,
          };
        } catch (error) {
          await dependencies.inbox.fail({
            id: job.id,
            claimToken,
            leaseSeconds: dependencies.leaseSeconds,
            errorName: error instanceof Error ? error.name : "UnknownError",
            maxAttempts: dependencies.maxAttempts,
            backoffSeconds: dependencies.backoffSeconds,
          });

          throw error;
        }
      },
      job.traceparent,
    );
  },
});
