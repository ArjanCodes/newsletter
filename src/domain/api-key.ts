import { z } from "@hono/zod-openapi";

/**
 * What a key may do. Each scope stands alone: `write` doesn't include
 * `read`, so a key for a checkout can add people without reading the list.
 * `transactional` opens only `POST /v1/transactional`, in place of `write`.
 */
const scopeSchema = z.enum(["read", "write", "send", "transactional"]);
export type Scope = z.infer<typeof scopeSchema>;

export const newApiKeySchema = z.strictObject({
  name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  scopes: z.array(scopeSchema).min(1),
});
export type NewApiKey = z.infer<typeof newApiKeySchema>;

export interface ApiKey {
  name: string;
  scopes: Scope[];
}
