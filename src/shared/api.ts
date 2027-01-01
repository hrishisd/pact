// The JSON API between the client and the server: paths and the shapes of
// request and response bodies. Domain shapes come from ./types.ts.

import type {
  AccountId,
  AnkiDecksResult,
  AppleHealthKey,
  AppleHealthSampleFields,
  AppleHealthStatus,
  CheckNowResult,
  AcceptExcuseRejectionResult,
  AcceptVacationRejectionResult,
  AcceptInviteResult,
  AcceptMissResult,
  AddRecipientResult,
  AddReviewersResult,
  AskOwnerResult,
  ClockTime,
  DailySummarySetting,
  DatedReminder,
  EvidenceResult,
  PaymentResult,
  ReplyResult,
  ChangePactResult,
  ChangePreviewResult,
  ChangeRequestResult,
  PactChange,
  RenamePactResult,
  RequestEndResult,
  SetRemindersResult,
  WithdrawChangeRequestResult,
  CreatePactResult,
  DeletePactResult,
  EditPactResult,
  ExcuseOptionsResult,
  ExcusePreviewResult,
  ExcuseDates,
  ExcuseResult,
  FileExcuseResult,
  DecideResult,
  FirstOccurrenceResult,
  WeekStartsRequest,
  WeekStartsResult,
  Friend,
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
  PactResult,
  PactTiming,
  PactSummary,
  Profile,
  PushDevice,
  Recipient,
  RecordPaymentResult,
  ReviewDecision,
  ReviewItem,
  SavePushSubscriptionResult,
  SetTimezoneResult,
  SubmitEvidenceResult,
  Today,
  FileVacationResult,
  LastVacation,
  NewVacation,
  VacationCard,
  VacationOptions,
  VacationPreviewResult,
  VacationRequest,
  WithdrawVacationResult,
  WidgetKey,
} from "./types.ts";

/**
 * A value as it arrives after a trip through JSON: every Date is its ISO 8601
 * string. Every response type is wrapped in this, those without dates too,
 * so a Date added to one later can't reach the client mistyped.
 */
export type Json<T> = T extends Date
  ? string
  : T extends (infer U)[]
    ? Json<U>[]
    : T extends object
      ? { [K in keyof T]: Json<T[K]> }
      : T;

/** Better Auth's routes live under this path. */
export const AUTH_BASE_PATH = "/api/auth";

/** Where Better Auth sends the browser, with ?error=<code>, when sign-in fails. */
export const AUTH_ERROR_PATH = "/auth-error";

/**
 * Development only: signs in without Google (see docs/agents/local-dev.md).
 * `?as=operator`, or `?email=…&name=…&invite=<token>` for anyone else.
 */
export const DEV_SIGN_IN_PATH = "/api/dev/sign-in";

/**
 * Development only, with PACT_DEV_CLOCK=1: `POST { minutes }` moves the
 * server's clock that far forward and runs the scheduler's tick up to the new
 * time. Answers `{ now }`, an ISO 8601 time. See docs/agents/local-dev.md.
 */
export const DEV_ADVANCE_PATH = "/api/dev/advance";

export interface DevAdvanceRequest {
  minutes: number;
}

/** The plain page for a Google account that has no invite. */
export const INVITE_REQUIRED_PATH = "/invite-required";

/**
 * Sign-in from an invite link carries the link's token through Google's
 * redirect in the OAuth state: the client passes
 * `additionalData: { [INVITE_TOKEN_SIGN_IN_KEY]: token }` to
 * `signIn.social`, and the server hands it to the core when Google's
 * callback would create a new account.
 */
export const INVITE_TOKEN_SIGN_IN_KEY = "inviteToken";

/**
 * Every sign-in carries the browser's IANA timezone through Google's redirect
 * the same way, under this key: a new account is created with it.
 */
export const TIMEZONE_SIGN_IN_KEY = "timezone";

/**
 * How connecting Oura went, on the new pact form's URL after Oura's callback:
 * `/pacts/new?oura=connected`, `cancelled` (the owner said no on Oura's page),
 * `failed`, or `unavailable` (Oura isn't set up on this server).
 */
export const OURA_RESULT_PARAM = "oura";
export type OuraResult = "connected" | "cancelled" | "failed" | "unavailable";

/** The app's own pages, for its navigation and for where a notification opens. */
export const APP_PATHS = {
  today: "/",
  pacts: "/pacts",
  newPact: "/pacts/new",
  review: "/review",
  ledgers: "/ledgers",
  pact: (pactId: string) => `/pacts/${encodeURIComponent(pactId)}`,
  editPact: (pactId: string) => `/pacts/${encodeURIComponent(pactId)}/edit`,
  /** Request change: the pact's terms, each with Change. */
  changePact: (pactId: string) => `/pacts/${encodeURIComponent(pactId)}/change`,
  changeRequest: (changeRequestId: string) => `/changes/${encodeURIComponent(changeRequestId)}`,
  ledger: (recipientId: string) => `/ledgers/${encodeURIComponent(recipientId)}`,
  excuse: (excuseId: string) => `/excuses/${encodeURIComponent(excuseId)}`,
  /** Evidence's page, for its owner: where a reviewer's question about it opens. */
  evidence: (evidenceId: string) => `/evidence/${encodeURIComponent(evidenceId)}`,
  /** A payment's page, for its owner: where a reviewer's question about it opens. */
  payment: (paymentId: string) => `/payments/${encodeURIComponent(paymentId)}`,
  /** The device's push and the account's notification settings, opened from Profile. */
  notifications: "/notifications",
  /** Plan a vacation, opened from Profile. */
  newVacation: "/vacation/new",
  /** Today with the Profile sheet open: where a vacation's decision and questions open. */
  profile: "/profile",
  /** An invite link. It shows before sign-in, so the app reads it apart from the other pages. */
  invite: (token: string) => `/invite/${encodeURIComponent(token)}`,
  /** Apple Health setup: the upload key and URL, the Pact Health Shortcut's steps, the last upload. From Create pact and Profile. */
  appleHealth: "/apple-health",
} as const;

/**
 * The JSON API's routes. Callers encode their arguments; the server registers
 * its routes by calling these with ":param" placeholders, which must not be
 * encoded.
 */
export const API_PATHS = {
  me: "/api/me",
  /** A browser visit, not JSON: redirects to Oura's authorize page. */
  ouraConnect: "/api/oura/connect",
  /** Where Oura sends the browser back; it redirects to the new pact form with OURA_RESULT_PARAM. */
  ouraCallback: "/api/oura/callback",
  /** POST (no body): check Oura now for the account's nights not judged yet. The core ignores checks that come too fast. */
  ouraCheck: "/api/oura/check",
  /** POST (no body): remove the account's Oura connection; answers with the profile. */
  ouraDisconnect: "/api/oura/disconnect",
  /** POST the AnkiWeb email and password: Pact trades them for AnkiWeb's host key and drops the password. */
  ankiConnect: "/api/anki/connect",
  /** GET: the account's deck list from AnkiWeb, for the deck picker. */
  ankiDecks: "/api/anki/decks",
  /** POST (no body): check AnkiWeb now for the account's Anki days not judged yet. The core ignores checks that come too fast. */
  ankiCheck: "/api/anki/check",
  /** POST (no body): remove the account's AnkiWeb connection; answers with the profile. */
  ankiDisconnect: "/api/anki/disconnect",
  /** GET: the account's Apple Health connection and last upload, for the setup page. */
  appleHealth: "/api/apple-health",
  /** POST (no body): make a new upload key, which replaces the old one; answers with the upload URL, shown once. */
  appleHealthKey: "/api/apple-health/key",
  /** POST (no body): delete the account's upload key, which disconnects Apple Health; answers with the profile. */
  appleHealthDisconnect: "/api/apple-health/disconnect",
  /**
   * POST from the Pact Health Shortcut, not the app: Apple Health samples,
   * one `type|start|end|value|source` per line (or JSON, see
   * `AppleHealthSamplesRequest`). Authenticated by the upload key in `?key=`
   * or `Authorization: Bearer`, never a session; answers in plain text.
   */
  appleHealthSamples: "/api/apple-health/samples",
  /** POST (no body): make a new widget key, which replaces the old one; answers with the key, shown once. */
  widgetKey: "/api/widget-key",
  /** POST (no body): delete the account's widget key; answers with the profile. */
  deleteWidgetKey: "/api/widget-key/delete",
  /**
   * POST from Claude, not the app: an MCP server with one tool, which reads
   * Today (src/server/mcp.ts). Authenticated by the widget key as
   * `Authorization: Bearer`, never a session.
   */
  mcp: "/api/mcp",
  timezone: "/api/me/timezone",
  today: "/api/today",
  invites: "/api/invites",
  /** Needs no session: the invite page shows to signed-out visitors. */
  invite: <T extends string>(token: T) => `/api/invites/${token}` as const,
  acceptInvite: <T extends string>(token: T) => `/api/invites/${token}/accept` as const,
  friends: "/api/friends",
  recipients: "/api/recipients",
  pacts: "/api/pacts",
  firstOccurrence: "/api/pacts/first-occurrence",
  weekStarts: "/api/pacts/week-starts",
  pact: <T extends string>(pactId: T) => `/api/pacts/${pactId}` as const,
  evidence: <T extends string>(pactId: T) => `/api/pacts/${pactId}/evidence` as const,
  /** `date` is the occurrence's day, "YYYY-MM-DD". */
  acceptMiss: <T extends string, D extends string>(pactId: T, date: D) =>
    `/api/pacts/${pactId}/occurrences/${date}/accept-miss` as const,
  /**
   * GET: a photo's bytes and type, not JSON. Evidence photos are for the
   * pact's owner and reviewers; a payment's screenshot for the owner and the
   * reviewers of any of their pacts with its recipient. Anyone else gets the
   * 404 an unknown photo does.
   */
  photo: <T extends string>(photoId: T) => `/api/photos/${photoId}` as const,
  /** POST: what sending a change to the pact would do (the Request change verdict). */
  changePreview: <T extends string>(pactId: T) => `/api/pacts/${pactId}/change/preview` as const,
  /** POST: change the pact after its edit window. */
  changePact: <T extends string>(pactId: T) => `/api/pacts/${pactId}/change` as const,
  /** POST: rename the pact after its edit window, at once. */
  renamePact: <T extends string>(pactId: T) => `/api/pacts/${pactId}/name` as const,
  /** POST: add reviewers to the pact after its edit window, at once. */
  addReviewers: <T extends string>(pactId: T) => `/api/pacts/${pactId}/reviewers` as const,
  /** POST: set the pact's reminders after its edit window, at once. */
  setReminders: <T extends string>(pactId: T) => `/api/pacts/${pactId}/reminders` as const,
  /** POST: ask to end the pact. */
  endPact: <T extends string>(pactId: T) => `/api/pacts/${pactId}/end` as const,
  /** GET: a change request's page, for its owner. */
  changeRequest: <T extends string>(changeRequestId: T) => `/api/changes/${changeRequestId}` as const,
  /** POST (no body): withdraw a change request still waiting. */
  withdrawChangeRequest: <T extends string>(changeRequestId: T) => `/api/changes/${changeRequestId}/withdraw` as const,
  /** POST: file an excuse for the pact. */
  excuses: <T extends string>(pactId: T) => `/api/pacts/${pactId}/excuses` as const,
  /** GET, with `?from=YYYY-MM-DD&to=YYYY-MM-DD`: the days an excuse with those dates would cover. */
  excusePreview: <T extends string>(pactId: T) => `/api/pacts/${pactId}/excuses/preview` as const,
  /** GET: what File excuse from the pact page offers. */
  excuseOptions: <T extends string>(pactId: T) => `/api/pacts/${pactId}/excuses/options` as const,
  /** GET: the excuse page. */
  excuse: <T extends string>(excuseId: T) => `/api/excuses/${excuseId}` as const,
  /** POST (no body): Take the L on a rejected excuse. */
  acceptExcuseRejection: <T extends string>(excuseId: T) => `/api/excuses/${excuseId}/accept-rejection` as const,
  /** GET: the owner's vacations waiting for approval or approved, through their last day. POST: file a vacation. */
  vacations: "/api/vacations",
  /** GET: the owner's last approved vacation that has ended, or null. */
  lastVacation: "/api/vacations/last",
  /** GET: what Plan a vacation offers. */
  vacationOptions: "/api/vacations/options",
  /** POST: what a vacation with some dates and pacts would cover. */
  vacationPreview: "/api/vacations/preview",
  /** POST (no body): withdraw a vacation still waiting. */
  withdrawVacation: <T extends string>(vacationId: T) => `/api/vacations/${vacationId}/withdraw` as const,
  acceptVacationRejection: <T extends string>(vacationId: T) =>
    `/api/vacations/${vacationId}/accept-rejection` as const,
  reviewQueue: "/api/review",
  /** GET: items the account may decide that are waiting on their owner's reply. */
  waitingOnReply: "/api/review/waiting-on-reply",
  decide: <T extends string>(itemId: T) => `/api/review/${itemId}/decision` as const,
  /** POST: a reviewer asks the owner about an item instead of deciding it. */
  askOwner: <T extends string>(itemId: T) => `/api/review/${itemId}/question` as const,
  /** POST: the owner replies to a reviewer's question about one of their items. */
  reply: <T extends string>(itemId: T) => `/api/review/${itemId}/reply` as const,
  /** GET: evidence's page, for its owner. */
  evidenceItem: <T extends string>(evidenceId: T) => `/api/evidence/${evidenceId}` as const,
  /** GET: a payment's page, for its owner. */
  paymentItem: <T extends string>(paymentId: T) => `/api/payments/${paymentId}` as const,
  ledgers: "/api/ledgers",
  ledger: <T extends string>(recipientId: T) => `/api/ledgers/${recipientId}` as const,
  payments: <T extends string>(recipientId: T) => `/api/ledgers/${recipientId}/payments` as const,
  notifications: "/api/notifications",
  /** POST `{ enabled }`: turns the daily summary email on or off. */
  dailySummary: "/api/notifications/daily-summary",
  pushSubscriptions: "/api/push-subscriptions",
} as const;

/**
 * Reconnecting Oura (from Today, a pact or Profile) starts at this address
 * instead of `API_PATHS.ouraConnect`: Oura's callback then brings the browser
 * back to Today, with OURA_RESULT_PARAM, rather than to the new pact form.
 */
export const OURA_RECONNECT_PATH = `${API_PATHS.ouraConnect}?then=today`;

/**
 * The largest photo the server accepts. A shrunk photo is about 100–180 KB and
 * a phone's original 3–5 MB, so this catches a shrink that silently failed.
 */
export const MAX_PHOTO_BYTES = 1024 * 1024;

/** The multipart field each photo of some evidence, or a payment's screenshot, is sent in. */
export const EVIDENCE_PHOTO_FIELD = "photo";

/** The evidence form's optional note field. */
export const EVIDENCE_NOTE_FIELD = "note";

/** The payment form's field for the id the client made for the payment, a UUID; optional. */
export const PAYMENT_ID_FIELD = "id";

/** The payment form's field for the amount paid, in US cents, as decimal digits (e.g. "1000" for $10). */
export const PAYMENT_AMOUNT_FIELD = "amountCents";

/** The payment form's optional note field. */
export const PAYMENT_NOTE_FIELD = "note";

/** The excuse form's fields: its dates, "YYYY-MM-DD", and its reason. Photos go in EVIDENCE_PHOTO_FIELD. */
export const EXCUSE_FROM_FIELD = "from";
export const EXCUSE_TO_FIELD = "to";
export const EXCUSE_REASON_FIELD = "reason";

/** The photo types the server accepts and serves back: JPEG, which the client always sends after shrinking. */
export const PHOTO_CONTENT_TYPES: readonly string[] = ["image/jpeg"];

/** The answer of a route that only ever succeeds. */
export interface OkResponse {
  ok: true;
}

/** POST /api/invites: a new single-use invite, expiring 7 days from now. */
export type CreateInviteResponse = Json<Invite>;

/** GET /api/invites/:token, with or without a session. */
export type InviteLookupResponse = Json<InviteLookup>;

/** POST /api/invites/:token/accept (no body). */
export type AcceptInviteResponse = Json<AcceptInviteResult>;

/** GET /api/friends */
export type FriendsResponse = Json<Friend[]>;

/** GET /api/recipients: the owner's saved recipients. */
export type RecipientsResponse = Json<Recipient[]>;

/** POST /api/recipients */
export type AddRecipientRequest = NewRecipient;
export type AddRecipientResponse = Json<AddRecipientResult>;

/** POST /api/pacts */
export type CreatePactRequest = PactToCreate;
export type CreatePactResponse = Json<CreatePactResult>;

/** PUT /api/pacts/:id: an edit in the pact's edit window. */
export type EditPactRequest = NewPact;
export type EditPactResponse = Json<EditPactResult>;

/** DELETE /api/pacts/:id (no body): a delete in the pact's edit window. */
export type DeletePactResponse = Json<DeletePactResult>;

/** POST /api/pacts/first-occurrence: the form's Check step, before the pact exists or its edit is saved. */
export type FirstOccurrenceRequest = PactTiming & {
  /** The pact being edited: the rule then counts from when it was created. */
  editing?: string;
};
export type FirstOccurrenceResponse = Json<FirstOccurrenceResult>;

/** POST /api/pacts/week-starts: the weeks a Weekly count pact's Schedule step offers as its first. */
export type WeekStartsRequestBody = WeekStartsRequest;
export type WeekStartsResponse = Json<WeekStartsResult>;

/**
 * POST /api/pacts/:id/change/preview and POST /api/pacts/:id/change: every
 * term, changed or not, the terms the form loaded, and an optional note. A
 * body of another shape is a 400 "invalid-request"; the core's refusals are 200s.
 */
export type ChangePactRequest = PactChange;
export type ChangePreviewResponse = Json<ChangePreviewResult>;
export type ChangePactResponse = Json<ChangePactResult>;

/**
 * The pact page's changes that apply at once, each sending only its own
 * term: POST /api/pacts/:id/name, /reviewers (only the reviewers added) and
 * /reminders (the whole list). A body of another shape is a 400
 * "invalid-request"; the core's refusals are 200s.
 */
export interface RenamePactRequest {
  name: string;
}
export type RenamePactResponse = Json<RenamePactResult>;
export interface AddReviewersRequest {
  reviewerIds: AccountId[];
}
export type AddReviewersResponse = Json<AddReviewersResult>;
export interface SetRemindersRequest {
  reminders: (ClockTime | DatedReminder)[];
}
export type SetRemindersResponse = Json<SetRemindersResult>;

/** POST /api/pacts/:id/end, with an optional note. */
export interface EndPactRequest {
  note?: string;
}
export type EndPactResponse = Json<RequestEndResult>;

/** GET /api/changes/:id: someone else's change request, or none, is a 200 refusal. */
export type ChangeRequestResponse = Json<ChangeRequestResult>;

/** POST /api/changes/:id/withdraw (no body). */
export type WithdrawChangeRequestResponse = Json<WithdrawChangeRequestResult>;

/** GET /api/pacts: the Pacts tab. */
export type PactsResponse = Json<PactSummary>[];

/** GET /api/pacts/:id: the pact page. Someone else's pact, or none, is a 200 refusal. */
export type PactResponse = Json<PactResult>;

/**
 * POST /api/pacts/:id/evidence: multipart form data with one `photo` file
 * per photo, in the order taken, and an optional EVIDENCE_NOTE_FIELD. A
 * photo over MAX_PHOTO_BYTES is a 400 "photo-too-large"; a `photo` field
 * that isn't a file, a type outside PHOTO_CONTENT_TYPES, or a note that's a
 * file is a 400 "invalid-request". The core's refusals, "no-photos" and
 * "too-many-photos" included, are 200s.
 */
export type SubmitEvidenceResponse = Json<SubmitEvidenceResult>;

/**
 * POST /api/pacts/:id/occurrences/:date/accept-miss (no body): the owner
 * accepts a Missed occurrence (Take the L). A date not shaped "YYYY-MM-DD"
 * is a 400 "invalid-request"; the core's refusals are 200s.
 */
export type AcceptMissResponse = Json<AcceptMissResult>;

/**
 * POST /api/pacts/:id/excuses: multipart form data with EXCUSE_FROM_FIELD,
 * EXCUSE_TO_FIELD and EXCUSE_REASON_FIELD, and one `photo` file per photo
 * (0–3). A missing or non-text field, a photo over MAX_PHOTO_BYTES or of a
 * type outside PHOTO_CONTENT_TYPES is a 400, as for evidence; the core's
 * refusals ("too-many-photos" and "invalid-dates" included) are 200s.
 */
export type FileExcuseRequest = NewExcuse;
export type FileExcuseResponse = Json<FileExcuseResult>;

/** GET /api/pacts/:id/excuses/preview?from=&to= (both required, else a 400). The core's refusals are 200s. */
export type ExcusePreviewQuery = ExcuseDates;
export type ExcusePreviewResponse = Json<ExcusePreviewResult>;

/** GET /api/pacts/:id/excuses/options */
export type ExcuseOptionsResponse = Json<ExcuseOptionsResult>;

/** GET /api/excuses/:id: the excuse page. Someone else's excuse, or none, is a 200 refusal. */
export type ExcuseResponse = Json<ExcuseResult>;

/** POST /api/excuses/:id/accept-rejection (no body). */
export type AcceptExcuseRejectionResponse = Json<AcceptExcuseRejectionResult>;

/** GET /api/vacations/options. */
export type VacationOptionsResponse = Json<VacationOptions>;

/** POST /api/vacations/preview. A body of another shape is a 400; the core's refusals are 200s. */
export type VacationPreviewRequest = VacationRequest;
export type VacationPreviewResponse = Json<VacationPreviewResult>;

/** POST /api/vacations. A body of another shape is a 400; the core's refusals are 200s. */
export type FileVacationRequest = NewVacation;
export type FileVacationResponse = Json<FileVacationResult>;

/** GET /api/vacations: the owner's vacations for Profile. */
export type VacationsResponse = Json<VacationCard>[];

/** GET /api/vacations/last: Profile's "Last one", or null. */
export type LastVacationResponse = Json<LastVacation> | null;

/** POST /api/vacations/:id/withdraw (no body). */
export type WithdrawVacationResponse = Json<WithdrawVacationResult>;

/** POST /api/vacations/:id/accept-rejection (no body). */
export type AcceptVacationRejectionResponse = Json<AcceptVacationRejectionResult>;

/** GET /api/review: the signed-in account's Review Queue, change requests first, then the rest oldest first. */
export type ReviewQueueResponse = Json<ReviewItem[]>;

/**
 * POST /api/review/:id/decision. A body of another shape is a 400
 * "invalid-request"; the core's refusals ("blank-reason" included) are 200s.
 */
export type DecideRequest = ReviewDecision;
export type DecideResponse = Json<DecideResult>;

/** GET /api/review/waiting-on-reply: in the Review Queue's order. */
export type WaitingOnReplyResponse = Json<ReviewItem[]>;

/**
 * POST /api/review/:id/question. A body without a string `question` is a 400
 * "invalid-request"; the core's refusals ("blank-question" included) are 200s.
 */
export interface AskOwnerRequest {
  question: string;
}
export type AskOwnerResponse = Json<AskOwnerResult>;

/** POST /api/review/:id/reply, as the item's owner. Shapes and refusals as for a question. */
export interface ReplyRequest {
  reply: string;
}
export type ReplyResponse = Json<ReplyResult>;

/** GET /api/evidence/:id: the evidence's page. Someone else's evidence, or none, is a 200 refusal. */
export type EvidenceResponse = Json<EvidenceResult>;

/** GET /api/payments/:id: the payment's page. Someone else's payment, or none, is a 200 refusal. */
export type PaymentResponse = Json<PaymentResult>;

/** GET /api/ledgers: the Ledgers tab, one per recipient, sorted by name. */
export type LedgersResponse = Json<LedgerSummary>[];

/** GET /api/ledgers/:recipientId: a ledger's page. Another account's recipient, or none, is a 200 refusal. */
export type LedgerResponse = Json<LedgerResult>;

/**
 * POST /api/ledgers/:recipientId/payments: multipart form data with the
 * amount in PAYMENT_AMOUNT_FIELD, an optional PAYMENT_NOTE_FIELD, the
 * payment's id in PAYMENT_ID_FIELD, and the screenshot as one `photo` file.
 * A screenshot over MAX_PHOTO_BYTES is a 400 "photo-too-large"; an amount
 * that isn't a number, an id that isn't a UUID, a field of the wrong kind,
 * more than one `photo`, or a type outside PHOTO_CONTENT_TYPES is a 400
 * "invalid-request". The core's refusals, "no-screenshot" and
 * "invalid-amount" (say, a fraction of a cent) included, are 200s.
 */
export type RecordPaymentRequest = Omit<NewPayment, "recipientId">;
export type RecordPaymentResponse = Json<RecordPaymentResult>;

/** GET /api/notifications: the account's settings, the daily summary's, and the key a browser subscribes with. */
export interface NotificationsResponse {
  settings: NotificationSettingState[];
  dailySummary: DailySummarySetting;
  vapidPublicKey: string;
}

/** POST /api/notifications: turns one setting on or off. Answers with all of them. */
export interface SetNotificationSettingRequest {
  setting: NotificationSetting;
  enabled: boolean;
}
export type SetNotificationSettingResponse = Json<NotificationSettingState[]>;

/** POST /api/notifications/daily-summary: turns the daily summary on or off. Answers with its setting. */
export interface SetDailySummaryRequest {
  enabled: boolean;
}
export type SetDailySummaryResponse = Json<DailySummarySetting>;

/**
 * POST /api/push-subscriptions: this device gets this account's notifications.
 * A body of another shape is a 400 "invalid-request"; the core refuses an
 * endpoint or keys it doesn't accept with a 200.
 */
export type SavePushSubscriptionRequest = PushDevice;
export type SavePushSubscriptionResponse = Json<SavePushSubscriptionResult>;

/** DELETE /api/push-subscriptions: this device stops getting them. Answers 200 whether or not it was saved. */
export interface RemovePushSubscriptionRequest {
  endpoint: string;
}
export type RemovePushSubscriptionResponse = OkResponse;

/**
 * GET /api/me: the signed-in account's profile, and whether this server has
 * Oura and Anki set up. Without one, Create pact can't offer it.
 */
export type MeResponse = Json<Profile> & { ouraAvailable: boolean; ankiAvailable: boolean };

/**
 * POST /api/me/timezone. Answers 200 with the core's result whether the zone
 * was accepted or refused.
 */
export interface SetTimezoneRequest {
  /** IANA zone, e.g. "America/New_York". */
  timezone: string;
}
export type SetTimezoneResponse = Json<SetTimezoneResult>;

/** POST /api/oura/check: `{ ok: true }` whether Oura was asked or the check was ignored, unreachable when Oura couldn't be reached. */
export type CheckOuraResponse = CheckNowResult;

/** POST /api/oura/disconnect: the profile, now without its Oura connection. */
export type DisconnectOuraResponse = MeResponse;

/** POST /api/anki/connect. Pact keeps AnkiWeb's host key, never the password. */
export interface ConnectAnkiRequest {
  email: string;
  password: string;
}
/**
 * AnkiWeb refused the email and password (wrong-login), didn't answer
 * (unreachable), or this server has no Anki set up (unavailable).
 */
export type ConnectAnkiResponse = { ok: true } | { ok: false; reason: "wrong-login" | "unreachable" | "unavailable" };

/** GET /api/anki/decks */
export type AnkiDecksResponse = Json<AnkiDecksResult>;

/** POST /api/anki/check: `{ ok: true }` whether AnkiWeb was asked or the check was ignored, unreachable when AnkiWeb couldn't be reached. */
export type CheckAnkiResponse = CheckNowResult;

/** POST /api/anki/disconnect: the profile, now without its AnkiWeb connection. */
export type DisconnectAnkiResponse = MeResponse;

/** GET /api/apple-health: whether the account has an upload key, and the last upload. */
export type AppleHealthResponse = Json<AppleHealthStatus>;

/** POST /api/apple-health/key: the new upload URL, with the key in it. Pact can't show it again. */
export type MakeAppleHealthKeyResponse = Json<AppleHealthKey>;

/** POST /api/apple-health/disconnect: the profile, now without its Apple Health connection. */
export type DisconnectAppleHealthResponse = MeResponse;

/** POST /api/widget-key: the new widget key and where Claude uses it. Pact can't show it again. */
export type MakeWidgetKeyResponse = Json<WidgetKey>;

/** POST /api/widget-key/delete: the profile, now without its widget key. */
export type DeleteWidgetKeyResponse = MeResponse;

/**
 * POST /api/apple-health/samples with a body that starts with "{": the
 * samples as JSON, for a Shortcut that builds that instead of lines, whatever
 * its Content-Type. Any other body is read as text, one
 * `type|start|end|value|source` per line.
 * Over APPLE_HEALTH_MAX_BODY_BYTES or APPLE_HEALTH_MAX_LINES (samples, for
 * JSON) is a 400; a missing or unknown key a 401. Each answer is plain text
 * for the person reading it in Shortcuts.
 */
export interface AppleHealthSamplesRequest {
  /**
   * Each sample is read on its own: a field left out or null is "", and a
   * number is read as its text. A sample of another shape (not an object, or
   * a field that's an object) is skipped and counted, as an unreadable line is.
   */
  samples: (Omit<AppleHealthSampleFields, "value" | "source"> &
    Partial<Pick<AppleHealthSampleFields, "value" | "source">>)[];
}

/**
 * Opens the Shortcuts app and runs the owner's Pact Health Shortcut, which
 * uploads their last 3 days of samples: Sync now on Today and Run Pact
 * Health on the setup page.
 */
export const RUN_PACT_HEALTH_URL = "shortcuts://run-shortcut?name=Pact%20Health";

/** The largest upload the Pact Health Shortcut may send: 1 MB. */
export const APPLE_HEALTH_MAX_BODY_BYTES = 1024 * 1024;

/** The most lines (or JSON samples) one upload may have. */
export const APPLE_HEALTH_MAX_LINES = 5000;

/** GET /api/today */
export type TodayResponse = Json<Today>;

/** GET /healthz: liveness only (process up, database readable). */
export type LivenessResponse = OkResponse;

/**
 * GET /health: fails (503) when the scheduler has not ticked for 5 minutes or
 * the database's volume is more than 80% full.
 */
export interface HealthResponse {
  ok: boolean;
  /** ISO 8601, or null before the first scheduler tick. */
  lastTick: string | null;
  /** How much of the database's volume is in use, as a percentage to one decimal place, e.g. 12.5. */
  diskUsedPercent: number;
  /** The commit this image was built from, or null when built without one (local dev, a manual `fly deploy`). */
  commit: string | null;
}

/** Body of every non-2xx /api response. `server-error` is a 500: a handler threw. */
export interface ApiErrorResponse {
  error: "unauthenticated" | "invalid-request" | "not-found" | "photo-too-large" | "body-too-large" | "server-error";
}
