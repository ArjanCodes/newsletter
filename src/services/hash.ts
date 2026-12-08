import { createHash } from "node:crypto";

/** How keys, tokens and suppressed addresses are stored: never as they are. */
export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
