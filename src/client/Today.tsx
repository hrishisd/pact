// The Today tab: alerts, then one-line rows under headings (Needs action,
// Due today, This week, the later periods, Coming up), then what's waiting
// for approval, then Yesterday: how each pact due yesterday did. Each row
// leads with what a miss would cost, and has one action. Evidence is
// submitted inline on a row; an excuse is filed in the File excuse sheet,
// opened from a Needs action row or an alert; a payment is recorded in the
// Record a payment sheet, opened from a bill's row or an overdue alert.
// During an approved vacation, its banner comes after the alerts, and the
// pacts it covers are gone from the rows.
//
// A bedtime night whose sleep hasn't arrived yet comes first, as No Oura data
// or No Apple Health data. While an Oura night's row is on screen, Today
// checks Oura now: when it opens, when the app comes back to the foreground,
// and every 30 seconds. Pact can't reach an iPhone, so an Apple Health
// night's row has Sync now, which runs the Pact Health Shortcut, and Today
// loads again when the app comes back to the foreground. While an Anki day not
// judged yet is on screen, Today checks AnkiWeb now when it opens and when the
// app comes back to the foreground, so a deck just finished and synced clears.

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { API_PATHS, RUN_PACT_HEALTH_URL, type Json } from "../shared/api.ts";
import {
  MAX_EVIDENCE_PHOTOS,
  type AcceptExcuseRejectionResult,
  type AcceptMissRefusal,
  type AcceptVacationRejectionResult,
  type CheckNowResult,
  type ConnectionService,
  type LedgerSummary,
  type Refusal,
  type SubmitEvidenceRefusal,
  type TodayAlert,
  type TodayAnkiCard,
  type TodayAutomaticCard,
  type TodayBillCard,
  type TodayComingUpCard,
  type TodayMissedCard,
  type TodayNoSleepDataCard,
  type TodaySection,
  type TodayToDoCard,
  type TodayWaitingItem,
  type LocalDate,
  type PeriodKind,
  type PeriodProgress,
  type PhotoKind,
} from "../shared/types.ts";
import { addDays, dayCount } from "../shared/calendar.ts";
import { AnkiConnectionAlert, AnkiDeckMissing } from "./anki.tsx";
import { AppleHealthConnectionAlert, useReloadOnReturn } from "./apple-health.tsx";
import { BEDTIME_TEXT, inBedText } from "./bedtime-text.ts";
import { api, failureText, uploadFailureText } from "./api.ts";
import {
  ankiMissText,
  clockText,
  dateIn,
  dueDayOf,
  dateSpan,
  dateUnlessToday,
  excusableText,
  fileExcuseLabel,
  formatDate,
  formatDay,
  formatDueAt,
  listNames,
  minutesLeft,
  money,
  NIGHT_CLOSES_TEXT,
  periodName,
  thisPeriod,
  timeLeft,
} from "./format.ts";
import { datesText } from "./excuse-days.tsx";
import { firstName, plural } from "./vacation-text.ts";
import { ExcuseSheet } from "./ExcuseSheet.tsx";
import { Yesterday } from "./history.tsx";
import { AutoIcon, CameraIcon, PhotoIcon } from "./icons.tsx";
import { openItem, WaitingItemRow, type ItemOpeners } from "./item-page.tsx";
import { usePhotoPicks } from "./photos.ts";
import { VacationBanner } from "./VacationBanner.tsx";
import { OuraConnectionAlert, ouraResultText, takeOuraResult } from "./oura.tsx";
import { RecordPaymentSheet } from "./RecordPayment.tsx";
import { onComingBack } from "./coming-back.ts";
import { useRefresh } from "./pull-to-refresh.tsx";
import { EditWindowChip, Empty, Loaded, loadedData, useLoad, useNow, useSend } from "./ui.tsx";

/** What the File excuse sheet is open on: a pact, and the day it was opened from (none for the pact-page form). */
interface ExcuseTarget {
  pactId: string;
  pactName: string;
  day?: string;
}

/** Opens the File excuse sheet. */
type OnFileExcuse = (target: ExcuseTarget) => void;

/** File excuse from a card or alert about one of a pact's days: the sheet opens on that day. */
function excuseTargetFor(about: { pactId: string; name: string; occurrenceDate: string }): ExcuseTarget {
  return { pactId: about.pactId, pactName: about.name, day: about.occurrenceDate };
}

export function Today({
  timezone,
  onDate,
  onOpenPact,
  onOpenLedger,
  openers,
  onCreate,
  onInvite,
}: {
  /** The profile's timezone, for when bills and days are due and when AnkiWeb was checked. */
  timezone: string;
  /** Hears the day the cards shown are for, once loaded (null before), for the header. */
  onDate?: (date: LocalDate | null) => void;
  onOpenPact: (id: string, name: string) => void;
  onOpenLedger: (recipientId: string, name: string) => void;
  /** Each kind's own page: a waiting row or a reviewer's question opens its item's. */
  openers: ItemOpeners;
  onCreate: () => void;
  onInvite: () => void;
}) {
  const { state, reload } = useLoad(api.today, API_PATHS.today);
  const today = loadedData(state);
  const date = today?.date ?? null;
  // Before the browser paints, so the header's day turns with the cards.
  useLayoutEffect(() => onDate?.(date), [date, onDate]);
  const now = useNow();
  const [excusing, setExcusing] = useState<ExcuseTarget | null>(null);
  // Back from reconnecting Oura: say so if it didn't work.
  const [ouraError] = useState(() => ouraResultText(takeOuraResult()));
  const brokenConnection = (service: ConnectionService) =>
    today?.alerts.some((alert) => alert.kind === "connection" && alert.service === service) ?? false;
  const ouraConnectionProblem = brokenConnection("oura");
  const ankiConnectionProblem = brokenConnection("anki");
  const waitingOn = (kind: Json<TodayNoSleepDataCard>["evidenceKind"]) =>
    today?.sections.some(
      (section) => section.kind === "no-sleep-data" && section.cards.some((card) => card.evidenceKind === kind),
    ) ?? false;
  // Checking can't help while the connection is broken.
  const oura = useCheckNow(!ouraConnectionProblem && waitingOn("oura"), api.checkOura, reload, CHECK_OURA_EVERY_MS);
  const anki = useCheckNow(
    !ankiConnectionProblem &&
      (today?.sections.some((section) => section.kind === "to-do" && section.cards.some((c) => c.kind === "anki")) ??
        false),
    api.checkAnki,
    reload,
    null,
  );
  // Back from Shortcuts after Sync now: the upload may have judged the night.
  useReloadOnReturn(waitingOn("apple_health"), reload);
  // A refresh checks Oura and AnkiWeb whatever cards show (the core asks only
  // about nights and days still waiting), then reloads Today.
  useRefresh(async ({ pulled, quiet }) => {
    await Promise.all([ouraConnectionProblem || oura.join(pulled), ankiConnectionProblem || anki.join(pulled)]);
    return reload({ quiet });
  });
  // A waiting row or a reviewer's question opens the page of the item it's about.
  const open = (item: Json<TodayWaitingItem>) => openItem(item, openers);

  // A failed reload keeps the cards shown, with what failed above them.
  return (
    <Loaded state={state} what="Today">
      {(today) =>
        // Story 4: a new user's first screen says what to do next.
        !today.hasPacts ? (
          <Empty title="Welcome to Pact" body="Invite a friend to review your pacts, then create your first pact.">
            <div className="row2">
              <button className="btn primary" onClick={onInvite}>
                Invite a friend
              </button>
              <button className="btn" onClick={onCreate}>
                Create a pact
              </button>
            </div>
          </Empty>
        ) : (
          <>
            {today.alerts.length === 0 && today.sections.length === 0 && !today.vacations && (
              <Empty
                title="Nothing to do right now"
                body="When one of your pacts needs something from you, it shows up here."
              />
            )}
            {today.alerts.map((alert) => (
              <Alert
                key={alertKey(alert)}
                alert={alert}
                timezone={timezone}
                now={now}
                ouraError={ouraError}
                onFileExcuse={setExcusing}
                onOpenItem={open}
                onChanged={reload}
              />
            ))}
            {today.vacations?.map((vacation) => (
              <VacationBanner key={vacation.id} vacation={vacation} />
            ))}
            {headings(today.sections, today.date, timezone).map((heading) => (
              <HeadingSection key={heading.title} heading={heading}>
                {heading.items.map((item) => (
                  <Item
                    key={itemKey(item)}
                    item={item}
                    timezone={timezone}
                    now={now}
                    oura={oura}
                    anki={anki}
                    onOpenPact={onOpenPact}
                    onOpenLedger={onOpenLedger}
                    onFileExcuse={setExcusing}
                    onChanged={reload}
                  />
                ))}
              </HeadingSection>
            ))}
            {today.waiting.length > 0 && <Waiting items={today.waiting} onOpenItem={open} />}
            <Yesterday entries={today.yesterday} timezone={timezone} now={now} onOpenPact={onOpenPact} />
            {excusing && (
              <ExcuseSheet
                pactId={excusing.pactId}
                pactName={excusing.pactName}
                timezone={timezone}
                {...(excusing.day !== undefined && { day: excusing.day })}
                onClose={() => setExcusing(null)}
                onFiled={() => {
                  setExcusing(null);
                  reload();
                }}
              />
            )}
          </>
        )
      }
    </Loaded>
  );
}

/** Each alert's React key: one per rejected occurrence, rejected excuse or vacation, or recipient overdue. */
function alertKey(alert: Json<TodayAlert>): string {
  switch (alert.kind) {
    case "evidence-rejected":
      return `evidence:${alert.pactId}:${alert.occurrenceDate}`;
    case "excuse-rejected":
      return `excuse:${alert.excuseId}`;
    case "vacation-rejected":
      return `vacation:${alert.vacationId}`;
    case "bill-overdue":
      return `overdue:${alert.recipientId}`;
    case "reviewer-question":
      return `question:${alert.item.id}`;
    case "connection":
      return alert.service;
  }
}

/** Under a card, after a check a pull sent or joined couldn't reach the service. */
const UNREACHED_TEXT: Record<Exclude<ConnectionService, "apple_health">, string> = {
  oura: "Couldn't reach Oura. Pact will try again.",
  anki: "Couldn't reach AnkiWeb. Pact will try again.",
};

/** How often Today checks Oura while a No Oura data card is on screen. */
const CHECK_OURA_EVERY_MS = 30_000;

/** Where a check of Oura or AnkiWeb stands, for its card. */
interface CheckState {
  /** A check is running now. */
  checking: boolean;
  /** A check sent by a pull couldn't reach the service, and no check since has answered ok. */
  unreachable: boolean;
}

/**
 * While `active` (a No Oura data card, or an Anki day not judged, is on
 * screen), checks now at once, whenever the app comes back to the
 * foreground, unless Today is due a refresh then, which checks instead
 * (`onComingBack`, coming-back.ts), and every `everyMs` while it's in front,
 * if set; then `onChecked` reloads Today. `join` checks now whatever is on
 * screen, joining a check already running, and leaves the reload to Today's
 * refresh. One check runs at a time; the core ignores checks that come too
 * fast. Only a check a pull (`join(true)`) sent or joined shows that the
 * service couldn't be reached; any check that answers ok clears it.
 */
function useCheckNow(
  active: boolean,
  checkNow: () => Promise<CheckNowResult>,
  onChecked: () => void,
  everyMs: number | null,
): CheckState & { join: (pulled: boolean) => Promise<void> } {
  const [checking, setChecking] = useState(false);
  const [unreachable, setUnreachable] = useState(false);
  const running = useRef<Promise<CheckNowResult | null> | null>(null);
  const checked = useRef(onChecked);
  checked.current = onChecked;
  // A check that didn't reach Pact answers null: the reload says so, not the card.
  const send = useCallback(() => {
    if (running.current) return running.current;
    setChecking(true);
    const sent = checkNow()
      .catch(() => null)
      .then((result) => {
        running.current = null;
        setChecking(false);
        if (result?.ok) setUnreachable(false);
        return result;
      });
    running.current = sent;
    return sent;
  }, [checkNow]);
  const check = useCallback(() => {
    if (running.current || document.visibilityState === "hidden") return;
    void send().then(() => checked.current());
  }, [send]);
  const join = useCallback(
    async (pulled: boolean) => {
      const result = await send();
      if (pulled && result && !result.ok) setUnreachable(true);
    },
    [send],
  );
  useEffect(() => {
    if (!active) return;
    check();
    const timer = everyMs === null ? undefined : window.setInterval(check, everyMs);
    const stopListening = onComingBack(check);
    return () => {
      window.clearInterval(timer);
      stopListening();
    };
  }, [active, check, everyMs]);
  return { checking, unreachable, join };
}

/** One pact or bill on Today, from the core's sections, before it goes under a heading. */
type TodayItem =
  | { kind: "no-sleep-data"; card: Json<TodayNoSleepDataCard> }
  | { kind: "missed"; card: Json<TodayMissedCard> }
  | { kind: "to-do"; card: Json<TodayToDoCard | TodayAnkiCard | TodayBillCard> }
  | { kind: "automatic"; card: Json<TodayAutomaticCard> }
  | { kind: "coming-up"; card: Json<TodayComingUpCard> };

/** A heading on Today and its rows; `total` adds up the rows' amounts beside the title. */
interface Heading {
  title: string;
  items: TodayItem[];
  total: boolean;
  /** Needs action: drawn in red. */
  hot?: true;
}

/**
 * The core's sections under Today's headings, empty ones left out. Needs
 * action: No sleep data nights, then Missed days. Due today: what is due
 * today, and tonight's bedtime, soonest first. This week: what else is due
 * in the next 7 days, such as Weekly count weeks and Every 2 weeks and Once
 * a month periods in their last 7 days. Then the later section, with
 * anything due after that, under its title, and Coming up.
 */
function headings(sections: Json<TodaySection>[], date: LocalDate, timezone: string): Heading[] {
  const needsAction: TodayItem[] = [];
  const dueToday: Extract<TodayItem, { kind: "to-do" | "automatic" }>[] = [];
  const thisWeek: TodayItem[] = [];
  const later: Json<TodayToDoCard | TodayAnkiCard | TodayBillCard>[] = [];
  const comingUp: TodayItem[] = [];
  const weekEnds = addDays(date, 6);
  for (const section of sections) {
    switch (section.kind) {
      case "no-sleep-data":
        for (const card of section.cards) {
          needsAction.push({ kind: section.kind, card });
          // Tonight's deadline rides on last night's card: it's due today all the same.
          if (card.tonight) {
            const { name, pactId, penaltyCents } = card;
            dueToday.push({
              kind: "automatic",
              card: { name, pactId, penaltyCents, editWindowClosesAt: null, ...card.tonight },
            });
          }
        }
        break;
      case "missed":
        needsAction.push(...section.cards.map((card) => ({ kind: section.kind, card })));
        break;
      case "to-do":
        for (const card of section.cards) {
          const day = dueDay(card);
          if (day <= date) dueToday.push({ kind: "to-do", card });
          else if (day <= weekEnds) thisWeek.push({ kind: "to-do", card });
          else later.push(card);
        }
        break;
      case "automatic":
        dueToday.push(...section.cards.map((card) => ({ kind: section.kind, card })));
        break;
      case "later":
        later.push(...section.cards);
        break;
      case "coming-up":
        comingUp.push(...section.cards.map((card) => ({ kind: section.kind, card })));
        break;
    }
  }
  // The sort is stable, and each section comes soonest first.
  dueToday.sort((a, b) => Date.parse(a.card.dueAt) - Date.parse(b.card.dueAt));
  const all: Heading[] = [
    { title: "Needs action", items: needsAction, total: false, hot: true },
    { title: "Due today", items: dueToday, total: true },
    { title: "This week", items: thisWeek, total: true },
    { title: laterTitle(later), items: later.map((card) => ({ kind: "to-do", card })), total: true },
    { title: "Coming up", items: comingUp, total: false },
  ];
  return all.filter((heading) => heading.items.length > 0);

  /** The day a To do card is due by: an Anki day's own, a period's last day (or the day before a trip ahead), a bill's due day. */
  function dueDay(card: Json<TodayToDoCard | TodayAnkiCard | TodayBillCard>): LocalDate {
    if (card.kind === "anki" || (card.kind === "evidence" && !card.period)) return card.occurrenceDate;
    if (card.kind === "evidence" && card.tripAhead) return card.tripAhead.doItBy;
    return dueDayOf(card.dueAt, timezone);
  }
}

/** What a row's left column says: what a miss would cost now, or a bill's amount. */
function amountOf(item: TodayItem): number {
  if (item.kind !== "to-do") return item.card.penaltyCents;
  switch (item.card.kind) {
    case "bill":
      return item.card.amountCents;
    case "evidence":
      return item.card.penaltyIfMissedCents;
    case "anki":
      return item.card.penaltyCents;
  }
}

/** Each row's React key. */
function itemKey(item: TodayItem): string {
  switch (item.kind) {
    case "to-do":
      return item.card.kind === "bill" ? `bill:${item.card.recipientId}` : `${item.card.kind}:${item.card.pactId}`;
    case "no-sleep-data":
    case "missed":
      return `${item.kind}:${item.card.pactId}:${item.card.occurrenceDate}`;
    case "automatic":
    case "coming-up":
      return `${item.kind}:${item.card.pactId}`;
  }
}

/** A heading and its rows in one list. The heading names the region, for screen readers. */
function HeadingSection({ heading, children }: { heading: Heading; children: ReactNode }) {
  const id = useId();
  return (
    <section className="stack" aria-labelledby={id}>
      <div className="label spread">
        <span id={id}>{heading.title}</span>
        {heading.total && <span>{money(heading.items.reduce((sum, item) => sum + amountOf(item), 0))}</span>}
      </div>
      <div className={heading.hot ? "tlist hot" : "tlist"}>{children}</div>
    </section>
  );
}

function Item({
  item,
  timezone,
  now,
  oura,
  anki,
  onOpenPact,
  onOpenLedger,
  onFileExcuse,
  onChanged,
}: {
  item: TodayItem;
  timezone: string;
  now: number;
  /** Where the check of Oura stands. */
  oura: CheckState;
  /** Where the check of AnkiWeb stands. */
  anki: CheckState;
  onOpenPact: (id: string, name: string) => void;
  onOpenLedger: (recipientId: string, name: string) => void;
  onFileExcuse: OnFileExcuse;
  /** After evidence is submitted, a miss is taken or a payment recorded: Today reloads. */
  onChanged: () => void;
}) {
  const amountCents = amountOf(item);
  const openPact = (card: { pactId: string; name: string }) => () => onOpenPact(card.pactId, card.name);
  switch (item.kind) {
    case "no-sleep-data":
      return (
        <NoSleepDataRow
          card={item.card}
          amountCents={amountCents}
          now={now}
          check={oura}
          onOpen={openPact(item.card)}
          onFileExcuse={() => onFileExcuse(excuseTargetFor(item.card))}
        />
      );
    case "missed":
      return (
        <TodayRow
          amountCents={amountCents}
          now={now}
          name={item.card.name}
          chip={<span className="chip c-missed">{item.card.detail?.kind === "closed" ? "Closed" : "Missed"}</span>}
          line={<div className="meta">{missedLine(item.card, timezone)}</div>}
          actions={
            <MissedActions
              pactId={item.card.pactId}
              occurrenceDate={item.card.occurrenceDate}
              excusableUntil={item.card.excusableUntil}
              now={now}
              onFileExcuse={() => onFileExcuse(excuseTargetFor(item.card))}
              onTaken={onChanged}
            />
          }
          onOpen={openPact(item.card)}
        />
      );
    case "automatic":
      return (
        <TodayRow
          amountCents={amountCents}
          name={item.card.name}
          editWindowClosesAt={item.card.editWindowClosesAt}
          now={now}
          line={
            <div className="meta">
              In bed by {clockText(item.card.inBedBy)} · {timeLeft(Date.parse(item.card.dueAt) - now)}
            </div>
          }
          actions={<AutomaticMark />}
          onOpen={openPact(item.card)}
        />
      );
    case "coming-up":
      return (
        <TodayRow
          amountCents={amountCents}
          name={item.card.name}
          editWindowClosesAt={item.card.editWindowClosesAt}
          now={now}
          line={
            <div className="meta">
              {item.card.startDate === null ? "Next:" : "Starts"} {formatDate(item.card.opensOn)}
            </div>
          }
          onOpen={openPact(item.card)}
        />
      );
    case "to-do":
      if (item.card.kind === "bill") {
        const bill = item.card;
        return (
          <TodayRow
            now={now}
            amountCents={amountCents}
            name={`Pay ${bill.recipientName}`}
            line={
              <div className="meta due">
                {formatDueAt(bill.dueAt, timezone)} · {timeLeft(Date.parse(bill.dueAt) - now)}
              </div>
            }
            actions={<RecordPaymentAction recipientId={bill.recipientId} primary onSent={onChanged} />}
            onOpen={() => onOpenLedger(bill.recipientId, bill.recipientName)}
          />
        );
      }
      return item.card.kind === "anki" ? (
        <AnkiRow card={item.card} amountCents={amountCents} now={now} check={anki} onOpen={openPact(item.card)} />
      ) : (
        <EvidenceRow
          card={item.card}
          amountCents={amountCents}
          timezone={timezone}
          now={now}
          onOpen={openPact(item.card)}
          onSubmitted={onChanged}
        />
      );
  }
}

/**
 * A day's or period's photo to take: by when, and on a period how far it
 * got, with Take photo (Add photo on a Photo pact). A day's due time is in orange.
 */
function EvidenceRow({
  card,
  amountCents,
  timezone,
  now,
  onOpen,
  onSubmitted,
}: {
  card: Json<TodayToDoCard>;
  amountCents: number;
  timezone: string;
  now: number;
  onOpen: () => void;
  onSubmitted: () => void;
}) {
  const { period } = card;
  return (
    <TodayRow
      amountCents={amountCents}
      name={card.name}
      dots={period && <PeriodDots period={period} />}
      editWindowClosesAt={card.editWindowClosesAt}
      now={now}
      line={
        period ? (
          <PeriodLine card={card} period={period} timezone={timezone} now={now} />
        ) : (
          <div className="meta due">
            {/* A One-time pact with Submit anytime is due on its deadline's date. */}
            {dateUnlessToday(card.occurrenceDate, now, timezone)?.concat(" ")}
            {card.dueBy === null ? "midnight" : clockText(card.dueBy)} · {timeLeft(Date.parse(card.dueAt) - now)}
          </div>
        )
      }
      actions={
        <EvidenceForm
          pactId={card.pactId}
          evidenceKind={card.evidenceKind}
          period={period?.scheduleKind ?? null}
          onSubmitted={onSubmitted}
        />
      }
      onOpen={onOpen}
    />
  );
}

/** A dot per day of a period's target, filled once a day counts, or shaded while it waits for approval. */
function PeriodDots({ period: { sessions, waiting, target } }: { period: Json<PeriodProgress> }) {
  return (
    <span className="dots" aria-hidden="true">
      {Array.from({ length: target }, (_, i) => (
        <i key={i} className={i < sessions ? "on" : i < sessions + waiting ? "wait" : undefined} />
      ))}
    </span>
  );
}

/**
 * A period's line: "1 of 3", and when it's due; a month or 2 weeks also say
 * how many days are left, and with a trip ahead, the day to do it by and the
 * trip. With a due-by time, when today's photo is.
 */
function PeriodLine({
  card,
  period: { sessions, target, scheduleKind },
  timezone,
  now,
}: {
  card: Json<TodayToDoCard>;
  period: Json<PeriodProgress>;
  timezone: string;
  now: number;
}) {
  const trip = card.tripAhead;
  const last = dueDayOf(card.dueAt, timezone);
  const by = trip?.doItBy ?? last;
  return (
    <>
      <div className="meta">
        {sessions} of {target} ·{" "}
        {scheduleKind === "weekly-count"
          ? `by ${formatDate(last)}`
          : `${trip ? "do it by" : "by"} ${formatDate(by)} · ${daysLeft(by, now, timezone)}`}
        {card.dueBy !== null && ` · today's photo by ${clockText(card.dueBy)}`}
      </div>
      {trip && <div className="meta">You're away {datesText(trip.firstDay, trip.lastDay)}</div>}
    </>
  );
}

/** "5 days left", counting today, until the end of `last`. */
function daysLeft(last: LocalDate, now: number, timezone: string): string {
  return `${plural(dayCount(dateIn(now, timezone), last), "day", "days")} left`;
}

/**
 * The later heading's title: "This month" when every card under it is
 * monthly, "These 2 weeks" when every one is, else "Due later".
 */
function laterTitle(cards: Json<TodayToDoCard | TodayAnkiCard | TodayBillCard>[]): string {
  const kinds = new Set(cards.map((card) => (card.kind === "evidence" ? card.period?.scheduleKind : card.kind)));
  if (kinds.size === 1 && kinds.has("once-a-month")) return "This month";
  if (kinds.size === 1 && kinds.has("every-2-weeks")) return "These 2 weeks";
  return "Due later";
}

/** Pact checks this one by itself: an Anki deck or a night's sleep. */
function AutomaticMark() {
  return (
    <span className="trow-auto" role="img" aria-label="Checked automatically" title="Checked automatically">
      <AutoIcon />
    </span>
  );
}

/**
 * Last night's bedtime, whose sleep hasn't arrived yet: syncing it before
 * 6pm still counts. Oura's syncs from the Oura app, and Today checks Oura
 * itself; Apple Health's comes from the Pact Health Shortcut, which Sync now
 * runs. File excuse covers a night without the tracker. Tonight's deadline,
 * which rides on its card, has its own row under Due today.
 */
function NoSleepDataRow({
  card,
  amountCents,
  now,
  check,
  onOpen,
  onFileExcuse,
}: {
  card: Json<TodayNoSleepDataCard>;
  amountCents: number;
  now: number;
  /** Where the check of Oura stands; an Apple Health night doesn't use it. */
  check: CheckState;
  onOpen: () => void;
  onFileExcuse: () => void;
}) {
  const night = formatDate(card.occurrenceDate).split(" ")[0];
  const oura = card.evidenceKind === "oura";
  const connectionProblem = card.connectionProblem !== null;
  const checking = oura && check.checking;
  const toSync = oura
    ? connectionProblem
      ? "Reconnect Oura to count it."
      : "Open the Oura app to sync it."
    : connectionProblem
      ? "Set up Apple Health to count it."
      : "Sync now runs Pact Health on your iPhone to send it.";
  return (
    <TodayRow
      now={now}
      amountCents={amountCents}
      name={card.name}
      chip={
        checking ? (
          <span className="chip c-soon">Checking…</span>
        ) : (
          <span className="chip c-due">{BEDTIME_TEXT[card.evidenceKind].noData}</span>
        )
      }
      line={
        <>
          <div className="meta">{checking ? "Checking Oura…" : `${night} night hasn't synced yet. ${toSync}`}</div>
          {oura && check.unreachable && !checking && <div className="meta unreached">{UNREACHED_TEXT.oura}</div>}
          <div className="meta due">
            Missed at {NIGHT_CLOSES_TEXT} if it hasn't synced · {timeLeft(Date.parse(card.closesAt) - now)}
          </div>
        </>
      }
      actions={
        <CardActions className="trow-act">
          {!oura && !connectionProblem && (
            <a className="btn sm primary" href={RUN_PACT_HEALTH_URL}>
              Sync now
            </a>
          )}
          <button className="btn sm" onClick={onFileExcuse}>
            File excuse
          </button>
        </CardActions>
      }
      onOpen={onOpen}
    />
  );
}

/**
 * An Anki day open now: the cards left as of Pact's last check of the deck,
 * and the due time. It leaves Today once Pact sees the deck finished.
 */
function AnkiRow({
  card,
  amountCents,
  now,
  check: { checking, unreachable },
  onOpen,
}: {
  card: Json<TodayAnkiCard>;
  amountCents: number;
  now: number;
  check: CheckState;
  onOpen: () => void;
}) {
  const { lastCheck } = card;
  const due = (
    <span className="due">
      {card.dueBy === null ? "midnight" : clockText(card.dueBy)} · {timeLeft(Date.parse(card.dueAt) - now)}
    </span>
  );
  return (
    <TodayRow
      amountCents={amountCents}
      name={card.name}
      editWindowClosesAt={card.editWindowClosesAt}
      now={now}
      line={
        <>
          <div className="meta">
            {checking ? (
              <>
                <span className="spin" aria-hidden="true" />
                Checking AnkiWeb…
              </>
            ) : (
              <>
                {lastCheck
                  ? `${lastCheck.cardsLeft} ${lastCheck.cardsLeft === 1 ? "card" : "cards"} left`
                  : "Not checked yet"}{" "}
                · {due}
              </>
            )}
          </div>
          {unreachable && !checking && <div className="meta unreached">{UNREACHED_TEXT.anki}</div>}
          {card.deckMissing && <AnkiDeckMissing deckName={card.deckName} />}
        </>
      }
      actions={<AutomaticMark />}
      onOpen={onOpen}
    />
  );
}

/**
 * A row on Today: what a miss would cost (or a bill's amount) in red, the
 * pact's name (or "Pay Sam"), its line, and its action on the right.
 * Tapping it opens the pact (or the ledger).
 *
 * The name is the button that opens it, stretched over the whole row, and
 * the row's actions sit beside it rather than inside it, as on Ledgers: a
 * screen reader reaches the opener and each action on its own.
 */
function TodayRow({
  amountCents,
  name,
  dots,
  chip,
  editWindowClosesAt = null,
  now,
  line,
  actions,
  onOpen,
}: {
  amountCents: number;
  name: string;
  /** A period's progress, after the name. */
  dots?: ReactNode;
  chip?: ReactNode;
  /** For a pact that can still be in its edit window; `now` keeps its chip right. */
  editWindowClosesAt?: string | null;
  now: number;
  line: ReactNode;
  actions?: ReactNode;
  onOpen: () => void;
}) {
  return (
    <article className={minutesLeft(editWindowClosesAt, now) === null ? "trow" : "trow fresh"}>
      <span className="trow-amount">{money(amountCents)}</span>
      <div className="trow-main">
        <span className="namerow">
          <h3>
            <button className="trow-open" onClick={onOpen}>
              {name}
            </button>
          </h3>
          {dots}
          {chip}
          <EditWindowChip closesAt={editWindowClosesAt} now={now} />
        </span>
        {line}
      </div>
      {actions}
    </article>
  );
}

/**
 * A Missed row's line: the day, and for a bedtime night when the owner got
 * into bed, or for an Anki day why. A Closed day says when its photo was
 * due; a Weekly count week says how far it got.
 */
function missedLine({ detail, occurrenceDate }: Json<TodayMissedCard>, timezone: string): string {
  switch (detail?.kind) {
    case "closed":
      return `Your photo was due by ${clockText(detail.dueBy)}.`;
    case "period": {
      const { sessions, target, scheduleKind } = detail.progress;
      return scheduleKind === "weekly-count"
        ? `Week of ${formatDate(occurrenceDate)} · ${sessions} of ${target} days, ${target - sessions} short`
        : `${periodName(scheduleKind, occurrenceDate)} · no photo approved`;
    }
    case "anki":
      return `${formatDate(occurrenceDate)} · ${ankiMissText(detail.lastCheck, timezone)}`;
    case "night":
      return `${formatDate(occurrenceDate)} night · ${detail.inBedAt === null ? `no sleep data by ${NIGHT_CLOSES_TEXT}` : `in bed at ${inBedText(clockText(detail.inBedAt), detail.source)}`}`;
    case undefined:
      return formatDate(occurrenceDate);
  }
}

/**
 * Record payment from Today: it loads the recipient's ledger, then opens the
 * Record a payment sheet on it, starting at the open bills' amount. Clicks
 * stay here rather than opening what's behind.
 */
function RecordPaymentAction({
  recipientId,
  primary = false,
  onSent,
}: {
  recipientId: string;
  /** A bill's row: its main action, in blue and short ("Record"). On an alert it's plain. */
  primary?: boolean;
  /** After the payment was recorded: Today reloads. */
  onSent: () => void;
}) {
  const [ledger, setLedger] = useState<Json<LedgerSummary> | null>(null);
  const {
    busy,
    error,
    run: open,
  } = useSend(
    async () => {
      const result = await api.ledger(recipientId);
      if (!result.ok) return "This ledger wasn't found.";
      setLedger(result.ledger.summary);
    },
    (failure) => failureText(failure, "Couldn't open it. Check your connection and try again."),
  );
  return (
    <CardActions className={primary ? "trow-act stack" : "stack"}>
      <div className="row2">
        <button
          className={primary ? "btn sm primary" : "btn sm"}
          aria-label={busy ? undefined : "Record payment"}
          disabled={busy}
          onClick={() => open()}
        >
          {busy ? "Opening…" : primary ? "Record" : "Record payment"}
        </button>
      </div>
      {error && <p className="error small">{error}</p>}
      {ledger && (
        <RecordPaymentSheet
          ledger={ledger}
          onClose={() => setLedger(null)}
          onSent={() => {
            setLedger(null);
            onSent();
          }}
        />
      )}
    </CardActions>
  );
}

/**
 * Bills to a recipient past their due time and not covered: how much, the
 * oldest bill and when it was due, who has been told, and Record payment.
 */
function OverdueAlert({
  alert,
  timezone,
  onPaid,
}: {
  alert: Extract<Json<TodayAlert>, { kind: "bill-overdue" }>;
  timezone: string;
  onPaid: () => void;
}) {
  const { reviewerNames } = alert;
  return (
    <div className="alert bad" role="status">
      <b>
        {money(alert.overdueCents)} overdue to {alert.recipientName}.
      </b>
      <span className="small">
        Your bill from {formatDate(alert.billedOn)} was due {formatDay(alert.dueAt, timezone)}.
        {reviewerNames.length > 0 &&
          ` ${listNames(reviewerNames)} ${reviewerNames.length === 1 ? "has" : "have"} been told.`}
      </span>
      <RecordPaymentAction recipientId={alert.recipientId} onSent={onPaid} />
    </div>
  );
}

/** Something that needs the owner, first on Today. */
function Alert({
  alert,
  timezone,
  now,
  ouraError,
  onFileExcuse,
  onOpenItem,
  onChanged,
}: {
  alert: Json<TodayAlert>;
  timezone: string;
  now: number;
  /** Why the last reconnect didn't work, if it didn't. */
  ouraError: string | null;
  onFileExcuse: OnFileExcuse;
  onOpenItem: (item: Json<TodayWaitingItem>) => void;
  onChanged: () => void;
}) {
  switch (alert.kind) {
    case "reviewer-question":
      return <ReviewerQuestionAlert alert={alert} onReply={() => onOpenItem(alert.item)} />;
    case "evidence-rejected":
      return <RejectedEvidenceAlert alert={alert} now={now} onFileExcuse={onFileExcuse} onTaken={onChanged} />;
    case "excuse-rejected":
      return <RejectedExcuseAlert alert={alert} now={now} onFileExcuse={onFileExcuse} onTaken={onChanged} />;
    case "vacation-rejected":
      return <RejectedVacationAlert alert={alert} timezone={timezone} onTaken={onChanged} />;
    case "bill-overdue":
      return <OverdueAlert alert={alert} timezone={timezone} onPaid={onChanged} />;
    case "connection":
      switch (alert.service) {
        case "oura":
          return <OuraConnectionAlert status={alert.status} error={ouraError} />;
        case "anki":
          return <AnkiConnectionAlert status={alert.status} onReconnected={onChanged} />;
        case "apple_health":
          return <AppleHealthConnectionAlert />;
      }
  }
}

/**
 * A reviewer's question waiting on the owner's reply. Reply opens the item's
 * page, with what was asked about, the thread and the reply box.
 */
function ReviewerQuestionAlert({
  alert,
  onReply,
}: {
  alert: Extract<Json<TodayAlert>, { kind: "reviewer-question" }>;
  onReply: () => void;
}) {
  return (
    <div className="alert info" role="status">
      <b>
        {alert.reviewerName} asked about {questionSubject(alert.item)}
      </b>
      <span>“{alert.question}”</span>
      <span className="small muted">
        {alert.reviewerName} is waiting for your reply, but can still decide without it.
      </span>
      <div className="row2">
        <button className="btn sm primary" onClick={onReply}>
          Reply
        </button>
      </div>
    </div>
  );
}

/** What a question is about, after "asked about": "your evidence for Gym, Mon Nov 2". */
function questionSubject(item: Json<TodayWaitingItem>): string {
  switch (item.kind) {
    case "evidence":
      return `your evidence for ${item.name}, ${formatDate(item.occurrenceDate)}`;
    case "excuse":
      return `your excuse for ${item.name}, ${datesText(item.firstDate, item.lastDate)}`;
    case "payment":
      return `your ${money(item.amountCents)} payment to ${item.recipientName}`;
    case "change-request":
      return item.endsPact ? `your request to end ${item.name}` : `your change to ${item.name}`;
    case "vacation":
      return `your vacation, ${datesText(item.firstDate, item.lastDate)}`;
  }
}

/** Why Take the L was refused, on a Missed card or any rejection alert. */
type TakeTheLRefusal =
  AcceptMissRefusal | Refusal<AcceptExcuseRejectionResult> | Refusal<AcceptVacationRejectionResult>;

const TAKE_THE_L_REFUSAL_TEXT: Record<TakeTheLRefusal, string> = {
  "pact-not-found": "This pact wasn't found.",
  "excuse-not-found": "This excuse wasn't found.",
  "vacation-not-found": "This vacation wasn't found.",
  "nothing-to-accept": "There's nothing to accept now. Reopen Today to see the latest.",
};

/**
 * Take the L: it only takes a card or alert off Today and changes nothing
 * else, so it sends at once, with no confirmation.
 */
function useTakeTheL(send: () => Promise<{ ok: true } | { ok: false; reason: TakeTheLRefusal }>, onTaken: () => void) {
  const { busy, error, run } = useSend(
    async () => {
      const result = await send();
      if (!result.ok) return TAKE_THE_L_REFUSAL_TEXT[result.reason];
      onTaken();
    },
    (failure) => failureText(failure, "Couldn't send. Check your connection and try again."),
  );
  return { busy, error, take: run };
}

/** A Missed card's File excuse and Take the L. Clicks stay here rather than opening the pact. */
function MissedActions({
  pactId,
  occurrenceDate,
  excusableUntil,
  now,
  onFileExcuse,
  onTaken,
}: {
  pactId: string;
  occurrenceDate: string;
  excusableUntil: string;
  now: number;
  onFileExcuse: () => void;
  /** After Take the L: Today reloads. */
  onTaken: () => void;
}) {
  const { busy, error, take } = useTakeTheL(() => api.acceptMiss(pactId, occurrenceDate), onTaken);
  const fileLabel = fileExcuseLabel("File excuse", excusableUntil, now);
  return (
    <CardActions className="trow-act stack">
      <div className="row2">
        {fileLabel && (
          <button className="btn sm" onClick={onFileExcuse}>
            {fileLabel}
          </button>
        )}
        <button className="btn sm" disabled={busy} onClick={take}>
          {busy ? "Sending…" : "Take the L"}
        </button>
      </div>
      {error && <p className="error small">{error}</p>}
    </CardActions>
  );
}

/**
 * Rejected evidence: the day is already Missed, with its penalty. File
 * excuse while the 48 hours from the rejection last, or Take the L, which
 * clears the alert.
 */
function RejectedEvidenceAlert({
  alert,
  now,
  onFileExcuse,
  onTaken,
}: {
  alert: Extract<Json<TodayAlert>, { kind: "evidence-rejected" }>;
  now: number;
  onFileExcuse: OnFileExcuse;
  /** After Take the L: Today reloads. */
  onTaken: () => void;
}) {
  const { busy, error, take } = useTakeTheL(() => api.acceptMiss(alert.pactId, alert.occurrenceDate), onTaken);
  const fileLabel =
    alert.excusableUntil === null ? "File excuse" : fileExcuseLabel("File excuse", alert.excusableUntil, now);

  return (
    <div className="alert bad" role="status">
      <b>
        {alert.reviewerName} rejected your evidence for {alert.name}
      </b>
      <span>“{alert.reason}”</span>
      {alert.period ? (
        <span className="small">
          This day doesn't count toward {thisPeriod(alert.period.kind)}. Make it up on another day by{" "}
          {alert.period.kind === "weekly-count" ? "Sunday" : formatDate(alert.period.lastDay)}.
        </span>
      ) : (
        <span className="small">
          {formatDate(alert.occurrenceDate)} is Missed ·{" "}
          <b className="pen">
            {money(alert.penaltyCents)} to {alert.recipientName}
          </b>
        </span>
      )}
      <div className="row2">
        {fileLabel && (
          <button className="btn sm" onClick={() => onFileExcuse(excuseTargetFor(alert))}>
            {fileLabel}
          </button>
        )}
        <button className="btn sm danger" disabled={busy} onClick={take}>
          {busy ? "Sending…" : "Take the L"}
        </button>
      </div>
      {error && <p className="error small">{error}</p>}
    </div>
  );
}

/**
 * A rejected excuse: its held penalties are owed again, and its days not
 * judged yet are judged as usual. File another excuse while a day is still
 * in its window, or Take the L, which clears the alert.
 */
function RejectedExcuseAlert({
  alert,
  now,
  onFileExcuse,
  onTaken,
}: {
  alert: Extract<Json<TodayAlert>, { kind: "excuse-rejected" }>;
  now: number;
  onFileExcuse: OnFileExcuse;
  /** After Take the L: Today reloads. */
  onTaken: () => void;
}) {
  const { busy, error, take } = useTakeTheL(() => api.acceptExcuseRejection(alert.excuseId), onTaken);
  const owedAgain = alert.owedAgainCents > 0;
  // One day opens the sheet on it; several open the pact-page form, which
  // offers only the days that can still be excused.
  const refile = () =>
    onFileExcuse({
      pactId: alert.pactId,
      pactName: alert.name,
      ...(alert.firstDate === alert.lastDate && { day: alert.firstDate }),
    });
  const refileLabel =
    alert.refile === null
      ? null
      : alert.refile.closesAt === null
        ? "File another excuse"
        : fileExcuseLabel("File another excuse", alert.refile.closesAt, now);

  return (
    <div className="alert bad" role="status">
      <b>
        {alert.reviewerName} rejected your excuse for {alert.name}
      </b>
      <span>“{alert.reason}”</span>
      <span className="small">
        {datesText(alert.firstDate, alert.lastDate)}
        {owedAgain && (
          <>
            {" · "}
            <b className="pen">{money(alert.owedAgainCents)} is owed again</b>
          </>
        )}
        {alert.hasDaysNotJudged &&
          (owedAgain
            ? ". Days that haven't been checked yet count as usual."
            : " · Days that haven't been checked yet count as usual.")}
      </span>
      <div className="row2">
        {refileLabel && (
          <button className="btn sm" onClick={refile}>
            {refileLabel}
          </button>
        )}
        <button className="btn sm danger" disabled={busy} onClick={take}>
          {busy ? "Sending…" : "Take the L"}
        </button>
      </div>
      {error && <p className="error small">{error}</p>}
    </div>
  );
}

/**
 * A rejected vacation: its held penalties are owed again, and its days are
 * judged as usual. The days it released can be excused for 48 hours from
 * the rejection, each from its Missed card; the alert says until when.
 * Take the L clears it, with no confirmation.
 */
function RejectedVacationAlert({
  alert,
  timezone,
  onTaken,
}: {
  alert: Extract<Json<TodayAlert>, { kind: "vacation-rejected" }>;
  /** The profile's timezone, for when the excuse window closes. */
  timezone: string;
  /** After Take the L: Today reloads. */
  onTaken: () => void;
}) {
  const { excusable } = alert;
  const { busy, error, take } = useTakeTheL(() => api.acceptVacationRejection(alert.vacationId), onTaken);
  return (
    <div className="alert bad" role="status">
      <b>{firstName(alert.reviewerName)} rejected your vacation</b>
      <span>“{alert.reason}”</span>
      <span className="small">
        {dateSpan(alert.firstDate, alert.lastDate)}
        {" · "}
        {alert.owedAgainCents > 0 ? (
          <b className="pen">{money(alert.owedAgainCents)} is owed again</b>
        ) : (
          "These days count as usual."
        )}
      </span>
      {excusable && (
        <span className="small">
          {excusableText(excusable.firstDate, excusable.lastDate, excusable.until, timezone)}
        </span>
      )}
      <div className="row2">
        <button className="btn sm danger" disabled={busy} onClick={take}>
          {busy ? "Sending…" : "Take the L"}
        </button>
      </div>
      {error && <p className="error small">{error}</p>}
    </div>
  );
}

/** Waiting for approval, last on Today: every kind, each row opening its item's own page. */
function Waiting({
  items,
  onOpenItem,
}: {
  items: Json<TodayWaitingItem>[];
  onOpenItem: (item: Json<TodayWaitingItem>) => void;
}) {
  return (
    <section className="stack">
      <div className="label">Waiting for approval</div>
      <div className="cards">
        {items.map((item) => (
          <WaitingItemRow key={item.id} item={item} onOpen={onOpenItem} />
        ))}
      </div>
    </section>
  );
}

/**
 * Evidence on a row, one photo at a time, each shrunk before it's shown,
 * below the row once taken. Camera is live capture only (no photo library);
 * Photo lets the phone offer the library, the camera or a file.
 * Clicks stay inside the form rather than opening the pact. File excuse is
 * on the pact's page, until a day is Missed.
 */
function EvidenceForm({
  pactId,
  evidenceKind,
  period,
  onSubmitted,
}: {
  pactId: string;
  evidenceKind: PhotoKind;
  /** A period schedule's kind: a refused day can be made up on another. */
  period: PeriodKind | null;
  onSubmitted: () => void;
}) {
  const camera = evidenceKind === "camera";
  const {
    busy,
    error,
    setError,
    run: submit,
  } = useSend(
    async (photoBlobs: Blob[]) => {
      const result = await api.submitEvidence(pactId, photoBlobs);
      if (!result.ok) {
        return period && result.reason === "already-judged"
          ? `Today's photo was rejected. Make it up another day ${period === "every-2-weeks" ? "in these 2 weeks" : thisPeriod(period)}.`
          : REFUSAL_TEXT[result.reason];
      }
      onSubmitted();
    },
    (failure) =>
      uploadFailureText(
        failure,
        `A photo was too large to send. Remove it and ${camera ? "take it again" : "add another"}.`,
        "Couldn't send. Check your connection and try again.",
      ),
  );
  const picks = usePhotoPicks({
    max: MAX_EVIDENCE_PHOTOS,
    unreadable: `That photo couldn't be read. ${camera ? "Take it again" : "Add another"}.`,
    setError,
  });
  const { photos } = picks;
  return (
    <CardActions className={photos.length === 0 ? "trow-act evidence stack" : "trow-act evidence stack full"}>
      <input
        ref={picks.input}
        type="file"
        accept="image/*"
        capture={camera ? "environment" : undefined}
        hidden
        onChange={picks.onChange}
      />
      {photos.length === 0 ? (
        <button className="btn sm primary icon" aria-label={camera ? "Take photo" : "Add photo"} onClick={picks.choose}>
          {camera ? <CameraIcon /> : <PhotoIcon />}
        </button>
      ) : (
        <>
          <div className="photos">
            {photos.map((photo, i) => (
              <div key={photo.url} className="thumb">
                <img src={photo.url} alt={`Photo ${i + 1}`} />
                <button className="remove" aria-label={`Remove photo ${i + 1}`} onClick={() => picks.remove(photo)}>
                  ×
                </button>
              </div>
            ))}
            {photos.length < MAX_EVIDENCE_PHOTOS && (
              <button
                className="ph-add"
                aria-label={camera ? "Take another photo" : "Add another photo"}
                onClick={picks.choose}
              >
                +
              </button>
            )}
          </div>
          <button className="btn primary" disabled={busy} onClick={() => submit(photos.map((photo) => photo.blob))}>
            {busy ? "Sending…" : "Submit"}
          </button>
        </>
      )}
      {error && <p className="error small">{error}</p>}
    </CardActions>
  );
}

const REFUSAL_TEXT: Record<SubmitEvidenceRefusal, string> = {
  "pact-not-found": "This pact wasn't found.",
  "no-photos": "Take a photo first.",
  "too-many-photos": `You can send at most ${MAX_EVIDENCE_PHOTOS} photos.`,
  "not-open": "This day has closed. Photos count only until the due time.",
  "evidence-waiting": "Today's photo is already waiting for approval.",
  "already-approved": "Today's photo is already approved.",
  "already-judged": "Today is already marked as missed, so new photos won't count.",
};

/**
 * A row's own buttons and forms, drawn above the row's opener (see
 * `TodayRow`), so a tap on them stays theirs rather than opening the pact.
 */
function CardActions({ className, children }: { className: string; children: ReactNode }) {
  return <div className={`${className} card-actions`}>{children}</div>;
}
