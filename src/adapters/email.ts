/** An email to one person. */
export interface Email {
  to: string;
  subject: string;
  text: string;
}

/** Sends one email. SES behind it comes with the "Sending single emails" item. */
export type EmailSender = (email: Email) => Promise<void>;

/**
 * Sends nothing, until SES is behind the sender. The log says which email
 * wasn't sent, never to whom.
 */
export const notSending: EmailSender = async ({ subject }) => {
  console.warn("Not sent: sending email isn't built yet", { subject });
};
