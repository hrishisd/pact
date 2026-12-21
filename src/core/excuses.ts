// Excuses: what one would cover, filing it, the excuse page, deciding it, and
// the alerts a rejection leaves.

import { APP_PATHS } from "../shared/api.ts";
import { addDays } from "../shared/calendar.ts";
import { formatDate, periodName } from "../shared/format.ts";
import { isPeriodSchedule } from "../shared/schedules.ts";
import {
  MAX_EXCUSE_PHOTOS,
  MAX_EXCUSE_SPAN_DAYS,
  type AcceptExcuseRejectionResult,
  type AccountId,
  type ExcuseDates,
  type ExcuseDatesRefusal,
  type ExcuseDay,
  type ExcuseDetail,
  type ExcuseOptionsResult,
  type ExcusePreview,
  type ExcusePreviewResult,
  type ExcuseResult,
  type ExcuseSkipReason,
  type ExcuseView,
  type FileExcuseRefusal,
  type FileExcuseResult,
  type LocalDate,
  type NewExcuse,
  type TodayAlert,
  type TodayWaitingItem,
} from "../shared/types.ts";
import { localDateOf } from "./calendar.ts";
import type { Command, CoreContext } from "./context.ts";
import { coversOn, excuseWindowOpensSql } from "./covers.ts";
import { dueAfterEnd, occurrenceSpan, occurrenceStatus, skipReason } from "./occurrence-state.ts";
import type { Occurrence } from "./occurrences.ts";
import { tellAll } from "./outbox.ts";
import { editWindowClosesAt, EXCUSE_WINDOW_MS, isLocalDate } from "./pact-rules.ts";
import type { Photo, PhotoStore } from "./ports.ts";
import { settleCoverDays } from "./settle.ts";
import { textTooLong } from "./text-limits.ts";
import {
  accountName,
  accountRow,
  friendsSortedByName,
  scheduleOf,
  occurrencesOf,
  ownPact,
  pactName,
  reviewersOf,
  type PactRow,
} from "./rows.ts";
import { assertHoldsNoPenalty, mootReason, type TouchedOccurrence } from "./moot.ts";
import {
  decisionDetails,
  itemStateOf,
  recordDecision,
  reviewStateColumns,
  thread,
  withdrawalOf,
  type Decided,
  type MootReason,
  type QueuedItem,
  type RequestKindHandler,
  type RequestRow,
  type ReviewOutcome,
  type ReviewStateRow,
} from "./requests.ts";

export function excuseOptions(ctx: CoreContext, accountId: AccountId, pactId: string): ExcuseOptionsResult {
  const { timezone } = accountRow(ctx, accountId);
  const now = ctx.clock.now();
  const pact = ownPact(ctx, accountId, pactId);
  if (!pact) return { ok: false, reason: "pact-not-found" };
  if (editWindowClosesAt(pact, now) !== null) return { ok: false, reason: "edit-window-open" };
  return {
    ok: true,
    options: {
      today: localDateOf(now, timezone),
      // An Ended pact has no days ahead.
      daysAhead: pact.stage === "active",
      recentDays: recentDays(ctx, pactId, timezone, now),
    },
  };
}

/**
 * When the excuse windows of the Missed days `excuseOptions` offers close,
 * soonest first: what the pact page's File excuse counts down to. Empty
 * when it offers none (or none yet, in the edit window).
 */
export function excuseWindowsClose(ctx: CoreContext, accountId: AccountId, pactId: string): Date[] {
  const offered = excuseOptions(ctx, accountId, pactId);
  if (!offered.ok) return [];
  return offered.options.recentDays
    .flatMap(({ status }) => (status.kind === "missed" ? [status.excusableUntil] : []))
    .sort((a, b) => a.getTime() - b.getTime());
}

/**
 * The pact's days an excuse filed at `now` would cover, newest first: those
 * dated today or earlier, and a Missed one dated later, as a rejection can
 * judge a One-time occurrence before its date.
 */
function recentDays(ctx: CoreContext, pactId: string, timezone: string, now: Date): ExcuseDay[] {
  const today = localDateOf(now, timezone);
  // Missed in the last 48 hours, or (before today) still waiting on evidence.
  const since = new Date(now.getTime() - EXCUSE_WINDOW_MS).toISOString();
  const missedRecently = `outcome = 'missed' AND ${excuseWindowOpensSql("occurrence.pact_id", "occurrence.date", "occurrence.judged_at")} > ?`;
  const earliest = (
    ctx.db
      .prepare(
        `SELECT MIN(date) AS date FROM occurrence
         WHERE pact_id = ? AND date < ? AND (outcome IS NULL OR (${missedRecently}))`,
      )
      .get(pactId, today, since) as { date: LocalDate | null }
  ).date;
  const { overlapping, between } = occurrencesOf(ctx, pactId, timezone);
  const throughToday = overlapping(earliest ?? today, today);
  const missedAhead = ctx
    .all<{
      date: LocalDate;
    }>(
      `SELECT date FROM occurrence WHERE pact_id = ? AND date > ? AND ${missedRecently} ORDER BY date`,
      pactId,
      today,
      since,
    )
    .filter(({ date }) => !throughToday.some((occurrence) => occurrence.date === date))
    .flatMap(({ date }) => between(date, date));
  return [...throughToday, ...missedAhead]
    .filter((occurrence) => !dueAfterEnd(ctx, pactId, occurrence))
    .map((occurrence) => excuseDay(ctx, pactId, occurrence))
    .filter((day) => excuseSkipReason(ctx, pactId, day, now) === null)
    .toReversed();
}

export async function fileExcuse(
  ctx: CoreContext,
  accountId: AccountId,
  pactId: string,
  excuse: NewExcuse,
  photos: Photo[],
  photoStore: PhotoStore,
  command: Command,
): Promise<FileExcuseResult> {
  const { timezone, name: ownerName } = accountRow(ctx, accountId);
  const reason = excuse.reason.trim();
  // Refuse cheaply before storing anything, then check again at the time
  // the server received the photos, in the transaction that writes.
  const acceptance = (at: Date): { ok: true; preview: ExcusePreview } | { ok: false; reason: FileExcuseRefusal } => {
    const checked = excusePreview(ctx, accountId, timezone, pactId, excuse, at);
    if (!checked.ok) return checked;
    if (reason === "") return { ok: false, reason: "blank-reason" };
    if (textTooLong(reason)) return { ok: false, reason: "text-too-long" };
    if (photos.length > MAX_EXCUSE_PHOTOS) return { ok: false, reason: "too-many-photos" };
    if (checked.preview.covered.length === 0) return { ok: false, reason: "nothing-to-excuse" };
    return checked;
  };
  const early = acceptance(ctx.clock.now());
  if (!early.ok) return early;
  const stored = await Promise.all(photos.map((photo) => photoStore.store(photo)));
  // With no photos, the server received the excuse when it writes it.
  const lastReceived = stored.length === 0 ? null : Math.max(...stored.map((p) => p.receivedAt.getTime()));
  return command((): FileExcuseResult => {
    const filedAt = lastReceived === null ? ctx.clock.now() : new Date(lastReceived);
    const checked = acceptance(filedAt);
    if (!checked.ok) return checked;
    const excuseId = ctx.newId();
    ctx.db
      .prepare(`INSERT INTO excuse (id, pact_id, reason, filed_at) VALUES (?, ?, ?, ?)`)
      .run(excuseId, pactId, reason, filedAt.toISOString());
    for (const { date } of checked.preview.covered) {
      ctx.db.prepare(`INSERT INTO excuse_day (excuse_id, pact_id, date) VALUES (?, ?, ?)`).run(excuseId, pactId, date);
    }
    stored.forEach(({ photoId, receivedAt }, position) => {
      ctx.db
        .prepare(`INSERT INTO excuse_photo (excuse_id, position, photo_id, received_at) VALUES (?, ?, ?, ?)`)
        .run(excuseId, position, photoId, receivedAt.toISOString());
    });
    const name = pactName(ctx, pactId);
    const dates = excuseDatesText(ctx, excuseId);
    tellAll(ctx, reviewersOf(ctx, pactId), "review-item", {
      itemKind: "excuse",
      itemId: excuseId,
      pactId,
      title: `${ownerName} filed an excuse`,
      body: `${name} · ${dates}`,
      url: APP_PATHS.review,
    });
    return { ok: true, excuseId };
  });
}

export function excusePage(ctx: CoreContext, accountId: AccountId, excuseId: string): ExcuseResult {
  const pact = excusePact(ctx, excuseId);
  if (!pact || pact.owner_account_id !== accountId) return { ok: false, reason: "excuse-not-found" };
  const row = ctx.db
    .prepare(
      `SELECT excuse.reason, excuse.filed_at, excuse.withdrawn_at, excuse.withdrawn_reason,
              ${reviewStateColumns("excuse")}
       FROM excuse LEFT JOIN account AS reviewer ON reviewer.id = excuse.decided_by_account_id
       WHERE excuse.id = ?`,
    )
    .get(excuseId) as ReviewStateRow &
    Pick<RequestRow, "withdrawn_at" | "withdrawn_reason"> & { reason: string; filed_at: string };
  const reviewerNames = friendsSortedByName(ctx, reviewersOf(ctx, pact.id)).map((friend) => friend.name);
  const excuse: ExcuseDetail = {
    ...excuseView(ctx, {
      ...row,
      id: excuseId,
      pact_id: pact.id,
      pact_name: pact.name,
      timezone: pact.timezone,
    }),
    state: itemStateOf(
      row,
      withdrawalOf(row, () => [pact.name]),
    ),
    reviewerNames,
    thread: thread(ctx, excuseId, row.decision === null && row.withdrawn_at === null),
  };
  return { ok: true, excuse };
}

export function acceptExcuseRejection(
  ctx: CoreContext,
  accountId: AccountId,
  excuseId: string,
): AcceptExcuseRejectionResult {
  const pact = excusePact(ctx, excuseId);
  if (!pact || pact.owner_account_id !== accountId) return { ok: false, reason: "excuse-not-found" };
  const now = ctx.clock.now().toISOString();
  const accepted = ctx.db
    .prepare(
      `UPDATE excuse SET rejection_accepted_at = ?
       WHERE id = ? AND decision = 'rejected' AND rejection_accepted_at IS NULL`,
    )
    .run(now, excuseId);
  if (accepted.changes !== 1) return { ok: false, reason: "nothing-to-accept" };
  ctx.db
    .prepare(
      `UPDATE occurrence SET miss_accepted_at = ?
       WHERE outcome = 'missed' AND miss_accepted_at IS NULL
         AND (pact_id, date) IN (SELECT pact_id, date FROM excuse_day WHERE excuse_id = ?)`,
    )
    .run(now, excuseId);
  return { ok: true };
}

/** The excuse columns `excuseView` reads, with the owner's timezone. */
export interface ExcuseViewRow {
  id: string;
  pact_id: string;
  pact_name: string;
  reason: string;
  filed_at: string;
  timezone: string;
}

/** An excuse a reviewer is deciding on, as `decide` reads it. */
export interface ExcuseToDecide {
  id: string;
  kind: "excuse";
  /** When the system withdrew it, moot (R8); its owner can't. */
  withdrawn_at: string | null;
  withdrawn_reason: MootReason | null;
  pact_id: string;
  pact_name: string;
  decision: ReviewOutcome | null;
  owner_account_id: AccountId;
}

export function previewExcuse(
  ctx: CoreContext,
  accountId: AccountId,
  pactId: string,
  dates: ExcuseDates,
): ExcusePreviewResult {
  const { timezone } = accountRow(ctx, accountId);
  return excusePreview(ctx, accountId, timezone, pactId, dates, ctx.clock.now());
}

/**
 * The owner's pact `pactId` and the days an excuse for it with `dates`
 * would cover at `now`, or why the dates are refused.
 */
function excusePreview(
  ctx: CoreContext,
  ownerId: AccountId,
  timezone: string,
  pactId: string,
  dates: ExcuseDates,
  now: Date,
): { ok: true; preview: ExcusePreview } | { ok: false; reason: ExcuseDatesRefusal } {
  const pact = ownPact(ctx, ownerId, pactId);
  if (!pact) return { ok: false, reason: "pact-not-found" };
  if (editWindowClosesAt(pact, now) !== null) return { ok: false, reason: "edit-window-open" };
  const { from, to } = dates;
  if (!isLocalDate(from) || !isLocalDate(to) || to < from) return { ok: false, reason: "invalid-dates" };
  if (to > addDays(from, MAX_EXCUSE_SPAN_DAYS - 1)) return { ok: false, reason: "too-many-days" };
  const preview: ExcusePreview = { covered: [], skipped: [], heldCents: 0 };
  // On a period schedule, a day of a period covers the whole period. An Ended pact has no days after its end.
  for (const occurrence of occurrencesOf(ctx, pactId, timezone).overlapping(from, to)) {
    if (dueAfterEnd(ctx, pactId, occurrence)) continue;
    const day = excuseDay(ctx, pactId, occurrence);
    const skipped = excuseSkipReason(ctx, pactId, day, now);
    if (skipped !== null) {
      preview.skipped.push({ ...occurrenceSpan(ctx, pactId, occurrence), reason: skipped });
      continue;
    }
    preview.covered.push(day);
    if (day.status.kind === "missed") preview.heldCents += day.status.penaltyCents;
  }
  return { ok: true, preview };
}

/**
 * Why an excuse filed at `now` can't cover the pact's `day`, or null if it
 * can. A day is on at most one excuse or vacation waiting for approval.
 */
function excuseSkipReason(ctx: CoreContext, pactId: string, day: ExcuseDay, now: Date): ExcuseSkipReason | null {
  const reason = skipReason(day.status, now);
  if (reason !== null) return reason;
  // Its bill was made while the excuse's photos were being stored: the window had closed by then, and it can't be excused.
  if (
    ctx.one(`SELECT 1 FROM penalty WHERE pact_id = ? AND occurrence_date = ? AND bill_id IS NOT NULL`, pactId, day.date)
  )
    return "window-closed";
  const vacationWaiting = coversOn(ctx, pactId, day.date).some((c) => c.kind === "vacation" && c.state === "waiting");
  return vacationWaiting ? "on-waiting-vacation" : null;
}

/**
 * The days an excuse covers, oldest first, as they stand now. A day ahead
 * that an approved change took off the schedule isn't one any more.
 */
export function excuseDays(ctx: CoreContext, excuseId: string, pactId: string, timezone: string): ExcuseDay[] {
  const { between } = occurrencesOf(ctx, pactId, timezone);
  const dates = ctx
    .all<{
      date: LocalDate;
    }>(`SELECT date FROM excuse_day WHERE excuse_id = ? ORDER BY date`, excuseId)
    .map((row) => row.date);
  return dates.flatMap((date) => {
    const [occurrence] = between(date, date);
    return occurrence ? [excuseDay(ctx, pactId, occurrence)] : [];
  });
}

/** The pact's `occurrence` as an excuse's day: a period runs `through` its last day. */
export function excuseDay(ctx: CoreContext, pactId: string, occurrence: Occurrence): ExcuseDay {
  return { ...occurrenceSpan(ctx, pactId, occurrence), status: occurrenceStatus(ctx, pactId, occurrence) };
}

/** The photos of an excuse, in the order added. */
export function excusePhotoIds(ctx: CoreContext, excuseId: string): string[] {
  return ctx
    .all<{
      photo_id: string;
    }>(`SELECT photo_id FROM excuse_photo WHERE excuse_id = ? ORDER BY position`, excuseId)
    .map((row) => row.photo_id);
}

/** The owner's timezone and the pact's terms, for an excuse's pact. */
export function excusePact(ctx: CoreContext, excuseId: string): (PactRow & { timezone: string }) | undefined {
  return ctx.one<PactRow & { timezone: string }>(
    `SELECT pact.*, account.timezone FROM excuse
       JOIN pact ON pact.id = excuse.pact_id
       JOIN account ON account.id = pact.owner_account_id
       WHERE excuse.id = ?`,
    excuseId,
  );
}

/** "Mon Jan 5", or "Mon Jan 5 – Fri Jan 9" for several days; on a period schedule, its periods' name (`periodName`). */
export function excuseDatesText(ctx: CoreContext, excuseId: string): string {
  const { first, last, ...pact } = ctx.one<{ first: LocalDate; last: LocalDate; schedule: string }>(
    `SELECT MIN(excuse_day.date) AS first, MAX(excuse_day.date) AS last, pact.schedule
       FROM excuse_day JOIN pact ON pact.id = excuse_day.pact_id WHERE excuse_day.excuse_id = ?`,
    excuseId,
  )!;
  const schedule = scheduleOf(pact.schedule);
  if (isPeriodSchedule(schedule)) return periodName(schedule.kind, first, last);
  return first === last ? formatDate(first) : `${formatDate(first)} – ${formatDate(last)}`;
}

/**
 * Records a reviewer's decision on an excuse waiting for approval and tells
 * the owner, and settles its days (`settleCoverDays`). Approved: they're
 * excused. Rejected: nothing to change, as its holds are released by no
 * longer waiting and its days are judged as usual.
 */
export function decideExcuse(ctx: CoreContext, excuse: ExcuseToDecide, decided: Decided, reviewerId: AccountId): void {
  const { outcome, reason } = decided;
  const now = ctx.clock.now();
  recordDecision(ctx, "excuse", excuse.id, decided, reviewerId, now);
  const days = ctx
    .all<{ date: LocalDate }>(`SELECT date FROM excuse_day WHERE excuse_id = ?`, excuse.id)
    .map((row) => row.date);
  settleCoverDays(ctx, excuse.pact_id, days, now);
  const dates = excuseDatesText(ctx, excuse.id);
  ctx.enqueue({
    recipient: excuse.owner_account_id,
    kind: "excuse-decided",
    payload: {
      itemKind: "excuse",
      itemId: excuse.id,
      pactId: excuse.pact_id,
      ...decisionDetails(decided),
      title: `${accountName(ctx, reviewerId)} ${outcome} your excuse`,
      body: `${pactName(ctx, excuse.pact_id)} · ${reason === null ? dates : `“${reason}”`}`,
      // A rejection shows as an alert on Today, where the owner can respond to it.
      url: outcome === "approved" ? APP_PATHS.excuse(excuse.id) : APP_PATHS.today,
    },
  });
}

/** Excuses waiting for approval that `reviewerId` may decide: those for pacts they review. */
function excusesToReview(ctx: CoreContext, reviewerId: AccountId): QueuedItem[] {
  const rows = ctx.all<ExcuseViewRow & { owner_name: string; recipient_name: string }>(
    `SELECT excuse.id, excuse.reason, excuse.filed_at, pact.id AS pact_id, pact.name AS pact_name,
              owner.name AS owner_name, owner.timezone, recipient.name AS recipient_name
       FROM excuse
       JOIN pact ON pact.id = excuse.pact_id
       JOIN account AS owner ON owner.id = pact.owner_account_id
       JOIN recipient ON recipient.id = pact.recipient_id
       JOIN pact_reviewer ON pact_reviewer.pact_id = pact.id AND pact_reviewer.reviewer_account_id = ?
       WHERE excuse.decision IS NULL AND excuse.withdrawn_at IS NULL
       ORDER BY excuse.filed_at, excuse.id`,
    reviewerId,
  );
  return rows.map((row) => {
    const excuse = excuseView(ctx, row);
    return {
      item: {
        kind: "excuse",
        ...excuse,
        ownerName: row.owner_name,
        heldCents: excuse.days.reduce(
          (sum, { status }) => sum + (status.kind === "missed" ? status.penaltyCents : 0),
          0,
        ),
        recipientName: row.recipient_name,
        thread: thread(ctx, row.id, true),
      },
      since: new Date(row.filed_at),
    };
  });
}

/** Excuses as review items: decided by the pact's reviewers. */
export const excuseKind: RequestKindHandler<ExcuseToDecide> = {
  kind: "excuse",
  load: (ctx, id) =>
    ctx.one<ExcuseToDecide>(
      `SELECT excuse.id, 'excuse' AS kind, excuse.withdrawn_at, excuse.withdrawn_reason, excuse.pact_id,
              pact.name AS pact_name,
              excuse.decision, pact.owner_account_id
         FROM excuse JOIN pact ON pact.id = excuse.pact_id
         WHERE excuse.id = ?`,
      id,
    ),
  deciders: (ctx, excuse) => reviewersOf(ctx, excuse.pact_id),
  apply: decideExcuse,
  describe: (_ctx, excuse) => ({ what: `excuse for ${excuse.pact_name}`, ownerPath: APP_PATHS.excuse(excuse.id) }),
  queue: excusesToReview,
  waiting: waitingExcuses,
  itemsWithPhoto: (ctx, photoId) =>
    ctx
      .all<{ excuse_id: string }>(`SELECT excuse_id FROM excuse_photo WHERE photo_id = ?`, photoId)
      .map((row) => row.excuse_id),
  pactNames: (_ctx, excuse) => [excuse.pact_name],
  moot: {
    waitingIds: (ctx) =>
      ctx
        .all<{ id: string }>(
          `SELECT id FROM excuse WHERE decision IS NULL AND withdrawn_at IS NULL ORDER BY filed_at, id`,
        )
        .map((row) => row.id),
    reason: (ctx, excuse, now) => mootReason(ctx, excuse.id, excuseOccurrences(ctx, excuse.id), now),
    withdraw: (ctx, excuse, reason, now) => {
      assertHoldsNoPenalty(ctx, excuse.id, excuseOccurrences(ctx, excuse.id));
      ctx.db
        .prepare(`UPDATE excuse SET withdrawn_at = ?, withdrawn_reason = ? WHERE id = ?`)
        .run(now.toISOString(), reason, excuse.id);
    },
  },
};

/** The occurrences an excuse covers, by date. */
function excuseOccurrences(ctx: CoreContext, excuseId: string): TouchedOccurrence[] {
  return ctx.all<TouchedOccurrence>(`SELECT pact_id, date FROM excuse_day WHERE excuse_id = ? ORDER BY date`, excuseId);
}

/** The owner's excuses waiting for a decision (or just those for `pactId`), newest first. */
function waitingExcuses(ctx: CoreContext, ownerId: AccountId, pactId?: string): TodayWaitingItem[] {
  const rows = ctx.all<{
    id: string;
    pact_id: string;
    name: string;
    filed_at: string;
    first_date: string;
    last_date: string;
  }>(
    `SELECT excuse.id, excuse.pact_id, pact.name, excuse.filed_at,
              (SELECT MIN(date) FROM excuse_day WHERE excuse_id = excuse.id) AS first_date,
              (SELECT MAX(date) FROM excuse_day WHERE excuse_id = excuse.id) AS last_date
       FROM excuse JOIN pact ON pact.id = excuse.pact_id
       WHERE pact.owner_account_id = ? AND excuse.decision IS NULL AND excuse.withdrawn_at IS NULL
         AND (? IS NULL OR pact.id = ?)
       ORDER BY excuse.filed_at DESC, excuse.id`,
    ownerId,
    pactId ?? null,
    pactId ?? null,
  );
  return rows.map((row) => ({
    kind: "excuse",
    id: row.id,
    pactId: row.pact_id,
    name: row.name,
    firstDate: row.first_date,
    lastDate: row.last_date,
    filedAt: new Date(row.filed_at),
  }));
}

/**
 * SQL: the excuse read as `excuse` (a table alias with `excuse`'s columns)
 * was rejected and its alert stands: the owner hasn't taken the L on it nor
 * filed a new excuse for any of its days. `rejectedExcuseAlerts` shows such
 * an excuse, and Today's Missed leaves its days to the alert.
 */
export function rejectedExcuseAlertStandsSql(excuse: string): string {
  return `(${excuse}.decision = 'rejected' AND ${excuse}.rejection_accepted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM excuse_day AS mine
                    JOIN excuse_day AS other ON other.pact_id = mine.pact_id AND other.date = mine.date
                    JOIN excuse AS later ON later.id = other.excuse_id
                    WHERE mine.excuse_id = ${excuse}.id AND later.filed_at > ${excuse}.filed_at))`;
}

/**
 * One alert per rejected excuse of the owner's, newest rejection first,
 * until the owner takes the L on it or files a new excuse for any of its
 * days, and while it still covers a day on the schedule. With when it was
 * rejected, for ordering among the alerts.
 */
export function rejectedExcuseAlerts(
  ctx: CoreContext,
  ownerId: AccountId,
  now: Date,
): { at: Date; alert: TodayAlert }[] {
  const rows = ctx.all<{
    id: string;
    pact_id: string;
    reject_reason: string;
    decided_at: string;
    name: string;
    timezone: string;
    reviewer_name: string;
  }>(
    `SELECT excuse.id, excuse.pact_id, excuse.reject_reason, excuse.decided_at, pact.name, owner.timezone,
              reviewer.name AS reviewer_name
       FROM excuse
       JOIN pact ON pact.id = excuse.pact_id
       JOIN account AS owner ON owner.id = pact.owner_account_id
       JOIN account AS reviewer ON reviewer.id = excuse.decided_by_account_id
       WHERE pact.owner_account_id = ? AND ${rejectedExcuseAlertStandsSql("excuse")}
       ORDER BY excuse.decided_at DESC, excuse.id`,
    ownerId,
  );
  return rows.flatMap((row) => {
    const days = excuseDays(ctx, row.id, row.pact_id, row.timezone);
    // An approved change took all its days off the schedule: nothing is owed and nothing is left to do.
    if (days.length === 0) return [];
    const { owed } = ctx.db
      .prepare(
        `SELECT COALESCE(SUM(penalty.amount_cents), 0) AS owed FROM excuse_day
         JOIN penalty ON penalty.pact_id = excuse_day.pact_id AND penalty.occurrence_date = excuse_day.date
         WHERE excuse_day.excuse_id = ? AND penalty.added_at <= ?`,
      )
      .get(row.id, row.decided_at) as { owed: number };
    const excusable = days.filter(({ status }) => skipReason(status, now) === null);
    const closing = excusable.flatMap(({ status }) => (status.kind === "missed" ? [status.excusableUntil] : []));
    const closesAt = closing.length === 0 ? null : new Date(Math.min(...closing.map((d) => d.getTime())));
    return [
      {
        at: new Date(row.decided_at),
        alert: {
          kind: "excuse-rejected",
          excuseId: row.id,
          pactId: row.pact_id,
          name: row.name,
          reviewerName: row.reviewer_name,
          reason: row.reject_reason,
          firstDate: days[0]!.date,
          lastDate: days.at(-1)!.date,
          owedAgainCents: owed,
          hasDaysNotJudged: days.some(({ status }) => status.kind === "not-judged"),
          refile: excusable.length === 0 ? null : { closesAt },
        },
      },
    ];
  });
}

/** An excuse as its reviewers and its owner see it, its days as they stand now. */
export function excuseView(ctx: CoreContext, row: ExcuseViewRow): ExcuseView {
  return {
    id: row.id,
    pactId: row.pact_id,
    pactName: row.pact_name,
    reason: row.reason,
    photoIds: excusePhotoIds(ctx, row.id),
    filedAt: new Date(row.filed_at),
    days: excuseDays(ctx, row.id, row.pact_id, row.timezone),
  };
}
