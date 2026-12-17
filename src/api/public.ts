import { createRoute, z } from "@hono/zod-openapi";
import { cors } from "hono/cors";
import {
  confirmationSchema,
  confirmedSchema,
  formSlugSchema,
  publicFormSchema,
  signupSchema,
} from "../domain/form.ts";
import {
  linkTokenSchema,
  preferenceChoiceSchema,
  preferencesSchema,
  tokenBodySchema,
  tokenHeaderSchema,
  unsubscribedSchema,
} from "../domain/preferences.ts";
import { Refusal } from "../domain/refusal.ts";
import { getForm } from "../services/forms.ts";
import { readToken } from "../services/links.ts";
import {
  canConfirmErasure,
  confirmErasure,
  confirmPreferences,
} from "../services/notices.ts";
import {
  choosePreferences,
  getPreferences,
  leaveCategory,
} from "../services/preferences.ts";
import { confirmSignup, requestSignup } from "../services/signups.ts";
import { removeSubscriber } from "../services/subscribers.ts";
import type { Services } from "./app.ts";
import { type Api, body, json, refusal } from "./openapi.ts";

const params = z.object({ form: formSlugSchema });
const noKey = { security: [] };
const invalidLink = refusal("The link isn't valid any more");

/**
 * What the website's pages call, without a key: only the website's origin may
 * call them from a browser.
 */
export function publicRoutes(
  app: Api,
  { database, send, isHuman, site, linkKey, previewSuffix }: Services,
): void {
  app.use(
    "/public/*",
    cors({
      origin: (origin) =>
        origin === site || isPreview(origin, previewSuffix) ? origin : null,
      allowMethods: ["GET", "POST", "PUT"],
      allowHeaders: ["Content-Type", "Link-Token"],
    }),
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/public/forms/{form}",
      summary: "The text to show below a signup form",
      ...noKey,
      request: { params },
      responses: {
        200: json(publicFormSchema, "The form's text"),
        404: refusal("There is no such form"),
      },
    }),
    async (c) => {
      const form = await getForm(await database(), c.req.valid("param").form);
      return c.json({ slug: form.slug, consent_text: form.consent_text }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/public/subscribe/{form}",
      summary: "Sign up through a form",
      description:
        "Sends a confirmation email; the person is added once they confirm. The answer is the same whether the address is on the list or not.",
      ...noKey,
      request: { params, body: body(signupSchema) },
      responses: {
        202: { description: "Signed up, if the address can be emailed" },
        400: refusal("The bot check failed"),
        404: refusal("There is no such form"),
      },
    }),
    async (c) => {
      const { email, turnstile_token, website } = c.req.valid("json");
      // A bot that fills in the honeypot hears nothing different.
      if (website) return c.body(null, 202);
      if (!(await isHuman(turnstile_token)))
        throw new Refusal("not_human", "The check against bots failed");
      const db = await database();
      const form = await getForm(db, c.req.valid("param").form);
      await requestSignup(db, form, email, { send, site });
      return c.body(null, 202);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/public/confirm",
      summary: "Confirm a signup with the token from its email",
      ...noKey,
      request: { body: body(confirmationSchema) },
      responses: {
        200: json(confirmedSchema, "Confirmed"),
        400: refusal("The link has expired or was used already"),
        409: refusal("The address is on the suppression list"),
      },
    }),
    async (c) =>
      c.json(
        await confirmSignup(await database(), c.req.valid("json").token),
        200,
      ),
  );

  /** Leaves the category an unsubscribe link is for. */
  async function unsubscribe(token: string, link: string) {
    const db = await database();
    const { subscriber, purpose } = await readToken(
      db,
      linkKey,
      token,
      "unsubscribe",
    );
    return leaveCategory(db, subscriber._id, purpose.category, { link });
  }

  app.openapi(
    createRoute({
      method: "post",
      path: "/public/u/{token}",
      summary: "One-click unsubscribe (RFC 8058)",
      description:
        "The URL in an email's List-Unsubscribe header, which a mail client posts to. It leaves the category of the email.",
      ...noKey,
      request: { params: z.object({ token: linkTokenSchema }) },
      responses: {
        200: json(unsubscribedSchema, "Unsubscribed from the category"),
        400: invalidLink,
      },
    }),
    async (c) =>
      c.json(await unsubscribe(c.req.valid("param").token, "one-click"), 200),
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/public/unsubscribe",
      summary: "Leave the category of an email, from its unsubscribe link",
      ...noKey,
      request: { body: body(tokenBodySchema) },
      responses: {
        200: json(unsubscribedSchema, "Unsubscribed from the category"),
        400: invalidLink,
      },
    }),
    async (c) =>
      c.json(await unsubscribe(c.req.valid("json").token, "unsubscribe"), 200),
  );

  /** The subscriber of the preferences link in the request's header. */
  async function withPreferencesLink(token: string) {
    const db = await database();
    const { subscriber } = await readToken(db, linkKey, token, "preferences");
    return { db, subscriber };
  }

  app.openapi(
    createRoute({
      method: "get",
      path: "/public/preferences",
      summary: "The categories someone gets, from their preferences link",
      ...noKey,
      request: { headers: tokenHeaderSchema },
      responses: {
        200: json(preferencesSchema, "Every category, on or off"),
        400: invalidLink,
      },
    }),
    async (c) => {
      const { db, subscriber } = await withPreferencesLink(
        c.req.valid("header")["link-token"],
      );
      return c.json(await getPreferences(db, subscriber), 200);
    },
  );

  app.openapi(
    createRoute({
      method: "put",
      path: "/public/preferences",
      summary: "Choose the categories to get",
      description:
        "The categories left out are left. None at all unsubscribes from everything; choosing some while unsubscribed subscribes again. A change is confirmed by email.",
      ...noKey,
      request: {
        headers: tokenHeaderSchema,
        body: body(preferenceChoiceSchema),
      },
      responses: {
        200: json(preferencesSchema, "Every category, on or off"),
        400: invalidLink,
        409: refusal("The address bounced, complained or is suppressed"),
      },
    }),
    async (c) => {
      const { db, subscriber } = await withPreferencesLink(
        c.req.valid("header")["link-token"],
      );
      const { categories } = c.req.valid("json");
      const meta = { link: "preferences" };
      const { preferences, changed } = await choosePreferences(
        db,
        subscriber._id,
        categories,
        meta,
      );
      if (changed) await confirmPreferences(db, send, preferences);
      return c.json(preferences, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/public/erase",
      summary: "Delete my data, from the preferences link",
      description:
        "Erases the subscriber, and confirms it by email. The address stays on the suppression list, as a hash, so it isn't added again.",
      ...noKey,
      request: { body: body(tokenBodySchema) },
      responses: { 204: { description: "Erased" }, 400: invalidLink },
    }),
    async (c) => {
      const { db, subscriber } = await withPreferencesLink(
        c.req.valid("json").token,
      );
      const id = subscriber._id.toHexString();
      const confirm = await canConfirmErasure(db, subscriber);
      await removeSubscriber(db, id, { link: "preferences" });
      if (confirm) await confirmErasure(send, subscriber.email);
      return c.body(null, 204);
    },
  );
}

/** The address of the dev server of the website on your own machine. */
const LOCAL_SITE = "http://localhost:4321";

/**
 * A page of one of the website's preview deploys, or of its local dev
 * server, where the stage allows them. Each preview has its own address
 * under the same ending, which only the website's project can use.
 */
function isPreview(origin: string, suffix: string | undefined): boolean {
  if (!suffix) return false;
  if (origin === LOCAL_SITE) return true;
  try {
    // Exactly https://<name>.<suffix>: no other scheme, port or path.
    const { hostname } = new URL(origin);
    return hostname.endsWith(`.${suffix}`) && origin === `https://${hostname}`;
  } catch {
    return false;
  }
}
