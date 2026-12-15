import { OpenAPIHono, z } from "@hono/zod-openapi";
import type { Db } from "mongodb";
import type { ApiKey } from "../domain/api-key.ts";

/** What the sign-in leaves for the routes under /v1. */
export interface Env {
  Variables: { db: Db; apiKey: ApiKey };
}
export type Api = OpenAPIHono<Env>;

const errorSchema = z
  .object({ error: z.string(), message: z.string() })
  .openapi("Error");

export function createApi(): Api {
  return new OpenAPIHono<Env>({
    // An input that doesn't match its schema: say where, not what was sent.
    defaultHook: (result, c) => {
      if (result.success) return;
      const issues = result.error.issues.map(({ path, message }) => ({
        path: path.join("."),
        message,
      }));
      return c.json(
        { error: "invalid", message: "The request is not valid", issues },
        400,
      );
    },
  });
}

/** A response with a JSON body. */
export function json<T extends z.ZodType>(schema: T, description: string) {
  return { content: { "application/json": { schema } }, description };
}

/** A request's JSON body. */
export function body<T extends z.ZodType>(schema: T) {
  return { content: { "application/json": { schema } }, required: true };
}

export function refusal(description: string) {
  return json(errorSchema, description);
}
