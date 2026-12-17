import { randomUUID } from "node:crypto";
import { type Db, MongoClient } from "mongodb";
import { beforeEach, inject } from "vitest";
import type { Email } from "../../src/adapters/email.ts";
import { createApp } from "../../src/api/app.ts";
import type { Scope } from "../../src/domain/api-key.ts";
import { ensureIndexes } from "../../src/repo/db.ts";
import { createApiKey } from "../../src/services/api-keys.ts";
import { defineCategory } from "../../src/services/categories.ts";

type Call = (method: string, path: string, body?: unknown) => Promise<Response>;

/** The body that adds someone who gets the newsletter. */
export const newsletter = (email: string) => ({
  email,
  categories: ["newsletter"],
});

/** The website the API is configured with in the tests. */
export const site = "https://site.example";

/** The answer of the bot check that passes in the tests. */
export const human = "human";

/**
 * The API on an empty database of its own, for each test of the file,
 * with only the category "newsletter" defined. The emails it sends are kept
 * in `sent`, those to an address in `refused` fail as SES would, and the
 * bot check passes for the token `human` only.
 * `as` makes a key with the given scopes and gives the way to call the API
 * with it.
 */
export function useApi() {
  let db: Db;
  const sent: Email[] = [];
  const refused = new Set<string>();

  beforeEach(async () => {
    sent.length = 0;
    refused.clear();
    const client = new MongoClient(inject("mongoUri"));
    db = client.db(`test_${randomUUID().replaceAll("-", "")}`);
    await ensureIndexes(db);
    await defineCategory(db, "newsletter", {
      name: "Newsletter",
      description: "",
    });
    return async () => {
      await db.dropDatabase();
      await client.close();
    };
  });

  const app = () =>
    createApp({
      database: async () => db,
      send: async (email) => {
        if (refused.has(email.to)) throw new Error("Not authorized to send");
        sent.push(email);
        return `message-${sent.length}`;
      },
      isHuman: async (token) => token === human,
      site,
      linkKey: async () => "test-link-key",
    });

  function call(key?: string, headers: Record<string, string> = {}): Call {
    return async (method, path, body) =>
      app().request(path, {
        method,
        headers: {
          ...headers,
          ...(key && { Authorization: `Bearer ${key}` }),
          ...(body !== undefined && { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
  }

  return {
    db: () => db,
    app,
    sent,
    refused,
    call,
    async as(...scopes: Scope[]): Promise<Call> {
      const name = `test-${scopes.join("-")}`;
      return call((await createApiKey(db, { name, scopes })).key);
    },
  };
}
