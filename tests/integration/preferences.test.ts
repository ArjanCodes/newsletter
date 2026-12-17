import { beforeEach, expect, test, vi } from "vitest";
import { collections } from "../../src/repo/db.ts";
import { defineCategory } from "../../src/services/categories.ts";
import { site, useApi } from "./api.ts";

const api = useApi();

beforeEach(async () => {
  await defineCategory(api.db(), "marketing", {
    name: "Marketing",
    description: "Courses and offers",
  });
});

/** Adds Ada with the newsletter and marketing emails, and gets her links. */
async function ada(category = "marketing") {
  const call = await api.as("write");
  const added = await call("POST", "/v1/subscribers", {
    email: "ada@example.com",
    categories: ["newsletter", "marketing"],
  });
  const { id } = await added.json();
  const response = await call("POST", `/v1/subscribers/${id}/links`, {
    category,
  });
  const links = await response.json();
  return {
    id,
    call,
    links,
    unsubscribe: fragment(links.unsubscribe),
    preferences: fragment(links.preferences),
  };
}

const fragment = (url: string) => url.split("#")[1] ?? "";

const unsubscribe = (token: string) =>
  api.call()("POST", "/public/unsubscribe", { token });

const preferences = (token: string, method = "GET", body?: unknown) =>
  api.call(undefined, { "Link-Token": token })(
    method,
    "/public/preferences",
    body,
  );

async function stored() {
  return collections(api.db()).subscribers.findOne({
    email: "ada@example.com",
  });
}

async function consentLog() {
  const entries = await collections(api.db()).consentLog.find().toArray();
  return entries.map(({ action, categories, meta }) => ({
    action,
    categories,
    meta,
  }));
}

test("the links point to the website's pages and the API", async () => {
  const { links, unsubscribe } = await ada();

  expect(links.unsubscribe).toBe(
    `${site}/newsletter/unsubscribe#${unsubscribe}`,
  );
  expect(links.preferences).toMatch(`${site}/newsletter/preferences#`);
  expect(links.one_click).toBe(`http://localhost/public/u/${unsubscribe}`);
});

test("an unsubscribe link leaves its category only", async () => {
  const link = await ada();

  const response = await unsubscribe(link.unsubscribe);

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    category: { slug: "marketing", name: "Marketing" },
  });
  expect(await stored()).toMatchObject({
    status: "active",
    categories: ["newsletter"],
  });
  expect((await consentLog()).at(-1)).toEqual({
    action: "leave",
    categories: ["marketing"],
    meta: { link: "unsubscribe" },
  });
});

test("one-click unsubscribe leaves the category without a page", async () => {
  const { links } = await ada();

  const response = await api.app().request(links.one_click, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "List-Unsubscribe=One-Click",
  });

  expect(response.status).toBe(200);
  expect((await stored())?.categories).toEqual(["newsletter"]);
  expect((await consentLog()).at(-1)?.meta).toEqual({ link: "one-click" });
});

test("leaving the last category unsubscribes, and a second click changes nothing", async () => {
  const { id, call, unsubscribe: marketing } = await ada();
  const links = await call("POST", `/v1/subscribers/${id}/links`, {
    category: "newsletter",
  });
  const newsletter = fragment((await links.json()).unsubscribe);

  await unsubscribe(newsletter);
  await unsubscribe(marketing);
  const again = await unsubscribe(marketing);

  expect(again.status).toBe(200);
  const after = await stored();
  expect(after?.status).toBe("unsubscribed");
  // The categories stay as they were, for when they come back.
  expect(after?.categories).toEqual(["marketing"]);
  expect(after?.erase_at).toBeInstanceOf(Date);
  expect((await consentLog()).map(({ action }) => action)).toEqual([
    "subscribe",
    "leave",
    "unsubscribe",
  ]);
});

test("the preferences page shows and changes every category", async () => {
  const { preferences: token } = await ada();

  const shown = await preferences(token);
  const changed = await preferences(token, "PUT", {
    categories: ["marketing"],
  });

  expect(await shown.json()).toEqual({
    email: "ada@example.com",
    categories: [
      {
        slug: "marketing",
        name: "Marketing",
        description: "Courses and offers",
        subscribed: true,
      },
      {
        slug: "newsletter",
        name: "Newsletter",
        description: "",
        subscribed: true,
      },
    ],
  });
  expect(changed.status).toBe(200);
  expect(
    (await changed.json()).categories.map(
      ({ subscribed }: { subscribed: boolean }) => subscribed,
    ),
  ).toEqual([true, false]);
  expect((await consentLog()).at(-1)).toEqual({
    action: "leave",
    categories: ["newsletter"],
    meta: { link: "preferences" },
  });
});

test("none chosen unsubscribes from everything; some chosen subscribes again", async () => {
  const { preferences: token } = await ada();

  await preferences(token, "PUT", { categories: [] });
  const unsubscribed = await stored();
  const back = await preferences(token, "PUT", { categories: ["newsletter"] });

  expect(unsubscribed?.status).toBe("unsubscribed");
  expect(back.status).toBe(200);
  const after = await stored();
  expect(after).toMatchObject({ status: "active", categories: ["newsletter"] });
  expect(after?.erase_at).toBeUndefined();
  expect((await consentLog()).slice(1)).toEqual([
    {
      action: "unsubscribe",
      categories: undefined,
      meta: { link: "preferences" },
    },
    {
      action: "resubscribe",
      categories: ["newsletter"],
      meta: { link: "preferences" },
    },
  ]);
});

test("a category that doesn't exist can't be chosen", async () => {
  const { preferences: token } = await ada();

  const response = await preferences(token, "PUT", { categories: ["podcast"] });

  expect(response.status).toBe(400);
  expect((await stored())?.categories).toEqual(["marketing", "newsletter"]);
});

test("delete my data erases the subscriber and suppresses the address", async () => {
  const { preferences: token, unsubscribe: other } = await ada();

  const erased = await api.call()("POST", "/public/erase", { token });

  expect(erased.status).toBe(204);
  expect(await stored()).toBeNull();
  const read = await api.as("read");
  const suppression = await read("GET", "/v1/suppressions/ada@example.com");
  expect(await suppression.json()).toMatchObject({ reason: "erased" });
  expect((await consentLog()).at(-1)?.action).toBe("erase");
  // The links stop working with the subscriber.
  expect((await unsubscribe(other)).status).toBe(400);
  expect((await preferences(token)).status).toBe(400);
});

test("a forged, altered, mixed-up or stale link changes nothing", async () => {
  const { id, call, unsubscribe: token, preferences: manage } = await ada();
  const [, , , signature] = token.split(".");

  const attempts = [
    "not-a-token",
    // Another category, with the signature of the first.
    `u.${id}.newsletter.${signature}`,
    // A preferences link isn't an unsubscribe link, nor the other way round.
    manage,
  ];
  for (const attempt of attempts)
    expect((await unsubscribe(attempt)).status).toBe(400);
  expect((await preferences(token)).status).toBe(400);
  expect((await api.call()("POST", "/public/erase", { token })).status).toBe(
    400,
  );

  // A new address makes the links signed for the old one stop working.
  await call("PATCH", `/v1/subscribers/${id}`, { email: "ada@new.example" });
  const stale = await unsubscribe(token);

  expect(stale.status).toBe(400);
  expect((await stale.json()).error).toBe("invalid_link");
  expect(
    (
      await collections(api.db()).subscribers.findOne({
        email: "ada@new.example",
      })
    )?.categories,
  ).toEqual(["marketing", "newsletter"]);
});

test("someone who bounced can't subscribe again from the page", async () => {
  const { preferences: token } = await ada();
  await collections(api.db()).subscribers.updateOne(
    {},
    { $set: { status: "bounced" } },
  );

  const response = await preferences(token, "PUT", {
    categories: ["newsletter"],
  });

  expect(response.status).toBe(409);
  expect((await stored())?.status).toBe("bounced");
});

test("the website may send the link's token in a header", async () => {
  const preflight = await api.call(undefined, {
    Origin: site,
    "Access-Control-Request-Method": "PUT",
    "Access-Control-Request-Headers": "content-type,link-token",
  })("OPTIONS", "/public/preferences");

  expect(preflight.headers.get("access-control-allow-methods")).toContain(
    "PUT",
  );
  expect(preflight.headers.get("access-control-allow-headers")).toContain(
    "Link-Token",
  );
});

test("a change on the preferences page is confirmed by email, listing what they get", async () => {
  const { preferences: token } = await ada();

  await preferences(token, "PUT", { categories: ["newsletter"] });
  await preferences(token, "PUT", { categories: [] });

  expect(api.sent).toEqual([
    {
      to: "ada@example.com",
      subject: "Your email preferences have changed",
      label: "preferences",
      text: expect.stringContaining("- Newsletter"),
    },
    expect.objectContaining({
      text: expect.stringContaining("You now get no emails"),
    }),
  ]);
  expect(api.sent[0]?.text).not.toContain("Marketing");
});

test("choosing what someone gets already sends no email", async () => {
  const { preferences: token } = await ada();

  const response = await preferences(token, "PUT", {
    categories: ["marketing", "newsletter"],
  });

  expect(response.status).toBe(200);
  expect(api.sent).toEqual([]);
});

test("a change stands when its email can't go out", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { preferences: token } = await ada();
  api.refused.add("ada@example.com");

  const response = await preferences(token, "PUT", { categories: [] });

  expect(response.status).toBe(200);
  expect((await stored())?.status).toBe("unsubscribed");
  expect(console.error).toHaveBeenCalledWith(
    "The preferences email didn't go out",
    expect.any(Error),
  );
});

test("an erasure is confirmed by email", async () => {
  const { preferences: token } = await ada();

  await api.call()("POST", "/public/erase", { token });

  expect(api.sent).toEqual([
    {
      to: "ada@example.com",
      subject: "Your data has been deleted",
      label: "erasure",
      text: expect.stringContaining("deleted your address"),
    },
  ]);
});

test("someone who bounced is erased without an email", async () => {
  const { preferences: token } = await ada();
  await collections(api.db()).subscribers.updateOne(
    {},
    { $set: { status: "bounced" } },
  );

  const erased = await api.call()("POST", "/public/erase", { token });

  expect(erased.status).toBe(204);
  expect(api.sent).toEqual([]);
});
