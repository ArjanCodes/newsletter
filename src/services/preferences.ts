import type { ClientSession, Db, ObjectId } from "mongodb";
import type { Preferences, Unsubscribed } from "../domain/preferences.ts";
import { Refusal } from "../domain/refusal.ts";
import {
  type ConsentLogDoc,
  collections,
  type SubscriberDoc,
  transaction,
} from "../repo/db.ts";
import { listCategories, refuseUnknownCategories } from "./categories.ts";
import { logConsent, retentionEnd } from "./subscribers.ts";
import { refuseSuppressed } from "./suppressions.ts";

type ConsentMeta = ConsentLogDoc["meta"];

/** Every category, and whether the subscriber gets it now. */
export async function getPreferences(
  db: Db,
  subscriber: SubscriberDoc,
): Promise<Preferences> {
  const gets = getting(subscriber);
  const categories = await listCategories(db);
  return {
    email: subscriber.email,
    categories: categories.map(({ slug, name, description }) => ({
      slug,
      name,
      description,
      subscribed: gets.includes(slug),
    })),
  };
}

/**
 * Sets the categories someone gets, from the preferences page, and says
 * whether that changed anything.
 */
export async function choosePreferences(
  db: Db,
  id: ObjectId,
  wanted: string[],
  meta: ConsentMeta,
): Promise<{ preferences: Preferences; changed: boolean }> {
  const { before, after } = await transaction(db, async (session) => {
    await refuseUnknownCategories(db, wanted, session);
    const before = await load(db, id, session);
    return {
      before,
      after: await setCategories(db, session, before, wanted, meta),
    };
  });
  return {
    preferences: await getPreferences(db, after),
    // setCategories gives back the same subscriber when nothing changed.
    changed: after !== before,
  };
}

/** Leaves one category: what an unsubscribe link does. */
export async function leaveCategory(
  db: Db,
  id: ObjectId,
  category: string,
  meta: ConsentMeta,
): Promise<Unsubscribed> {
  await transaction(db, async (session) => {
    const before = await load(db, id, session);
    const wanted = getting(before).filter((slug) => slug !== category);
    await setCategories(db, session, before, wanted, meta);
  });
  const known = await collections(db).categories.findOne({ _id: category });
  return { category: { slug: category, name: known?.name ?? category } };
}

/**
 * The categories someone gets, all of them, with each change in the consent
 * log. None left is unsubscribing from everything: the status changes and
 * the categories stay as they were, as when they unsubscribe through the
 * API. Choosing some while unsubscribed is subscribing again, with those.
 */
async function setCategories(
  db: Db,
  session: ClientSession,
  before: SubscriberDoc,
  chosen: string[],
  meta: ConsentMeta,
): Promise<SubscriberDoc> {
  const { subscribers } = collections(db);
  const _id = before._id;
  const wanted = [...new Set(chosen)].sort();
  const active = before.status === "active";

  if (!wanted.length) {
    if (!active) return before;
    const erase_at = retentionEnd();
    await subscribers.updateOne(
      { _id },
      { $set: { status: "unsubscribed", erase_at } },
      { session },
    );
    await logConsent(db, session, _id, "unsubscribe", { meta, erase_at });
    return { ...before, status: "unsubscribed", erase_at };
  }

  if (!active) {
    if (before.status !== "unsubscribed")
      throw new Refusal(
        "suppressed",
        "This address bounced or complained and can't be emailed",
      );
    await refuseSuppressed(db, before.email, session);
    await subscribers.updateOne(
      { _id },
      {
        $set: { status: "active", categories: wanted },
        $unset: { erase_at: "" },
      },
      { session },
    );
    await logConsent(db, session, _id, "resubscribe", {
      meta,
      categories: wanted,
    });
    const { erase_at: _, ...rest } = before;
    return { ...rest, status: "active", categories: wanted };
  }

  const joined = wanted.filter((slug) => !before.categories.includes(slug));
  const left = before.categories.filter((slug) => !wanted.includes(slug));
  if (!joined.length && !left.length) return before;
  await subscribers.updateOne(
    { _id },
    { $set: { categories: wanted } },
    { session },
  );
  if (joined.length)
    await logConsent(db, session, _id, "join", { meta, categories: joined });
  if (left.length)
    await logConsent(db, session, _id, "leave", { meta, categories: left });
  return { ...before, categories: wanted };
}

/** The categories someone gets now: none unless they are active. */
function getting(subscriber: SubscriberDoc): string[] {
  return subscriber.status === "active" ? subscriber.categories : [];
}

async function load(
  db: Db,
  _id: ObjectId,
  session: ClientSession,
): Promise<SubscriberDoc> {
  const doc = await collections(db).subscribers.findOne({ _id }, { session });
  // Erased between reading the link and the change.
  if (!doc) throw new Refusal("invalid_link", "This link isn't valid any more");
  return doc;
}
