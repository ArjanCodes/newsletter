import { createRoute } from "@hono/zod-openapi";
import {
  transactionalRequestSchema,
  transactionalSentSchema,
} from "../domain/transactional.ts";
import { sendTransactional } from "../services/transactional.ts";
import type { Services } from "./app.ts";
import { type Api, body, json, refusal } from "./openapi.ts";

/** Transactional email from other apps: receipts, course access, sign-in links. */
export function transactionalRoutes(
  app: Api,
  { send }: Pick<Services, "send">,
): void {
  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/transactional",
      summary: "Send a transactional email to one address",
      description:
        "Needs the `transactional` scope, in place of `write`. The email goes out at once, with no unsubscribe link and no open or click tracking. A second call with the same `idempotency_key` sends nothing and answers as the first did.",
      request: { body: body(transactionalRequestSchema) },
      responses: {
        200: json(transactionalSentSchema, "Sent, now or by an earlier call"),
        403: refusal("The key lacks the transactional scope"),
        409: refusal(
          "The address is on the suppression list (`suppressed`), the key was used for a different email (`key_reused`), or the first call with it is still sending (`in_progress`)",
        ),
      },
    }),
    async (c) =>
      c.json(
        await sendTransactional(
          c.var.db,
          send,
          c.var.apiKey.name,
          c.req.valid("json"),
        ),
        200,
      ),
  );
}
