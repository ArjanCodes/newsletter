import { createHash, randomBytes } from "node:crypto";
import type { Db } from "mongodb";
import type { ApiKey, NewApiKey } from "../domain/api-key.ts";
import { Refusal } from "../domain/refusal.ts";
import { collections, isDuplicateKey } from "../repo/db.ts";

// A key is 32 random bytes, so a plain SHA-256 is enough: there is nothing
// to guess, and the lookup on every request stays one indexed read.
function hashKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

/** Makes a key. This is the only time the key itself exists outside its owner. */
export async function createApiKey(
  db: Db,
  { name, scopes }: NewApiKey,
): Promise<ApiKey & { key: string }> {
  const key = `nl_${randomBytes(32).toString("base64url")}`;
  try {
    await collections(db).apiKeys.insertOne({
      _id: hashKey(key),
      name,
      scopes,
      created_at: new Date(),
    });
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    throw new Refusal("name_taken", `There is a key named ${name} already`);
  }
  return { name, scopes, key };
}

/** Whether there was a key with that name. */
export async function revokeApiKey(db: Db, name: string): Promise<boolean> {
  const { deletedCount } = await collections(db).apiKeys.deleteOne({ name });
  return deletedCount === 1;
}

export async function listApiKeys(db: Db) {
  const docs = await collections(db).apiKeys.find().sort({ name: 1 }).toArray();
  return docs.map(({ _id, ...key }) => key);
}

/** The key's name and scopes, if it is a key. Notes that it was used. */
export async function authenticate(
  db: Db,
  key: string,
): Promise<ApiKey | undefined> {
  const doc = await collections(db).apiKeys.findOneAndUpdate(
    { _id: hashKey(key) },
    { $set: { last_used_at: new Date() } },
  );
  return doc ? { name: doc.name, scopes: doc.scopes } : undefined;
}
