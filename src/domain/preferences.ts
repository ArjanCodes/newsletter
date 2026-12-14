import { z } from "@hono/zod-openapi";
import { categorySlugSchema } from "./category.ts";

/** The token of an unsubscribe or preferences link, as the page sends it. */
export const linkTokenSchema = z.string().min(1).max(200);

export const tokenBodySchema = z.strictObject({ token: linkTokenSchema });

export const tokenHeaderSchema = z.object({ "link-token": linkTokenSchema });

/** What the preferences page shows: every category, on or off. */
export const preferencesSchema = z
  .object({
    email: z.string(),
    categories: z.array(
      z.object({
        slug: z.string(),
        name: z.string(),
        description: z.string(),
        /** Whether they get it now. */
        subscribed: z.boolean(),
      }),
    ),
  })
  .openapi("Preferences");
export type Preferences = z.infer<typeof preferencesSchema>;

/**
 * The categories someone wants, all of them: the ones left out are left.
 * None at all is unsubscribing from everything.
 */
export const preferenceChoiceSchema = z.strictObject({
  categories: z.array(categorySlugSchema).max(20),
});

/** The category an unsubscribe link left. */
export const unsubscribedSchema = z
  .object({ category: z.object({ slug: z.string(), name: z.string() }) })
  .openapi("Unsubscribed");
export type Unsubscribed = z.infer<typeof unsubscribedSchema>;

export const linksRequestSchema = z.strictObject({
  /** The category of the email the links are for. */
  category: categorySlugSchema,
});

/** The signed links an email to one subscriber carries. */
export const linksSchema = z
  .object({
    /** The unsubscribe page on the website: leaves the email's category. */
    unsubscribe: z.url(),
    /** The URL in the List-Unsubscribe header, for one-click (RFC 8058). */
    one_click: z.url(),
    /** The "Manage your preferences" page on the website. */
    preferences: z.url(),
  })
  .openapi("Links");
export type Links = z.infer<typeof linksSchema>;
