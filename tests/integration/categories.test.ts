import { expect, test } from "vitest";
import { collections } from "../../src/repo/db.ts";
import { useApi } from "./api.ts";

const api = useApi();

/** A key that reads and writes, with the two categories besides the newsletter. */
async function withCategories() {
  const call = await api.as("read", "write");
  await call("PUT", "/v1/categories/marketing", { name: "Marketing emails" });
  await call("PUT", "/v1/categories/product", { name: "Product emails" });
  return call;
}

async function consentLog() {
  const entries = await collections(api.db()).consentLog.find().toArray();
  return entries.map(({ action, categories }) => ({ action, categories }));
}

test("categories are defined, renamed and listed", async () => {
  const call = await withCategories();

  const renamed = await call("PUT", "/v1/categories/product", {
    name: "Courses",
    description: "When a course you bought changes",
  });

  expect(renamed.status).toBe(200);
  const { categories } = await (await call("GET", "/v1/categories")).json();
  expect(categories).toEqual([
    { slug: "marketing", name: "Marketing emails", description: "" },
    { slug: "newsletter", name: "Newsletter", description: "" },
    {
      slug: "product",
      name: "Courses",
      description: "When a course you bought changes",
    },
  ]);
});

test("a category's slug is checked", async () => {
  const call = await api.as("write");

  const response = await call("PUT", "/v1/categories/Not%20a%20slug", {
    name: "Newsletter",
  });

  expect(response.status).toBe(400);
});

test("a subscriber is added with the categories they agreed to, in the log", async () => {
  const call = await withCategories();

  const response = await call("POST", "/v1/subscribers", {
    email: "ada@example.com",
    categories: ["newsletter", "marketing", "newsletter"],
  });

  expect((await response.json()).categories).toEqual([
    "marketing",
    "newsletter",
  ]);
  expect(await consentLog()).toEqual([
    { action: "subscribe", categories: ["marketing", "newsletter"] },
  ]);
});

test("a subscriber needs a category, and one that exists", async () => {
  const call = await withCategories();

  const none = await call("POST", "/v1/subscribers", {
    email: "ada@example.com",
    categories: [],
  });
  const unknown = await call("POST", "/v1/subscribers", {
    email: "ada@example.com",
    categories: ["newsletter", "podcast"],
  });

  expect(none.status).toBe(400);
  expect(unknown.status).toBe(400);
  expect(await unknown.json()).toEqual({
    error: "unknown_category",
    message: "There is no category podcast",
  });
  expect(await consentLog()).toEqual([]);
});

test("joining and leaving categories is logged, and only what changed", async () => {
  const call = await withCategories();
  const added = await call("POST", "/v1/subscribers", {
    email: "ada@example.com",
    categories: ["newsletter", "marketing"],
  });
  const path = `/v1/subscribers/${(await added.json()).id}/categories`;

  const changed = await call("POST", path, {
    join: ["product", "newsletter"],
    leave: ["marketing"],
  });
  const again = await call("POST", path, {
    join: ["product"],
    leave: ["marketing"],
  });

  expect((await changed.json()).categories).toEqual(["newsletter", "product"]);
  expect((await again.json()).categories).toEqual(["newsletter", "product"]);
  expect(await consentLog()).toEqual([
    { action: "subscribe", categories: ["marketing", "newsletter"] },
    { action: "join", categories: ["product"] },
    { action: "leave", categories: ["marketing"] },
  ]);
});

test("a category can't be joined and left at once, nor one that doesn't exist", async () => {
  const call = await withCategories();
  const added = await call("POST", "/v1/subscribers", {
    email: "ada@example.com",
    categories: ["newsletter"],
  });
  const path = `/v1/subscribers/${(await added.json()).id}/categories`;

  const both = await call("POST", path, {
    join: ["marketing"],
    leave: ["marketing"],
  });
  const unknown = await call("POST", path, { leave: ["podcast"] });

  expect(both.status).toBe(400);
  expect(unknown.status).toBe(400);
  expect(await consentLog()).toHaveLength(1);
});

test("the list is filtered by category", async () => {
  const call = await withCategories();
  await call("POST", "/v1/subscribers", {
    email: "ada@example.com",
    categories: ["newsletter", "product"],
  });
  await call("POST", "/v1/subscribers", {
    email: "grace@example.com",
    categories: ["newsletter"],
  });

  const response = await call("GET", "/v1/subscribers?category=product");

  const { subscribers } = await response.json();
  expect(subscribers.map((s: { email: string }) => s.email)).toEqual([
    "ada@example.com",
  ]);
});
