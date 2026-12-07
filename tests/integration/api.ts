import { randomUUID } from "node:crypto";
import { type Db, MongoClient } from "mongodb";
import { beforeEach, inject } from "vitest";
import { createApp } from "../../src/api/app.ts";
import type { Scope } from "../../src/domain/api-key.ts";
import { ensureIndexes } from "../../src/repo/db.ts";
import { createApiKey } from "../../src/services/api-keys.ts";

type Call = (method: string, path: string, body?: unknown) => Promise<Response>;

/**
 * The API on an empty database of its own, for each test of the file.
 * `as` makes a key with the given scopes and gives the way to call the API
 * with it.
 */
export function useApi() {
  let db: Db;

  beforeEach(async () => {
    const client = new MongoClient(inject("mongoUri"));
    db = client.db(`test_${randomUUID().replaceAll("-", "")}`);
    await ensureIndexes(db);
    return async () => {
      await db.dropDatabase();
      await client.close();
    };
  });

  function call(key?: string): Call {
    return async (method, path, body) =>
      createApp(async () => db).request(path, {
        method,
        headers: {
          ...(key && { Authorization: `Bearer ${key}` }),
          ...(body !== undefined && { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
  }

  return {
    db: () => db,
    call,
    async as(...scopes: Scope[]): Promise<Call> {
      const name = `test-${scopes.join("-")}`;
      return call((await createApiKey(db, { name, scopes })).key);
    },
  };
}
