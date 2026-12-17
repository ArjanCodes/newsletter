import { createRoute, z } from "@hono/zod-openapi";
import { Refusal } from "../domain/refusal.ts";
import { emailSchema } from "../domain/subscriber.ts";
import { getSuppression } from "../services/suppressions.ts";
import type { Services } from "./app.ts";
import { requireScope } from "./auth.ts";
import { type Api, body, refusal } from "./openapi.ts";

/** Single emails sent through the API. */
export function emailRoutes(app: Api, { send }: Pick<Services, "send">): void {
  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/test-email",
      summary: "Send a test email to one address",
      description:
        "Needs the `send` scope. The development stage sends only to the SES mailbox simulator: SES refuses other addresses, and the answer is a 500. Production sends to any address.",
      middleware: [requireScope("send")] as const,
      request: { body: body(z.strictObject({ to: emailSchema })) },
      responses: {
        204: { description: "Sent" },
        403: refusal("The key lacks the send scope"),
        409: refusal("The address is on the suppression list"),
      },
    }),
    async (c) => {
      const { to } = c.req.valid("json");
      if (await getSuppression(c.var.db, to))
        throw new Refusal(
          "suppressed",
          "This address is on the suppression list and can't be emailed",
        );
      await send({
        to,
        subject: "A test email from the newsletter",
        label: "test-email",
        text: `This test email was sent through the API with the key "${c.var.apiKey.name}".`,
      });
      return c.body(null, 204);
    },
  );
}
