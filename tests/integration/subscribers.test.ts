import { expect, test } from "vitest";
import { collections } from "../../src/repo/db.ts";
import { createApiKey } from "../../src/services/api-keys.ts";
import { newsletter, useApi } from "./api.ts";

const api = useApi();

/** The consent log's actions, in the order they were written. */
async function consentLog() {
  const entries = await collections(api.db()).consentLog.find().toArray();
  return entries.map(({ action, meta }) => ({ action, meta }));
}

async function add(email: string, more = {}) {
  const call = await api.as("read", "write");
  const response = await call("POST", "/v1/subscribers", {
    ...newsletter(email),
    ...more,
  });
  expect(response.status).toBe(201);
  return { call, subscriber: await response.json() };
}

test("adding a subscriber makes them active and logs the consent", async () => {
  const { call, subscriber } = await add("Ada@Example.com", {
    tags: ["python", "course", "python"],
    fields: { first_name: "Ada" },
    source: "checkout",
  });

  expect(subscriber).toEqual({
    id: expect.stringMatching(/^[0-9a-f]{24}$/),
    email: "ada@example.com",
    status: "active",
    tags: ["course", "python"],
    categories: ["newsletter"],
    fields: { first_name: "Ada" },
    consent: { source: "checkout" },
    created_at: expect.any(String),
  });
  const read = await call("GET", `/v1/subscribers/${subscriber.id}`);
  expect(await read.json()).toEqual(subscriber);
  expect(await consentLog()).toEqual([
    {
      action: "subscribe",
      meta: { key: "test-read-write", source: "checkout" },
    },
  ]);
});

test("an address can be added only once, whatever its case", async () => {
  const { call } = await add("ada@example.com");

  const again = await call(
    "POST",
    "/v1/subscribers",
    newsletter("ADA@example.com"),
  );

  expect(again.status).toBe(409);
  expect((await again.json()).error).toBe("already_subscribed");
  expect(await consentLog()).toHaveLength(1);
});

test("an input that isn't valid is refused, saying where and not what", async () => {
  const call = await api.as("write");

  const noAddress = await call("POST", "/v1/subscribers", {
    email: "not an address",
  });
  const unknownField = await call("POST", "/v1/subscribers", {
    email: "ada@example.com",
    name: "Ada",
  });

  expect(noAddress.status).toBe(400);
  const body = await noAddress.json();
  expect(body.issues[0].path).toBe("email");
  expect(JSON.stringify(body)).not.toContain("not an address");
  expect(unknownField.status).toBe(400);
});

test("a body that isn't JSON is refused, not an error on our side", async () => {
  const { key } = await createApiKey(api.db(), {
    name: "raw",
    scopes: ["write"],
  });
  const post = (contentType: string) =>
    api.app().request("/v1/subscribers", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": contentType },
      body: "{not json",
    });

  const malformed = await post("application/json");
  const notSentAsJson = await post("text/plain");

  expect(malformed.status).toBe(400);
  expect((await malformed.json()).error).toBe("invalid");
  expect(notSentAsJson.status).toBe(415);
});

test("a subscriber that doesn't exist is a 404, and an id that isn't one a 400", async () => {
  const call = await api.as("read", "write");
  const nobody = "/v1/subscribers/0123456789abcdef01234567";

  expect((await call("GET", nobody)).status).toBe(404);
  expect((await call("PATCH", nobody, {})).status).toBe(404);
  expect((await call("POST", `${nobody}/tags`, {})).status).toBe(404);
  expect((await call("POST", `${nobody}/categories`, {})).status).toBe(404);
  expect((await call("DELETE", nobody)).status).toBe(404);
  expect((await call("GET", "/v1/subscribers/1")).status).toBe(400);
});

test("the list is filtered by status, tag and address, and comes in pages", async () => {
  const { call, subscriber: ada } = await add("ada@example.com", {
    tags: ["python"],
  });
  for (const email of ["grace@example.com", "alan@example.com"])
    await call("POST", "/v1/subscribers", newsletter(email));
  await call("PATCH", `/v1/subscribers/${ada.id}`, { status: "unsubscribed" });

  const emails = async (query: string) => {
    const response = await call("GET", `/v1/subscribers?${query}`);
    const { subscribers, next } = await response.json();
    return { emails: subscribers.map((s: { email: string }) => s.email), next };
  };

  expect((await emails("status=active")).emails).toEqual([
    "grace@example.com",
    "alan@example.com",
  ]);
  expect((await emails("tag=python")).emails).toEqual(["ada@example.com"]);
  expect((await emails("email=Grace@example.com")).emails).toEqual([
    "grace@example.com",
  ]);
  const first = await emails("limit=2");
  expect(first.emails).toEqual(["ada@example.com", "grace@example.com"]);
  const second = await emails(`limit=2&after=${first.next}`);
  expect(second).toEqual({ emails: ["alan@example.com"], next: null });
});

test("changing fields merges them, and null removes one", async () => {
  const { call, subscriber } = await add("ada@example.com", {
    fields: { first_name: "Ada", city: "London" },
  });

  const response = await call("PATCH", `/v1/subscribers/${subscriber.id}`, {
    email: "Ada.Lovelace@example.com",
    fields: { last_name: "Lovelace", city: null },
  });

  expect(await response.json()).toMatchObject({
    email: "ada.lovelace@example.com",
    status: "active",
    fields: { first_name: "Ada", last_name: "Lovelace" },
  });
  // Not a change of consent: nothing was added to the log.
  expect(await consentLog()).toHaveLength(1);
});

test("a subscriber can't take the address of another", async () => {
  const { call, subscriber } = await add("ada@example.com");
  await call("POST", "/v1/subscribers", newsletter("grace@example.com"));

  const response = await call("PATCH", `/v1/subscribers/${subscriber.id}`, {
    email: "grace@example.com",
  });

  expect(response.status).toBe(409);
});

test("each change of status is in the consent log, once", async () => {
  const { call, subscriber } = await add("ada@example.com");
  const change = async (status: string) => {
    const path = `/v1/subscribers/${subscriber.id}`;
    return (await call("PATCH", path, { status })).json();
  };

  expect((await change("unsubscribed")).status).toBe("unsubscribed");
  expect((await change("unsubscribed")).status).toBe("unsubscribed");
  expect((await change("active")).status).toBe("active");

  const meta = { key: "test-read-write" };
  expect(await consentLog()).toEqual([
    { action: "subscribe", meta: { ...meta, source: "api" } },
    { action: "unsubscribe", meta },
    { action: "resubscribe", meta },
  ]);
});

test("the status can't be set to one that only SES gives", async () => {
  const { call, subscriber } = await add("ada@example.com");

  const response = await call("PATCH", `/v1/subscribers/${subscriber.id}`, {
    status: "bounced",
  });

  expect(response.status).toBe(400);
});

test("tags are added and removed, each kept once and in order", async () => {
  const { call, subscriber } = await add("ada@example.com", {
    tags: ["python", "course"],
  });
  const path = `/v1/subscribers/${subscriber.id}/tags`;

  const response = await call("POST", path, {
    add: ["newsletter", "python", "$email"],
    remove: ["course", "not-there"],
  });

  expect((await response.json()).tags).toEqual([
    "$email",
    "newsletter",
    "python",
  ]);
});

test("removing a subscriber erases their data and keeps the address from being added again", async () => {
  const { call, subscriber } = await add("ada@example.com", {
    fields: { first_name: "Ada" },
  });

  const removed = await call("DELETE", `/v1/subscribers/${subscriber.id}`);

  expect(removed.status).toBe(204);
  expect((await call("GET", `/v1/subscribers/${subscriber.id}`)).status).toBe(
    404,
  );
  // Nothing in the database names the person any more.
  const db = api.db();
  for (const { name } of await db.listCollections().toArray()) {
    const left = JSON.stringify(await db.collection(name).find().toArray());
    // Not /ada/i: hashes and ids are hex, which can hold "ada" by chance.
    expect(left).not.toContain("ada@");
    expect(left).not.toContain("Ada");
  }
  expect((await consentLog()).map(({ action }) => action)).toEqual([
    "subscribe",
    "erase",
  ]);

  const again = await call(
    "POST",
    "/v1/subscribers",
    newsletter("ada@example.com"),
  );
  expect(again.status).toBe(409);
  expect((await again.json()).error).toBe("suppressed");
});

test("unsubscribing sets when the subscriber is erased, and subscribing again clears it", async () => {
  const { call, subscriber } = await add("ada@example.com");
  const path = `/v1/subscribers/${subscriber.id}`;
  const change = async (status: string) =>
    (await call("PATCH", path, { status })).json();

  const { erase_at } = await change("unsubscribed");
  const inAYear = Temporal.Now.zonedDateTimeISO("UTC").add({ months: 12 });
  const gap = Temporal.Instant.from(erase_at).until(inAYear.toInstant());
  expect(Math.abs(gap.total("seconds"))).toBeLessThan(60);
  // Unsubscribing again doesn't move the date.
  expect((await change("unsubscribed")).erase_at).toBe(erase_at);
  const entries = await collections(api.db()).consentLog.find().toArray();
  expect(entries[1]?.erase_at?.toISOString()).toBe(erase_at);

  expect((await change("active")).erase_at).toBeUndefined();
  const doc = await collections(api.db()).subscribers.findOne();
  expect(doc).not.toHaveProperty("erase_at");
});

test("a TTL index erases subscribers once erase_at has passed", async () => {
  const indexes = await collections(api.db()).subscribers.indexes();

  expect(indexes).toContainEqual(
    expect.objectContaining({ key: { erase_at: 1 }, expireAfterSeconds: 0 }),
  );
});
