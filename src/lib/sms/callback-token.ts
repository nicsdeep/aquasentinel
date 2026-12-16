import { timingSafeEqual } from "node:crypto";

/** Africa's Talking does not sign its callbacks, so their URLs carry a private token; compared in constant time. */
export function sameToken(given: string | null, expected: string) {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
