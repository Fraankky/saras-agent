import type { Channel } from "../access/contract.js";
import type { Assessment } from "../triage/contract.js";

export interface InboundMessage {
  channel: Channel;
  externalMessageId: string;
  senderExternalId: string;
  text: string;
  receivedAt: Date;
}

export type IntakeResult =
  | { status: "accepted"; inboxId: string }
  | { status: "duplicate" }
  | { status: "rate_limited"; retryAfterSeconds: number };

export interface Intake {
  accept(message: InboundMessage): Promise<IntakeResult>;
}

export interface OutboundMessage {
  channel: Channel;
  to: string;
  text: string;
}

export interface ChannelSender {
  send(message: OutboundMessage): Promise<void>;
}

export type ProcessResult =
  | {
      status: "processed";
      inboxId: string;
      outboxId: string;
      triage: Assessment["kind"];
    }
  | { status: "stale"; inboxId: string };

export interface InboxProcessor {
  processOne(): Promise<ProcessResult | null>;
}

export type DeliveryResult =
  | { status: "sent"; outboxId: string; attempts: number }
  | { status: "retrying"; outboxId: string; attempts: number }
  | { status: "failed"; outboxId: string; attempts: number }
  | { status: "stale"; outboxId: string };

export interface OutboxDelivery {
  deliverOne(): Promise<DeliveryResult | null>;
}
