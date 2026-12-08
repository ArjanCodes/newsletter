import { expect, test, vi } from "vitest";
import { createApp } from "../../src/api/app.ts";

test("the health check answers 503, without the reason, when the database is unreachable", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const app = createApp(async () => {
    throw new Error("connection refused by cluster.example");
  });

  const response = await app.request("/health");

  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain("cluster.example");
});

test("the root redirects to the website", async () => {
  const app = createApp(async () => {
    throw new Error("not needed");
  });

  const response = await app.request("/");

  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe("https://arjancodes.com");
});
