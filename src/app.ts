import { Hono } from "hono";
import type { Intake } from "./modules/conversations/contract.js";
import { createWebhookRoutes } from "./adapters/channels/webhooks.js";
import type { KaderAuth } from "./modules/access/contract.js";
import type { FacilityDirectory } from "./modules/facilities/contract.js";
import type { TicketService } from "./modules/tickets/contract.js";
import { createTicketRoutes } from "./modules/tickets/http/routes.js";
import { createFacilitiesRoutes } from "./modules/facilities/http/routes.js";

export interface AppDependencies {
  checkDatabase: () => Promise<void>;
  intake: Intake;
  telegramWebhookSecret: string;
  fonnteWebhookSecret: string;
  fonnteDeviceId?: string | undefined;
  facilities?: FacilityDirectory | undefined;
  tickets?: { service: TicketService; kaderAuth: KaderAuth; internalToken: string } | undefined;
}

export const createApp = (dependencies: AppDependencies): Hono => {
  const app = new Hono();

  app.get("/health", (context) => context.json({ status: "ok" }));

  app.get("/ready", async (context) => {
    try {
      await dependencies.checkDatabase();

      return context.json({ status: "ready", checks: { database: "ok" } }, 200);
    } catch {
      return context.json({ status: "not_ready", checks: { database: "down" } }, 503);
    }
  });

  app.route(
    "/webhook",
    createWebhookRoutes({
      intake: dependencies.intake,
      telegramWebhookSecret: dependencies.telegramWebhookSecret,
      fonnteWebhookSecret: dependencies.fonnteWebhookSecret,
      fonnteDeviceId: dependencies.fonnteDeviceId,
    }),
  );

  if (dependencies.facilities) {
    app.route("/api/faskes", createFacilitiesRoutes(dependencies.facilities));
  }

  if (dependencies.tickets) {
    app.route(
      "/api/tickets",
      createTicketRoutes({
        tickets: dependencies.tickets.service,
        kaderAuth: dependencies.tickets.kaderAuth,
        internalToken: dependencies.tickets.internalToken,
      }),
    );
  }

  app.notFound((context) => context.json({ error: "not_found" }, 404));

  app.onError((error, context) => {
    console.error(JSON.stringify({ event: "http.error", name: error.name }));

    return context.json({ error: "internal_error" }, 500);
  });

  return app;
};
