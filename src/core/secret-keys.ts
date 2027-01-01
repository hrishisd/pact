// The keys an account hands to something outside Pact that can't sign in (the
// upload key, the widget key). Pact shows a key once and keeps only its hash.

import { createHash, randomBytes } from "node:crypto";

export function newKey(): string {
  return randomBytes(24).toString("base64url");
}

export function hashOf(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}
