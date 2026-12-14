import { createHmac, timingSafeEqual } from "node:crypto";
import { type Db, ObjectId } from "mongodb";
import type { Links } from "../domain/preferences.ts";
import { Refusal } from "../domain/refusal.ts";
import { collections, type SubscriberDoc } from "../repo/db.ts";

/** The secret that signs the links, from Parameter Store. */
export type LinkKey = () => Promise<string>;

/**
 * What a link lets its holder do: leave one category, or see and change all
 * of their preferences, which includes erasing their data.
 */
type Purpose =
  | { kind: "unsubscribe"; category: string }
  | { kind: "preferences" };

/**
 * A token for one subscriber and one purpose. It names the subscriber and
 * the category, and is signed together with the subscriber's address, which
 * it doesn't hold: it stops working once they are erased or change their
 * address. It has no end date, as an unsubscribe link in an old email must
 * still work.
 */
async function signToken(
  key: LinkKey,
  subscriber: Pick<SubscriberDoc, "_id" | "email">,
  purpose: Purpose,
): Promise<string> {
  const id = subscriber._id.toHexString();
  const payload =
    purpose.kind === "unsubscribe" ? `u.${id}.${purpose.category}` : `p.${id}`;
  return `${payload}.${await mac(key, payload, subscriber.email)}`;
}

/** The links an email of the given category carries, for one subscriber. */
export async function linksFor(
  key: LinkKey,
  subscriber: Pick<SubscriberDoc, "_id" | "email">,
  category: string,
  { site, api }: { site: string; api: string },
): Promise<Links> {
  const unsubscribe = await signToken(key, subscriber, {
    kind: "unsubscribe",
    category,
  });
  const preferences = await signToken(key, subscriber, { kind: "preferences" });
  return {
    unsubscribe: `${site}/newsletter/unsubscribe#${unsubscribe}`,
    one_click: `${api}/public/u/${unsubscribe}`,
    preferences: `${site}/newsletter/preferences#${preferences}`,
  };
}

/**
 * The subscriber a token is for, and what it lets them do, if it is one of
 * ours, of the kind asked for, and their address is still the one it was
 * signed with. Anything else is the same refusal, so a token tells a
 * stranger nothing.
 */
export async function readToken<K extends Purpose["kind"]>(
  db: Db,
  key: LinkKey,
  token: string,
  kind: K,
): Promise<{
  subscriber: SubscriberDoc;
  purpose: Extract<Purpose, { kind: K }>;
}> {
  const parts = token.split(".");
  const signature = parts.pop();
  const [letter, id, category] = parts;
  const purpose: Purpose | undefined =
    letter === "u" && parts.length === 3 && category
      ? { kind: "unsubscribe", category }
      : letter === "p" && parts.length === 2
        ? { kind: "preferences" }
        : undefined;
  const subscriber =
    purpose?.kind === kind && id && ObjectId.isValid(id) && id.length === 24
      ? await collections(db).subscribers.findOne({ _id: new ObjectId(id) })
      : null;
  if (
    !subscriber ||
    !signature ||
    !same(signature, await mac(key, parts.join("."), subscriber.email))
  )
    throw new Refusal("invalid_link", "This link isn't valid any more");
  return {
    subscriber,
    purpose: purpose as Extract<Purpose, { kind: K }>,
  };
}

async function mac(key: LinkKey, payload: string, email: string) {
  return createHmac("sha256", await key())
    .update(`${payload}\n${email}`)
    .digest("base64url");
}

function same(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}
