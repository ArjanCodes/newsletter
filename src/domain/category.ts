import { z } from "@hono/zod-openapi";

/** A category's key, for example "newsletter". It never changes. */
export const categorySlugSchema = z.string().regex(/^[a-z][a-z0-9-]{0,62}$/);

/**
 * A kind of email the list gets, defined by the maintainer. Every broadcast
 * and sequence belongs to one, and a subscriber gets only the categories
 * they joined.
 */
export const categorySchema = z
  .object({
    slug: categorySlugSchema,
    /** Shown to the subscriber, on the preferences page for example. */
    name: z.string().trim().min(1).max(100),
    description: z.string().trim().max(500).default(""),
  })
  .openapi("Category");
export type Category = z.infer<typeof categorySchema>;

export const categoryDefinitionSchema = categorySchema
  .omit({ slug: true })
  .strict();
export type CategoryDefinition = z.infer<typeof categoryDefinitionSchema>;

/** The categories a subscriber agrees to: at least one. */
export const categoriesSchema = z.array(categorySlugSchema).min(1).max(20);
