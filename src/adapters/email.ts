import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";

/** An email to one person. */
export interface Email {
  to: string;
  subject: string;
  text: string;
}

/** Sends one email. */
export type EmailSender = (email: Email) => Promise<void>;

/**
 * Sends through SES, from `from` with replies to `replyTo`. Which addresses
 * it may reach is up to the function's role: the development stage's reaches
 * only the mailbox simulator and the test addresses.
 */
export function sesSender(
  { from, replyTo }: { from: string; replyTo: string },
  client: Pick<SESv2Client, "send"> = new SESv2Client(),
): EmailSender {
  return async ({ to, subject, text }) => {
    await client
      .send(
        new SendEmailCommand({
          FromEmailAddress: from,
          ReplyToAddresses: [replyTo],
          Destination: { ToAddresses: [to] },
          Content: {
            Simple: {
              Subject: { Data: subject, Charset: "UTF-8" },
              Body: { Text: { Data: text, Charset: "UTF-8" } },
            },
          },
        }),
      )
      .catch((error) => {
        // SES's message can name the recipient, and the error ends up in the
        // log: keep only what says what went wrong.
        const { name, $metadata } = error ?? {};
        throw new Error(
          `SES didn't send the email: ${name} (request ${$metadata?.requestId})`,
        );
      });
  };
}
