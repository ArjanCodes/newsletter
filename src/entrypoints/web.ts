import { Hono } from "hono";
import { handle } from "hono/aws-lambda";
import { db } from "../repo/db.ts";

export function createApp(pingDatabase: () => Promise<unknown>) {
  const app = new Hono();

  app.get("/health", async (c) => {
    try {
      await pingDatabase();
    } catch (error) {
      // The reason goes to the log only: the endpoint is public.
      console.error("Health check: the database is unreachable", error);
      return c.json({ status: "unavailable" }, 503);
    }
    return c.json({ status: "ok" });
  });

  return app;
}

export const handler = handle(createApp(() => db().command({ ping: 1 })));
