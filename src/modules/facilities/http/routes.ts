import { Hono } from "hono";
import type { FacilityDirectory } from "../contract.js";

export const createFacilitiesRoutes = (directory: FacilityDirectory): Hono => {
  const router = new Hono();

  router.get("/", (context) => {
    const query = context.req.query("q");
    const matches = query ? directory.search(query) : directory.list();

    return context.json({
      source: "mock",
      facilities: matches.map(({ facility, stale }) => ({ ...facility, stale })),
    });
  });

  return router;
};
