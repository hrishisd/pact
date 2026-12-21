// Today: the owner's alerts, the sections each Active pact's card goes in,
// Waiting for approval, and yesterday.

import { addDays, dayCount } from "../shared/calendar.ts";
import { isBedtimeKind } from "../shared/evidence-kinds.ts";
import { isPeriodSchedule, lastDayOf } from "../shared/schedules.ts";
import type {
  AccountId,
  BedtimeKind,
  ConnectionService,
  EvidenceKind,
  LocalDate,
  MissedDetail,
  PeriodProgress,
  PhotoKind,
  Today,
  TodayAlert,
  TodayAnkiCard,
  TodayAutomaticCard,
  TodayBillCard,
  TodayComingUpCard,
  TodayMissedCard,
  TodayNoSleepDataCard,
  TodaySection,
  TodayToDoCard,
  TodayWaitingItem,
} from "../shared/types.ts";
import { localDateOf } from "./calendar.ts";
import { activePactsUsing } from "./connections.ts";
import type { CoreContext } from "./context.ts";
import { coveredSql, excusableUntil, excuseWindowOpensSql, onApprovedVacation } from "./covers.ts";
import { rejectedDayAlerts, rejectedEvidenceAlerts } from "./evidence.ts";
import { rejectedExcuseAlertStandsSql, rejectedExcuseAlerts } from "./excuses.ts";
import { ankiCheckOf, nightDetail, yesterdayEntries } from "./history.ts";
import { billsForToday } from "./money.ts";
import { evidenceDecision, MISSED_THROUGH_REJECTION, occurrenceView, periodProgress } from "./occurrence-state.ts";
import type { Occurrence } from "./occurrences.ts";
import { EXCUSE_WINDOW_MS } from "./pact-rules.ts";
import { activePacts, SERVICE_OF_KIND, type ActivePact } from "./pacts.ts";
import { rejectedVacationAlerts, vacationsOnNow } from "./vacations.ts";
import {
  accountRow,
  ankiDeckMissing,
  ankiDeckName,
  ankiDeckOn,
  connectionProblem,
  lastAnkiCheck,
  mergeByTime,
  occurrencesOf,
  scheduleOf,
  termsOn,
} from "./rows.ts";
import { thread } from "./requests.ts";
import { tripAhead } from "./trips.ts";
import { missedPenaltyCents } from "./verdict.ts";
import { waitingFor } from "./waiting.ts";

export function todayPage(ctx: CoreContext, accountId: AccountId): Today {
  const { timezone } = accountRow(ctx, accountId);
  const { alerts, sections } = todayCards(ctx, accountId, timezone);
  const hasPacts = ctx.db.prepare(`SELECT 1 FROM pact WHERE owner_account_id = ?`).get(accountId) !== undefined;
  // A day on a No sleep data or Missed card isn't repeated under Yesterday.
  const onCards = new Set(
    sections.flatMap((section) =>
      section.kind === "needs-action" ? section.cards.map((card) => `${card.pactId}:${card.occurrenceDate}`) : [],
    ),
  );
  const yesterday = yesterdayEntries(ctx, accountId, timezone).filter(
    (entry) => !onCards.has(`${entry.pactId}:${entry.occurrenceDate}`),
  );
  const date = localDateOf(ctx.clock.now(), timezone);
  const vacations = vacationsOnNow(ctx, accountId, timezone, date);
  return {
    date,
    hasPacts,
    alerts,
    sections,
    waiting: waitingFor(ctx, accountId, {}),
    yesterday,
    ...(vacations.length > 0 && { vacations }),
  };
}

/**
 * Alerts for the owner's items still waiting for a decision whose latest
 * comment is a reviewer's question, with when it was asked.
 */
export function questionAlerts(ctx: CoreContext, ownerId: AccountId): { at: Date; alert: TodayAlert }[] {
  return waitingFor(ctx, ownerId, {}).flatMap((item) => {
    const { comments, waitingOnReply } = thread(ctx, item.id, true);
    const question = comments.at(-1);
    if (!waitingOnReply || !question) return [];
    return [
      {
        at: question.sentAt,
        alert: {
          kind: "reviewer-question",
          item,
          reviewerName: question.authorName,
          question: question.text,
          askedAt: question.sentAt,
        },
      },
    ];
  });
}

/** Today's alerts and sections for the owner, as `todayAlerts` and `todaySections` put them. */
function todayCards(
  ctx: CoreContext,
  ownerId: AccountId,
  timezone: string,
): { alerts: TodayAlert[]; sections: TodaySection[] } {
  const now = ctx.clock.now();
  const bills = billsForToday(ctx, ownerId, now);
  return {
    alerts: todayAlerts(ctx, ownerId, now, bills.alerts),
    sections: todaySections(ctx, ownerId, timezone, now, bills.cards),
  };
}

/**
 * Today's alerts: connection problems while an Active pact is judged from
 * the connection, then `billAlerts`, then occurrences Missed through a
 * rejection, and rejected excuses and vacations, until accepted or excused
 * again, and
 * reviewer questions until the owner replies or the item is decided;
 * newest first.
 */
function todayAlerts(ctx: CoreContext, ownerId: AccountId, now: Date, billAlerts: TodayAlert[]): TodayAlert[] {
  const alerts = [
    ...rejectedEvidenceAlerts(ctx, ownerId),
    ...rejectedDayAlerts(ctx, ownerId),
    ...rejectedExcuseAlerts(ctx, ownerId, now),
    ...rejectedVacationAlerts(ctx, ownerId),
    ...questionAlerts(ctx, ownerId),
  ];
  // A connection matters only while an Active pact is judged from it.
  const problemWith = (service: ConnectionService) =>
    activePactsUsing(ctx, ownerId, service) > 0 ? connectionProblem(ctx, ownerId, service) : null;
  const services = Object.values(SERVICE_OF_KIND).filter((service) => service !== null);
  const connectionAlerts = services.flatMap((service): TodayAlert[] => {
    const status = problemWith(service);
    return status ? [{ kind: "connection", service, status }] : [];
  });
  return [
    ...connectionAlerts,
    ...billAlerts,
    ...mergeByTime(({ at }) => at, "newest-first", alerts).map(({ alert }) => alert),
  ];
}

/**
 * Today's sections, a heading each, empty ones left out. Needs action:
 * bedtime nights past their deadline whose sleep hasn't arrived, then other
 * occurrences judged Missed in the last 48 hours and not accepted. Must do:
 * Anki days, Camera and Photo days due today, periods with no spare days,
 * bills due today, and bedtime nights open now. Could do: everything else
 * open now that still takes evidence today, and bills due later. Coming up:
 * pacts whose first occurrence hasn't opened yet. A pact on a day it isn't
 * due appears in no section.
 */
function todaySections(
  ctx: CoreContext,
  ownerId: AccountId,
  timezone: string,
  now: Date,
  billCards: TodayBillCard[],
): TodaySection[] {
  const toDo: (TodayToDoCard | TodayAnkiCard | TodayBillCard)[] = [];
  const tonightToo: TodayAutomaticCard[] = [];
  const couldDo: (TodayToDoCard | TodayBillCard)[] = [];
  const automatic: TodayAutomaticCard[] = [];
  const noSleepData: TodayNoSleepDataCard[] = [];
  const comingUp: TodayComingUpCard[] = [];
  for (const pact of activePacts(ctx, ownerId)) {
    const placed = pactToday(ctx, ownerId, pact, timezone, now);
    if (placed === null) continue;
    switch (placed.section) {
      case "must-do":
        toDo.push(placed.card);
        break;
      case "could-do":
        couldDo.push(placed.card);
        break;
      case "automatic":
        automatic.push(placed.card);
        break;
      case "no-sleep-data":
        noSleepData.push(placed.card);
        if (placed.tonight) tonightToo.push(placed.tonight);
        break;
      case "coming-up":
        // A first occurrence an approved vacation covers isn't coming up: the owner is off that day.
        if (!onApprovedVacation(ctx, pact.id, placed.card.opensOn)) comingUp.push(placed.card);
        break;
    }
  }
  // A bill is a must on its due day, and can be paid before.
  const today = localDateOf(now, timezone);
  // Its due day is the one its due time ends: a bill due at midnight is due the day before.
  for (const bill of billCards) {
    (localDateOf(new Date(bill.dueAt.getTime() - 1), timezone) <= today ? toDo : couldDo).push(bill);
  }
  // Rows come sorted by name, and the sorts are stable. Due at the same time, a pact's
  // night with last night still waiting comes first, and other nights last.
  const byDueAt = (a: { dueAt: Date }, b: { dueAt: Date }) => a.dueAt.getTime() - b.dueAt.getTime();
  const mustDo = [...tonightToo, ...toDo, ...automatic].sort(byDueAt);
  couldDo.sort(byDueAt);
  noSleepData.sort((a, b) => a.closesAt.getTime() - b.closesAt.getTime());
  comingUp.sort((a, b) => a.opensOn.localeCompare(b.opensOn, "en-US"));
  const totalOf = (cards: { amountCents: number }[]) => cards.reduce((sum, card) => sum + card.amountCents, 0);
  const sections: TodaySection[] = [
    { kind: "needs-action", cards: [...noSleepData, ...recentlyMissed(ctx, ownerId, timezone, now)] },
    { kind: "must-do", cards: mustDo, totalCents: totalOf(mustDo) },
    { kind: "could-do", cards: couldDo, totalCents: totalOf(couldDo) },
    { kind: "coming-up", cards: comingUp },
  ];
  return sections.filter((section) => section.cards.length > 0);
}

/** The Active pact's card on Today and the section it goes in, or null when it has none now. */
function pactToday(
  ctx: CoreContext,
  ownerId: AccountId,
  pact: ActivePact,
  timezone: string,
  now: Date,
): TodayPlacement | null {
  if (isBedtimeKind(pact.evidenceKind)) return bedtimeToday(ctx, ownerId, pact, pact.evidenceKind, timezone, now);
  switch (pact.evidenceKind) {
    case "anki":
      return ankiToday(ctx, ownerId, pact, timezone, now);
    case "camera":
    case "photo":
      return photoToday(ctx, pact, pact.evidenceKind, timezone, now);
  }
}

/**
 * A bedtime pact on Today: Coming up before its first night opens; then
 * last night as a No sleep data card, and tonight as an Automatic one. A night with
 * an excuse filed is under Waiting for approval instead; one on a vacation
 * waiting for approval stays.
 */
function bedtimeToday(
  ctx: CoreContext,
  ownerId: AccountId,
  pact: ActivePact,
  evidenceKind: BedtimeKind,
  timezone: string,
  now: Date,
): TodayPlacement | null {
  const { first, between } = occurrencesOf(ctx, pact.id, timezone);
  if (now.getTime() < first.opensAt.getTime()) {
    return { section: "coming-up", card: comingUpCard(ctx, pact, first) };
  }
  const today = localDateOf(now, timezone);
  // Nights the owner needn't hear about: judged, or with an excuse filed (a waiting vacation keeps them).
  const open = (night: Occurrence) => occurrenceView(ctx, pact.id, night).toDo;
  // After a move west, a night open in the timezone moved from may be dated tomorrow here.
  const nights = between(addDays(today, -2), addDays(today, 1));
  // Tonight: the night open now whose deadline hasn't passed. Past midnight that may be last night's.
  const tonight = nights.find(
    (night) => night.opensAt.getTime() <= now.getTime() && now.getTime() < night.dueAt.getTime() && open(night),
  );
  // Last night: past its deadline, and its sleep hasn't arrived before it closes.
  const lastNight = nights.find(
    (night) => night.dueAt.getTime() <= now.getTime() && now.getTime() < night.closesAt.getTime() && open(night),
  );
  const tonightCard: TodayAutomaticCard | null = tonight
    ? {
        kind: "automatic",
        ...cardOn(ctx, pact, tonight.date),
        editWindowClosesAt: pact.editWindowClosesAt,
        occurrenceDate: tonight.date,
        dueAt: tonight.dueAt,
        inBedBy: termsOn(ctx, pact.id, tonight.date).in_bed_by!,
      }
    : null;
  if (lastNight) {
    return {
      section: "no-sleep-data",
      card: {
        kind: "no-sleep-data",
        ...cardOn(ctx, pact, lastNight.date),
        evidenceKind,
        connectionProblem: connectionProblem(ctx, ownerId, SERVICE_OF_KIND[evidenceKind]!),
        occurrenceDate: lastNight.date,
        closesAt: lastNight.closesAt,
      },
      tonight: tonightCard,
    };
  }
  return tonightCard && { section: "automatic", card: tonightCard };
}

/**
 * An Anki pact on Today: its day open now under Must do until it's judged
 * (Satisfied the moment Pact sees the deck finished) or past its due time,
 * unless an excuse or an approved vacation covers it; Coming up before its
 * first day opens.
 */
function ankiToday(
  ctx: CoreContext,
  ownerId: AccountId,
  pact: ActivePact,
  timezone: string,
  now: Date,
): TodayPlacement | null {
  const { first, openAt } = occurrencesOf(ctx, pact.id, timezone);
  const open = openAt(now);
  if (open) {
    return occurrenceView(ctx, pact.id, open).toDo
      ? { section: "must-do", card: ankiCard(ctx, pact, ownerId, open) }
      : null;
  }
  if (now.getTime() < first.opensAt.getTime()) {
    return { section: "coming-up", card: comingUpCard(ctx, pact, first) };
  }
  return null;
}

/**
 * A Camera or Photo pact on Today: its occurrence open now while it still
 * needs evidence, under Must do when it must be done today (a period with no
 * spare days, or a day due today) and else under Could do; Coming up before
 * its first occurrence opens.
 */
function photoToday(
  ctx: CoreContext,
  pact: ActivePact,
  evidenceKind: PhotoKind,
  timezone: string,
  now: Date,
): TodayPlacement | null {
  const { first, openAt, dayDueAt, timezoneOn } = occurrencesOf(ctx, pact.id, timezone);
  const open = openAt(now);
  if (!open) {
    return now.getTime() < first.opensAt.getTime()
      ? { section: "coming-up", card: comingUpCard(ctx, pact, first) }
      : null;
  }
  // Not the owner's to do: judged while still open (its evidence was rejected, so it's an alert),
  // past its due-by time (Missed, or the next tick judges it), its evidence in, or an excuse filed.
  if (!occurrenceView(ctx, pact.id, open).toDo) return null;
  const { editWindowClosesAt } = pact;
  const { schedule } = pact.terms;
  const pactCard = cardOn(ctx, pact, open.date);
  if (isPeriodSchedule(schedule)) {
    // The day it is where the period opened, which a move since leaves as it was.
    const today = localDateOf(now, timezoneOn(open.date));
    const period = periodToDo(ctx, pact.id, open, today, dayDueAt(today)!, now);
    if (!period) return null;
    const trip = tripAhead(ctx, pact.id, schedule, open.date, today);
    const { target, sessions, waiting } = period.progress;
    const daysLeft = dayCount(today, trip?.doItBy ?? lastDayOf(schedule, open.date));
    const spareDays = daysLeft - (target - sessions - waiting);
    const card: TodayToDoCard = {
      kind: "evidence",
      evidenceKind,
      ...pactCard,
      amountCents: missedPenaltyCents(pactCard.amountCents, target, sessions),
      editWindowClosesAt,
      ...period.card,
      period: { ...period.progress, daysLeft, spareDays },
      ...(trip && { tripAhead: trip }),
    };
    return { section: spareDays > 0 ? "could-do" : "must-do", card };
  }
  // A One-time pact with Submit anytime is open before its deadline's date.
  const dueToday = open.date <= localDateOf(now, timezoneOn(open.date));
  return {
    section: dueToday ? "must-do" : "could-do",
    card: {
      kind: "evidence",
      evidenceKind,
      ...pactCard,
      editWindowClosesAt,
      occurrenceDate: open.date,
      dueAt: open.dueAt,
      dueBy: termsOn(ctx, pact.id, open.date).due_by,
    },
  };
}

/** What every pact card on Today shows: the terms of the occurrence on `date`, the one it's about. */
function cardOn(
  ctx: CoreContext,
  pact: ActivePact,
  date: LocalDate,
): Pick<TodayComingUpCard, "pactId" | "name" | "amountCents"> {
  return { pactId: pact.id, name: pact.name, amountCents: termsOn(ctx, pact.id, date).penalty_cents };
}

/** The pact's Coming up card, until its first occurrence `first` opens. */
function comingUpCard(ctx: CoreContext, pact: ActivePact, first: Occurrence): TodayComingUpCard {
  return {
    kind: "coming-up",
    ...cardOn(ctx, pact, first.date),
    editWindowClosesAt: pact.editWindowClosesAt,
    opensOn: first.date,
    startDate: pact.startDate,
  };
}

/** An Anki pact's open day on Today: its due time, and how the deck stood at the last check. */
function ankiCard(ctx: CoreContext, pact: ActivePact, ownerId: AccountId, open: Occurrence): TodayAnkiCard {
  return {
    kind: "anki",
    ...cardOn(ctx, pact, open.date),
    editWindowClosesAt: pact.editWindowClosesAt,
    occurrenceDate: open.date,
    dueAt: open.dueAt,
    dueBy: termsOn(ctx, pact.id, open.date).due_by,
    deckName: ankiDeckName(ctx, ownerId, ankiDeckOn(ctx, pact.id, open.date)),
    deckMissing: ankiDeckMissing(ctx, ownerId, ankiDeckOn(ctx, pact.id, open.date)),
    lastCheck: lastAnkiCheck(ctx, pact.id, open.date),
  };
}

/**
 * The card of a period that is the owner's to do, as of `now`, when
 * `today` still takes evidence (before `todayDueAt`) and has none; else null.
 */
function periodToDo(
  ctx: CoreContext,
  pactId: string,
  period: Occurrence,
  today: LocalDate,
  todayDueAt: Date,
  now: Date,
): { card: Pick<TodayToDoCard, "occurrenceDate" | "dueAt" | "dueBy">; progress: PeriodProgress } | null {
  if (now.getTime() >= todayDueAt.getTime()) return null;
  if (evidenceDecision(ctx, pactId, today, "day") !== "none") return null;
  const progress = periodProgress(ctx, pactId, period.date);
  const { due_by: dueBy } = termsOn(ctx, pactId, period.date);
  return { card: { occurrenceDate: period.date, dueAt: period.dueAt, dueBy }, progress };
}

/**
 * SQL: an excuse or vacation waiting, or a rejected excuse whose alert
 * stands, hides the miss from Missed: the alert shows the day and files
 * another excuse for it, whether the day was judged before or after the
 * rejection. A rejected vacation doesn't: its alert says until when the day
 * can be excused, and the day's card files the excuse (R3).
 */
const COVER_HIDES_MISS = `(cover.decision IS NULL
  OR (cover.kind = 'excuse' AND EXISTS (SELECT 1 FROM excuse AS rejected
                                        WHERE rejected.id = cover.id AND ${rejectedExcuseAlertStandsSql("rejected")})))`;

/** SQL: when the `occurrence` row's excuse window opens. */
const WINDOW_OPENS = excuseWindowOpensSql("occurrence.pact_id", "occurrence.date", "occurrence.judged_at");

/**
 * The owner's occurrences judged Missed whose excuse window is still open
 * at `now` (48 hours from the judging, or from a vacation's rejection or
 * withdrawal), latest first, but not accepted misses, nor those Missed
 * through a rejection or on a rejected excuse while its alert stands, nor
 * those on an excuse or vacation waiting for approval. Today's day of a
 * Camera or Photo pact with a due-by time is Closed.
 */
function recentlyMissed(ctx: CoreContext, ownerId: AccountId, timezone: string, now: Date): TodayMissedCard[] {
  const today = localDateOf(now, timezone);
  const since = new Date(now.getTime() - EXCUSE_WINDOW_MS);
  const rows = ctx.all<{
    id: string;
    name: string;
    evidence_kind: EvidenceKind;
    schedule: string;
    amount_cents: number;
    date: LocalDate;
    judged_at: string;
    excuse_window_opens: string;
    bedtime_start: string | null;
    bedtime_source: string | null;
    anki_cards_left: number | null;
    anki_checked_at: string | null;
  }>(
    `SELECT pact.id, pact.name, pact.evidence_kind, pact.schedule, penalty.amount_cents, occurrence.date,
              occurrence.judged_at, ${WINDOW_OPENS} AS excuse_window_opens, occurrence.bedtime_start,
              occurrence.bedtime_source, occurrence.anki_cards_left, occurrence.anki_checked_at
       FROM occurrence
       JOIN pact ON pact.id = occurrence.pact_id
       JOIN penalty ON penalty.pact_id = occurrence.pact_id AND penalty.occurrence_date = occurrence.date
       WHERE pact.owner_account_id = ? AND occurrence.outcome = 'missed' AND ${WINDOW_OPENS} > ?
         AND occurrence.miss_accepted_at IS NULL AND NOT ${MISSED_THROUGH_REJECTION}
         AND NOT ${coveredSql("occurrence.pact_id", "occurrence.date", "any", COVER_HIDES_MISS)}
       ORDER BY occurrence.judged_at DESC, pact.name, pact.id`,
    ownerId,
    since.toISOString(),
  );
  return rows.map((row) => {
    const onPeriods = isPeriodSchedule(scheduleOf(row.schedule));
    const dueBy = row.date === today && !onPeriods ? termsOn(ctx, row.id, row.date).due_by : null;
    return {
      kind: "missed",
      pactId: row.id,
      name: row.name,
      amountCents: row.amount_cents,
      occurrenceDate: row.date,
      missedAt: new Date(row.judged_at),
      excusableUntil: excusableUntil(row.excuse_window_opens),
      detail: missedDetail(ctx, row, dueBy, onPeriods),
    };
  });
}

/**
 * What a Missed card's line says beyond its day: Closed at today's due-by
 * time, how far a period got, the Anki check that decided it, or
 * when the owner got into bed.
 */
function missedDetail(
  ctx: CoreContext,
  row: {
    id: string;
    evidence_kind: EvidenceKind;
    date: LocalDate;
    bedtime_start: string | null;
    bedtime_source: string | null;
    anki_cards_left: number | null;
    anki_checked_at: string | null;
  },
  dueBy: string | null,
  onPeriods: boolean,
): MissedDetail | null {
  if (dueBy !== null && row.evidence_kind !== "anki") return { kind: "closed", dueBy };
  if (onPeriods) return { kind: "period", progress: periodProgress(ctx, row.id, row.date) };
  if (row.evidence_kind === "anki") return { kind: "anki", lastCheck: ankiCheckOf(row) };
  if (isBedtimeKind(row.evidence_kind)) return nightDetail(row.bedtime_start, row.bedtime_source);
  return null;
}

/** A pact's card on Today and the section it goes in. */
type TodayPlacement =
  | { section: "must-do"; card: TodayToDoCard | TodayAnkiCard }
  | { section: "could-do"; card: TodayToDoCard }
  | { section: "automatic"; card: TodayAutomaticCard }
  /** With tonight's card, when tonight's deadline is ahead too. */
  | { section: "no-sleep-data"; card: TodayNoSleepDataCard; tonight: TodayAutomaticCard | null }
  | { section: "coming-up"; card: TodayComingUpCard };
