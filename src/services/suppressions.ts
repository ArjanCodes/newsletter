import { createHash } from "node:crypto";
import type { ClientSession, Db } from "mongodb";
import { Refusal } from "../domain/refusal.ts";
import type { Suppression } from "../domain/suppression.ts";
import { collections } from "../repo/db.ts";

/** The key of an address on the suppression list. */
function hashEmail(email: string): string {
  return createHash("sha256").update(email).digest("hex");
}

export async function getSuppression(
  db: Db,
  email: string,
  session?: ClientSession,
): Promise<Suppression | undefined> {
  const doc = await collections(db).suppressions.findOne(
    { _id: hashEmail(email) },
    { session },
  );
  return doc
    ? { email, reason: doc.reason, at: doc.at.toISOString() }
    : undefined;
}

export async function refuseSuppressed(
  db: Db,
  email: string,
  session: ClientSession,
): Promise<void> {
  if (await getSuppression(db, email, session))
    throw new Refusal(
      "suppressed",
      "This address is on the suppression list and can't be emailed",
    );
}

/** Puts an address on the list, or replaces the entry it has. */
export async function suppress(
  db: Db,
  email: string,
  reason: Suppression["reason"],
  session?: ClientSession,
): Promise<Suppression> {
  const at = new Date();
  await collections(db).suppressions.replaceOne(
    { _id: hashEmail(email) },
    { reason, at },
    { upsert: true, session },
  );
  return { email, reason, at: at.toISOString() };
}

/** For an address that isn't a subscriber. A subscriber is removed instead. */
export async function suppressByHand(
  db: Db,
  email: string,
): Promise<Suppression> {
  if (await collections(db).subscribers.findOne({ email }))
    throw new Refusal(
      "is_subscriber",
      "This address is a subscriber: remove the subscriber, which suppresses the address",
    );
  return suppress(db, email, "manual");
}

export async function liftSuppression(db: Db, email: string): Promise<void> {
  const { deletedCount } = await collections(db).suppressions.deleteOne({
    _id: hashEmail(email),
  });
  if (!deletedCount)
    throw new Refusal(
      "not_found",
      "This address is not on the suppression list",
    );
}
