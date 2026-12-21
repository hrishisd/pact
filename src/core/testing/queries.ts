// Reads the scenarios share: a command's or query's answer unwrapped, and
// the parts of a pact, Today and the ledgers that tests assert on.

import { termsOf } from "../../shared/terms.ts";
import type { PactChange, Today, TodaySection } from "../../shared/types.ts";
import type { AccountHandle } from "./scenario.ts";

/** `result` when it's `{ ok: true }`; throws its refusal's reason otherwise. */
export function ok<T extends { ok: true } | { ok: false; reason: string }>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error(result.reason);
  return result as Extract<T, { ok: true }>;
}

/** The pact page for `pactId`, as `owner` sees it; throws if it's not found. */
export function pactOf(owner: AccountHandle, pactId: string) {
  return ok(owner.pact(pactId)).pact;
}

/**
 * The pact's terms as they stand, with `change` made, as the Request change
 * form sends them, loaded now. A key set to undefined in `change` removes that term.
 */
export function changed(owner: AccountHandle, pactId: string, change: Partial<PactChange>): PactChange {
  const loaded = termsOf(pactOf(owner, pactId));
  const terms: Record<string, unknown> = { ...loaded, loaded, ...change };
  for (const key of Object.keys(terms)) if (terms[key] === undefined) delete terms[key];
  return terms as unknown as PactChange;
}

/** A Fixed days pact's heat map, a square per day; throws for another schedule's. */
export function heatMapDays(owner: AccountHandle, pactId: string) {
  const { history } = pactOf(owner, pactId);
  if (history.kind !== "fixed-days") throw new Error(`a ${history.kind} heat map`);
  return history.days;
}

/** The occurrence on `date` as a Fixed days pact's heat map shows it, or undefined if that day has none. */
export function dayOn(owner: AccountHandle, pactId: string, date: string) {
  return heatMapDays(owner, pactId).find((day) => day.date === date)?.occurrence;
}

/** How the occurrence on `date` stands on a Fixed days pact's heat map, or undefined if that day has none. */
export function statusOn(owner: AccountHandle, pactId: string, date: string) {
  return dayOn(owner, pactId, date)?.status.kind;
}

type TodayCard = TodaySection["cards"][number];

/** Every card on `today`, in the order shown. */
export function allCards(today: Today): TodayCard[] {
  return today.sections.flatMap((section): TodayCard[] => section.cards);
}

/** The cards of `kind` on the owner's Today, under any heading, in the order shown. */
export function cards<K extends TodayCard["kind"]>(owner: AccountHandle, kind: K) {
  return allCards(owner.today()).filter((card): card is Extract<TodayCard, { kind: K }> => card.kind === kind);
}

/** The cards in the owner's Today section `kind`; none if Today has no such section. */
export function cardsUnder<K extends TodaySection["kind"]>(owner: AccountHandle, kind: K) {
  const sections = owner.today().sections;
  return sections.find((s): s is Extract<TodaySection, { kind: K }> => s.kind === kind)?.cards ?? [];
}

/** The kind of every card on the owner's Today, in the order shown. */
export function cardKinds(owner: AccountHandle): TodayCard["kind"][] {
  return allCards(owner.today()).map((card) => card.kind);
}

/** What the owner owes on their first ledger (by recipient name), or 0 with no ledger. */
export function owed(owner: AccountHandle): number {
  return owner.ledgers()[0]?.owedCents ?? 0;
}

/** Each penalty on the owner's ledgers, oldest first: its day, amount, recipient and pact. */
export function penalties(owner: AccountHandle) {
  return owner
    .ledgers()
    .flatMap((summary) =>
      ok(owner.ledger(summary.recipientId)).ledger.history.flatMap((entry) =>
        entry.kind === "penalty"
          ? [
              {
                date: entry.occurrenceDate,
                cents: entry.amountCents,
                recipient: summary.name,
                pactName: entry.pactName,
              },
            ]
          : [],
      ),
    )
    .sort((a, b) => a.date.localeCompare(b.date, "en-US"));
}

/** The days with a penalty on the owner's ledgers, oldest first: only the pact `pactName`'s, if given. */
export function penaltyDays(owner: AccountHandle, pactName?: string): string[] {
  return penalties(owner)
    .filter((penalty) => pactName === undefined || penalty.pactName === pactName)
    .map((penalty) => penalty.date);
}

/** The history of the owner's first ledger (by recipient name), newest first; throws if they have none. */
export function ledgerHistory(owner: AccountHandle) {
  const [summary] = owner.ledgers();
  if (!summary) throw new Error("no ledger");
  return ok(owner.ledger(summary.recipientId)).ledger.history;
}
