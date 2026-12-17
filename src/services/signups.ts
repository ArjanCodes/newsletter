import { randomBytes } from "node:crypto";
import { type Db, ObjectId } from "mongodb";
import type { EmailSender } from "../adapters/email.ts";
import type { Confirmed, Form } from "../domain/form.ts";
import { Refusal } from "../domain/refusal.ts";
import { collections, isDuplicateKey, transaction } from "../repo/db.ts";
import { sha256 } from "./hash.ts";
import { logConsent } from "./subscribers.ts";
import { getSuppression } from "./suppressions.ts";

/** How long a confirmation link works, in days. */
const LINK_DAYS = 7;
/** A second signup sooner than this sends no second email. */
const RESEND_AFTER = { minutes: 5 };

/**
 * A signup through a form: it waits for the person to confirm, and the
 * confirmation email goes out. Nothing about the list changes yet, and the
 * caller can't tell whether the address is on it or suppressed: a suppressed
 * address, or one that signed up moments ago, gets no email.
 */
export async function requestSignup(
  db: Db,
  form: Form,
  email: string,
  { send, site }: { send: EmailSender; site: string },
): Promise<void> {
  if (await getSuppression(db, email)) return;
  const token = randomBytes(32).toString("base64url");
  const now = Temporal.Now.instant();
  try {
    // An older signup for the same form is replaced, and its link stops
    // working. A recent one stays, and the insert fails on the unique index.
    await collections(db).signups.updateOne(
      {
        email,
        form: form.slug,
        created_at: { $lt: toDate(now.subtract(RESEND_AFTER)) },
      },
      {
        $set: {
          token: sha256(token),
          categories: form.categories,
          tags: form.tags,
          text: form.consent_text,
          created_at: toDate(now),
          expires_at: toDate(now.add({ hours: LINK_DAYS * 24 })),
        },
      },
      { upsert: true },
    );
  } catch (error) {
    if (isDuplicateKey(error)) return;
    throw error;
  }
  try {
    await send({
      to: email,
      subject: "Please confirm your subscription",
      label: "signup",
      text: [
        "Please confirm that you want these emails from ArjanCodes:",
        form.consent_text,
        `Confirm: ${site}/newsletter/confirm#${token}`,
        `The link works for ${LINK_DAYS} days. If you didn't sign up, ignore this email: you won't hear from us again.`,
      ].join("\n\n"),
    });
  } catch (error) {
    // Nobody got the link: without the signup, trying again sends at once.
    await collections(db).signups.deleteOne({ token: sha256(token) });
    throw error;
  }
}

/**
 * Confirms a signup: the person becomes, or stays, an active subscriber with
 * the form's categories and tags added to what they had, and the consent log
 * records what they saw. The link works once.
 */
export function confirmSignup(db: Db, token: string): Promise<Confirmed> {
  const { signups, subscribers } = collections(db);
  return transaction(db, async (session) => {
    const signup = await signups.findOneAndDelete(
      { token: sha256(token), expires_at: { $gt: new Date() } },
      { session },
    );
    if (!signup)
      throw new Refusal(
        "invalid_link",
        "This link has expired or was used already",
      );
    const { email, form, categories, tags, text } = signup;
    if (await getSuppression(db, email, session))
      throw new Refusal(
        "suppressed",
        "This address is on the suppression list and can't be emailed",
      );
    const entry = { meta: { form }, categories, text };
    const before = await subscribers.findOne({ email }, { session });
    if (!before) {
      const _id = new ObjectId();
      await subscribers.insertOne(
        {
          _id,
          email,
          status: "active",
          tags,
          categories,
          fields: {},
          consent: { source: `form:${form}` },
          created_at: new Date(),
        },
        { session },
      );
      await logConsent(db, session, _id, "subscribe", entry);
    } else {
      await subscribers.updateOne(
        { _id: before._id },
        {
          $set: {
            status: "active",
            categories: union(before.categories, categories),
            tags: union(before.tags, tags),
          },
          $unset: { erase_at: "" },
        },
        { session },
      );
      const action = before.status === "active" ? "join" : "resubscribe";
      await logConsent(db, session, before._id, action, entry);
    }
    return { form, categories };
  });
}

/** Sorted, each once, as a subscriber's tags and categories are kept. */
function union(a: string[], b: string[]): string[] {
  return [...new Set([...a, ...b])].sort();
}

function toDate(instant: Temporal.Instant): Date {
  return new Date(instant.epochMilliseconds);
}
