import { randomUUID } from "node:crypto";
import type { AppTracer } from "../../../platform/observability/app-tracer.js";
import type { EducationService } from "../../education/contract.js";
import type { HouseholdResolver, MemberContext } from "../../households/contract.js";
import type { TriageEvaluator } from "../../triage/contract.js";
import type { InboxProcessor, MemberMemory, MemoryMessage, ProcessResult } from "../contract.js";
import type { InboxStore } from "../domain/ports.js";
import {
  AMBIGUOUS_MEMBER_REPLY,
  CONSENT_REQUIRED_REPLY,
  MEMORY_CONSENT_REPLY,
  REMINDER_DEFERRED_REPLY,
  replyFor,
} from "./replies.js";

export interface InboxProcessorDependencies {
  inbox: InboxStore;
  triage: TriageEvaluator;
  tracer: AppTracer;
  leaseSeconds: number;
  maxAttempts: number;
  backoffSeconds: number;
  education?: EducationService | undefined;
  households?: HouseholdResolver | undefined;
  memory?: MemberMemory | undefined;
}

const isReminderIntent = (text: string): boolean => /\b(ingatkan|pengingat)\b/i.test(text);

const wantsMemory = (text: string): boolean =>
  /\b(ingat kondisi|ingat saya|simpan profil|profil saya)\b/i.test(text);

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
          const baseReply = replyFor(assessment);
          let body = baseReply.body;
          let member: MemberContext | undefined;

          span.setAttribute("sarasi.triage.kind", assessment.kind);

          if (assessment.kind === "general" && dependencies.education) {
            if (isReminderIntent(job.text)) {
              body = REMINDER_DEFERRED_REPLY;
            } else {
              let needsEducation = true;

              if (dependencies.households) {
                const resolution = await dependencies.households.resolve(job.senderId, job.text);

                if (resolution.status === "ambiguous") {
                  body = AMBIGUOUS_MEMBER_REPLY;
                  needsEducation = false;
                } else if (resolution.status === "consent_required") {
                  body = wantsMemory(job.text) ? MEMORY_CONSENT_REPLY : CONSENT_REQUIRED_REPLY;
                  needsEducation = false;
                } else if (resolution.status === "resolved") {
                  member = resolution.member;
                }
              }

              if (needsEducation) {
                if (wantsMemory(job.text) && !member?.profileConsent) {
                  body = MEMORY_CONSENT_REPLY;
                } else {
                  let history: MemoryMessage[] = [];

                  if (dependencies.memory && member?.profileConsent) {
                    try {
                      history = await dependencies.memory.load({
                        senderId: job.senderId,
                        memberId: member.id,
                      });
                    } catch {
                      span.setAttribute("sarasi.memory", "load_failed");
                    }
                  }

                  const answer = await dependencies.education.answer({
                    text: job.text,
                    member,
                    history,
                  });

                  body = answer.body;
                  span.setAttribute("sarasi.education.kind", answer.kind);
                  span.setAttribute("sarasi.citations", answer.citations.length);

                  if (dependencies.memory && member?.profileConsent) {
                    try {
                      await dependencies.memory.append(
                        { senderId: job.senderId, memberId: member.id },
                        [
                          { role: "user", content: job.text },
                          { role: "assistant", content: body },
                        ],
                        `inbox:${job.id}`,
                        `inbox:${job.id}`,
                      );
                      span.setAttribute("sarasi.memory", "stored");
                    } catch {
                      span.setAttribute("sarasi.memory", "append_failed");
                    }
                  }
                }
              }
            }
          }

          const outboxId = await dependencies.inbox.completeWithOutbox({
            inboxId: job.id,
            claimToken,
            leaseSeconds: dependencies.leaseSeconds,
            sessionId: job.sessionId,
            channel: job.channel,
            recipientExternalId: job.senderExternalId,
            body,
            priority: baseReply.priority,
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
