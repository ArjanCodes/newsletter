import { expect, test, vi } from "vitest";
import { createApp } from "../../src/entrypoints/web.ts";

test("the health check answers ok when the database answers", async () => {
  const response = await createApp(async () => {}).request("/health");

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ok" });
});

test("the health check answers 503, without the reason, when the database is unreachable", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const app = createApp(async () => {
    throw new Error("connection refused by cluster.example");
  });

  const response = await app.request("/health");

  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain("cluster.example");
});
