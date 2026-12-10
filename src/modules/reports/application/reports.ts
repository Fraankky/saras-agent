import type { KaderActor } from "../../access/contract.js";
import type { ReportFilter, ReportResult, ReportsService } from "../contract.js";
import type { ReportRange, ReportStore } from "../domain/ports.js";

const parsePeriod = (period: string, now: Date): ReportRange | null => {
  const month = /^(\d{4})-(\d{2})$/.exec(period);

  if (month) {
    const year = Number(month[1]);
    const monthIndex = Number(month[2]) - 1;

    if (year < 2000 || year > 2100 || monthIndex < 0 || monthIndex > 11) {
      return null;
    }

    return {
      start: new Date(Date.UTC(year, monthIndex, 1)),
      end: new Date(Date.UTC(year, monthIndex + 1, 1)),
    };
  }

  const days = /^(\d{1,2})d$/.exec(period);

  if (days) {
    const count = Number(days[1]);

    if (count < 1 || count > 90) {
      return null;
    }

    return {
      start: new Date(now.getTime() - count * 24 * 60 * 60 * 1_000),
      end: now,
    };
  }

  return null;
};

export const createReportsService = (
  store: ReportStore,
  clock: () => Date = () => new Date(),
): ReportsService => ({
  record: (signal) => store.record(signal),

  async aggregate(actor: KaderActor, filter: ReportFilter): Promise<ReportResult> {
    const range = parsePeriod(filter.period, clock());

    if (!range) {
      return { status: "invalid-period" };
    }

    let dusun = filter.dusun;

    if (actor.role === "kader") {
      if (!actor.dusun || (dusun && dusun !== actor.dusun)) {
        return { status: "forbidden" };
      }

      dusun = actor.dusun;
    }

    const rows = await store.aggregate(range, { ...filter, dusun });

    return { status: "ok", rows };
  },
});
