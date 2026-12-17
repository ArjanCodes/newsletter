import { expect, test } from "vitest";
import { collections } from "../../src/repo/db.ts";
import { createApiKey } from "../../src/services/api-keys.ts";
import { sha256 } from "../../src/services/hash.ts";
import { suppress } from "../../src/services/suppressions.ts";
import { useApi } from "./api.ts";

const api = useApi();

/** A second key with the transactional scope only, as another app has. */
async function transactionalKey(name: string) {
  const { key } = await createApiKey(api.db(), {
    name,
    scopes: ["transactional"],
  });
  return api.call(key);
}

const receipt = {
  to: "Ada@Example.com",
  subject: "Your receipt",
  text: "Thanks for your order.",
  html: "<p>Thanks for your order.</p>",
  label: "b2b-portal",
  idempotency_key: "order-1",
};

test("a transactional email goes out at once, as it was sent", async () => {
  const call = await api.as("transactional");

  const response = await call("POST", "/v1/transactional", {
    ...receipt,
    reply_to: "billing@example.com",
  });

  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body).toEqual({ id: expect.any(String), sent_at: expect.any(String) });
  expect(api.sent).toEqual([
    {
      to: "ada@example.com",
      subject: "Your receipt",
      text: "Thanks for your order.",
      html: "<p>Thanks for your order.</p>",
      replyTo: "billing@example.com",
      label: "b2b-portal",
    },
  ]);
  // The address isn't kept, only its hash.
  const [send] = await collections(api.db()).sends.find().toArray();
  expect(send).toMatchObject({
    kind: "transactional",
    api_key: "test-transactional",
    ref_id: "order-1",
    to_hash: sha256("ada@example.com"),
    label: "b2b-portal",
    status: "sent",
    ses_message_id: "message-1",
  });
  expect(JSON.stringify(send)).not.toContain("ada@");
});

test("a retry with the same key sends nothing and answers the same", async () => {
  const call = await api.as("transactional");

  const first = await call("POST", "/v1/transactional", receipt);
  const retry = await call("POST", "/v1/transactional", receipt);

  expect(retry.status).toBe(200);
  expect(await retry.json()).toEqual(await first.json());
  expect(api.sent).toHaveLength(1);
});

test("calls with the same key at the same time send one email", async () => {
  const call = await api.as("transactional");

  const responses = await Promise.all(
    Array.from({ length: 5 }, () => call("POST", "/v1/transactional", receipt)),
  );

  expect(api.sent).toHaveLength(1);
  for (const response of responses)
    expect([200, 409]).toContain(response.status);
});

test("a key used for a different email is refused", async () => {
  const call = await api.as("transactional");
  await call("POST", "/v1/transactional", receipt);

  const response = await call("POST", "/v1/transactional", {
    ...receipt,
    to: "bob@example.com",
  });

  expect(response.status).toBe(409);
  expect((await response.json()).error).toBe("key_reused");
  expect(api.sent).toHaveLength(1);
});

test("each API key has idempotency keys of its own", async () => {
  const portal = await api.as("transactional");
  const school = await transactionalKey("school");

  await portal("POST", "/v1/transactional", receipt);
  const response = await school("POST", "/v1/transactional", receipt);

  expect(response.status).toBe(200);
  expect(api.sent).toHaveLength(2);
});

test("an email SES refused is sent by the retry", async () => {
  const call = await api.as("transactional");
  api.refused.add("ada@example.com");
  const failed = await call("POST", "/v1/transactional", receipt);
  api.refused.clear();

  const retry = await call("POST", "/v1/transactional", receipt);

  expect(failed.status).toBe(500);
  expect(retry.status).toBe(200);
  expect(api.sent).toHaveLength(1);
});

test("a suppressed address gets nothing", async () => {
  await suppress(api.db(), "ada@example.com", "manual");
  const call = await api.as("transactional");

  const response = await call("POST", "/v1/transactional", receipt);

  expect(response.status).toBe(409);
  expect((await response.json()).error).toBe("suppressed");
  expect(api.sent).toEqual([]);
  expect(await collections(api.db()).sends.countDocuments()).toBe(0);
});

test("the transactional scope is needed, and opens nothing else", async () => {
  const writer = await api.as("write", "send");
  const transactional = await transactionalKey("portal");

  const without = await writer("POST", "/v1/transactional", receipt);
  const elsewhere = await transactional("POST", "/v1/subscribers", {
    email: "ada@example.com",
    categories: ["newsletter"],
  });
  const test = await transactional("POST", "/v1/test-email", {
    to: "ada@example.com",
  });

  expect(without.status).toBe(403);
  expect(elsewhere.status).toBe(403);
  expect(test.status).toBe(403);
  expect(api.sent).toEqual([]);
});

test("a subject with a line break, or a label SES can't tag, is refused", async () => {
  const call = await api.as("transactional");

  const subject = await call("POST", "/v1/transactional", {
    ...receipt,
    subject: "Hi\r\nBcc: eve@example.com",
  });
  const label = await call("POST", "/v1/transactional", {
    ...receipt,
    label: "B2B Portal",
  });
  const missing = await call("POST", "/v1/transactional", {
    ...receipt,
    idempotency_key: undefined,
  });

  expect([subject.status, label.status, missing.status]).toEqual([
    400, 400, 400,
  ]);
  expect(api.sent).toEqual([]);
});
