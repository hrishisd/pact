// The id a form makes for the pact or payment it sends, so sending it again
// after the answer was lost makes no second one.

import { useRef } from "react";

/**
 * `idFor(...contents)`: the id to send with `contents`. The same contents
 * (each compared with `Object.is`) as last time get the same id; any other
 * get a new one, so a changed form is never taken for the one sent before.
 */
export function useSendId(): (...contents: unknown[]) => string {
  const last = useRef<{ contents: unknown[]; id: string } | null>(null);
  return (...contents) => {
    if (!last.current?.contents.every((value, i) => Object.is(value, contents[i]))) {
      last.current = { contents, id: randomId() };
    }
    return last.current.id;
  };
}

/** A random UUID. Not `crypto.randomUUID`: a phone on the dev server's http address has none. */
function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8]! & 0x3f) | 0x80; // its variant
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
}
