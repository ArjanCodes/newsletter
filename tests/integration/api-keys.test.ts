import { expect, test } from "vitest";
import { collections } from "../../src/repo/db.ts";
import {
  createApiKey,
  listApiKeys,
  revokeApiKey,
} from "../../src/services/api-keys.ts";
import { newsletter, useApi } from "./api.ts";

const api = useApi();

test("the health check needs no key and reaches the database", async () => {
  const response = await api.call()("GET", "/health");

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ok" });
});

test("a request without a key, or with one that isn't a key, is refused", async () => {
  const without = await api.call()("GET", "/v1/subscribers");
  const wrong = await api.call("nl_not-a-key")("GET", "/v1/subscribers");
  const noSuchRoute = await api.call()("GET", "/v1/nothing-here");

  expect(without.status).toBe(401);
  expect(wrong.status).toBe(401);
  expect(noSuchRoute.status).toBe(401);
});

test("a key with the read scope reads subscribers but can't change them", async () => {
  const call = await api.as("read");

  const read = await call("GET", "/v1/subscribers");
  const add = await call(
    "POST",
    "/v1/subscribers",
    newsletter("ada@example.com"),
  );

  expect(read.status).toBe(200);
  expect(add.status).toBe(403);
  expect(await api.db().collection("subscribers").countDocuments()).toBe(0);
});

test("a key with only the write scope adds subscribers but can't read the list", async () => {
  const call = await api.as("write");

  const add = await call(
    "POST",
    "/v1/subscribers",
    newsletter("ada@example.com"),
  );
  const read = await call("GET", "/v1/subscribers");

  expect(add.status).toBe(201);
  expect(read.status).toBe(403);
});

test("a revoked key is refused", async () => {
  const { key } = await createApiKey(api.db(), {
    name: "agent",
    scopes: ["read"],
  });
  expect((await api.call(key)("GET", "/v1/subscribers")).status).toBe(200);

  expect(await revokeApiKey(api.db(), "agent")).toBe(true);

  expect((await api.call(key)("GET", "/v1/subscribers")).status).toBe(401);
  expect(await revokeApiKey(api.db(), "agent")).toBe(false);
});

test("a key is stored as its hash only, and its last use is noted", async () => {
  const { key } = await createApiKey(api.db(), {
    name: "agent",
    scopes: ["read"],
  });
  await api.call(key)("GET", "/v1/subscribers");

  const stored = await collections(api.db()).apiKeys.find().toArray();
  expect(JSON.stringify(stored)).not.toContain(key.slice(3));
  expect(await listApiKeys(api.db())).toEqual([
    {
      name: "agent",
      scopes: ["read"],
      created_at: expect.any(Date),
      last_used_at: expect.any(Date),
    },
  ]);
});

test("two keys can't have the same name", async () => {
  await createApiKey(api.db(), { name: "agent", scopes: ["read"] });

  await expect(
    createApiKey(api.db(), { name: "agent", scopes: ["write"] }),
  ).rejects.toThrow("already");
});

test("the OpenAPI document lists the routes", async () => {
  const call = await api.as("read");

  const response = await call("GET", "/v1/openapi.json");

  expect(response.status).toBe(200);
  const { paths } = await response.json();
  expect(Object.keys(paths)).toEqual([
    "/v1/categories",
    "/v1/categories/{slug}",
    "/v1/forms",
    "/v1/forms/{slug}",
    "/v1/subscribers",
    "/v1/subscribers/{id}",
    "/v1/subscribers/{id}/tags",
    "/v1/subscribers/{id}/categories",
    "/v1/subscribers/{id}/links",
    "/v1/suppressions/{email}",
    "/v1/test-email",
    "/v1/render",
    "/v1/transactional",
    "/public/forms/{form}",
    "/public/subscribe/{form}",
    "/public/confirm",
    "/public/u/{token}",
    "/public/unsubscribe",
    "/public/preferences",
    "/public/erase",
  ]);
});
