import { createRoute, z } from "@hono/zod-openapi";
import { Refusal } from "../domain/refusal.ts";
import { emailSchema } from "../domain/subscriber.ts";
import { suppressionSchema } from "../domain/suppression.ts";
import {
  getSuppression,
  liftSuppression,
  suppressByHand,
} from "../services/suppressions.ts";
import { type Api, json, refusal } from "./openapi.ts";

const path = "/v1/suppressions/{email}";
const request = { params: z.object({ email: emailSchema }) };
const suppression = json(suppressionSchema, "The address's entry");
const notFound = refusal("The address is not on the suppression list");

/** The addresses that must never be emailed, one address at a time. */
export function suppressionRoutes(app: Api): void {
  app.openapi(
    createRoute({
      method: "get",
      path,
      summary: "Check whether an address is on the suppression list",
      request,
      responses: { 200: suppression, 404: notFound },
    }),
    async (c) => {
      const found = await getSuppression(c.var.db, c.req.valid("param").email);
      if (!found)
        throw new Refusal(
          "not_found",
          "This address is not on the suppression list",
        );
      return c.json(found, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "put",
      path,
      summary: "Put an address that isn't a subscriber on the suppression list",
      request,
      responses: {
        200: suppression,
        409: refusal("The address is a subscriber: remove the subscriber"),
      },
    }),
    async (c) =>
      c.json(await suppressByHand(c.var.db, c.req.valid("param").email), 200),
  );

  app.openapi(
    createRoute({
      method: "delete",
      path,
      summary: "Take an address off the suppression list",
      request,
      responses: { 204: { description: "Taken off" }, 404: notFound },
    }),
    async (c) => {
      await liftSuppression(c.var.db, c.req.valid("param").email);
      return c.body(null, 204);
    },
  );
}
