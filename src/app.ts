import { Hono } from "hono";

export interface AppDependencies {
  checkDatabase: () => Promise<void>;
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

  app.notFound((context) => context.json({ error: "not_found" }, 404));

  app.onError((error, context) => {
    console.error(JSON.stringify({ event: "http.error", name: error.name }));

    return context.json({ error: "internal_error" }, 500);
  });

  return app;
};
