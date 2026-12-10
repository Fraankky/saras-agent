import { Hono, type Context } from "hono";
import { z } from "zod";
import type { KaderAuth } from "../../access/contract.js";
import type { ReportsService } from "../contract.js";

export interface ReportRouteDependencies {
  reports: ReportsService;
  kaderAuth: KaderAuth;
}

const querySchema = z.object({
  period: z.string().min(1).max(20),
  dusun: z.string().min(1).max(120).optional(),
  ageBand: z.enum(["0-4", "5-17", "18-59", "60+", "unknown"]).optional(),
  sex: z.enum(["female", "male", "other", "unknown"]).optional(),
});

const authenticate = async (context: Context, auth: KaderAuth) => {
  const key = context.req.header("x-sarasi-kader-key");

  return key ? auth.authenticate(key) : null;
};

export const createReportRoutes = (dependencies: ReportRouteDependencies): Hono => {
  const router = new Hono();

  router.get("/", async (context) => {
    const actor = await authenticate(context, dependencies.kaderAuth);

    if (!actor) {
      return context.json({ error: "unauthorized" }, 401);
    }

    const parsed = querySchema.safeParse({
      period: context.req.query("period"),
      dusun: context.req.query("dusun"),
      ageBand: context.req.query("ageBand"),
      sex: context.req.query("sex"),
    });

    if (!parsed.success) {
      return context.json({ error: "invalid_period" }, 400);
    }

    const result = await dependencies.reports.aggregate(actor, parsed.data);

    if (result.status === "invalid-period") {
      return context.json({ error: "invalid_period" }, 400);
    }

    if (result.status === "forbidden") {
      return context.json({ error: "forbidden" }, 403);
    }

    return context.json({
      period: parsed.data.period,
      suppressedBelow: 5,
      rows: result.rows,
    });
  });

  return router;
};
