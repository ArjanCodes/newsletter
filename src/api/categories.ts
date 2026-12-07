import { createRoute, z } from "@hono/zod-openapi";
import {
  categoryDefinitionSchema,
  categorySchema,
  categorySlugSchema,
} from "../domain/category.ts";
import { defineCategory, listCategories } from "../services/categories.ts";
import { type Api, body, json } from "./openapi.ts";

/** The kinds of email the list gets. */
export function categoryRoutes(app: Api): void {
  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/categories",
      summary: "List the categories of email",
      responses: {
        200: json(
          z.object({ categories: z.array(categorySchema) }),
          "Every category",
        ),
      },
    }),
    async (c) => c.json({ categories: await listCategories(c.var.db) }, 200),
  );

  app.openapi(
    createRoute({
      method: "put",
      path: "/v1/categories/{slug}",
      summary: "Add a category, or change its name and description",
      request: {
        params: z.object({ slug: categorySlugSchema }),
        body: body(categoryDefinitionSchema),
      },
      responses: { 200: json(categorySchema, "The category") },
    }),
    async (c) => {
      const { slug } = c.req.valid("param");
      return c.json(
        await defineCategory(c.var.db, slug, c.req.valid("json")),
        200,
      );
    },
  );
}
