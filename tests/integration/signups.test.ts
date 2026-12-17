import { beforeEach, expect, test, vi } from "vitest";
import { collections } from "../../src/repo/db.ts";
import { defineCategory } from "../../src/services/categories.ts";
import { defineForm } from "../../src/services/forms.ts";
import { human, newsletter, site, useApi } from "./api.ts";

const api = useApi();

const form = {
  name: "Design guide",
  categories: ["newsletter", "marketing"],
  tags: ["design-guide"],
  consent_text: "You'll get the newsletter and emails about our courses.",
};

beforeEach(async () => {
  await defineCategory(api.db(), "marketing", {
    name: "Marketing",
    description: "",
  });
  await defineForm(api.db(), "design-guide", form);
});

const signUp = (email: string, more = {}) =>
  api.call()("POST", "/public/subscribe/design-guide", {
    email,
    turnstile_token: human,
    ...more,
  });

/** The token in the last confirmation email. */
function lastToken(): string {
  const link = api.sent.at(-1)?.text.match(/(https:\S+)#(\S+)/);
  expect(link?.[1]).toBe(`${site}/newsletter/confirm`);
  return link?.[2] ?? "";
}

const confirm = (token: string) =>
  api.call()("POST", "/public/confirm", { token });

async function subscriber(email: string) {
  return collections(api.db()).subscribers.findOne({ email });
}

async function consentLog() {
  const entries = await collections(api.db()).consentLog.find().toArray();
  return entries.map(({ action, categories, text, meta }) => ({
    action,
    categories,
    text,
    meta,
  }));
}

test("a form keeps its categories and tags, which must exist", async () => {
  const call = await api.as("read", "write");

  const unknown = await call("PUT", "/v1/forms/other", {
    ...form,
    categories: ["podcast"],
  });
  const list = await call("GET", "/v1/forms");
  const text = await api.call()("GET", "/public/forms/design-guide");

  expect(unknown.status).toBe(400);
  expect(await list.json()).toEqual({
    forms: [
      {
        ...form,
        slug: "design-guide",
        categories: ["marketing", "newsletter"],
      },
    ],
  });
  expect(await text.json()).toEqual({
    slug: "design-guide",
    consent_text: form.consent_text,
  });
});

test("a confirmed signup adds the subscriber, with the text they saw", async () => {
  const signedUp = await signUp("Ada@Example.com");

  expect(signedUp.status).toBe(202);
  expect(api.sent).toHaveLength(1);
  expect(api.sent[0]?.to).toBe("ada@example.com");
  expect(api.sent[0]?.label).toBe("signup");
  expect(api.sent[0]?.text).toContain(form.consent_text);
  // Nothing changes before the person confirms.
  expect(await subscriber("ada@example.com")).toBeNull();

  const confirmed = await confirm(lastToken());

  expect(confirmed.status).toBe(200);
  expect(await confirmed.json()).toEqual({
    form: "design-guide",
    categories: ["marketing", "newsletter"],
  });
  expect(await subscriber("ada@example.com")).toMatchObject({
    status: "active",
    categories: ["marketing", "newsletter"],
    tags: ["design-guide"],
    consent: { source: "form:design-guide" },
  });
  expect(await consentLog()).toEqual([
    {
      action: "subscribe",
      categories: ["marketing", "newsletter"],
      text: form.consent_text,
      meta: { form: "design-guide" },
    },
  ]);
});

test("a link works once", async () => {
  await signUp("ada@example.com");
  const token = lastToken();
  await confirm(token);

  const again = await confirm(token);
  const madeUp = await confirm("not-a-token");

  expect(again.status).toBe(400);
  expect((await again.json()).error).toBe("invalid_link");
  expect(madeUp.status).toBe(400);
});

test("a link stops working when it expires", async () => {
  await signUp("ada@example.com");
  await collections(api.db()).signups.updateMany(
    {},
    { $set: { expires_at: new Date(Date.now() - 1000) } },
  );

  const confirmed = await confirm(lastToken());

  expect(confirmed.status).toBe(400);
  expect(await subscriber("ada@example.com")).toBeNull();
});

test("a subscriber who confirms joins the form's categories and keeps theirs", async () => {
  const call = await api.as("write");
  const added = await call("POST", "/v1/subscribers", {
    ...newsletter("ada@example.com"),
    tags: ["customer"],
  });
  const { id } = await added.json();
  await call("PATCH", `/v1/subscribers/${id}`, { status: "unsubscribed" });

  await signUp("ada@example.com");
  await confirm(lastToken());

  const after = await subscriber("ada@example.com");
  expect(after).toMatchObject({
    status: "active",
    categories: ["marketing", "newsletter"],
    tags: ["customer", "design-guide"],
  });
  expect(after?.erase_at).toBeUndefined();
  expect((await consentLog()).map(({ action }) => action)).toEqual([
    "subscribe",
    "unsubscribe",
    "resubscribe",
  ]);
});

test("the answer doesn't say whether an address is suppressed", async () => {
  const call = await api.as("write");
  await call("PUT", "/v1/suppressions/ada@example.com");

  const signedUp = await signUp("ada@example.com");

  expect(signedUp.status).toBe(202);
  expect(api.sent).toHaveLength(0);
});

test("a second signup soon after the first sends no second email", async () => {
  await signUp("ada@example.com");
  const token = lastToken();

  const again = await signUp("ada@example.com");

  expect(again.status).toBe(202);
  expect(api.sent).toHaveLength(1);
  expect((await confirm(token)).status).toBe(200);
});

test("a signup whose email fails can be tried again at once", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  api.refused.add("ada@example.com");
  expect((await signUp("ada@example.com")).status).toBe(500);

  api.refused.clear();
  await signUp("ada@example.com");

  expect(api.sent).toHaveLength(1);
  expect((await confirm(lastToken())).status).toBe(200);
});

test("a later signup replaces the earlier one and its link", async () => {
  await signUp("ada@example.com");
  const first = lastToken();
  await collections(api.db()).signups.updateMany(
    {},
    { $set: { created_at: new Date(Date.now() - 10 * 60_000) } },
  );

  await signUp("ada@example.com");

  expect(api.sent).toHaveLength(2);
  expect((await confirm(first)).status).toBe(400);
  expect((await confirm(lastToken())).status).toBe(200);
});

test("bots get no email: the honeypot and the bot check", async () => {
  const honeypot = await signUp("ada@example.com", { website: "spam.example" });
  const failed = await signUp("ada@example.com", { turnstile_token: "bot" });

  expect(honeypot.status).toBe(202);
  expect(failed.status).toBe(400);
  expect((await failed.json()).error).toBe("not_human");
  expect(api.sent).toHaveLength(0);
});

test("a form that doesn't exist is a 404", async () => {
  const response = await api.call()("POST", "/public/subscribe/other", {
    email: "ada@example.com",
    turnstile_token: human,
  });

  expect(response.status).toBe(404);
  expect(api.sent).toHaveLength(0);
});

test("only the website may call the public routes from a browser", async () => {
  const preflight = (origin: string) =>
    api.call(undefined, {
      Origin: origin,
      "Access-Control-Request-Method": "POST",
    })("OPTIONS", "/public/confirm");

  const fromSite = await preflight(site);
  const fromElsewhere = await preflight("https://elsewhere.example");

  expect(fromSite.headers.get("access-control-allow-origin")).toBe(site);
  expect(fromElsewhere.headers.get("access-control-allow-origin")).toBeNull();
});
