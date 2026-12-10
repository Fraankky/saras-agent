import type { KaderActor } from "../access/contract.js";

export type TicketStatus = "new" | "acked" | "resolved";

export interface Ticket {
  id: string;
  sourceEventId: string;
  destinationDusun: string;
  summary: string;
  status: TicketStatus;
  assigneeSenderId: string | null;
  version: number;
  createdAt: string;
  ackedAt: string | null;
  resolvedAt: string | null;
  slaDueAt: string;
  escalatedAt: string | null;
}

export interface CreateTicketInput {
  sourceEventId: string;
  memberId?: string | undefined;
  householdId?: string | undefined;
  destinationDusun: string;
  summary: string;
}

export interface CreateTicketResult {
  id: string;
  created: boolean;
}

export interface AcknowledgeInput {
  ticketId: string;
  actor: KaderActor;
  expectedVersion?: number | undefined;
}

export interface ResolveInput {
  ticketId: string;
  actor: KaderActor;
  expectedVersion?: number | undefined;
}

export type AcknowledgeResult =
  | "acknowledged"
  | "already-acknowledged"
  | "conflict"
  | "forbidden"
  | "not-found";

export type ResolveResult =
  | "resolved"
  | "already-resolved"
  | "conflict"
  | "forbidden"
  | "not-found";

export interface TicketService {
  create(input: CreateTicketInput): Promise<CreateTicketResult>;
  acknowledge(input: AcknowledgeInput): Promise<AcknowledgeResult>;
  resolve(input: ResolveInput): Promise<ResolveResult>;
  getForActor(ticketId: string, actor: KaderActor): Promise<Ticket | null>;
  listForActor(actor: KaderActor, limit?: number): Promise<Ticket[]>;
  carryNote(ticketId: string, actor: KaderActor): Promise<string | null>;
  escalateOverdue(): Promise<string[]>;
}
