import { z } from "zod";
import { newApiKeySchema } from "../domain/api-key.ts";
import { database } from "../repo/db.ts";
import {
  createApiKey,
  listApiKeys,
  revokeApiKey,
} from "../services/api-keys.ts";

const requestSchema = z.discriminatedUnion("action", [
  newApiKeySchema.extend({ action: z.literal("create") }),
  z.strictObject({
    action: z.literal("revoke"),
    name: newApiKeySchema.shape.name,
  }),
  z.strictObject({ action: z.literal("list") }),
]);

/**
 * Makes, revokes and lists API keys. It has no address: only someone with
 * AWS credentials that may invoke the function reaches it. `create` answers
 * with the key, once; nothing here logs it.
 */
export async function handler(event: unknown) {
  const request = requestSchema.parse(event);
  const db = await database();
  switch (request.action) {
    case "create":
      return createApiKey(db, request);
    case "revoke":
      return { revoked: await revokeApiKey(db, request.name) };
    case "list":
      return { keys: await listApiKeys(db) };
  }
}
