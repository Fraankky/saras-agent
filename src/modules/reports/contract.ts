import type { KaderActor } from "../access/contract.js";

export type AgeBand = "0-4" | "5-17" | "18-59" | "60+" | "unknown";
export type SignalSex = "female" | "male" | "other" | "unknown";
export type SignalAction = "emergency" | "clarify" | "education" | "refusal" | "facility";

export interface ComplaintSignalInput {
  inboxMessageId?: string | undefined;
  memberId?: string | undefined;
  dusun: string;
  ageBand: AgeBand;
  sex: SignalSex;
  category: string;
  redFlag: boolean;
  action: SignalAction;
}

export interface ReportFilter {
  period: string;
  dusun?: string | undefined;
  ageBand?: AgeBand | undefined;
  sex?: SignalSex | undefined;
}

export interface ReportRow {
  dusun: string;
  ageBand: AgeBand;
  sex: SignalSex;
  category: string;
  count: number;
}

export type ReportResult =
  | { status: "ok"; rows: ReportRow[] }
  | { status: "invalid-period" }
  | { status: "forbidden" };

export interface ReportsService {
  record(signal: ComplaintSignalInput): Promise<void>;
  aggregate(actor: KaderActor, filter: ReportFilter): Promise<ReportResult>;
}
