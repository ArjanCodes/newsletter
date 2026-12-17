export type RefusalCode =
  | "not_found"
  | "already_subscribed"
  | "suppressed"
  | "is_subscriber"
  | "name_taken"
  | "unknown_category"
  | "not_human"
  | "invalid_link"
  | "key_reused"
  | "in_progress";

/** A request the rules of the list don't allow. The message is for the caller. */
export class Refusal extends Error {
  readonly code: RefusalCode;

  constructor(code: RefusalCode, message: string) {
    super(message);
    this.code = code;
  }
}
