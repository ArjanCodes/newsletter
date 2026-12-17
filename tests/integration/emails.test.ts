import { expect, test } from "vitest";
import { suppress } from "../../src/services/suppressions.ts";
import { useApi } from "./api.ts";

const api = useApi();

test("a test email goes to the address given", async () => {
  const call = await api.as("write", "send");

  const response = await call("POST", "/v1/test-email", {
    to: "Ada@Example.com",
  });

  expect(response.status).toBe(204);
  expect(api.sent).toEqual([
    {
      to: "ada@example.com",
      subject: "A test email from the newsletter",
      label: "test-email",
      text: expect.stringContaining("test-write-send"),
    },
  ]);
});

test("a test email needs the send scope", async () => {
  const call = await api.as("write");

  const response = await call("POST", "/v1/test-email", {
    to: "ada@example.com",
  });

  expect(response.status).toBe(403);
  expect(api.sent).toEqual([]);
});

test("a suppressed address gets no test email", async () => {
  await suppress(api.db(), "ada@example.com", "manual");
  const call = await api.as("write", "send");

  const response = await call("POST", "/v1/test-email", {
    to: "ada@example.com",
  });

  expect(response.status).toBe(409);
  expect((await response.json()).error).toBe("suppressed");
  expect(api.sent).toEqual([]);
});
