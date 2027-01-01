// The Pact core: every domain rule, behind a command/query interface.
//
// Commands are async and all-or-nothing: each runs in one SQLite transaction,
// and the notifications it produces are written to the outbox in that same
// transaction and delivered only after it commits. Queries are synchronous
// reads. The core reads time only from the Clock port.
//
// This file holds the interface and `Core`: the transaction boundary, the
// ports, what's kept in memory, and the scheduler tick's order. `as()` hands
// each call to a feature file (accounts, pacts, history, change-requests,
// evidence, excuses, money, review, connections, bedtime, anki-days,
// reminders, today), whose functions take the CoreContext (context.ts). They
// share writes (settle.ts, ending.ts, outbox.ts), reads (rows.ts, occurrence-state.ts)
// and pure rules (pact-rules.ts, occurrences.ts, changes.ts, calendar.ts,
// bill-math.ts, night-clock.ts).

import { randomUUID } from "node:crypto";
import type {
  AcceptExcuseRejectionResult,
  AcceptInviteResult,
  AcceptMissResult,
  AccountId,
  AddRecipientResult,
  AddReviewersResult,
  AnkiDecksResult,
  AppleHealthKey,
  AppleHealthStatus,
  AppleHealthUpload,
  AppleHealthUploadResult,
  AskOwnerResult,
  ChangePactResult,
  ChangePreviewResult,
  ChangeRequestResult,
  CheckNowResult,
  CreatePactResult,
  DailySummarySetting,
  DecideResult,
  DeletePactResult,
  EditPactResult,
  EvidenceResult,
  ExcuseDates,
  ExcuseOptionsResult,
  ExcusePreviewResult,
  ExcuseResult,
  FileExcuseResult,
  FirstOccurrenceResult,
  WeekStartsRequest,
  WeekStartsResult,
  Friend,
  Health,
  Invite,
  InviteLookup,
  LedgerResult,
  LedgerSummary,
  NewExcuse,
  NewPact,
  NewPayment,
  PactToCreate,
  NewRecipient,
  NotificationSetting,
  NotificationSettingState,
  PactChange,
  PactResult,
  PactSummary,
  PactTiming,
  PaymentResult,
  Profile,
  PushDevice,
  Recipient,
  RecordPaymentResult,
  RenamePactResult,
  ReplyResult,
  RequestEndResult,
  ReviewDecision,
  ReviewItem,
  SavePushSubscriptionResult,
  SetRemindersResult,
  SetTimezoneResult,
  SignInResult,
  SubmitEvidenceResult,
  Today,
  FileVacationResult,
  NewVacation,
  LastVacation,
  VacationCard,
  VacationOptions,
  VacationPreviewResult,
  VacationRequest,
  WithdrawChangeRequestResult,
  WithdrawVacationResult,
  AcceptVacationRejectionResult,
  WidgetKey,
} from "../shared/types.ts";
import {
  acceptInvite,
  accountIdForEmail,
  addRecipient,
  createInvite,
  dailySummarySetting,
  emailKey,
  friendList,
  inviteLookup,
  invitePage,
  inviteRow,
  notificationSettingList,
  recipientList,
  removePushSubscription,
  savePushSubscription,
  setDailySummary,
  setNotificationSetting,
  setTimezone,
  signIn,
} from "./accounts.ts";
import { ankiDecks, checkAnki, fetchAnki, recordAnkiChecks, type AnkiPolling } from "./anki-days.ts";
import {
  accountIdForUploadKey,
  appleHealthSessions,
  appleHealthStatus,
  disconnectAppleHealth,
  makeUploadKey,
  uploadAppleHealth,
} from "./apple-health.ts";
import { checkOura, fetchOuraSleep, judgeNights, noteOuraClock, ouraSessions, pushNoSleepData } from "./bedtime.ts";
import {
  addReviewers,
  changePact,
  changePreview,
  changeRequestPage,
  renamePact,
  requestEnd,
  setReminders,
  withdrawChangeRequest,
} from "./change-requests.ts";
import {
  connectAnki,
  connectOura,
  disconnectAnki,
  disconnectOura,
  markDisconnected,
  profile,
  type ChecksNow,
} from "./connections.ts";
import { createContext, type CoreContext } from "./context.ts";
import { openDatabase, type Db } from "./db.ts";
import { acceptMiss, evidencePage, submitEvidence } from "./evidence.ts";
import { acceptExcuseRejection, excuseOptions, excusePage, fileExcuse, previewExcuse } from "./excuses.ts";
import { endPastEndDate } from "./ending.ts";
import { ledgerList, ledgerPage, makeBills, paymentPage, recordPayment, remindOverdue } from "./money.ts";
import { remindStale } from "./stale-items.ts";
import {
  alertGivenUpEmails,
  deliverEmails,
  deliverPending,
  enqueue,
  giveUpEmails,
  pushOperatorAlert,
  releaseEmailClaims,
} from "./outbox.ts";
import {
  closeEditWindows,
  createPact,
  deletePact,
  editPact,
  firstOccurrence,
  pactList,
  pactPage,
  weekStarts,
} from "./pacts.ts";
import type { RaiseOperatorAlert } from "./operator-alerts.ts";
import type { AnkiSource, Clock, Mailer, Notifier, OuraSource, Photo, PhotoStore } from "./ports.ts";
import { droppedText, remind } from "./reminders.ts";
import {
  askOwner,
  decide,
  ownerReply,
  reviewQueue,
  viewPhoto,
  waitingOnReply,
  withdrawMoot,
  type PhotoResult,
} from "./review.ts";
import { accountRow } from "./rows.ts";
import { settleAll } from "./settle.ts";
import { todayPage } from "./today.ts";
import { waitingFor } from "./waiting.ts";
import {
  acceptVacationRejection,
  fileVacation,
  previewVacation,
  lastVacation,
  vacationCards,
  vacationOptions,
  withdrawVacation,
} from "./vacations.ts";
import { accountIdForWidgetKey, deleteWidgetKey, makeWidgetKey } from "./widget-key.ts";

export interface PactCoreOptions {
  /** SQLite file. Production: on the /data volume. */
  dbPath: string;
  clock: Clock;
  notifier: Notifier;
  /** Sends the daily summary, through the outbox. Operator alert emails go through `raiseOperatorAlert` instead. */
  mailer: Mailer;
  /** The app's address, such as "https://pact.example.com": the links in an email start with it. */
  appUrl: string;
  /**
   * The operator alert path (operator-alerts.ts): the log line and the email,
   * which must go to the same operator as `operatorEmail`. The server shares
   * it with the adapters.
   */
  raiseOperatorAlert: RaiseOperatorAlert;
  ouraSource: OuraSource;
  ankiSource: AnkiSource;
  photoStore: PhotoStore;
  /** The operator's email; their first sign-in may create an account without an invite. */
  operatorEmail: string;
  /** Where the core writes log lines. Default: console.log. */
  log?: (line: string) => void;
  /**
   * Makes the id of each new row: unique, URL-safe. Default: randomUUID. Ties on
   * a timestamp fall back to id order, so tests pass ids that rise in creation order.
   */
  newId?: () => string;
}

export interface PactCore {
  /**
   * Idempotent. An existing account always signs in. A new identity gets an
   * account on the operator's first sign-in, or with a usable invite token,
   * which the new account then claims: no one else can sign in with it or
   * accept it. Signing in doesn't use the invite up (accepting it does).
   * A new account gets `timezone`, the browser's, under its canonical name,
   * or UTC when it is missing or not a zone; an existing account keeps its own.
   */
  signIn(
    identity: { email: string; name: string },
    options?: { inviteToken?: string; timezone?: string },
  ): Promise<SignInResult>;
  /** The invite page's view of `token` for a signed-out visitor: a claimed invite shows as used. */
  invite(token: string): InviteLookup;
  /** The account signed in with `email` (whatever its case), or null if there is none. Never writes. */
  accountIdForEmail(email: string): AccountId | null;
  /** The account whose Apple Health upload key `key` is, or null for one no account has now. Never writes. */
  accountIdForUploadKey(key: string): AccountId | null;
  /** The account whose widget key `key` is, or null for one no account has now. Never writes. */
  accountIdForWidgetKey(key: string): AccountId | null;
  /** Commands and queries made as one account. */
  as(accountId: AccountId): AccountView;
  /**
   * Runs everything due by `t`, records the tick, then delivers the outbox's
   * pushes, and starts sending its emails without waiting for them.
   * Judges every occurrence due by `t` that isn't judged yet, catching up on
   * any it missed while stopped: approved evidence makes it Satisfied; evidence
   * still waiting leaves it for the decision; none makes it Missed and adds
   * the pact's penalty to the owner's ledger for its recipient. (Rejected
   * evidence already judged it.) Each is judged as of its due time. Running
   * it again for the same `t` changes nothing.
   */
  advanceTo(t: Date): Promise<void>;
  lastTick(): Date | null;
  /** Not ok when there's no tick in the last 5 minutes by the clock. */
  health(): Health;
  /** How many migrations this database has applied. */
  schemaVersion(): number;
  /** After a restore from backup: tells the operator how old the restored data is. */
  raiseRestoreAlert(): Promise<void>;
  /** Waits for the outbox deliveries started so far. Commands don't; the scheduler's tick and tests do. */
  deliveriesSettled(): Promise<void>;
  /**
   * Waits for the email pass in progress, if any. The tick starts one and
   * doesn't wait for it; shutdown waits for it briefly, and tests do.
   */
  emailsSettled(): Promise<void>;
  /** Waits for any delivery in progress, then closes the database. */
  close(): Promise<void>;
}

export interface AccountView {
  setTimezone(timezone: string): Promise<SetTimezoneResult>;
  /** A single-use invite link that expires 7 days from now. */
  createInvite(): Promise<Invite>;
  /** The invite page's view of `token` for this account: open to it if it claimed the invite. */
  invite(token: string): InviteLookup;
  /** Makes this account and the inviter friends and uses the invite up. A refusal changes nothing. */
  acceptInvite(token: string): Promise<AcceptInviteResult>;
  /** Sorted by name. */
  friends(): Friend[];
  /** Saves a recipient (a name, trimmed) to this owner's list. Names may repeat. */
  addRecipient(recipient: NewRecipient): Promise<AddRecipientResult>;
  /** This owner's saved recipients, sorted by name. */
  recipients(): Recipient[];
  /** Makes a pact, Active at once. The id of a pact this account already has answers ok and writes nothing. */
  createPact(pact: PactToCreate): Promise<CreatePactResult>;
  /**
   * Changes a pact in its edit window, by `createPact`'s rules as of when it was
   * created. The evidence kind can't change.
   */
  editPact(pactId: string, pact: NewPact): Promise<EditPactResult>;
  /** Removes a pact in its edit window, with its evidence, and tells nobody. A refusal changes nothing. */
  deletePact(pactId: string): Promise<DeletePactResult>;
  /**
   * The first occurrence a pact with `timing` would have if created now, or when
   * the pact `editing` was: the form's Check step.
   */
  firstOccurrence(timing: PactTiming, editing?: string): FirstOccurrenceResult;
  /** The weeks a Weekly count pact's form offers as its first: see `WeekStarts`. Same rule as `createPact`. */
  weekStarts(request: WeekStartsRequest): WeekStartsResult;
  /**
   * This owner's pacts, for the Pacts tab: those in their edit window first,
   * then Active, then Ended, each by name.
   */
  pacts(): PactSummary[];
  /** The pact page's terms. Someone else's pact, or none, is not found. */
  pact(pactId: string): PactResult;
  /** What `changePact` would do with `change`, term by term and as a whole. Changes nothing. */
  changePreview(pactId: string, change: PactChange): ChangePreviewResult;
  /**
   * Changes an Active pact past its edit window. Each term applies at once,
   * applies from the first occurrence not open yet, or waits with the rest as
   * one change request (`termDiffs`, changes.ts). Refused with `terms-changed`
   * when `change.loaded`, the terms the form loaded, aren't the pact's now.
   */
  changePact(pactId: string, change: PactChange): Promise<ChangePactResult>;
  /** Renames an Active pact past its edit window, at once, even while a change request or an approved end waits. */
  renamePact(pactId: string, name: string): Promise<RenamePactResult>;
  /**
   * Adds friends as reviewers to an Active pact past its edit window, at once,
   * and tells them. Ones who already review it stay as they are.
   */
  addReviewers(pactId: string, reviewerIds: AccountId[]): Promise<AddReviewersResult>;
  /** Replaces an Active pact's whole reminder list past its edit window, at once. */
  setReminders(pactId: string, reminders: string[]): Promise<SetRemindersResult>;
  /**
   * Asks to end an Active pact past its edit window, as a change request. When
   * an approved one takes effect: ending.ts.
   */
  requestEnd(pactId: string, note?: string): Promise<RequestEndResult>;
  /** A change request's page, for its owner. Someone else's, or none, is not found. */
  changeRequest(changeRequestId: string): ChangeRequestResult;
  /** The owner withdraws a change request still waiting: it leaves every queue and the terms stay. */
  withdrawChangeRequest(changeRequestId: string): Promise<WithdrawChangeRequestResult>;
  profile(): Profile;
  /** Records that the Oura adapter has just stored the account's tokens: connected as of now. */
  connectOura(): Promise<void>;
  /**
   * Checks Oura now for the account's nights waiting, as a tick would, and
   * judges them. Skipped within 15 seconds of the last check. Unreachable when
   * the call failed, unless that raised an operator alert.
   */
  checkOura(): Promise<CheckNowResult>;
  /**
   * Removes the account's Oura connection. Its Active Oura Ring pacts keep
   * running, and nights with no data are Missed.
   */
  disconnectOura(): Promise<void>;
  /** Records that the Anki adapter has just stored the account's host key: connected as of now. */
  connectAnki(): Promise<void>;
  /**
   * The account's decks and rollover hour from AnkiWeb. A command: it keeps the
   * list, which new Anki pacts are checked against.
   */
  ankiDecks(): Promise<AnkiDecksResult>;
  /** `checkOura`, for the account's Anki days open and not judged yet. */
  checkAnki(): Promise<CheckNowResult>;
  /** Removes the account's AnkiWeb connection. Its Active Anki pacts keep running, and their days count as Missed. */
  disconnectAnki(): Promise<void>;
  /** Whether Apple Health is connected (the account has an upload key), and its last upload. */
  appleHealth(): AppleHealthStatus;
  /**
   * Makes a new Apple Health upload key, which connects Apple Health and stops
   * any old key. Returned this once, in the upload URL.
   */
  makeAppleHealthKey(): Promise<AppleHealthKey>;
  /**
   * Deletes the upload key and keeps the samples. Active Apple Health pacts keep
   * running, and nights with no data are Missed.
   */
  disconnectAppleHealth(): Promise<void>;
  /**
   * Keeps an upload's samples and judges the account's Apple Health nights
   * waiting. The server has checked the key (`accountIdForUploadKey`).
   */
  uploadAppleHealth(upload: AppleHealthUpload): Promise<AppleHealthUploadResult>;
  /** Makes a new widget key, which stops any old one. Returned this once. */
  makeWidgetKey(): Promise<WidgetKey>;
  /** Deletes the widget key: what has it can't read Today any more. */
  deleteWidgetKey(): Promise<void>;
  today(): Today;
  /**
   * Submits photo evidence for the occurrence of `pactId` open when the server
   * received the last photo. A blank note is none.
   */
  submitEvidence(pactId: string, photos: Photo[], note?: string): Promise<SubmitEvidenceResult>;
  /** Takes the L on the Missed occurrence dated `occurrenceDate`: it leaves Today. The ledger doesn't change. */
  acceptMiss(pactId: string, occurrenceDate: string): Promise<AcceptMissResult>;
  /** The days `fileExcuse` would cover with `dates` now, and those it would skip and why. Writes nothing. */
  excusePreview(pactId: string, dates: ExcuseDates): ExcusePreviewResult;
  /**
   * What File excuse from the pact page offers: the owner's today, whether Days
   * ahead is offered, and the recent days an excuse would cover.
   */
  excuseOptions(pactId: string): ExcuseOptionsResult;
  /**
   * Asks the pact's reviewers to excuse the days in `excuse`'s dates that can be
   * excused now (`excuseSkipReason`, excuses.ts), fixed at filing. While it
   * waits, its Missed days' penalties are held.
   */
  fileExcuse(pactId: string, excuse: NewExcuse, photos: Photo[]): Promise<FileExcuseResult>;
  /** The excuse page, for the owner. Someone else's excuse, or none, is not found. */
  excuse(excuseId: string): ExcuseResult;
  /**
   * Takes the L on a rejected excuse: its alert and Missed days leave Today.
   * They can still be excused inside their 48 hours.
   */
  acceptExcuseRejection(excuseId: string): Promise<AcceptExcuseRejectionResult>;
  /**
   * What Plan a vacation offers: the owner's Active pacts past their edit
   * window, recurring and One-time apart, with their reviewers.
   */
  vacationOptions(): VacationOptions;
  /** What `fileVacation` would cover with `request` now, for every offered pact, and what it would skip and why. */
  vacationPreview(request: VacationRequest): VacationPreviewResult;
  /**
   * Asks the picked reviewers to excuse the ticked pacts' occurrences in the
   * vacation's dates that haven't opened yet (`coveringDays` and
   * `vacationSkipReason`, vacations.ts), fixed at filing.
   */
  fileVacation(vacation: NewVacation): Promise<FileVacationResult>;
  /** The owner's vacations waiting, and those approved whose last day hasn't passed, soonest first. */
  vacations(): VacationCard[];
  /** The owner's approved vacation that ended last, for Profile's "Last one"; null when none has ended. */
  lastVacation(): LastVacation | null;
  /** The owner withdraws a vacation waiting for approval: it covers nothing any more. */
  withdrawVacation(vacationId: string): Promise<WithdrawVacationResult>;
  /** The owner takes the L on a rejected vacation: its alert goes, with the Missed occurrences it covered. */
  acceptVacationRejection(vacationId: string): Promise<AcceptVacationRejectionResult>;
  /**
   * A photo of evidence, an excuse or a payment, for the item's owner and
   * whoever may decide it now; not found for anyone else. A query, async only
   * because the photo store is.
   */
  photo(photoId: string): Promise<PhotoResult>;
  /**
   * The items waiting for this account's decision, change requests first, then
   * oldest first. Those waiting on the owner's reply are left out.
   */
  reviewQueue(): ReviewItem[];
  /**
   * Decides an item this account may decide, in the queue or waiting on a reply.
   * The first decision is final, and the owner is told. What it does to the
   * item's occurrences, penalties or terms is its handler's (request-kinds.ts).
   */
  decide(itemId: string, decision: ReviewDecision): Promise<DecideResult>;
  /**
   * Asks the owner about an item this account may decide. It leaves every
   * reviewer's queue until the owner replies, but can still be decided.
   */
  askOwner(itemId: string, question: string): Promise<AskOwnerResult>;
  /**
   * Replies to a reviewer's question about one of the owner's waiting items: it
   * goes back into every reviewer's queue, and each is told.
   */
  reply(itemId: string, reply: string): Promise<ReplyResult>;
  /** Items this account may decide that are waiting on the owner's reply, in the Review Queue's order. */
  waitingOnReply(): ReviewItem[];
  /** One of this owner's evidence, for its page: where it stands and its questions. */
  evidence(evidenceId: string): EvidenceResult;
  /** One of this owner's payments, for its page: where it stands and its questions. */
  payment(paymentId: string): PaymentResult;
  /**
   * Records a payment to a recipient, with its screenshot, for a reviewer to
   * approve. At most what's owed less payments already waiting. The id of a
   * payment already recorded answers ok and does nothing.
   */
  recordPayment(payment: NewPayment, screenshot: Photo | null): Promise<RecordPaymentResult>;
  /** One ledger per recipient this owner's pacts name, sorted by name. */
  ledgers(): LedgerSummary[];
  /** One of this owner's ledgers with its penalties, newest first. */
  ledger(recipientId: string): LedgerResult;
  /** This account's notification settings, in display order. */
  notificationSettings(): NotificationSettingState[];
  /** Off, that kind records nothing for this account until it's turned back on. */
  setNotificationSetting(setting: NotificationSetting, enabled: boolean): Promise<NotificationSettingState[]>;
  /** The daily summary email's setting, off until turned on, and the address it goes to. */
  dailySummary(): DailySummarySetting;
  /** Turns the daily summary on or off. It doesn't follow the push settings, nor they it. */
  setDailySummary(enabled: boolean): Promise<DailySummarySetting>;
  /**
   * Sends this account's notifications to this device too. Only known push
   * services are accepted, since the server sends to what is saved here. A
   * device another account saved moves to this one.
   */
  savePushSubscription(device: PushDevice): Promise<SavePushSubscriptionResult>;
  /** Stops sending to this device, if it's this account's. */
  removePushSubscription(endpoint: string): Promise<void>;
}

/** The synchronous calls of an AccountView: its queries, `photo` apart. */
type Queries = {
  [K in keyof AccountView as AccountView[K] extends (...args: never[]) => Promise<unknown> ? never : K]: AccountView[K];
};
/** The asynchronous ones: its commands, and `photo`. */
type Commands = Omit<AccountView, keyof Queries>;

type Call = (...args: never[]) => unknown;

/** `calls` with each one replaced by what `wrap` makes of it. */
function eachCall<T extends Record<string, Call>>(calls: T, wrap: (call: Call) => Call): T {
  return Object.fromEntries(Object.entries(calls).map(([name, call]) => [name, wrap(call)])) as T;
}

export function createPactCore(options: PactCoreOptions): PactCore {
  const db = openDatabase(options.dbPath);
  return new Core(db, options);
}

/** /health fails when the last scheduler tick is older than this. */
const HEALTHY_TICK_AGE_MS = 5 * 60 * 1000;

class Core implements PactCore {
  readonly #ctx: CoreContext;
  readonly #notifier: Notifier;
  readonly #mailer: Mailer;
  readonly #appUrl: string;
  readonly #photoStore: PhotoStore;
  readonly #ouraSource: OuraSource;
  readonly #ankiSource: AnkiSource;
  readonly #operatorEmailKey: string;
  readonly #raiseOperatorAlert: RaiseOperatorAlert;
  /** Outbox deliveries run one at a time, in this chain. */
  #delivery: Promise<void> = Promise.resolve();
  /** Whether the last delivery in the chain is still waiting to start. */
  #deliveryWaiting = false;
  /** The email pass running, if any: at most one at a time, apart from `#delivery`. */
  #emailPass: Promise<void> | null = null;
  /**
   * When each account last checked Oura now, and its answer. In memory: a
   * restart forgets it, which costs at most one more call. Set before the
   * call, so two checks at once make one, and the second waits for the
   * first's answer.
   */
  readonly #ouraChecks: ChecksNow = new Map();
  /** When each account's AnkiWeb was checked, and the checks still running. */
  readonly #ankiPolling: AnkiPolling = { checks: new Map(), polls: new Map(), checksRunning: new Map() };

  constructor(db: Db, options: PactCoreOptions) {
    this.#ctx = createContext({
      db,
      clock: options.clock,
      newId: options.newId ?? randomUUID,
      log: options.log ?? ((line) => console.log(line)),
      enqueue: (notification) => enqueue(this.#ctx, notification),
      ankiChecksRunning: this.#ankiPolling.checksRunning,
    });
    this.#notifier = options.notifier;
    this.#mailer = options.mailer;
    this.#appUrl = options.appUrl;
    this.#photoStore = options.photoStore;
    this.#ouraSource = options.ouraSource;
    this.#ankiSource = options.ankiSource;
    this.#operatorEmailKey = emailKey(options.operatorEmail);
    this.#raiseOperatorAlert = options.raiseOperatorAlert;
    releaseEmailClaims(this.#ctx);
  }

  /**
   * Runs `change` as one transaction: all of it commits or none of it does.
   * In it, after `change`, the review items it left moot are withdrawn as of
   * `at` (now unless given: a tick's time), silently. Then runs
   * `afterCommit` and starts delivering the outbox, without waiting: a slow
   * push service never holds up the person who tapped. A delivery failure
   * doesn't fail the command; the notification waits for the next attempt.
   */
  async #command<T>(change: () => T, afterCommit?: (result: T) => void, at?: Date): Promise<T> {
    const result = this.#ctx.db
      .transaction(() => {
        const changed = change();
        withdrawMoot(this.#ctx, at ?? this.#ctx.clock.now());
        return changed;
      })
      .immediate();
    afterCommit?.(result);
    this.#deliverOutbox();
    return result;
  }

  #deliverOutbox(): void {
    // One still waiting reads the outbox when it starts, so it takes this command's rows too.
    if (this.#deliveryWaiting) return;
    this.#deliveryWaiting = true;
    this.#delivery = this.#delivery
      .then(() => {
        this.#deliveryWaiting = false;
        return deliverPending(this.#ctx, this.#notifier, (recipient) => reviewQueue(this.#ctx, recipient).length);
      })
      .catch((error: unknown) => this.#ctx.log(`outbox delivery stopped, will retry: ${String(error)}`));
  }

  /** Starts an email pass unless one is running. Only the tick calls it, and doesn't wait for it. */
  #deliverEmails(): void {
    if (this.#emailPass) return;
    this.#emailPass = deliverEmails(this.#ctx, this.#mailer)
      .catch((error: unknown) => this.#ctx.log(`email delivery stopped, will retry next tick: ${String(error)}`))
      .finally(() => {
        this.#emailPass = null;
      });
  }

  signIn(
    identity: { email: string; name: string },
    options: { inviteToken?: string; timezone?: string } = {},
  ): Promise<SignInResult> {
    return this.#command(() => signIn(this.#ctx, this.#operatorEmailKey, identity, options));
  }

  invite(token: string): InviteLookup {
    return inviteLookup(this.#ctx, inviteRow(this.#ctx, token), null);
  }

  accountIdForEmail(email: string): AccountId | null {
    return accountIdForEmail(this.#ctx, email);
  }

  accountIdForUploadKey(key: string): AccountId | null {
    return accountIdForUploadKey(this.#ctx, key);
  }

  accountIdForWidgetKey(key: string): AccountId | null {
    return accountIdForWidgetKey(this.#ctx, key);
  }

  as(accountId: AccountId): AccountView {
    // Every call first checks that the account exists, so no feature function
    // has to: a query as an unknown account throws `UnknownAccountError`, and
    // a command (or `photo`) rejects with it, having written nothing. The
    // check runs once per call, since a view may be kept, before the command's
    // work. It need not share the command's transaction: nothing deletes accounts.
    const exists = () => void accountRow(this.#ctx, accountId);
    const queries: Queries = {
      invite: (token) => invitePage(this.#ctx, accountId, token),
      friends: () => friendList(this.#ctx, accountId),
      recipients: () => recipientList(this.#ctx, accountId),
      firstOccurrence: (timing, editing) => firstOccurrence(this.#ctx, accountId, timing, editing),
      weekStarts: (request) => weekStarts(this.#ctx, accountId, request),
      pacts: () => pactList(this.#ctx, accountId),
      pact: (pactId) => pactPage(this.#ctx, accountId, pactId, waitingFor),
      changePreview: (pactId, change) => changePreview(this.#ctx, accountId, pactId, change),
      changeRequest: (changeRequestId) => changeRequestPage(this.#ctx, accountId, changeRequestId),
      profile: () => profile(this.#ctx, accountId),
      today: () => todayPage(this.#ctx, accountId),
      appleHealth: () => appleHealthStatus(this.#ctx, accountId),
      notificationSettings: () => notificationSettingList(this.#ctx, accountId),
      dailySummary: () => dailySummarySetting(this.#ctx, accountId),
      excusePreview: (pactId, dates) => previewExcuse(this.#ctx, accountId, pactId, dates),
      excuseOptions: (pactId) => excuseOptions(this.#ctx, accountId, pactId),
      excuse: (excuseId) => excusePage(this.#ctx, accountId, excuseId),
      vacationOptions: () => vacationOptions(this.#ctx, accountId),
      vacationPreview: (request) => previewVacation(this.#ctx, accountId, request),
      vacations: () => vacationCards(this.#ctx, accountId),
      lastVacation: () => lastVacation(this.#ctx, accountId),
      reviewQueue: () => reviewQueue(this.#ctx, accountId),
      waitingOnReply: () => waitingOnReply(this.#ctx, accountId),
      evidence: (evidenceId) => evidencePage(this.#ctx, accountId, evidenceId),
      payment: (paymentId) => paymentPage(this.#ctx, accountId, paymentId),
      ledgers: () => ledgerList(this.#ctx, accountId),
      ledger: (recipientId) => ledgerPage(this.#ctx, accountId, recipientId),
    };
    const commands: Commands = {
      setTimezone: (timezone) => this.#command(() => setTimezone(this.#ctx, accountId, timezone)),
      createInvite: () => this.#command(() => createInvite(this.#ctx, accountId)),
      acceptInvite: (token) => this.#command(() => acceptInvite(this.#ctx, accountId, token)),
      addRecipient: (recipient) => this.#command(() => addRecipient(this.#ctx, accountId, recipient)),
      createPact: (pact) => this.#command(() => createPact(this.#ctx, accountId, pact)),
      editPact: (pactId, pact) => this.#command(() => editPact(this.#ctx, accountId, pactId, pact)),
      deletePact: (pactId) => this.#command(() => deletePact(this.#ctx, accountId, pactId)),
      changePact: (pactId, change) => this.#command(() => changePact(this.#ctx, accountId, pactId, change)),
      renamePact: (pactId, name) => this.#command(() => renamePact(this.#ctx, accountId, pactId, name)),
      addReviewers: (pactId, reviewerIds) =>
        this.#command(() => addReviewers(this.#ctx, accountId, pactId, reviewerIds)),
      setReminders: (pactId, reminders) => this.#command(() => setReminders(this.#ctx, accountId, pactId, reminders)),
      requestEnd: (pactId, note) => this.#command(() => requestEnd(this.#ctx, accountId, pactId, note)),
      withdrawChangeRequest: (changeRequestId) =>
        this.#command(() => withdrawChangeRequest(this.#ctx, accountId, changeRequestId)),
      checkOura: () =>
        checkOura(this.#ctx, accountId, this.#ouraChecks, this.#ouraSource, (change) => this.#command(change)),
      disconnectOura: () => this.#command(() => disconnectOura(this.#ctx, accountId)),
      connectAnki: () => this.#command(() => connectAnki(this.#ctx, accountId, this.#ankiPolling.polls)),
      ankiDecks: () => ankiDecks(this.#ctx, accountId, this.#ankiSource, (change) => this.#command(change)),
      checkAnki: () =>
        checkAnki(this.#ctx, accountId, this.#ankiPolling, this.#ankiSource, (change) => this.#command(change)),
      disconnectAnki: () => this.#command(() => disconnectAnki(this.#ctx, accountId)),
      makeAppleHealthKey: () => this.#command(() => makeUploadKey(this.#ctx, accountId, this.#appUrl)),
      disconnectAppleHealth: () => this.#command(() => disconnectAppleHealth(this.#ctx, accountId)),
      uploadAppleHealth: (upload) => this.#command(() => uploadAppleHealth(this.#ctx, accountId, upload)),
      makeWidgetKey: () => this.#command(() => makeWidgetKey(this.#ctx, accountId, this.#appUrl)),
      deleteWidgetKey: () => this.#command(() => deleteWidgetKey(this.#ctx, accountId)),
      connectOura: () => this.#command(() => connectOura(this.#ctx, accountId)),
      setNotificationSetting: (setting, enabled) =>
        this.#command(() => setNotificationSetting(this.#ctx, accountId, setting, enabled)),
      setDailySummary: (enabled) => this.#command(() => setDailySummary(this.#ctx, accountId, enabled)),
      savePushSubscription: (device) => this.#command(() => savePushSubscription(this.#ctx, accountId, device)),
      removePushSubscription: (endpoint) => this.#command(() => removePushSubscription(this.#ctx, accountId, endpoint)),
      submitEvidence: (pactId, photos, note) =>
        submitEvidence(this.#ctx, accountId, pactId, photos, note, this.#photoStore, (change) => this.#command(change)),
      acceptMiss: (pactId, occurrenceDate) =>
        this.#command(() => acceptMiss(this.#ctx, accountId, pactId, occurrenceDate)),
      fileExcuse: (pactId, excuse, photos) =>
        fileExcuse(this.#ctx, accountId, pactId, excuse, photos, this.#photoStore, (change) => this.#command(change)),
      acceptExcuseRejection: (excuseId) => this.#command(() => acceptExcuseRejection(this.#ctx, accountId, excuseId)),
      fileVacation: (vacation) => this.#command(() => fileVacation(this.#ctx, accountId, vacation)),
      withdrawVacation: (vacationId) => this.#command(() => withdrawVacation(this.#ctx, accountId, vacationId)),
      acceptVacationRejection: (vacationId) =>
        this.#command(() => acceptVacationRejection(this.#ctx, accountId, vacationId)),
      recordPayment: (payment, screenshot) =>
        recordPayment(this.#ctx, accountId, payment, screenshot, this.#photoStore, (change) => this.#command(change)),
      photo: (photoId) => viewPhoto(this.#ctx, accountId, photoId, this.#photoStore),
      askOwner: (itemId, question) => this.#command(() => askOwner(this.#ctx, accountId, itemId, question)),
      reply: (itemId, reply) => this.#command(() => ownerReply(this.#ctx, accountId, itemId, reply)),
      decide: (itemId, decision) => this.#command(() => decide(this.#ctx, accountId, itemId, decision)),
    };
    return {
      ...eachCall(queries, (call) => (...args) => {
        exists();
        return call(...args);
      }),
      ...eachCall(commands, (call) => (...args) => {
        try {
          exists();
        } catch (error) {
          return Promise.reject(error);
        }
        return call(...args);
      }),
    };
  }

  async advanceTo(t: Date): Promise<void> {
    // Before the transaction, never in it: a slow Oura can't hold up other writes.
    // An account whose call throws has no data this tick; the next one retries.
    const fetched = await fetchOuraSleep(this.#ctx, this.#ouraSource, t);
    const checked = await fetchAnki(this.#ctx, this.#ankiSource, this.#ankiPolling, t);
    const { dropped, givenUp } = await this.#command(
      () => {
        // Before this tick's email pass: an email 24 hours old is never tried again.
        const givenUp = alertGivenUpEmails(this.#ctx, giveUpEmails(this.#ctx, t));
        closeEditWindows(this.#ctx, t);
        // Before judging at due times: a check made before a day's due time can still satisfy it.
        recordAnkiChecks(this.#ctx, checked.checks);
        settleAll(this.#ctx, t);
        for (const account of fetched.disconnected) markDisconnected(this.#ctx, "oura", account, fetched.askedAt);
        noteOuraClock(this.#ctx, fetched.sleep, t);
        judgeNights(this.#ctx, "oura", t, ouraSessions(fetched.sleep));
        // Uploads judge as they arrive; this judges at close the nights none decided.
        judgeNights(this.#ctx, "apple_health", t, (account, from) => appleHealthSessions(this.#ctx, account, from));
        pushNoSleepData(this.#ctx, t);
        const dropped = remind(this.#ctx, t);
        endPastEndDate(this.#ctx, t);
        makeBills(this.#ctx, t);
        remindOverdue(this.#ctx, t);
        remindStale(this.#ctx, t, this.#appUrl);
        this.#ctx.db
          .prepare(
            `INSERT INTO scheduler_state (id, last_tick_at) VALUES (1, ?)
             ON CONFLICT (id) DO UPDATE SET last_tick_at = excluded.last_tick_at`,
          )
          .run(t.toISOString());
        return { dropped, givenUp };
      },
      ({ dropped }) => {
        for (const drop of dropped) {
          this.#ctx.log(
            `reminder dropped: pact ${drop.pactId}, ${drop.time} for ${drop.date}, ` +
              `${Math.floor(drop.lateMs / 60_000)} min late at ${t.toISOString()}`,
          );
        }
      },
      t,
    );
    // Raised once committed. Neither the log line nor the email depends on delivery, and the tick doesn't wait for the email.
    if (dropped.length > 0) {
      this.#raiseOperatorAlert({
        title: "reminders dropped after downtime",
        text: `${droppedText(dropped.length)} after downtime`,
      });
    }
    for (const text of givenUp) this.#raiseOperatorAlert({ title: "daily summary given up", text, withoutEmail: true });
    // Apart from the pushes, and not waited for: a slow mail server never holds up the tick.
    this.#deliverEmails();
    await this.#delivery;
  }

  lastTick(): Date | null {
    const row = this.#ctx.one<{ last_tick_at: string }>(`SELECT last_tick_at FROM scheduler_state WHERE id = 1`);
    return row ? new Date(row.last_tick_at) : null;
  }

  health(): Health {
    const lastTick = this.lastTick();
    const ok = lastTick !== null && this.#ctx.clock.now().getTime() - lastTick.getTime() <= HEALTHY_TICK_AGE_MS;
    return { ok, lastTick };
  }

  schemaVersion(): number {
    return this.#ctx.db.pragma("user_version", { simple: true }) as number;
  }

  async raiseRestoreAlert(): Promise<void> {
    // The log line and the email go first, and even when the database can't say its last tick:
    // they are the channels that never depend on it. The push may not reach a restored database's operator.
    const title = "database restored from backup";
    const said = "database restored from backup; last scheduler tick before the restore";
    let lastTick: string | null;
    try {
      lastTick = this.lastTick()?.toISOString() ?? null;
    } catch (error) {
      this.#raiseOperatorAlert({ title, text: `${said}: unknown, reading it failed: ${String(error)}` });
      throw error;
    }
    this.#raiseOperatorAlert({ title, text: `${said}: ${lastTick ?? "none"}` });
    await this.#command(() =>
      pushOperatorAlert(
        this.#ctx,
        { alert: "database-restored", lastTick },
        `Database restored from backup. Last tick: ${lastTick ?? "none"}`,
      ),
    );
    await this.#delivery;
  }

  deliveriesSettled(): Promise<void> {
    return this.#delivery;
  }

  async emailsSettled(): Promise<void> {
    await this.#emailPass;
  }

  async close(): Promise<void> {
    await this.#delivery;
    this.#ctx.db.close();
  }
}
