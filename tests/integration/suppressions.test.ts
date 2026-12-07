import { expect, test } from "vitest";
import { suppress } from "../../src/services/suppressions.ts";
import { newsletter, useApi } from "./api.ts";

const api = useApi();
const entry = "/v1/suppressions/ada%40example.com";

test("an address on the suppression list can't be added, until it is taken off", async () => {
  const call = await api.as("read", "write");
  const add = () =>
    call("POST", "/v1/subscribers", newsletter("ada@example.com"));

  const suppressed = await call("PUT", entry);
  expect(suppressed.status).toBe(200);
  expect(await suppressed.json()).toEqual({
    email: "ada@example.com",
    reason: "manual",
    at: expect.any(String),
  });
  expect((await call("GET", entry)).status).toBe(200);
  expect((await add()).status).toBe(409);

  expect((await call("DELETE", entry)).status).toBe(204);
  expect((await call("GET", entry)).status).toBe(404);
  expect((await call("DELETE", entry)).status).toBe(404);
  expect((await add()).status).toBe(201);
});

test("a subscriber's address isn't put on the list by hand", async () => {
  const call = await api.as("write");
  await call("POST", "/v1/subscribers", newsletter("ada@example.com"));

  const response = await call("PUT", entry);

  expect(response.status).toBe(409);
  expect((await response.json()).error).toBe("is_subscriber");
});

test("a subscriber can't change to a suppressed address", async () => {
  const call = await api.as("read", "write");
  const added = await call(
    "POST",
    "/v1/subscribers",
    newsletter("grace@example.com"),
  );
  const path = `/v1/subscribers/${(await added.json()).id}`;
  await call("PUT", entry);

  const moved = await call("PATCH", path, { email: "ada@example.com" });

  expect(moved.status).toBe(409);
  expect((await moved.json()).error).toBe("suppressed");
  expect((await (await call("GET", path)).json()).email).toBe(
    "grace@example.com",
  );
});

test("a subscriber whose address got suppressed can't subscribe again", async () => {
  const call = await api.as("write");
  const added = await call(
    "POST",
    "/v1/subscribers",
    newsletter("ada@example.com"),
  );
  const path = `/v1/subscribers/${(await added.json()).id}`;
  await call("PATCH", path, { status: "unsubscribed" });
  // As a bounce or a complaint will do it, for someone who is on the list.
  await suppress(api.db(), "ada@example.com", "manual");

  const response = await call("PATCH", path, { status: "active" });

  expect(response.status).toBe(409);
  expect((await response.json()).error).toBe("suppressed");
});
