import type { MiddlewareHandler } from "hono";
import type { Db } from "mongodb";
import type { Scope } from "../domain/api-key.ts";
import { authenticate } from "../services/api-keys.ts";

/**
 * The sign-in for everything under /v1: a bearer API key. Reading needs the
 * `read` scope and every other method `write`, so a route added later is
 * never open by mistake.
 */
export function apiKeyAuth(database: () => Promise<Db>): MiddlewareHandler {
  return async (c, next) => {
    const key = c.req.header("Authorization")?.match(/^Bearer (\S+)$/)?.[1];
    // Without a key, the database isn't asked at all.
    const db = key && (await database());
    const apiKey = db && (await authenticate(db, key));
    if (!apiKey) {
      c.header("WWW-Authenticate", "Bearer");
      return c.json(
        { error: "unauthorized", message: "A valid API key is needed" },
        401,
      );
    }
    const scope: Scope = ["GET", "HEAD"].includes(c.req.method)
      ? "read"
      : "write";
    if (!apiKey.scopes.includes(scope))
      return c.json(
        { error: "forbidden", message: `This key lacks the ${scope} scope` },
        403,
      );
    c.set("db", db);
    c.set("apiKey", apiKey);
    await next();
  };
}
