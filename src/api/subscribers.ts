import { createRoute, z } from "@hono/zod-openapi";
import { ObjectId } from "mongodb";
import { linksRequestSchema, linksSchema } from "../domain/preferences.ts";
import {
  categoryChangesSchema,
  idSchema,
  newSubscriberSchema,
  subscriberChangesSchema,
  subscriberFilterSchema,
  subscriberPageSchema,
  subscriberSchema,
  tagChangesSchema,
} from "../domain/subscriber.ts";
import { refuseUnknownCategories } from "../services/categories.ts";
import { linksFor } from "../services/links.ts";
import {
  addSubscriber,
  changeCategories,
  changeSubscriber,
  getSubscriber,
  listSubscribers,
  removeSubscriber,
  tagSubscriber,
} from "../services/subscribers.ts";
import type { Services } from "./app.ts";
import { type Api, body, json, refusal } from "./openapi.ts";

const params = z.object({ id: idSchema });
const notFound = refusal("There is no such subscriber");
const conflict = refusal(
  "The address is a subscriber already, or on the suppression list",
);
const unknownCategory = refusal("A category that doesn't exist");

export function subscriberRoutes(
  app: Api,
  { site, linkKey }: Pick<Services, "site" | "linkKey">,
): void {
  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/subscribers",
      summary: "Add a subscriber",
      request: { body: body(newSubscriberSchema) },
      responses: {
        201: json(subscriberSchema, "The new subscriber"),
        400: unknownCategory,
        409: conflict,
      },
    }),
    async (c) => {
      const meta = { key: c.var.apiKey.name };
      const input = c.req.valid("json");
      return c.json(await addSubscriber(c.var.db, input, meta), 201);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/subscribers",
      summary: "List subscribers, oldest first",
      request: { query: subscriberFilterSchema },
      responses: { 200: json(subscriberPageSchema, "A page of the list") },
    }),
    async (c) =>
      c.json(await listSubscribers(c.var.db, c.req.valid("query")), 200),
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/subscribers/{id}",
      summary: "Read a subscriber",
      request: { params },
      responses: {
        200: json(subscriberSchema, "The subscriber"),
        404: notFound,
      },
    }),
    async (c) =>
      c.json(await getSubscriber(c.var.db, c.req.valid("param").id), 200),
  );

  app.openapi(
    createRoute({
      method: "patch",
      path: "/v1/subscribers/{id}",
      summary: "Change a subscriber's address, status or fields",
      request: { params, body: body(subscriberChangesSchema) },
      responses: {
        200: json(subscriberSchema, "The subscriber after the change"),
        404: notFound,
        409: conflict,
      },
    }),
    async (c) => {
      const meta = { key: c.var.apiKey.name };
      const { id } = c.req.valid("param");
      const changes = c.req.valid("json");
      return c.json(await changeSubscriber(c.var.db, id, changes, meta), 200);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/subscribers/{id}/tags",
      summary: "Add tags to a subscriber and remove tags from it",
      request: { params, body: body(tagChangesSchema) },
      responses: {
        200: json(subscriberSchema, "The subscriber after the change"),
        404: notFound,
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      return c.json(
        await tagSubscriber(c.var.db, id, c.req.valid("json")),
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/subscribers/{id}/categories",
      summary: "Join and leave categories of email for a subscriber",
      description: "Each change goes into the consent log.",
      request: { params, body: body(categoryChangesSchema) },
      responses: {
        200: json(subscriberSchema, "The subscriber after the change"),
        400: unknownCategory,
        404: notFound,
      },
    }),
    async (c) => {
      const meta = { key: c.var.apiKey.name };
      const { id } = c.req.valid("param");
      const changes = c.req.valid("json");
      return c.json(await changeCategories(c.var.db, id, changes, meta), 200);
    },
  );

  app.openapi(
    createRoute({
      method: "delete",
      path: "/v1/subscribers/{id}",
      summary: "Remove a subscriber and erase their personal data",
      description:
        "The address goes on the suppression list, so it isn't added again.",
      request: { params },
      responses: { 204: { description: "Removed" }, 404: notFound },
    }),
    async (c) => {
      const meta = { key: c.var.apiKey.name };
      await removeSubscriber(c.var.db, c.req.valid("param").id, meta);
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/subscribers/{id}/links",
      summary: "The signed links an email to the subscriber carries",
      description:
        "The unsubscribe link and its one-click URL leave the given category; the preferences link opens the page for all of them. They stop working when the subscriber is erased or changes their address.",
      request: { params, body: body(linksRequestSchema) },
      responses: {
        200: json(linksSchema, "The links"),
        400: unknownCategory,
        404: notFound,
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { category } = c.req.valid("json");
      const { email } = await getSubscriber(c.var.db, id);
      await refuseUnknownCategories(c.var.db, [category]);
      const api = new URL(c.req.url).origin;
      const subscriber = { _id: new ObjectId(id), email };
      return c.json(
        await linksFor(linkKey, subscriber, category, { site, api }),
        200,
      );
    },
  );
}
