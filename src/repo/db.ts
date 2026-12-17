import {
  type ClientSession,
  type Db,
  MongoClient,
  MongoServerError,
  type ObjectId,
} from "mongodb";
import type { Scope } from "../domain/api-key.ts";
import type { Category } from "../domain/category.ts";
import type { Form } from "../domain/form.ts";
import type { SubscriberStatus } from "../domain/subscriber.ts";
import type { Suppression } from "../domain/suppression.ts";

interface SubscriberDoc {
  _id: ObjectId;
  /** Lowercased. */
  email: string;
  status: SubscriberStatus;
  /** Sorted, each once. */
  tags: string[];
  /** The slugs of the categories they get. Sorted, each once. */
  categories: string[];
  fields: Record<string, string>;
  consent: { source: string };
  created_at: Date;
  /** When MongoDB erases them: set while they are unsubscribed. */
  erase_at?: Date;
}

/**
 * Append-only: the proof of who agreed to what, and when. It outlives the
 * subscriber, so `meta` never holds personal data.
 */
interface ConsentLogDoc {
  _id: ObjectId;
  subscriber_id: ObjectId;
  action:
    | "subscribe"
    | "unsubscribe"
    | "resubscribe"
    | "join"
    | "leave"
    | "erase";
  at: Date;
  /** What was agreed to (subscribe), or joined or left. */
  categories?: string[];
  /** When the subscriber will be erased (unsubscribe). */
  erase_at?: Date;
  /** The consent text the person saw, for a signup through a form. */
  text?: string;
  meta: Record<string, string>;
}

/** An address that must never be emailed, kept only as its SHA-256. */
interface SuppressionDoc {
  _id: string;
  reason: Suppression["reason"];
  at: Date;
}

interface CategoryDoc extends Omit<Category, "slug"> {
  /** The slug. */
  _id: string;
}

interface FormDoc extends Omit<Form, "slug"> {
  /** The slug. */
  _id: string;
}

/**
 * A signup through a form that waits for its confirmation. It holds what the
 * form brought at the time, so the consent log records what the person saw.
 * MongoDB deletes it when it expires.
 */
interface SignupDoc {
  _id: ObjectId;
  /** The SHA-256 of the token in the confirmation link. */
  token: string;
  /** Lowercased. */
  email: string;
  form: string;
  categories: string[];
  tags: string[];
  text: string;
  created_at: Date;
  expires_at: Date;
}

interface ApiKeyDoc {
  /** The SHA-256 of the key. The key itself is stored nowhere. */
  _id: string;
  name: string;
  scopes: Scope[];
  created_at: Date;
  last_used_at?: Date;
}

/**
 * An email that went out, or is going out. For now only transactional email
 * from the API, kept so that a retry sends nothing twice. The address itself
 * isn't kept, only its hash.
 */
interface SendDoc {
  _id: ObjectId;
  kind: "transactional";
  /** The name of the API key that sent it. */
  api_key: string;
  /** The caller's idempotency key, unique for each API key. */
  ref_id: string;
  /** The SHA-256 of the request, to tell a retry from a key used twice. */
  request_hash: string;
  /** The SHA-256 of the address. */
  to_hash: string;
  label: string;
  status: "sending" | "sent";
  created_at: Date;
  ses_message_id?: string;
  sent_at?: Date;
}

export type { ConsentLogDoc, SendDoc, SubscriberDoc };

export function collections(db: Db) {
  return {
    subscribers: db.collection<SubscriberDoc>("subscribers"),
    consentLog: db.collection<ConsentLogDoc>("consent_log"),
    suppressions: db.collection<SuppressionDoc>("suppressions"),
    categories: db.collection<CategoryDoc>("categories"),
    forms: db.collection<FormDoc>("forms"),
    signups: db.collection<SignupDoc>("signups"),
    apiKeys: db.collection<ApiKeyDoc>("api_keys"),
    sends: db.collection<SendDoc>("sends"),
  };
}

export async function ensureIndexes(db: Db): Promise<void> {
  const { subscribers, consentLog, signups, apiKeys, sends } = collections(db);
  await Promise.all([
    subscribers.createIndexes([
      { key: { email: 1 }, unique: true },
      { key: { status: 1, tags: 1 } },
      { key: { status: 1, categories: 1 } },
      // Erases unsubscribers once their retention ends. A plain delete: no
      // suppression, so they can sign up again with a new consent.
      { key: { erase_at: 1 }, expireAfterSeconds: 0 },
    ]),
    consentLog.createIndexes([{ key: { subscriber_id: 1, at: 1 } }]),
    signups.createIndexes([
      { key: { token: 1 }, unique: true },
      // One signup waits per address and form: a second one replaces it.
      { key: { email: 1, form: 1 }, unique: true },
      { key: { expires_at: 1 }, expireAfterSeconds: 0 },
    ]),
    apiKeys.createIndexes([{ key: { name: 1 }, unique: true }]),
    // One email for each idempotency key of an API key.
    sends.createIndexes([
      {
        key: { api_key: 1, ref_id: 1 },
        unique: true,
        partialFilterExpression: { kind: "transactional" },
      },
    ]),
  ]);
}

/** All of `work`'s writes happen, or none of them. Pass the session to each. */
export function transaction<T>(
  db: Db,
  work: (session: ClientSession) => Promise<T>,
): Promise<T> {
  return db.client.withSession((session) => session.withTransaction(work));
}

export function isDuplicateKey(error: unknown): boolean {
  return error instanceof MongoServerError && error.code === 11000;
}

let client: MongoClient | undefined;
let indexed: Promise<void> | undefined;

/**
 * This stage's database, with its indexes in place. The client is made on
 * first use and kept for the life of the function instance, so later
 * invocations reuse its connection. It signs in with the function's AWS role
 * (MONGODB-AWS in the URI): there is no database password.
 */
export async function database(): Promise<Db> {
  client ??= new MongoClient(requiredEnv("MONGODB_URI"), {
    // Fail well inside API Gateway's 30 seconds when the cluster is unreachable.
    serverSelectionTimeoutMS: 5000,
  });
  const db = client.db(requiredEnv("MONGODB_DB"));
  // Once per instance. A failure is tried again by the next invocation.
  indexed ??= ensureIndexes(db).catch((error) => {
    indexed = undefined;
    throw error;
  });
  await indexed;
  return db;
}

export function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Environment variable ${name} is not set`);
  return value;
}
