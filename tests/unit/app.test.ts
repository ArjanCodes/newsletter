import { expect, test, vi } from "vitest";
import { createApp } from "../../src/api/app.ts";

/** The app with a database that can't be reached, and nothing else. */
function withDatabase(database: () => Promise<never>) {
  return createApp({
    database,
    send: async () => {},
    isHuman: async () => false,
    site: "https://site.example",
    linkKey: async () => "test-link-key",
  });
}

test("the health check answers 503, without the reason, when the database is unreachable", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const app = withDatabase(async () => {
    throw new Error("connection refused by cluster.example");
  });

  const response = await app.request("/health");

  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain("cluster.example");
});

test("the root redirects to the website", async () => {
  const app = withDatabase(async () => {
    throw new Error("not needed");
  });

  const response = await app.request("/");

  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe("https://arjancodes.com");
});
