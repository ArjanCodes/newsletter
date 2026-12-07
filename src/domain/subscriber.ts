import { z } from "@hono/zod-openapi";

export const emailSchema = z.email().max(254).toLowerCase();
export const idSchema = z.string().regex(/^[0-9a-f]{24}$/);

const statusSchema = z.enum([
  "pending",
  "active",
  "unsubscribed",
  "bounced",
  "complained",
]);
export type SubscriberStatus = z.infer<typeof statusSchema>;

const tagSchema = z.string().trim().min(1).max(100);
const tagsSchema = z.array(tagSchema).max(100).default([]);
const fieldNameSchema = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/);
const fieldValueSchema = z.string().max(1000);

export const subscriberSchema = z
  .object({
    id: idSchema,
    email: z.string(),
    status: statusSchema,
    tags: z.array(z.string()),
    fields: z.record(z.string(), z.string()),
    consent: z.object({ source: z.string() }),
    created_at: z.iso.datetime(),
  })
  .openapi("Subscriber");
export type Subscriber = z.infer<typeof subscriberSchema>;

export const newSubscriberSchema = z.strictObject({
  email: emailSchema,
  tags: tagsSchema,
  fields: z.record(fieldNameSchema, fieldValueSchema).default({}),
  /** Where the person's consent comes from, for example "checkout". */
  source: z.string().trim().min(1).max(100).default("api"),
});
export type NewSubscriber = z.infer<typeof newSubscriberSchema>;

export const subscriberChangesSchema = z.strictObject({
  email: emailSchema.optional(),
  /** Unsubscribing, or subscribing again. Bounces and complaints come from SES. */
  status: z.enum(["active", "unsubscribed"]).optional(),
  /** Merged into the fields there are; `null` removes a field. */
  fields: z.record(fieldNameSchema, fieldValueSchema.nullable()).optional(),
});
export type SubscriberChanges = z.infer<typeof subscriberChangesSchema>;

export const tagChangesSchema = z.strictObject({
  add: tagsSchema,
  remove: tagsSchema,
});
export type TagChanges = z.infer<typeof tagChangesSchema>;

export const subscriberFilterSchema = z.strictObject({
  status: statusSchema.optional(),
  tag: tagSchema.optional(),
  email: emailSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  /** The `next` of the page before. */
  after: idSchema.optional(),
});
export type SubscriberFilter = z.infer<typeof subscriberFilterSchema>;

export const subscriberPageSchema = z.object({
  subscribers: z.array(subscriberSchema),
  next: idSchema.nullable(),
});
export type SubscriberPage = z.infer<typeof subscriberPageSchema>;
