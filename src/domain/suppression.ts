import { z } from "@hono/zod-openapi";

export const suppressionSchema = z
  .object({
    email: z.string(),
    reason: z.enum(["erased", "manual"]),
    at: z.iso.datetime(),
  })
  .openapi("Suppression");
export type Suppression = z.infer<typeof suppressionSchema>;
