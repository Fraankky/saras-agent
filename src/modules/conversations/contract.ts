import type { Channel } from "../access/contract.js";
import type { Assessment } from "../triage/contract.js";

export interface InboundMessage {
  channel: Channel;
  externalMessageId: string;
  senderExternalId: string;
  text: string;
  receivedAt: Date;
  inputKind?: "text" | "voice" | undefined;
  transcriptConfidence?: number | undefined;
  transcription?: { latencyMs: number; costIdr: number } | undefined;
}

export type IntakeResult =
  | { status: "accepted"; inboxId: string }
  | { status: "duplicate" }
  | { status: "rate_limited"; retryAfterSeconds: number };

export interface Intake {
  accept(message: InboundMessage): Promise<IntakeResult>;
  findDuplicate?(channel: Channel, externalMessageId: string): Promise<boolean>;
}

export interface OutboundMessage {
  channel: Channel;
  to: string;
  text: string;
}

export interface ChannelSender {
  send(message: OutboundMessage): Promise<void>;
}

export class ChannelDeliveryError extends Error {
  constructor(
    public readonly channel: string,
    public readonly httpStatus: number | undefined,
    public readonly retryAfterSeconds: number = 0,
  ) {
    super("channel_delivery_failed");
    this.name = "ChannelDeliveryError";
  }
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

export interface MemoryScopeRef {
  senderId: string;
  memberId: string;
}

export interface MemoryMessage {
  role: "user" | "assistant";
  content: string;
}

export interface MemberMemory {
  load(ref: MemoryScopeRef): Promise<MemoryMessage[]>;
  append(
    ref: MemoryScopeRef,
    messages: MemoryMessage[],
    idempotencyKey: string,
    runId: string,
  ): Promise<void>;
  clear(ref: MemoryScopeRef): Promise<void>;
}
