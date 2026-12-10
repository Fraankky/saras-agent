import type { Channel } from "../access/contract.js";

export type ReminderKind = "medication" | "control";

export interface ScheduleReminderInput {
  sourceInboxId: string;
  memberId: string;
  senderId: string;
  channel: Channel;
  recipientExternalId: string;
  text: string;
}

export type ScheduleReminderResult =
  | {
      status: "scheduled" | "already-scheduled";
      scheduleId: string;
      occurrenceId: string;
      timeOfDay: string;
      kind: ReminderKind;
    }
  | { status: "no-time" }
  | { status: "consent-required" };

export interface ReminderService {
  scheduleFromText(input: ScheduleReminderInput): Promise<ScheduleReminderResult>;
  confirm(occurrenceId: string, memberId: string): Promise<boolean>;
  confirmLatest(memberId: string): Promise<boolean>;
  cancelForMember(memberId: string): Promise<number>;
}

export interface ClaimedReminder {
  id: string;
  kind: ReminderKind;
  timeOfDay: string;
  channel: Channel;
  recipientExternalId: string;
  memberId: string;
  attempts: number;
}

export interface ReminderOccurrenceStore {
  recoverExpired(leaseSeconds: number, maxAttempts: number): Promise<number>;
  claim(
    claimToken: string,
    leaseSeconds: number,
    maxAttempts: number,
  ): Promise<ClaimedReminder | null>;
  markSent(id: string, claimToken: string, leaseSeconds: number): Promise<boolean>;
  markCancelled(id: string, claimToken: string): Promise<boolean>;
  markFailed(input: {
    id: string;
    claimToken: string;
    leaseSeconds: number;
    errorName: string;
    maxAttempts: number;
    backoffSeconds: number;
    terminal?: boolean | undefined;
  }): Promise<void>;
}

export type ReminderProcessResult =
  | { status: "sent"; occurrenceId: string; attempts: number }
  | { status: "retrying"; occurrenceId: string; attempts: number }
  | { status: "failed"; occurrenceId: string; attempts: number }
  | { status: "cancelled"; occurrenceId: string; attempts: number }
  | { status: "stale"; occurrenceId: string };

export interface ReminderProcessor {
  processOne(): Promise<ReminderProcessResult | null>;
}
