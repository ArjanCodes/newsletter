import { createRoute, z } from "@hono/zod-openapi";
import { cors } from "hono/cors";
import {
  confirmationSchema,
  confirmedSchema,
  formSlugSchema,
  publicFormSchema,
  signupSchema,
} from "../domain/form.ts";
import { Refusal } from "../domain/refusal.ts";
import { getForm } from "../services/forms.ts";
import { confirmSignup, requestSignup } from "../services/signups.ts";
import type { Services } from "./app.ts";
import { type Api, body, json, refusal } from "./openapi.ts";

const params = z.object({ form: formSlugSchema });
const noKey = { security: [] };

/**
 * What the website's pages call, without a key: only the website's origin may
 * call them from a browser.
 */
export function publicRoutes(
  app: Api,
  { database, send, isHuman, site }: Services,
): void {
  app.use("/public/*", cors({ origin: site, allowMethods: ["GET", "POST"] }));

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
}
