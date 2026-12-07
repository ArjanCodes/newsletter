import { type ClientSession, type Db, ObjectId } from "mongodb";
import { Refusal } from "../domain/refusal.ts";
import type {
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
import { refuseSuppressed, suppress } from "./suppressions.ts";

/**
 * Who or what made a change, for the consent log: the name of an API key,
 * for example. Never personal data.
 */
type ConsentMeta = ConsentLogDoc["meta"];

/** Adds someone who agreed to get email. They are active right away. */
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
    consent: { source },
    created_at: new Date(),
  };
  return refuseDuplicate(() =>
    transaction(db, async (session) => {
      await refuseSuppressed(db, doc.email, session);
      await collections(db).subscribers.insertOne(doc, { session });
      await logConsent(db, session, doc._id, "subscribe", { ...meta, source });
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
  { status, tag, email, limit, after }: SubscriberFilter,
): Promise<SubscriberPage> {
  const docs = await collections(db)
    .subscribers.find({
      ...(status && { status }),
      ...(tag && { tags: tag }),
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

/** A change of status is written to the consent log together with it. */
export function changeSubscriber(
  db: Db,
  id: string,
  { fields = {}, ...changes }: SubscriberChanges,
  meta: ConsentMeta,
): Promise<Subscriber> {
  const _id = new ObjectId(id);
  const set: Record<string, string> = { ...changes };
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
      const after = found(
        await subscribers.findOneAndUpdate(
          { _id },
          { $set: set, $unset: unset },
          { session, returnDocument: "after" },
        ),
      );
      const action = consentAction(before.status, after.status);
      if (action) await logConsent(db, session, _id, action, meta);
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
    await logConsent(db, session, _id, "erase", meta);
  });
}

function toSubscriber(doc: SubscriberDoc): Subscriber {
  return {
    id: doc._id.toHexString(),
    email: doc.email,
    status: doc.status,
    tags: doc.tags,
    fields: doc.fields,
    consent: doc.consent,
    created_at: doc.created_at.toISOString(),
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

function consentAction(
  before: SubscriberStatus,
  after: SubscriberStatus,
): ConsentLogDoc["action"] | undefined {
  if (after === before) return undefined;
  if (after === "unsubscribed") return "unsubscribe";
  return before === "pending" ? "confirm" : "resubscribe";
}

async function logConsent(
  db: Db,
  session: ClientSession,
  subscriber_id: ObjectId,
  action: ConsentLogDoc["action"],
  meta: ConsentMeta,
): Promise<void> {
  await collections(db).consentLog.insertOne(
    { _id: new ObjectId(), subscriber_id, action, at: new Date(), meta },
    { session },
  );
}
