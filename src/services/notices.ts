import type { Db } from "mongodb";
import type { Email, EmailSender } from "../adapters/email.ts";
import type { Preferences } from "../domain/preferences.ts";
import type { SubscriberDoc } from "../repo/db.ts";
import { getSuppression } from "./suppressions.ts";

/**
 * The emails that confirm what someone did on the preferences page. The
 * change is made whether or not its email goes out: a failure is logged,
 * without the address, and the answer doesn't change.
 */
async function notify(send: EmailSender, email: Email): Promise<void> {
  try {
    await send(email);
  } catch (error) {
    console.error(`The ${email.label} email didn't go out`, error);
  }
}

/** Confirms a change of the categories someone gets, listing them all. */
export async function confirmPreferences(
  db: Db,
  send: EmailSender,
  { email, categories }: Preferences,
): Promise<void> {
  if (await getSuppression(db, email)) return;
  const gets = categories.filter((category) => category.subscribed);
  await notify(send, {
    to: email,
    subject: "Your email preferences have changed",
    label: "preferences",
    text: [
      gets.length
        ? `You now get these emails from ArjanCodes:\n\n${gets.map(({ name }) => `- ${name}`).join("\n")}`
        : "You now get no emails from ArjanCodes.",
      `If you didn't make this change, change it back with the "Manage your preferences" link at the bottom of any of our emails, or reply to this email.`,
    ].join("\n\n"),
  });
}

/**
 * Whether someone can be told their data was erased: an address that
 * bounced, complained or is suppressed gets nothing. Asked before the
 * erasure, as the erasure puts the address on the suppression list.
 */
export async function canConfirmErasure(
  db: Db,
  subscriber: SubscriberDoc,
): Promise<boolean> {
  return (
    ["active", "unsubscribed"].includes(subscriber.status) &&
    !(await getSuppression(db, subscriber.email))
  );
}

/**
 * Confirms an erasure. The address is used once more, for this email, and
 * kept nowhere.
 */
export function confirmErasure(send: EmailSender, to: string): Promise<void> {
  return notify(send, {
    to,
    subject: "Your data has been deleted",
    label: "erasure",
    text: [
      "We have deleted your address and everything we kept about you, as you asked. You won't get any more emails from us.",
      "To make sure we never add your address again by mistake, we keep a scrambled form of it (a hash) that can't be turned back into the address.",
      "If you want our emails again one day, reply to this email.",
    ].join("\n\n"),
  });
}
