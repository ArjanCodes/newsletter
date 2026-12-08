import { createRoute, z } from "@hono/zod-openapi";
import {
  formDefinitionSchema,
  formSchema,
  formSlugSchema,
} from "../domain/form.ts";
import { defineForm, getForm, listForms } from "../services/forms.ts";
import { type Api, body, json, refusal } from "./openapi.ts";

const params = z.object({ slug: formSlugSchema });

/** The signup forms on the website. */
export function formRoutes(app: Api): void {
  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/forms",
      summary: "List the signup forms",
      responses: {
        200: json(z.object({ forms: z.array(formSchema) }), "Every form"),
      },
    }),
    async (c) => c.json({ forms: await listForms(c.var.db) }, 200),
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/forms/{slug}",
      summary: "Read a signup form",
      request: { params },
      responses: {
        200: json(formSchema, "The form"),
        404: refusal("There is no such form"),
      },
    }),
    async (c) =>
      c.json(await getForm(c.var.db, c.req.valid("param").slug), 200),
  );

  app.openapi(
    createRoute({
      method: "put",
      path: "/v1/forms/{slug}",
      summary: "Add a signup form, or change one",
      description:
        "A change applies to the signups after it: one that waits for its confirmation keeps what it was given.",
      request: { params, body: body(formDefinitionSchema) },
      responses: {
        200: json(formSchema, "The form"),
        400: refusal("A category that doesn't exist"),
      },
    }),
    async (c) => {
      const { slug } = c.req.valid("param");
      return c.json(await defineForm(c.var.db, slug, c.req.valid("json")), 200);
    },
  );
}
