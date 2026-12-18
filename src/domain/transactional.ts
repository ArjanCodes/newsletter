import { z } from "@hono/zod-openapi";
import { emailSchema } from "./subscriber.ts";

/**
 * Where an email comes from: an app (`b2b-portal`) or a campaign. Free text
 * that needs no setting up, in the characters an SES message tag allows.
 */
const labelSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/);

/** A subject is one line: a line break could add a header. */
export const subjectSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[^\r\n]*$/, "One line, without line breaks");

/** Well below SES's limit, and far above a receipt or a sign-in link. */
export const bodySchema = z.string().min(1).max(200_000);

export const transactionalRequestSchema = z
  .strictObject({
    to: emailSchema,
    subject: subjectSchema,
    /** The plain-text part, which every email has. */
    text: bodySchema,
    /** An HTML part beside it, sent as it is. */
    html: bodySchema.optional(),
    /** Where replies go, in place of the platform's own address. */
    reply_to: emailSchema.optional(),
    label: labelSchema,
    /**
     * Chosen by the caller, one per email it means to send: a second call
     * with the same key sends nothing and answers as the first did.
     */
    idempotency_key: z.string().min(1).max(200),
  })
  .openapi("TransactionalEmail");
export type TransactionalRequest = z.infer<typeof transactionalRequestSchema>;

export const transactionalSentSchema = z
  .object({ id: z.string(), sent_at: z.iso.datetime() })
  .openapi("TransactionalSent");
export type TransactionalSent = z.infer<typeof transactionalSentSchema>;
