import { createRoute, z } from "@hono/zod-openapi";
import { Refusal } from "../domain/refusal.ts";
import { renderEmail, renderWeb } from "../domain/render.ts";
import { emailSchema } from "../domain/subscriber.ts";
import { bodySchema, subjectSchema } from "../domain/transactional.ts";
import { getSuppression } from "../services/suppressions.ts";
import type { Services } from "./app.ts";
import { requireScope } from "./auth.ts";
import { type Api, body, json, refusal } from "./openapi.ts";

const testEmailSchema = z.strictObject({
  to: emailSchema,
  subject: subjectSchema.optional(),
  /** The body in Markdown, rendered as a broadcast is. */
  markdown: bodySchema.optional(),
});

const renderRequestSchema = z
  .strictObject({ markdown: bodySchema })
  .openapi("RenderRequest");

const renderedSchema = z
  .object({
    email: z.object({ html: z.string(), text: z.string() }),
    web: z.object({ html: z.string() }),
  })
  .openapi("Rendered");

/** Single emails sent through the API, and the rendering of Markdown. */
export function emailRoutes(app: Api, { send }: Pick<Services, "send">): void {
  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/test-email",
      summary: "Send a test email to one address",
      description:
        "Needs the `send` scope. With `markdown`, the body is rendered as a broadcast's is, with an HTML and a plain-text part. The development stage sends only to the SES mailbox simulator: SES refuses other addresses, and the answer is a 500. Production sends to any address.",
      middleware: [requireScope("send")] as const,
      request: { body: body(testEmailSchema) },
      responses: {
        204: { description: "Sent" },
        403: refusal("The key lacks the send scope"),
        409: refusal("The address is on the suppression list"),
      },
    }),
    async (c) => {
      const { to, subject, markdown } = c.req.valid("json");
      if (await getSuppression(c.var.db, to))
        throw new Refusal(
          "suppressed",
          "This address is on the suppression list and can't be emailed",
        );
      await send({
        to,
        subject: subject ?? "A test email from the newsletter",
        label: "test-email",
        ...(markdown
          ? renderEmail(markdown)
          : {
              text: `This test email was sent through the API with the key "${c.var.apiKey.name}".`,
            }),
      });
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/render",
      summary: "Render Markdown as an email and as a web page",
      description:
        "Needs the `write` scope. Shows what a source becomes: the email's HTML and plain-text parts, and the HTML of its page in the archive. Besides Markdown, a line `::button[Label](https://…)` is a button.",
      middleware: [requireScope("write")] as const,
      request: { body: body(renderRequestSchema) },
      responses: {
        200: json(renderedSchema, "The source, rendered"),
        403: refusal("The key lacks the write scope"),
      },
    }),
    (c) => {
      const { markdown } = c.req.valid("json");
      return c.json(
        { email: renderEmail(markdown), web: { html: renderWeb(markdown) } },
        200,
      );
    },
  );
}
