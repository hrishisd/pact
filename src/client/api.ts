// The client's side of the JSON API. Shapes come from src/shared.

import { createAuthClient } from "better-auth/react";
import {
  API_PATHS,
  AUTH_BASE_PATH,
  AUTH_ERROR_PATH,
  EVIDENCE_NOTE_FIELD,
  EVIDENCE_PHOTO_FIELD,
  EXCUSE_FROM_FIELD,
  EXCUSE_REASON_FIELD,
  EXCUSE_TO_FIELD,
  INVITE_TOKEN_SIGN_IN_KEY,
  TIMEZONE_SIGN_IN_KEY,
  APP_PATHS,
  PAYMENT_AMOUNT_FIELD,
  PAYMENT_ID_FIELD,
  PAYMENT_NOTE_FIELD,
  type AcceptExcuseRejectionResponse,
  type AcceptVacationRejectionResponse,
  type AnkiDecksResponse,
  type CheckAnkiResponse,
  type AppleHealthResponse,
  type CheckOuraResponse,
  type ConnectAnkiRequest,
  type ConnectAnkiResponse,
  type DisconnectAnkiResponse,
  type DeleteWidgetKeyResponse,
  type DisconnectAppleHealthResponse,
  type DisconnectOuraResponse,
  type MakeAppleHealthKeyResponse,
  type MakeWidgetKeyResponse,
  type AcceptInviteResponse,
  type AcceptMissResponse,
  type AddRecipientRequest,
  type AddRecipientResponse,
  type AskOwnerRequest,
  type AskOwnerResponse,
  type EvidenceResponse,
  type PaymentResponse,
  type ReplyRequest,
  type ReplyResponse,
  type WaitingOnReplyResponse,
  type ApiErrorResponse,
  type ChangePactRequest,
  type ChangePactResponse,
  type AddReviewersRequest,
  type AddReviewersResponse,
  type RenamePactRequest,
  type RenamePactResponse,
  type SetRemindersRequest,
  type SetRemindersResponse,
  type ChangePreviewResponse,
  type ChangeRequestResponse,
  type EndPactRequest,
  type EndPactResponse,
  type WithdrawChangeRequestResponse,
  type CreateInviteResponse,
  type CreatePactRequest,
  type CreatePactResponse,
  type DeletePactResponse,
  type EditPactRequest,
  type EditPactResponse,
  type ExcuseOptionsResponse,
  type ExcusePreviewQuery,
  type ExcusePreviewResponse,
  type ExcuseResponse,
  type FileExcuseRequest,
  type FileExcuseResponse,
  type FileVacationRequest,
  type FileVacationResponse,
  type VacationOptionsResponse,
  type VacationPreviewRequest,
  type VacationPreviewResponse,
  type LastVacationResponse,
  type VacationsResponse,
  type WithdrawVacationResponse,
  type DecideRequest,
  type DecideResponse,
  type FirstOccurrenceRequest,
  type FirstOccurrenceResponse,
  type WeekStartsRequestBody,
  type WeekStartsResponse,
  type FriendsResponse,
  type InviteLookupResponse,
  type LedgerResponse,
  type LedgersResponse,
  type MeResponse,
  type NotificationsResponse,
  type PactResponse,
  type PactsResponse,
  type RecipientsResponse,
  type RecordPaymentRequest,
  type RecordPaymentResponse,
  type RemovePushSubscriptionRequest,
  type RemovePushSubscriptionResponse,
  type ReviewQueueResponse,
  type SavePushSubscriptionRequest,
  type SavePushSubscriptionResponse,
  type SetDailySummaryRequest,
  type SetDailySummaryResponse,
  type SetNotificationSettingRequest,
  type SetNotificationSettingResponse,
  type SetTimezoneRequest,
  type SetTimezoneResponse,
  type SubmitEvidenceResponse,
  type TodayResponse,
} from "../shared/api.ts";
import { forgetLoaded, stopReloading } from "./last-loaded.ts";

export const authClient = createAuthClient({ basePath: AUTH_BASE_PATH });

/** The browser's IANA timezone: a new account is created with it. */
function detectedTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** Starts Google sign-in; the browser leaves the app and comes back to `/`. */
export function signInWithGoogle(): Promise<void> {
  return authCall(
    authClient.signIn.social({
      provider: "google",
      callbackURL: "/",
      errorCallbackURL: AUTH_ERROR_PATH,
      additionalData: { [TIMEZONE_SIGN_IN_KEY]: detectedTimezone() },
    }),
  );
}

/**
 * Starts Google sign-in from an invite page. The token rides through Google's
 * redirect so a new account can be created; the browser comes back to the
 * invite page either way (with ?error=<code> when sign-in fails) to accept.
 */
export function signInWithInvite(token: string): Promise<void> {
  return authCall(
    authClient.signIn.social({
      provider: "google",
      callbackURL: APP_PATHS.invite(token),
      errorCallbackURL: APP_PATHS.invite(token),
      additionalData: { [INVITE_TOKEN_SIGN_IN_KEY]: token, [TIMEZONE_SIGN_IN_KEY]: detectedTimezone() },
    }),
  );
}

/**
 * Also forgets what the screens loaded, so whoever signs in next on this
 * device never sees it, and first stops the tabs' reloads, which would
 * otherwise run against the ended session. A failed sign-out stops them too:
 * the tabs then load when visited, until the app opens again.
 */
export async function signOut(): Promise<void> {
  try {
    await authCall(authClient.signOut());
  } finally {
    stopReloading();
    forgetLoaded();
  }
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorResponse["error"] | undefined;
  constructor(status: number, code: ApiErrorResponse["error"] | undefined) {
    super(`API error ${status}${code ? ` (${code})` : ""}`);
    this.status = status;
    this.code = code;
  }
}

/** The request never got a response: the network, not the server, failed. */
class NetworkError extends Error {}

/**
 * Better Auth's client answers a failed request with `error`, and throws only
 * when no response came. This throws for both, as `call` does.
 */
async function authCall(request: Promise<{ error: { status: number } | null }>): Promise<void> {
  const { error } = await request.catch((cause: unknown) => {
    throw new NetworkError("Better Auth: no response", { cause });
  });
  if (error) throw new ApiError(error.status, undefined);
}

/**
 * Says what failed, for an error state: `network` (which asks the user to check
 * their connection) only when no response came back; anything else, a 500
 * included, is on our side.
 */
export function failureText(error: unknown, network: string): string {
  return error instanceof NetworkError ? network : "Something went wrong on our side. Try again in a minute.";
}

/**
 * What a `text-too-long` refusal says. The text fields' `maxLength` keeps
 * text within the core's caps, so only an older page or a paste around it
 * gets here.
 */
export const TEXT_TOO_LONG_TEXT = "That's too long. Shorten it and try again.";

/** `failureText` for an upload, except that a photo the server found too large gets `tooLarge`. */
export function uploadFailureText(error: unknown, tooLarge: string, network: string): string {
  return error instanceof ApiError && error.code === "photo-too-large" ? tooLarge : failureText(error, network);
}

let sessionEnded = () => {};

/** Calls `listener` whenever a request answers that there's no session, as once it has expired, until the returned function stops it. */
export function onSessionEnded(listener: () => void): () => void {
  sessionEnded = listener;
  return () => {
    sessionEnded = () => {};
  };
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { credentials: "same-origin", ...init }).catch((cause: unknown) => {
    throw new NetworkError(`${path}: no response`, { cause });
  });
  const body = (await response.json().catch(() => null)) as unknown;
  if (response.status === 401) sessionEnded();
  if (!response.ok) throw new ApiError(response.status, (body as Partial<ApiErrorResponse> | null)?.error);
  return body as T;
}

/**
 * `post` and `postForm` send the user's commands. Once the answer comes back,
 * refused or not (or failed), what the screens loaded is forgotten
 * (last-loaded.ts), so no screen shows what was there before the user's own
 * action. `postQuietly` is for POSTs that aren't the user's commands and so
 * forget nothing: checks and push subscriptions the app sends by itself, on
 * opening and on timers, and previews, which only read.
 */
async function post<T>(path: string, body?: unknown, method = "POST"): Promise<T> {
  try {
    return await postQuietly<T>(path, body, method);
  } finally {
    forgetLoaded();
  }
}

/** A multipart command; the browser sets the Content-Type with its boundary. */
async function postForm<T>(path: string, form: FormData): Promise<T> {
  try {
    return await call<T>(path, { method: "POST", body: form });
  } finally {
    forgetLoaded();
  }
}

/** A POST that isn't the user's command (see `post`). */
function postQuietly<T>(path: string, body?: unknown, method = "POST"): Promise<T> {
  return call<T>(path, {
    method,
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
}

export const api = {
  me: () => call<MeResponse>(API_PATHS.me),
  today: () => call<TodayResponse>(API_PATHS.today),
  checkOura: () => postQuietly<CheckOuraResponse>(API_PATHS.ouraCheck),
  disconnectOura: () => post<DisconnectOuraResponse>(API_PATHS.ouraDisconnect),
  connectAnki: (login: ConnectAnkiRequest) => post<ConnectAnkiResponse>(API_PATHS.ankiConnect, login),
  ankiDecks: () => call<AnkiDecksResponse>(API_PATHS.ankiDecks),
  checkAnki: () => postQuietly<CheckAnkiResponse>(API_PATHS.ankiCheck),
  disconnectAnki: () => post<DisconnectAnkiResponse>(API_PATHS.ankiDisconnect),
  appleHealth: () => call<AppleHealthResponse>(API_PATHS.appleHealth),
  /** Makes a new upload key, replacing any: the old Shortcut stops working. */
  makeAppleHealthKey: () => post<MakeAppleHealthKeyResponse>(API_PATHS.appleHealthKey),
  disconnectAppleHealth: () => post<DisconnectAppleHealthResponse>(API_PATHS.appleHealthDisconnect),
  /** Makes a new widget key, replacing any: a widget with the old one stops working. */
  makeWidgetKey: () => post<MakeWidgetKeyResponse>(API_PATHS.widgetKey),
  deleteWidgetKey: () => post<DeleteWidgetKeyResponse>(API_PATHS.deleteWidgetKey),
  setTimezone: (timezone: string) =>
    post<SetTimezoneResponse>(API_PATHS.timezone, { timezone } satisfies SetTimezoneRequest),
  /** Works signed out. */
  invite: (token: string) => call<InviteLookupResponse>(API_PATHS.invite(encodeURIComponent(token))),
  createInvite: () => post<CreateInviteResponse>(API_PATHS.invites),
  acceptInvite: (token: string) => post<AcceptInviteResponse>(API_PATHS.acceptInvite(encodeURIComponent(token))),
  friends: () => call<FriendsResponse>(API_PATHS.friends),
  recipients: () => call<RecipientsResponse>(API_PATHS.recipients),
  addRecipient: (recipient: AddRecipientRequest) => post<AddRecipientResponse>(API_PATHS.recipients, recipient),
  pacts: () => call<PactsResponse>(API_PATHS.pacts),
  createPact: (pact: CreatePactRequest) => post<CreatePactResponse>(API_PATHS.pacts, pact),
  editPact: (pactId: string, pact: EditPactRequest) =>
    post<EditPactResponse>(API_PATHS.pact(encodeURIComponent(pactId)), pact, "PUT"),
  deletePact: (pactId: string) =>
    post<DeletePactResponse>(API_PATHS.pact(encodeURIComponent(pactId)), undefined, "DELETE"),
  firstOccurrence: (request: FirstOccurrenceRequest) =>
    postQuietly<FirstOccurrenceResponse>(API_PATHS.firstOccurrence, request),
  weekStarts: (request: WeekStartsRequestBody) => postQuietly<WeekStartsResponse>(API_PATHS.weekStarts, request),
  pact: (pactId: string) => call<PactResponse>(API_PATHS.pact(encodeURIComponent(pactId))),
  changePreview: (pactId: string, change: ChangePactRequest) =>
    postQuietly<ChangePreviewResponse>(API_PATHS.changePreview(encodeURIComponent(pactId)), change),
  changePact: (pactId: string, change: ChangePactRequest) =>
    post<ChangePactResponse>(API_PATHS.changePact(encodeURIComponent(pactId)), change),
  renamePact: (pactId: string, name: string) =>
    post<RenamePactResponse>(API_PATHS.renamePact(encodeURIComponent(pactId)), { name } satisfies RenamePactRequest),
  /** `reviewerIds`: only the reviewers added. */
  addReviewers: (pactId: string, reviewerIds: string[]) =>
    post<AddReviewersResponse>(API_PATHS.addReviewers(encodeURIComponent(pactId)), {
      reviewerIds,
    } satisfies AddReviewersRequest),
  setReminders: (pactId: string, reminders: string[]) =>
    post<SetRemindersResponse>(API_PATHS.setReminders(encodeURIComponent(pactId)), {
      reminders,
    } satisfies SetRemindersRequest),
  endPact: (pactId: string, request: EndPactRequest) =>
    post<EndPactResponse>(API_PATHS.endPact(encodeURIComponent(pactId)), request),
  changeRequest: (changeRequestId: string) =>
    call<ChangeRequestResponse>(API_PATHS.changeRequest(encodeURIComponent(changeRequestId))),
  withdrawChangeRequest: (changeRequestId: string) =>
    post<WithdrawChangeRequestResponse>(API_PATHS.withdrawChangeRequest(encodeURIComponent(changeRequestId))),
  /** `photos` are already shrunk (photos.ts), in the order taken. */
  submitEvidence: (pactId: string, photos: Blob[], note: string) => {
    const form = new FormData();
    form.append(EVIDENCE_NOTE_FIELD, note);
    photos.forEach((photo, i) => form.append(EVIDENCE_PHOTO_FIELD, photo, `photo-${i + 1}.jpg`));
    return postForm<SubmitEvidenceResponse>(API_PATHS.evidence(encodeURIComponent(pactId)), form);
  },
  excusePreview: (pactId: string, { from, to }: ExcusePreviewQuery) =>
    call<ExcusePreviewResponse>(
      `${API_PATHS.excusePreview(encodeURIComponent(pactId))}?${new URLSearchParams({ from, to }).toString()}`,
    ),
  excuseOptions: (pactId: string) => call<ExcuseOptionsResponse>(API_PATHS.excuseOptions(encodeURIComponent(pactId))),
  /** `photos` are already shrunk (photos.ts), in the order added. */
  fileExcuse: (pactId: string, excuse: FileExcuseRequest, photos: Blob[]) => {
    const form = new FormData();
    form.append(EXCUSE_FROM_FIELD, excuse.from);
    form.append(EXCUSE_TO_FIELD, excuse.to);
    form.append(EXCUSE_REASON_FIELD, excuse.reason);
    photos.forEach((photo, i) => form.append(EVIDENCE_PHOTO_FIELD, photo, `photo-${i + 1}.jpg`));
    return postForm<FileExcuseResponse>(API_PATHS.excuses(encodeURIComponent(pactId)), form);
  },
  excuse: (excuseId: string) => call<ExcuseResponse>(API_PATHS.excuse(encodeURIComponent(excuseId))),
  acceptExcuseRejection: (excuseId: string) =>
    post<AcceptExcuseRejectionResponse>(API_PATHS.acceptExcuseRejection(encodeURIComponent(excuseId))),
  vacationOptions: () => call<VacationOptionsResponse>(API_PATHS.vacationOptions),
  vacationPreview: (request: VacationPreviewRequest) =>
    postQuietly<VacationPreviewResponse>(API_PATHS.vacationPreview, request),
  fileVacation: (vacation: FileVacationRequest) => post<FileVacationResponse>(API_PATHS.vacations, vacation),
  vacations: () => call<VacationsResponse>(API_PATHS.vacations),
  lastVacation: () => call<LastVacationResponse>(API_PATHS.lastVacation),
  withdrawVacation: (vacationId: string) =>
    post<WithdrawVacationResponse>(API_PATHS.withdrawVacation(encodeURIComponent(vacationId))),
  acceptVacationRejection: (vacationId: string) =>
    post<AcceptVacationRejectionResponse>(API_PATHS.acceptVacationRejection(encodeURIComponent(vacationId))),
  acceptMiss: (pactId: string, occurrenceDate: string) =>
    post<AcceptMissResponse>(API_PATHS.acceptMiss(encodeURIComponent(pactId), encodeURIComponent(occurrenceDate))),
  reviewQueue: () => call<ReviewQueueResponse>(API_PATHS.reviewQueue),
  decide: (itemId: string, decision: DecideRequest) =>
    post<DecideResponse>(API_PATHS.decide(encodeURIComponent(itemId)), decision),
  waitingOnReply: () => call<WaitingOnReplyResponse>(API_PATHS.waitingOnReply),
  askOwner: (itemId: string, question: string) =>
    post<AskOwnerResponse>(API_PATHS.askOwner(encodeURIComponent(itemId)), { question } satisfies AskOwnerRequest),
  reply: (itemId: string, reply: string) =>
    post<ReplyResponse>(API_PATHS.reply(encodeURIComponent(itemId)), { reply } satisfies ReplyRequest),
  evidence: (evidenceId: string) => call<EvidenceResponse>(API_PATHS.evidenceItem(encodeURIComponent(evidenceId))),
  payment: (paymentId: string) => call<PaymentResponse>(API_PATHS.paymentItem(encodeURIComponent(paymentId))),
  ledgers: () => call<LedgersResponse>(API_PATHS.ledgers),
  ledger: (recipientId: string) => call<LedgerResponse>(API_PATHS.ledger(encodeURIComponent(recipientId))),
  /** `screenshot` is already shrunk (photos.ts). */
  recordPayment: (recipientId: string, payment: RecordPaymentRequest, screenshot: Blob) => {
    const form = new FormData();
    if (payment.id !== undefined) form.append(PAYMENT_ID_FIELD, payment.id);
    form.append(PAYMENT_AMOUNT_FIELD, String(payment.amountCents));
    if (payment.note !== undefined) form.append(PAYMENT_NOTE_FIELD, payment.note);
    form.append(EVIDENCE_PHOTO_FIELD, screenshot, "screenshot.jpg");
    return postForm<RecordPaymentResponse>(API_PATHS.payments(encodeURIComponent(recipientId)), form);
  },
  notifications: () => call<NotificationsResponse>(API_PATHS.notifications),
  setNotificationSetting: (request: SetNotificationSettingRequest) =>
    post<SetNotificationSettingResponse>(API_PATHS.notifications, request),
  setDailySummary: (request: SetDailySummaryRequest) => post<SetDailySummaryResponse>(API_PATHS.dailySummary, request),
  savePushSubscription: (device: SavePushSubscriptionRequest) =>
    postQuietly<SavePushSubscriptionResponse>(API_PATHS.pushSubscriptions, device),
  removePushSubscription: (endpoint: string) =>
    postQuietly<RemovePushSubscriptionResponse>(
      API_PATHS.pushSubscriptions,
      { endpoint } satisfies RemovePushSubscriptionRequest,
      "DELETE",
    ),
};
