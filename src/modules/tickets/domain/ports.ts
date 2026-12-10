import type { KaderActor } from "../../access/contract.js";
import type {
  AcknowledgeInput,
  AcknowledgeResult,
  CreateTicketInput,
  CreateTicketResult,
  ResolveInput,
  ResolveResult,
  Ticket,
} from "../contract.js";

export interface TicketStore {
  create(input: CreateTicketInput): Promise<CreateTicketResult>;
  acknowledge(input: AcknowledgeInput): Promise<AcknowledgeResult>;
  resolve(input: ResolveInput): Promise<ResolveResult>;
  getForActor(ticketId: string, actor: KaderActor): Promise<Ticket | null>;
  listForActor(actor: KaderActor, limit?: number): Promise<Ticket[]>;
  carryNote(ticketId: string, actor: KaderActor): Promise<string | null>;
  escalateOverdue(): Promise<string[]>;
}
