import { Hono } from "hono";
import type { FacilityDirectory } from "../contract.js";

export const createFacilitiesRoutes = (directory: FacilityDirectory): Hono => {
  const router = new Hono();

  router.get("/:id", (context) => {
    const match = directory.get(context.req.param("id"));

    if (!match) {
      return context.json({ error: "not_found" }, 404);
    }

    return context.json({
      source: "mock",
      facility: { ...match.facility, stale: match.stale },
      navigation: {
        address: match.facility.address,
        mapsQuery: `${match.facility.name}, ${match.facility.address}`,
        note: "Navigasi demo berbasis alamat mock; verifikasi rute sebelum berangkat.",
      },
    });
  });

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
