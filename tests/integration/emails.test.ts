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

test("a test email in Markdown has an HTML and a plain-text part", async () => {
  const call = await api.as("write", "send");

  const response = await call("POST", "/v1/test-email", {
    to: "ada@example.com",
    subject: "Issue 1",
    markdown: "Hello, **Ada**\n\n::button[Read it](https://example.com)",
  });

  expect(response.status).toBe(204);
  expect(api.sent).toEqual([
    {
      to: "ada@example.com",
      subject: "Issue 1",
      label: "test-email",
      text: "Hello, Ada\n\nRead it: https://example.com\n",
      html: expect.stringContaining("<strong>Ada</strong>"),
    },
  ]);
});

test("Markdown renders as an email and a web page", async () => {
  const call = await api.as("write");

  const response = await call("POST", "/v1/render", {
    markdown: "# Issue 1\n\nHello, [Ada](https://example.com)",
  });

  expect(response.status).toBe(200);
  const { email, web } = await response.json();
  expect(email.html).toMatch(/^<!DOCTYPE html>/);
  expect(email.text).toBe("Issue 1\n\nHello, Ada (https://example.com)\n");
  expect(web.html).toBe(
    '<h1>Issue 1</h1>\n<p>Hello, <a href="https://example.com">Ada</a></p>\n',
  );
});

test("rendering needs the write scope", async () => {
  const call = await api.as("read");

  const response = await call("POST", "/v1/render", { markdown: "Hello" });

  expect(response.status).toBe(403);
});
