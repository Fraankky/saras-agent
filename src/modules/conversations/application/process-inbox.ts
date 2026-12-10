import { randomUUID } from "node:crypto";
import type { AppTracer } from "../../../platform/observability/app-tracer.js";
import type { EducationService } from "../../education/contract.js";
import type { HouseholdResolver, MemberContext } from "../../households/contract.js";
import type { ReminderService } from "../../reminders/contract.js";
import type { ReportsService } from "../../reports/contract.js";
import type { TicketService } from "../../tickets/contract.js";
import type { TriageEvaluator } from "../../triage/contract.js";
import type { InboxProcessor, MemberMemory, MemoryMessage, ProcessResult } from "../contract.js";
import type { InboxStore } from "../domain/ports.js";
import {
  AMBIGUOUS_MEMBER_REPLY,
  CONSENT_REQUIRED_REPLY,
  MEMORY_CONSENT_REPLY,
  REMINDER_CONFIRMED_REPLY,
  REMINDER_CONSENT_REPLY,
  REMINDER_DEFERRED_REPLY,
  REMINDER_NOTHING_TO_CONFIRM_REPLY,
  REMINDER_TIME_REPLY,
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
  tickets?: TicketService | undefined;
  reminders?: ReminderService | undefined;
  reports?: ReportsService | undefined;
}

const isReminderIntent = (text: string): boolean => /\b(ingatkan|pengingat)\b/i.test(text);

const isConfirmationIntent = (text: string): boolean =>
  /\b(sudah minum|sudah diminum|sudah kontrol|sudah periksa|konfirmasi pengingat)\b/i.test(text);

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
              const result = dependencies.triage.assess({
                text: job.text,
                transcriptConfidence: job.transcriptConfidence ?? undefined,
              });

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

          if (dependencies.reports) {
            try {
              const resolution = dependencies.households
                ? await dependencies.households.resolve(job.senderId, job.text)
                : null;
              const member = resolution?.status === "resolved" ? resolution.member : undefined;
              let action: "emergency" | "education" | "clarify" = "clarify";

              if (assessment.kind === "emergency") {
                action = "emergency";
              } else if (assessment.kind === "general") {
                action = "education";
              }

              await dependencies.reports.record({
                inboxMessageId: job.id,
                memberId: member?.id,
                dusun: member?.dusun ?? "unknown",
                ageBand: member?.ageBand ?? "unknown",
                sex: member?.sex ?? "unknown",
                category: assessment.kind === "emergency" ? assessment.ruleId : assessment.kind,
                redFlag: assessment.kind === "emergency",
                action,
              });
            } catch {
              span.setAttribute("sarasi.report", "failed");
            }
          }

          if (assessment.kind === "emergency" && dependencies.tickets && dependencies.households) {
            try {
              const resolution = await dependencies.households.resolve(job.senderId, job.text);

              if (resolution.status === "resolved" && resolution.member.escalationConsent) {
                const ticket = await dependencies.tickets.create({
                  sourceEventId: job.id,
                  memberId: resolution.member.id,
                  householdId: resolution.member.householdId,
                  destinationDusun: resolution.member.dusun,
                  summary: `${assessment.ruleId}: ${job.text}`.slice(0, 2000),
                });

                span.setAttribute("sarasi.ticket.id", ticket.id);
                span.setAttribute("sarasi.ticket.created", ticket.created);
              } else {
                span.setAttribute("sarasi.ticket", "skipped");
              }
            } catch {
              span.setAttribute("sarasi.ticket", "failed");
            }
          }

          if (assessment.kind === "general" && (dependencies.education || dependencies.reminders)) {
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
              if (isConfirmationIntent(job.text) && member) {
                if (!dependencies.reminders) {
                  body = REMINDER_DEFERRED_REPLY;
                } else {
                  const confirmed = await dependencies.reminders.confirmLatest(member.id);

                  body = confirmed ? REMINDER_CONFIRMED_REPLY : REMINDER_NOTHING_TO_CONFIRM_REPLY;
                }
              } else if (isReminderIntent(job.text)) {
                if (!member || !member.reminderConsent) {
                  body = REMINDER_CONSENT_REPLY;
                } else if (!dependencies.reminders) {
                  body = REMINDER_DEFERRED_REPLY;
                } else {
                  const result = await dependencies.reminders.scheduleFromText({
                    sourceInboxId: job.id,
                    memberId: member.id,
                    senderId: job.senderId,
                    channel: job.channel,
                    recipientExternalId: job.senderExternalId,
                    text: job.text,
                  });

                  if (result.status === "scheduled" || result.status === "already-scheduled") {
                    body = `Pengingat pukul ${result.timeOfDay.slice(0, 5)} dicatat. Dosis tidak diubah; konfirmasi setelah dilakukan.`;
                  } else if (result.status === "no-time") {
                    body = REMINDER_TIME_REPLY;
                  } else {
                    body = REMINDER_CONSENT_REPLY;
                  }
                }
              } else if (wantsMemory(job.text) && !member?.profileConsent) {
                body = MEMORY_CONSENT_REPLY;
              } else if (!dependencies.education) {
                body = baseReply.body;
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
