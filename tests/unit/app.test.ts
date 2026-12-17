import { expect, test, vi } from "vitest";
import { createApp } from "../../src/api/app.ts";

/** The app with a database that can't be reached, and nothing else. */
function withDatabase(database: () => Promise<never>) {
  return createApp({
    database,
    send: async () => "message-id",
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
  expect(response.headers.get("location")).toBe("https://site.example");
});

/** The origin the API lets call /public/confirm from a browser, or null. */
async function allowedOrigin(origin: string, previewSuffix?: string) {
  const app = createApp({
    database: async () => {
      throw new Error("not needed");
    },
    send: async () => "message-id",
    isHuman: async () => false,
    site: "https://site.example",
    linkKey: async () => "test-link-key",
    previewSuffix,
  });
  const response = await app.request("/public/confirm", {
    method: "OPTIONS",
    headers: { Origin: origin, "Access-Control-Request-Method": "POST" },
  });
  return response.headers.get("access-control-allow-origin");
}

test("a stage with previews also lets their pages and the local site call it", async () => {
  const suffix = "site.pages.dev";

  for (const origin of [
    "https://site.example",
    "https://my-branch.site.pages.dev",
    "https://0a1b2c3d.site.pages.dev",
    "http://localhost:4321",
  ])
    expect(await allowedOrigin(origin, suffix)).toBe(origin);
  for (const origin of [
    "https://site.pages.dev",
    "https://evilsite.pages.dev",
    "https://my-branch.site.pages.dev.evil.example",
    "http://my-branch.site.pages.dev",
    "https://my-branch.site.pages.dev:8443",
    "http://localhost:3000",
  ])
    expect(await allowedOrigin(origin, suffix)).toBeNull();
});

test("without previews, only the website may call it", async () => {
  expect(await allowedOrigin("https://site.example")).toBe(
    "https://site.example",
  );
  expect(await allowedOrigin("https://my-branch.site.pages.dev")).toBeNull();
  expect(await allowedOrigin("http://localhost:4321")).toBeNull();
});
