import { Hono, type Context } from "hono";
import { z } from "zod";
import type { KaderAuth } from "../../access/contract.js";
import type { TicketService } from "../contract.js";
import { verifySharedSecret } from "../../../platform/security/secret.js";

export interface TicketRouteDependencies {
  tickets: TicketService;
  kaderAuth: KaderAuth;
  internalToken: string;
}

const createSchema = z.object({
  sourceEventId: z.string().min(1).max(200),
  memberId: z.string().uuid().optional(),
  householdId: z.string().uuid().optional(),
  destinationDusun: z.string().min(1).max(120),
  summary: z.string().min(1).max(2000),
});

const versionSchema = z.object({
  expectedVersion: z.number().int().min(0).optional(),
});

const parseOptionalJson = async (
  context: Context,
): Promise<{ ok: true; value: unknown } | { ok: false }> => {
  const raw = await context.req.text();

  if (raw.length === 0) {
    return { ok: true, value: {} };
  }

  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
};

const authenticate = async (context: Context, auth: KaderAuth) => {
  const key = context.req.header("x-sarasi-kader-key");

  if (!key) {
    return null;
  }

  return auth.authenticate(key);
};

export const createTicketRoutes = (dependencies: TicketRouteDependencies): Hono => {
  const router = new Hono();

  router.post("/", async (context) => {
    const token = context.req.header("x-sarasi-internal-token");

    if (!verifySharedSecret(token, dependencies.internalToken)) {
      return context.json({ error: "unauthorized" }, 401);
    }

    let payload: unknown;

    try {
      payload = await context.req.json();
    } catch {
      return context.json({ error: "invalid_json" }, 400);
    }

    const parsed = createSchema.safeParse(payload);

    if (!parsed.success) {
      return context.json({ error: "invalid_payload" }, 400);
    }

    const result = await dependencies.tickets.create(parsed.data);

    return context.json(result, result.created ? 201 : 200);
  });

  router.get("/:id", async (context) => {
    const actor = await authenticate(context, dependencies.kaderAuth);

    if (!actor) {
      return context.json({ error: "unauthorized" }, 401);
    }

    const ticket = await dependencies.tickets.getForActor(context.req.param("id"), actor);

    return ticket ? context.json({ ticket }) : context.json({ error: "not_found" }, 404);
  });

  router.get("/:id/carry-note", async (context) => {
    const actor = await authenticate(context, dependencies.kaderAuth);

    if (!actor) {
      return context.json({ error: "unauthorized" }, 401);
    }

    const note = await dependencies.tickets.carryNote(context.req.param("id"), actor);

    return note ? context.json({ note }) : context.json({ error: "not_found" }, 404);
  });

  router.post("/:id/ack", async (context) => {
    const actor = await authenticate(context, dependencies.kaderAuth);

    if (!actor) {
      return context.json({ error: "unauthorized" }, 401);
    }

    const payload = await parseOptionalJson(context);

    if (!payload.ok) {
      return context.json({ error: "invalid_json" }, 400);
    }

    const parsed = versionSchema.safeParse(payload.value);

    if (!parsed.success) {
      return context.json({ error: "invalid_payload" }, 400);
    }

    const result = await dependencies.tickets.acknowledge({
      ticketId: context.req.param("id"),
      actor,
      expectedVersion: parsed.data.expectedVersion,
    });

    let status: 200 | 403 | 404 | 409 = 404;

    if (result === "acknowledged" || result === "already-acknowledged") {
      status = 200;
    } else if (result === "conflict") {
      status = 409;
    } else if (result === "forbidden") {
      status = 403;
    }

    return context.json({ result }, status);
  });

  router.post("/:id/resolve", async (context) => {
    const actor = await authenticate(context, dependencies.kaderAuth);

    if (!actor) {
      return context.json({ error: "unauthorized" }, 401);
    }

    const payload = await parseOptionalJson(context);

    if (!payload.ok) {
      return context.json({ error: "invalid_json" }, 400);
    }

    const parsed = versionSchema.safeParse(payload.value);

    if (!parsed.success) {
      return context.json({ error: "invalid_payload" }, 400);
    }

    const result = await dependencies.tickets.resolve({
      ticketId: context.req.param("id"),
      actor,
      expectedVersion: parsed.data.expectedVersion,
    });

    let status: 200 | 403 | 404 | 409 = 404;

    if (result === "resolved" || result === "already-resolved") {
      status = 200;
    } else if (result === "conflict") {
      status = 409;
    } else if (result === "forbidden") {
      status = 403;
    }

    return context.json({ result }, status);
  });

  return router;
};
