import { HTTPException } from "hono/http-exception";
import type { Db } from "mongodb";
import { Refusal } from "../domain/refusal.ts";
import { apiKeyAuth } from "./auth.ts";
import { type Api, createApi } from "./openapi.ts";
import { subscriberRoutes } from "./subscribers.ts";
import { suppressionRoutes } from "./suppressions.ts";

export function createApp(database: () => Promise<Db>): Api {
  const app = createApi();

  app.get("/health", async (c) => {
    try {
      await (await database()).command({ ping: 1 });
    } catch (error) {
      // The reason goes to the log only: the endpoint is public.
      console.error("Health check: the database is unreachable", error);
      return c.json({ status: "unavailable" }, 503);
    }
    return c.json({ status: "ok" });
  });

  app.use("/v1/*", apiKeyAuth(database));
  subscriberRoutes(app);
  suppressionRoutes(app);

  app.openAPIRegistry.registerComponent("securitySchemes", "apiKey", {
    type: "http",
    scheme: "bearer",
  });
  app.doc31("/v1/openapi.json", {
    openapi: "3.1.0",
    info: { title: "Newsletter API", version: "1" },
    security: [{ apiKey: [] }],
  });

  app.notFound((c) =>
    c.json({ error: "not_found", message: "There is no such route" }, 404),
  );
  app.onError((error, c) => {
    if (error instanceof Refusal) {
      const status = error.code === "not_found" ? 404 : 409;
      return c.json({ error: error.code, message: error.message }, status);
    }
    // A body that isn't JSON, or isn't sent as JSON.
    if (error instanceof HTTPException)
      return c.json({ error: "invalid", message: error.message }, error.status);
    console.error("Request failed", error);
    return c.json(
      { error: "internal", message: "Something went wrong on our side" },
      500,
    );
  });

  return app;
}
