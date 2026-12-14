// A pact's terms as a change sends them.

import { isBedtimePact } from "./evidence-kinds.ts";
import type { ChangeTerms, CurrentTerms, PactTerms } from "./types.ts";

/**
 * Every term of `pact` as it stands, and its reminders, as the Request change
 * form starts out. Sent as it is, it changes nothing: a change sends all the
 * terms, and an optional one left out is none. The reviewers are sorted by
 * id, so a reviewer's new name doesn't reorder them.
 */
export function termsOf(pact: CurrentTerms & Pick<PactTerms, "reminders">): ChangeTerms {
  const terms = {
    name: pact.name,
    description: pact.description,
    ...(pact.startDate !== null && { startDate: pact.startDate }),
    ...(pact.endDate !== null && { endDate: pact.endDate }),
    penaltyCents: pact.penaltyCents,
    recipientId: pact.recipient.id,
    reviewerIds: pact.reviewers.map((r) => r.id).sort(),
    reminders: pact.reminders,
  };
  if (isBedtimePact(pact)) return { ...terms, schedule: pact.schedule, inBedBy: pact.inBedBy };
  switch (pact.evidenceKind) {
    case "camera":
    case "photo":
      return { ...terms, schedule: pact.schedule, ...(pact.dueBy !== null && { dueBy: pact.dueBy }) };
    case "anki":
      return {
        ...terms,
        schedule: pact.schedule,
        ...(pact.dueBy !== null && { dueBy: pact.dueBy }),
        ankiDeckId: pact.anki.deckId,
      };
  }
}
