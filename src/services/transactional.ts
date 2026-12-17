import { type Db, ObjectId } from "mongodb";
import type { EmailSender } from "../adapters/email.ts";
import { Refusal } from "../domain/refusal.ts";
import type {
  TransactionalRequest,
  TransactionalSent,
} from "../domain/transactional.ts";
import { collections, isDuplicateKey, type SendDoc } from "../repo/db.ts";
import { sha256 } from "./hash.ts";
import { getSuppression } from "./suppressions.ts";

/**
 * Sends an email from another app, at once, unless the address is
 * suppressed. A second call with the same idempotency key sends nothing: it
 * answers as the first did, or is refused when its email differs or the
 * first is still on its way. An email SES refused leaves no trace, so trying
 * again sends it. One whose function stopped between SES and the database
 * stays "on its way": whether it went out is unknown, and the caller decides
 * whether to send it again with a new key.
 */
export async function sendTransactional(
  db: Db,
  send: EmailSender,
  apiKey: string,
  { idempotency_key, ...email }: TransactionalRequest,
): Promise<TransactionalSent> {
  const { sends } = collections(db);
  const request_hash = sha256(JSON.stringify(email, Object.keys(email).sort()));
  const claim = {
    kind: "transactional",
    api_key: apiKey,
    ref_id: idempotency_key,
  } as const;

  const earlier = await sends.findOne(claim);
  if (earlier) return answerRetry(earlier, request_hash);
  if (await getSuppression(db, email.to))
    throw new Refusal(
      "suppressed",
      "This address is on the suppression list and can't be emailed",
    );

  const _id = new ObjectId();
  try {
    await sends.insertOne({
      _id,
      ...claim,
      request_hash,
      to_hash: sha256(email.to),
      label: email.label,
      status: "sending",
      created_at: new Date(),
    });
  } catch (error) {
    // Another call with the same key got there first.
    if (!isDuplicateKey(error)) throw error;
    const first = await sends.findOne(claim);
    if (!first) throw error;
    return answerRetry(first, request_hash);
  }

  let ses_message_id: string;
  try {
    ses_message_id = await send({
      to: email.to,
      subject: email.subject,
      text: email.text,
      html: email.html,
      replyTo: email.reply_to,
      label: email.label,
    });
  } catch (error) {
    await sends.deleteOne({ _id });
    throw error;
  }
  const sent_at = new Date();
  await sends.updateOne(
    { _id },
    { $set: { status: "sent", ses_message_id, sent_at } },
  );
  return { id: _id.toHexString(), sent_at: sent_at.toISOString() };
}

function answerRetry(
  earlier: SendDoc,
  request_hash: string,
): TransactionalSent {
  if (earlier.request_hash !== request_hash)
    throw new Refusal(
      "key_reused",
      "This idempotency key was used for a different email",
    );
  if (earlier.status !== "sent" || !earlier.sent_at)
    throw new Refusal(
      "in_progress",
      "The email with this idempotency key is still on its way",
    );
  return {
    id: earlier._id.toHexString(),
    sent_at: earlier.sent_at.toISOString(),
  };
}
