import { z } from "@hono/zod-openapi";
import { categoriesSchema } from "./category.ts";
import { emailSchema, tagsSchema } from "./subscriber.ts";

/** A form's key, for example "newsletter" or "design-guide". */
export const formSlugSchema = z.string().regex(/^[a-z][a-z0-9-]{0,62}$/);

/**
 * A signup form on the website: what someone who signs up with it agrees to
 * get, and the tags it adds once they confirm.
 */
export const formSchema = z
  .object({
    slug: formSlugSchema,
    name: z.string().trim().min(1).max(100),
    /** The categories of email the form brings. */
    categories: categoriesSchema,
    tags: tagsSchema,
    /**
     * The message below the form that says which emails it brings. The text
     * at the time of a signup goes into the consent log.
     */
    consent_text: z.string().trim().min(1).max(2000),
  })
  .openapi("Form");
export type Form = z.infer<typeof formSchema>;

export const formDefinitionSchema = formSchema.omit({ slug: true }).strict();
export type FormDefinition = z.infer<typeof formDefinitionSchema>;

/** What the website shows below a form. */
export const publicFormSchema = formSchema
  .pick({ slug: true, consent_text: true })
  .openapi("PublicForm");

export const signupSchema = z.strictObject({
  email: emailSchema,
  /** The answer of the Cloudflare Turnstile widget on the page. */
  turnstile_token: z.string().min(1).max(2048),
  /** The honeypot: a field people can't see, which only bots fill in. */
  website: z.string().max(1000).optional(),
});

export const confirmationSchema = z.strictObject({
  token: z.string().min(1).max(100),
});

export const confirmedSchema = z
  .object({
    form: formSlugSchema,
    /** The categories of email the person agreed to. */
    categories: z.array(z.string()),
  })
  .openapi("Confirmed");
export type Confirmed = z.infer<typeof confirmedSchema>;
