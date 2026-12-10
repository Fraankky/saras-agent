import { randomUUID } from "node:crypto";
import type { AppTracer } from "../../../platform/observability/app-tracer.js";
import type { SenderDirectory } from "../../access/contract.js";
import type { Intake, IntakeResult } from "../contract.js";
import type { InboxStore, RateLimiter, SessionStore } from "../domain/ports.js";

export interface IntakeDependencies {
  senders: SenderDirectory;
  sessions: SessionStore;
  inbox: InboxStore;
  rateLimiter: RateLimiter;
  tracer: AppTracer;
  rateLimitMax: number;
  rateLimitWindowSeconds: number;
}

export const createIntake = (dependencies: IntakeDependencies): Intake => ({
  async findDuplicate(channel, externalMessageId): Promise<boolean> {
    return (await dependencies.inbox.findByExternalId(channel, externalMessageId)) !== null;
  },

  async accept(message): Promise<IntakeResult> {
    return dependencies.tracer.withSpan(
      "webhook.intake",
      { "sarasi.channel": message.channel },
      async (span) => {
        const existing = await dependencies.inbox.findByExternalId(
          message.channel,
          message.externalMessageId,
        );

        if (existing) {
          span.setAttribute("sarasi.outcome", "duplicate");

          return { status: "duplicate" };
        }

        const sender = await dependencies.senders.ensureSender({
          channel: message.channel,
          externalId: message.senderExternalId,
        });
        const decision = await dependencies.rateLimiter.consume({
          channel: message.channel,
          senderId: sender.id,
          externalMessageId: message.externalMessageId,
          max: dependencies.rateLimitMax,
          windowSeconds: dependencies.rateLimitWindowSeconds,
        });

        if (!decision.allowed) {
          if (decision.consumed) {
            await dependencies.rateLimiter.release({
              channel: message.channel,
              senderId: sender.id,
              externalMessageId: message.externalMessageId,
              max: dependencies.rateLimitMax,
              windowSeconds: dependencies.rateLimitWindowSeconds,
            });
          }

          span.setAttribute("sarasi.outcome", "rate_limited");

          return {
            status: "rate_limited",
            retryAfterSeconds: decision.retryAfterSeconds,
          };
        }

        const session = await dependencies.sessions.ensure(sender.id, message.channel);
        const traceId = randomUUID();

        span.setAttribute("sarasi.trace_id", traceId);

        const inbox = await dependencies.inbox.insert({
          channel: message.channel,
          externalMessageId: message.externalMessageId,
          senderId: sender.id,
          sessionId: session.id,
          text: message.text,
          traceId,
          traceparent: span.traceparent,
          inputKind: message.inputKind ?? "text",
          transcriptConfidence: message.transcriptConfidence ?? null,
          transcriptionLatencyMs: message.transcription?.latencyMs ?? null,
          transcriptionCostIdr: message.transcription?.costIdr ?? null,
        });

        if (!inbox) {
          span.setAttribute("sarasi.outcome", "duplicate");

          return { status: "duplicate" };
        }

        span.setAttribute("sarasi.inbox_id", inbox.id);
        span.setAttribute("sarasi.outcome", "accepted");

        return { status: "accepted", inboxId: inbox.id };
      },
    );
  },
});
