import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";

/**
 * An email to one person. Everything sent so far is transactional: an email
 * someone gets because of something they did. It belongs to no category and
 * carries no unsubscribe link.
 */
export interface Email {
  to: string;
  subject: string;
  text: string;
  /** An HTML part, beside the plain text. */
  html?: string;
  /** Where replies go, in place of the sender's usual address. */
  replyTo?: string;
  /** Where the email comes from: an app (`b2b-portal`) or a kind of email. */
  label: string;
}

/** Sends one email and answers with the ID SES gave it. */
export type EmailSender = (email: Email) => Promise<string>;

/**
 * Sends through SES, from `from` with replies to `replyTo`, with the
 * configuration set of transactional email. That set has no open or click
 * tracking, so links arrive as written. Each email is tagged with its kind
 * and label, for the statistics. Which addresses it may reach is up to the
 * function's role: the development stage's reaches only the SES mailbox
 * simulator.
 */
export function sesSender(
  {
    from,
    replyTo,
    configurationSet,
  }: { from: string; replyTo: string; configurationSet: string },
  client: Pick<SESv2Client, "send"> = new SESv2Client(),
): EmailSender {
  return async (email) => {
    const { MessageId } = await client
      .send(
        new SendEmailCommand({
          FromEmailAddress: from,
          ReplyToAddresses: [email.replyTo ?? replyTo],
          Destination: { ToAddresses: [email.to] },
          Content: {
            Simple: {
              Subject: { Data: email.subject, Charset: "UTF-8" },
              Body: {
                Text: { Data: email.text, Charset: "UTF-8" },
                ...(email.html && {
                  Html: { Data: email.html, Charset: "UTF-8" },
                }),
              },
            },
          },
          ConfigurationSetName: configurationSet,
          EmailTags: [
            { Name: "kind", Value: "transactional" },
            { Name: "label", Value: email.label },
          ],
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
    if (!MessageId) throw new Error("SES answered without a message ID");
    return MessageId;
  };
}
