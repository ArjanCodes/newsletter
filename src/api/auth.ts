import type { Context, MiddlewareHandler } from "hono";
import type { Db } from "mongodb";
import type { Scope } from "../domain/api-key.ts";
import { authenticate } from "../services/api-keys.ts";
import type { Env } from "./openapi.ts";

/**
 * The routes whose own scope stands in for the one their method needs, so a
 * key with that scope opens nothing else.
 */
const ownScope: Record<string, Scope> = {
  "POST /v1/transactional": "transactional",
};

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
    const scope: Scope =
      ownScope[`${c.req.method} ${c.req.path}`] ??
      (["GET", "HEAD"].includes(c.req.method) ? "read" : "write");
    if (!apiKey.scopes.includes(scope)) return lacks(c, scope);
    c.set("db", db);
    c.set("apiKey", apiKey);
    await next();
  };
}

/**
 * A scope a route needs on top of the one its method needs, such as `send`
 * for anything that emails someone.
 */
export function requireScope(scope: Scope): MiddlewareHandler<Env> {
  return async (c, next) => {
    if (!c.var.apiKey.scopes.includes(scope)) return lacks(c, scope);
    await next();
  };
}

const lacks = (c: Context, scope: Scope) =>
  c.json(
    { error: "forbidden", message: `This key lacks the ${scope} scope` },
    403,
  );
