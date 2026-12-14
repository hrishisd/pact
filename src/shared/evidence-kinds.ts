// What an evidence kind says about its pacts, for the core and the client alike.

import { BEDTIME_KINDS, PHOTO_KINDS, type BedtimeKind, type EvidenceKind, type PhotoKind } from "./types.ts";

/**
 * Whether pacts of `kind` are bedtime pacts: Fixed days nights with an
 * in-bed-by time, judged from the owner's sleep rather than submitted
 * evidence. Not whether they need the Oura connection: that's the kind's
 * service (`SERVICE_OF_KIND`, pacts.ts).
 */
export function isBedtimeKind(kind: EvidenceKind): kind is BedtimeKind {
  return (BEDTIME_KINDS as readonly EvidenceKind[]).includes(kind);
}

/** `isBedtimeKind` for something carrying its evidence kind, such as a pact's terms: narrows it to its bedtime form. */
export function isBedtimePact<T extends { evidenceKind: EvidenceKind }>(
  pact: T,
): pact is Extract<T, { evidenceKind: BedtimeKind }> {
  return isBedtimeKind(pact.evidenceKind);
}

/**
 * Whether pacts of `kind` are photo pacts, Camera or Photo: the owner submits
 * a photo for a reviewer to check, on any schedule. The two follow the same
 * rules; only how the Today row picks the photo differs.
 */
export function isPhotoKind(kind: EvidenceKind): kind is PhotoKind {
  return (PHOTO_KINDS as readonly EvidenceKind[]).includes(kind);
}
