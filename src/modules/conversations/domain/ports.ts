import type { Channel } from "../../access/contract.js";

export interface SessionRecord {
  id: string;
}

export interface SessionStore {
  ensure(senderId: string, channel: Channel): Promise<SessionRecord>;
}

export interface InsertInboxInput {
  channel: Channel;
  externalMessageId: string;
  senderId: string;
  sessionId: string;
  text: string;
  traceId: string;
  traceparent: string | null;
  inputKind: "text" | "voice";
  transcriptConfidence: number | null;
  transcriptionLatencyMs: number | null;
  transcriptionCostIdr: number | null;
}

export interface ClaimedInbox {
  id: string;
  sequence: number;
  senderId: string;
  channel: Channel;
  senderExternalId: string;
  sessionId: string;
  text: string;
  traceId: string;
  traceparent: string | null;
  attempts: number;
  transcriptConfidence: number | null;
}

export interface CompleteInboxInput {
  inboxId: string;
  claimToken: string;
  leaseSeconds: number;
  sessionId: string;
  channel: Channel;
  recipientExternalId: string;
  body: string;
  priority: "normal" | "emergency";
  traceId: string;
  traceparent: string | null;
}

export interface FailJobInput {
  id: string;
  claimToken: string;
  leaseSeconds: number;
  errorName: string;
  maxAttempts: number;
  backoffSeconds: number;
  terminal?: boolean | undefined;
}

export interface InboxStore {
  findByExternalId(channel: Channel, externalMessageId: string): Promise<{ id: string } | null>;
  insert(input: InsertInboxInput): Promise<{ id: string } | null>;
  recoverExpired(leaseSeconds: number, maxAttempts: number): Promise<number>;
  claim(
    claimToken: string,
    leaseSeconds: number,
    maxAttempts: number,
  ): Promise<ClaimedInbox | null>;
  completeWithOutbox(input: CompleteInboxInput): Promise<string | null>;
  fail(input: FailJobInput): Promise<void>;
}

export interface ClaimedOutbox {
  id: string;
  channel: Channel;
  recipientExternalId: string;
  body: string;
  priority: "normal" | "emergency";
  traceId: string;
  traceparent: string | null;
  attempts: number;
}

export interface OutboxStore {
  recoverExpired(leaseSeconds: number, maxAttempts: number): Promise<number>;
  claim(
    claimToken: string,
    leaseSeconds: number,
    maxAttempts: number,
  ): Promise<ClaimedOutbox | null>;
  markSent(id: string, claimToken: string, leaseSeconds: number): Promise<boolean>;
  markFailed(input: FailJobInput): Promise<void>;
}

export interface RateLimitInput {
  channel: Channel;
  senderId: string;
  externalMessageId: string;
  max: number;
  windowSeconds: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  consumed: boolean;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  consume(input: RateLimitInput): Promise<RateLimitDecision>;
  release(input: RateLimitInput): Promise<void>;
}
