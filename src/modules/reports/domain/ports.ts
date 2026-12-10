import type { ComplaintSignalInput, ReportFilter, ReportRow } from "../contract.js";

export interface ReportRange {
  start: Date;
  end: Date;
}

export interface ReportStore {
  record(signal: ComplaintSignalInput): Promise<void>;
  aggregate(range: ReportRange, filter: ReportFilter): Promise<ReportRow[]>;
}
