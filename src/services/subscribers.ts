import { type ClientSession, type Db, ObjectId } from "mongodb";
import { Refusal } from "../domain/refusal.ts";
import type {
  CategoryChanges,
  NewSubscriber,
  Subscriber,
  SubscriberChanges,
  SubscriberFilter,
  SubscriberPage,
  SubscriberStatus,
  TagChanges,
} from "../domain/subscriber.ts";
import {
  type ConsentLogDoc,
  collections,
  isDuplicateKey,
  type SubscriberDoc,
  transaction,
} from "../repo/db.ts";
import { refuseUnknownCategories } from "./categories.ts";
import { refuseSuppressed, suppress } from "./suppressions.ts";

/**
 * Who or what made a change, for the consent log: the name of an API key,
 * for example. Never personal data.
 */
type ConsentMeta = ConsentLogDoc["meta"];

/**
 * Adds someone who agreed to get the given categories of email. They are
 * active right away.
 */
export function addSubscriber(
  db: Db,
  { source, ...input }: NewSubscriber,
  meta: ConsentMeta,
): Promise<Subscriber> {
  const doc: SubscriberDoc = {
    ...input,
    _id: new ObjectId(),
    status: "active",
    tags: [...new Set(input.tags)].sort(),
    categories: [...new Set(input.categories)].sort(),
    consent: { source },
    created_at: new Date(),
  };
  return refuseDuplicate(() =>
    transaction(db, async (session) => {
      await refuseSuppressed(db, doc.email, session);
      await refuseUnknownCategories(db, doc.categories, session);
      await collections(db).subscribers.insertOne(doc, { session });
      await logConsent(db, session, doc._id, "subscribe", {
        meta: { ...meta, source },
        categories: doc.categories,
      });
      return toSubscriber(doc);
    }),
  );
}

export async function getSubscriber(db: Db, id: string): Promise<Subscriber> {
  return toSubscriber(
    found(await collections(db).subscribers.findOne({ _id: new ObjectId(id) })),
  );
}

/** A page of the list, oldest first. */
export async function listSubscribers(
  db: Db,
  { status, tag, category, email, limit, after }: SubscriberFilter,
): Promise<SubscriberPage> {
  const docs = await collections(db)
    .subscribers.find({
      ...(status && { status }),
      ...(tag && { tags: tag }),
      ...(category && { categories: category }),
      ...(email && { email }),
      ...(after && { _id: { $gt: new ObjectId(after) } }),
    })
    .sort({ _id: 1 })
    .limit(limit)
    .toArray();
  const subscribers = docs.map(toSubscriber);
  return {
    subscribers,
    next: (subscribers.length === limit && subscribers.at(-1)?.id) || null,
  };
}

/** How long someone who unsubscribed is kept before MongoDB erases them. */
const RETENTION = { months: 12 };

/**
 * A change of status is written to the consent log together with it.
 * Unsubscribing sets the date the subscriber is erased (by the TTL index on
 * `erase_at`); subscribing again takes it away.
 */
export function changeSubscriber(
  db: Db,
  id: string,
  { fields = {}, ...changes }: SubscriberChanges,
  meta: ConsentMeta,
): Promise<Subscriber> {
  const _id = new ObjectId(id);
  const set: Record<string, string | Date> = { ...changes };
  const unset: Record<string, ""> = {};
  for (const [name, value] of Object.entries(fields)) {
    if (value === null) unset[`fields.${name}`] = "";
    else set[`fields.${name}`] = value;
  }
  const { subscribers } = collections(db);
  return refuseDuplicate(() =>
    transaction(db, async (session) => {
      const before = found(await subscribers.findOne({ _id }, { session }));
      if (changes.email || changes.status === "active")
        await refuseSuppressed(db, changes.email ?? before.email, session);
      const action = consentAction(before.status, changes.status);
      const erase_at = action === "unsubscribe" ? retentionEnd() : undefined;
      const after = found(
        await subscribers.findOneAndUpdate(
          { _id },
          {
            $set: { ...set, ...(erase_at && { erase_at }) },
            $unset: {
              ...unset,
              ...(changes.status === "active" && { erase_at: "" }),
            },
          },
          { session, returnDocument: "after" },
        ),
      );
      if (action)
        await logConsent(db, session, _id, action, { meta, erase_at });
      return toSubscriber(after);
    }),
  );
}

export async function tagSubscriber(
  db: Db,
  id: string,
  { add, remove }: TagChanges,
): Promise<Subscriber> {
  // $literal, so a tag that starts with "$" is a tag and not a field's value.
  const kept = { $setDifference: ["$tags", { $literal: remove }] };
  const tags = { $setUnion: [kept, { $literal: add }] };
  return toSubscriber(
    found(
      await collections(db).subscribers.findOneAndUpdate(
        { _id: new ObjectId(id) },
        [{ $set: { tags: { $sortArray: { input: tags, sortBy: 1 } } } }],
        { returnDocument: "after" },
      ),
    ),
  );
}

/**
 * Joins and leaves categories of email. Each change is a change of consent,
 * so it goes into the log together with it; one that changes nothing doesn't.
 */
export function changeCategories(
  db: Db,
  id: string,
  { join, leave }: CategoryChanges,
  meta: ConsentMeta,
): Promise<Subscriber> {
  const _id = new ObjectId(id);
  const { subscribers } = collections(db);
  return transaction(db, async (session) => {
    const before = found(await subscribers.findOne({ _id }, { session }));
    await refuseUnknownCategories(db, [...join, ...leave], session);
    const joined = [...new Set(join)].filter(
      (slug) => !before.categories.includes(slug),
    );
    const left = before.categories.filter((slug) => leave.includes(slug));
    const categories = [...before.categories, ...joined]
      .filter((slug) => !left.includes(slug))
      .sort();
    await subscribers.updateOne({ _id }, { $set: { categories } }, { session });
    if (joined.length)
      await logConsent(db, session, _id, "join", {
        meta,
        categories: joined.sort(),
      });
    if (left.length)
      await logConsent(db, session, _id, "leave", { meta, categories: left });
    return toSubscriber({ ...before, categories });
  });
}

/**
 * Erases the subscriber. The address stays on the suppression list, as a
 * hash, so that it isn't added again; the consent log keeps its entries,
 * which hold no personal data.
 */
export function removeSubscriber(
  db: Db,
  id: string,
  meta: ConsentMeta,
): Promise<void> {
  const _id = new ObjectId(id);
  return transaction(db, async (session) => {
    const doc = found(
      await collections(db).subscribers.findOneAndDelete({ _id }, { session }),
    );
    await suppress(db, doc.email, "erased", session);
    await logConsent(db, session, _id, "erase", { meta });
  });
}

function toSubscriber(doc: SubscriberDoc): Subscriber {
  return {
    id: doc._id.toHexString(),
    email: doc.email,
    status: doc.status,
    tags: doc.tags,
    categories: doc.categories,
    fields: doc.fields,
    consent: doc.consent,
    created_at: doc.created_at.toISOString(),
    ...(doc.erase_at && { erase_at: doc.erase_at.toISOString() }),
  };
}

function found<T>(doc: T | null): T {
  if (!doc) throw new Refusal("not_found", "There is no such subscriber");
  return doc;
}

async function refuseDuplicate<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    throw new Refusal(
      "already_subscribed",
      "There is a subscriber with this address already",
    );
  }
}

function retentionEnd(): Date {
  const end = Temporal.Now.zonedDateTimeISO("UTC").add(RETENTION);
  return new Date(end.epochMilliseconds);
}

function consentAction(
  before: SubscriberStatus,
  after: SubscriberStatus | undefined,
): ConsentLogDoc["action"] | undefined {
  if (!after || after === before) return undefined;
  if (after === "unsubscribed") return "unsubscribe";
  return before === "pending" ? "confirm" : "resubscribe";
}

async function logConsent(
  db: Db,
  session: ClientSession,
  subscriber_id: ObjectId,
  action: ConsentLogDoc["action"],
  entry: Pick<ConsentLogDoc, "meta" | "categories" | "erase_at">,
): Promise<void> {
  await collections(db).consentLog.insertOne(
    { _id: new ObjectId(), subscriber_id, action, at: new Date(), ...entry },
    { session },
  );
}
