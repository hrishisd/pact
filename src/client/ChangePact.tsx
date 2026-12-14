// Request change, pushed from a pact's page after its edit window: the
// pact's terms on one Check list, each with Change, which opens just that
// step of the create form in a sheet. A changed row shows the old value
// struck out and what it needs. Under the list, the core's verdict on the
// whole change, an optional "Why?" when it needs approval, and Send or Apply.

import { useEffect, useState } from "react";
import type { Json } from "../shared/api.ts";
import { isBedtimePact } from "../shared/evidence-kinds.ts";
import { isOncePerPeriod } from "../shared/schedules.ts";
import { termsOf } from "../shared/terms.ts";
import {
  MAX_TEXT_CHARS,
  type AppliesNow,
  type ChangePactRefusal,
  type ChangePreview,
  type ChangeTerms,
  type CreatePactRefusal,
  type PactChange,
  type PactTerms,
} from "../shared/types.ts";
import { api, failureText } from "./api.ts";
import {
  AT_ONCE_REFUSAL_TEXT,
  changeValue,
  currentValue,
  effectText,
  openOccurrenceText,
  termsOfKind,
  type Term,
} from "./change-terms.tsx";
import { formatDate, listNames, money, parseCents, remindersText, termLabel } from "./format.ts";
import { formOf, termsOfForm, type Form } from "./pact-form.ts";
import {
  ListsFailed,
  PactFormStep,
  PROBLEMS,
  usePactFormLists,
  type FormStep,
  type PactFormLists,
} from "./pact-form-steps.tsx";
import { LoadedFound, settleUnlessDropped, Sheet, useLoad, useSend } from "./ui.tsx";

type Pact = Json<PactTerms>;

/** The create form's step each term is changed on. */
const STEP_OF: Record<Term, FormStep> = {
  name: "goal",
  description: "goal",
  deck: "goal",
  "in-bed-by": "goal",
  schedule: "schedule",
  "due-by": "schedule",
  "start-date": "schedule",
  "end-date": "schedule",
  penalty: "penalty",
  recipient: "penalty",
  reviewers: "reviewers",
  reminders: "reminders",
};

const STEP_TITLES: Record<FormStep, string> = {
  goal: "Goal",
  schedule: "Schedule",
  penalty: "Penalty",
  reviewers: "Reviewers",
  reminders: "Reminders",
};

const REFUSALS: Record<Exclude<ChangePactRefusal, CreatePactRefusal>, string> = {
  ...AT_ONCE_REFUSAL_TEXT,
  "change-request-waiting":
    "A change request is already waiting. Until it's decided or you withdraw it, you can only change the name and reminders, or add reviewers.",
  "end-approved":
    "Ending this pact is approved. Until it ends, you can only change the name and reminders, or add reviewers.",
  "pact-started": "It has already started, so the start date can't change.",
  "schedule-kind-fixed": "You can't change the type of schedule. Create a new pact instead.",
  "terms-changed": "This pact changed since you opened this form. Check it and send again.",
  "nothing-changed": "Nothing changed yet.",
};

/** The words for each refusal: the create form's, then this page's own, which win where both have one. */
const REFUSAL_TEXT = { ...PROBLEMS, ...REFUSALS } satisfies Record<
  ChangePactRefusal | "no-amount" | "no-recipient",
  string
>;

export function ChangePact({
  pactId,
  onDone,
  onInvite,
}: {
  pactId: string;
  /** After sending or applying: back to the pact. */
  onDone: () => void;
  onInvite: () => void;
}) {
  const { state, reload } = useLoad(() => api.pact(pactId));
  // Set once the core says the pact changed since the form loaded it: the form then opens afresh on the pact as it is now.
  const [changedSince, setChangedSince] = useState(false);
  const termsChanged = () => {
    setChangedSince(true);
    void reload();
  };
  return (
    <LoadedFound
      state={state}
      what="This pact"
      notFound={{ title: "Pact not found", body: "It isn't one of your pacts." }}
    >
      {({ pact }) => (
        <>
          {changedSince && (
            <div className="alert amber" role="status">
              {REFUSALS["terms-changed"]}
            </div>
          )}
          <ChangeForm
            // Other terms open the form afresh, from them.
            key={JSON.stringify(termsOf(pact))}
            pact={pact}
            onTermsChanged={termsChanged}
            onDone={onDone}
            onInvite={onInvite}
          />
        </>
      )}
    </LoadedFound>
  );
}

/** The form's terms and note as the core takes them, with the terms it `loaded`, or what stops them being sent. */
function changeOf(
  form: Form,
  note: string,
  loaded: ChangeTerms,
): PactChange | { problem: "no-amount" | "no-recipient" } {
  const terms = termsOfForm(form);
  if ("problem" in terms) return terms;
  return { ...terms, loaded, ...(note.trim() !== "" && { note }) };
}

type Verdict =
  | { kind: "loading" }
  | { kind: "loaded"; preview: Json<ChangePreview> }
  | { kind: "refused"; text: string }
  | { kind: "failed"; error: unknown };

/** How long typing pauses before the verdict is asked for again. */
const PREVIEW_DELAY_MS = 250;

function ChangeForm({
  pact,
  onTermsChanged,
  onDone,
  onInvite,
}: {
  pact: Pact;
  /** The core refused the change because the pact changed since it loaded: load it again. */
  onTermsChanged: () => void;
  onDone: () => void;
  onInvite: () => void;
}) {
  // The terms as loaded: the form's key, so they stay as they were when it opened.
  const loaded = termsOf(pact);
  const [form, setForm] = useState<Form>(() => formOf(pact));
  const [note, setNote] = useState("");
  const [step, setStep] = useState<FormStep | null>(null);
  // As on Create pact: a list that didn't load says so, rather than looking empty.
  const lists = usePactFormLists();
  // The last verdict, with the `asked` it answers: one for other terms is never shown as this one's.
  const [checked, setChecked] = useState<{ asked: string; verdict: Verdict } | null>(null);
  // Try again counts up, which asks afresh about the same terms.
  const [tries, setTries] = useState(0);
  const {
    busy: sending,
    error: sendError,
    run: sendChange,
  } = useSend(
    async (sent: PactChange) => {
      const result = await api.changePact(pact.id, sent);
      if (!result.ok && result.reason === "terms-changed") onTermsChanged();
      if (!result.ok) return REFUSAL_TEXT[result.reason];
      onDone();
    },
    (error) => `Couldn't send it. ${failureText(error, "Check your connection and try again.")}`,
    // Done goes Back, which lands a moment later: the button stays disabled till then.
    { leavesScreen: true },
  );
  const update = (change: Partial<Form>) => setForm((f) => ({ ...f, ...change }));

  const change = changeOf(form, "", loaded);
  const asked = JSON.stringify([change, tries]);
  useEffect(() => {
    if ("problem" in change) return;
    let drop = () => {};
    const timer = window.setTimeout(() => {
      drop = settleUnlessDropped(
        api.changePreview(pact.id, change),
        (result) => {
          if (!result.ok && result.reason === "terms-changed") onTermsChanged();
          setChecked({
            asked,
            verdict: result.ok
              ? { kind: "loaded", preview: result.preview }
              : { kind: "refused", text: REFUSAL_TEXT[result.reason] },
          });
        },
        (error) => setChecked({ asked, verdict: { kind: "failed", error } }),
      );
    }, PREVIEW_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      drop();
    };
  }, [asked]);
  const verdict: Verdict =
    "problem" in change
      ? { kind: "refused", text: REFUSAL_TEXT[change.problem] }
      : checked?.asked === asked
        ? checked.verdict
        : { kind: "loading" };

  const send = () => {
    const sent = changeOf(form, note, loaded);
    if (!("problem" in sent)) sendChange(sent);
  };

  // The core's judgement of each changed term, once it has judged these terms.
  const changes = verdict.kind === "loaded" ? verdict.preview.changes : null;
  // Until then, the pact as the form has it, so an edited row can show its new value.
  const edited = changes === null ? editedPact(pact, form, lists) : null;
  const reviewerNames = pact.reviewers.map((r) => r.name);

  const sheet = step !== null && (
    <Sheet title={STEP_TITLES[step]} onClose={() => setStep(null)}>
      <div className="stack step-in-sheet">
        {lists.failed && (step === "penalty" || step === "reviewers") && <ListsFailed failed={lists.failed} />}
        <PactFormStep
          step={step}
          form={form}
          update={update}
          lists={lists}
          onInvite={onInvite}
          kindFixed
          weekStartsFor={{ changing: pact.id }}
          hints={{
            reviewers:
              "Adding a reviewer applies right away. Removing one needs approval. A pact must keep at least one reviewer.",
            reminders: "Changes apply right away without approval.",
          }}
        />
      </div>
      <button className="btn primary block" onClick={() => setStep(null)}>
        Done
      </button>
    </Sheet>
  );

  return (
    <>
      <p className="muted small">
        Change what you need, then send. Stricter changes apply on their own; anything looser goes to{" "}
        {listNames(reviewerNames)}.
      </p>
      <dl className="list term-list">
        {termsOfKind(pact)
          // Every 2 weeks and Once a month have nothing in their schedule to change, and their first period has opened.
          .filter((term) => !(isOncePerPeriod(pact.schedule) && (term === "schedule" || term === "start-date")))
          .map((term) => {
            const judged = changes?.find((c) => c.term === term);
            const before = valueOf(term, pact);
            const after = edited === null ? before : valueOf(term, edited);
            const unjudged = after !== before;
            return (
              <div
                key={term}
                className={
                  judged ? `termrow changed ${judged.effect}` : unjudged ? "termrow changed unjudged" : "termrow"
                }
              >
                <dt>{termLabel(term, pact.schedule)}</dt>
                <dd>
                  {judged ? (
                    <>
                      <s>{changeValue(judged, "before")}</s>
                      {changeValue(judged, "after")}
                      <span className={`tagline t-${judged.effect}`}>{effectText(judged)}</span>
                    </>
                  ) : unjudged ? (
                    <>
                      <s>{before}</s>
                      {after}
                      {verdict.kind === "loading" && <span className="tagline">Checking…</span>}
                    </>
                  ) : (
                    before
                  )}
                </dd>
                <button className="btn sm" onClick={() => setStep(STEP_OF[term])}>
                  Change
                </button>
              </div>
            );
          })}
      </dl>
      <VerdictBox
        verdict={verdict}
        onTryAgain={() => setTries((n) => n + 1)}
        pactName={pact.name}
        open={openOccurrenceText(pact.schedule)}
        oneTime={pact.schedule.kind === "one-time"}
      />
      {verdict.kind === "loaded" && verdict.preview.outcome.kind === "needs-approval" && (
        <label className="field">
          <span>Why? (optional)</span>
          <textarea
            className="inp"
            maxLength={MAX_TEXT_CHARS}
            value={note}
            placeholder="e.g. Money is tight this month"
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
      )}
      {sendError && <p className="error">{sendError}</p>}
      <button
        className="btn primary block"
        disabled={sending || verdict.kind !== "loaded" || verdict.preview.outcome.kind === "nothing"}
        onClick={send}
      >
        {buttonText(verdict)}
      </button>
      {sheet}
    </>
  );
}

/** A term's value as its row shows it. */
function valueOf(term: Term, pact: Pact): string {
  return term === "reminders" ? remindersText(pact.reminders) : currentValue(term, pact);
}

/**
 * The pact with the form's terms, so a row can show an edit before the core
 * has judged it. A field left empty keeps the pact's value, and names come
 * from the form's lists, else the pact's own.
 */
function editedPact(pact: Pact, form: Form, lists: PactFormLists): Pact {
  const was = formOf(pact);
  const terms = termsOfForm({
    ...form,
    penalty: parseCents(form.penalty) === null ? was.penalty : form.penalty,
    recipientId: form.recipientId ?? was.recipientId,
    inBedBy: form.inBedBy || was.inBedBy,
    deadline: form.deadline || was.deadline,
    ...(form.dueByOn && form.dueBy === "" && { dueByOn: was.dueByOn, dueBy: was.dueBy }),
    reminders: form.reminders.every((r) => /\d\d:\d\d$/.test(r)) ? form.reminders : was.reminders,
  });
  if ("problem" in terms) return pact;
  const people = [...pact.reviewers, ...(lists.friends ?? [])];
  // Always Fixed days for a bedtime or Anki pact, whose kind of schedule is fixed.
  const days = terms.schedule.kind === "fixed-days" ? terms.schedule : null;
  const byKind: Pact = isBedtimePact(pact)
    ? { ...pact, inBedBy: terms.inBedBy ?? pact.inBedBy, schedule: days ?? pact.schedule }
    : pact.evidenceKind === "anki"
      ? {
          ...pact,
          dueBy: terms.dueBy ?? null,
          schedule: days ?? pact.schedule,
          anki:
            terms.ankiDeckId === undefined || terms.ankiDeckId === pact.anki.deckId
              ? pact.anki
              : { ...pact.anki, deckId: terms.ankiDeckId, deckName: form.ankiDeckName },
        }
      : { ...pact, dueBy: terms.dueBy ?? null, schedule: terms.schedule };
  return {
    ...byKind,
    name: terms.name,
    description: terms.description,
    startDate: terms.startDate ?? null,
    endDate: terms.endDate ?? null,
    penaltyCents: terms.penaltyCents,
    recipient: lists.recipients?.find((r) => r.id === terms.recipientId) ?? pact.recipient,
    // Sorted by name, as a pact's are.
    reviewers: terms.reviewerIds
      .map((id) => people.find((person) => person.id === id) ?? { id, name: "…" })
      .sort((a, b) => a.name.localeCompare(b.name, "en-US")),
    reminders: terms.reminders ?? pact.reminders,
  };
}

function buttonText(verdict: Verdict): string {
  if (verdict.kind === "loading") return "Checking…";
  if (verdict.kind !== "loaded") return "Apply change";
  const { outcome } = verdict.preview;
  switch (outcome.kind) {
    case "nothing":
      return "Nothing to send";
    case "needs-approval":
      return `Send to ${listNames(outcome.reviewerNames)}`;
    case "at-once":
    case "stricter":
      return "Apply change";
  }
}

/**
 * The core's verdict on the whole change, in words. `open` names the occurrence open now, which keeps its terms: "Today", or
 * "This week". A `oneTime` pact's one occurrence takes the change at once.
 */
function VerdictBox({
  verdict,
  onTryAgain,
  pactName,
  open,
  oneTime,
}: {
  verdict: Verdict;
  onTryAgain: () => void;
  pactName: string;
  open: string;
  oneTime: boolean;
}) {
  switch (verdict.kind) {
    case "loading":
      return <div className="verdict nothing">Checking the change…</div>;
    case "failed":
      return (
        <div className="verdict nothing">
          <p>Couldn't check the change. {failureText(verdict.error, "Check your connection.")}</p>
          <button className="btn sm" onClick={onTryAgain}>
            Try again
          </button>
        </div>
      );
    case "refused":
      return <div className="verdict nothing">{verdict.text}</div>;
    case "loaded":
      break;
  }
  const { outcome } = verdict.preview;
  switch (outcome.kind) {
    case "nothing":
      return <div className="verdict nothing">Nothing changed yet.</div>;
    case "at-once":
      return (
        <div className="verdict at-once">
          <p>
            <b>Applies now.</b> No approval needed, because it doesn't change what you have to do.
          </p>
        </div>
      );
    case "stricter":
      return (
        <div className="verdict stricter">
          <p>
            <b>
              {oneTime
                ? "Applies now. No approval needed, because it makes the pact stricter."
                : `Applies from ${formatDate(outcome.appliesFrom)}. No approval needed, because it makes the pact stricter.`}
            </b>
            {outcome.todayKeepsCents !== null && ` ${open} penalty stays ${money(outcome.todayKeepsCents)}.`}
            {nowLine(outcome.appliesNow)}
          </p>
        </div>
      );
    case "needs-approval": {
      const names = outcome.reviewerNames;
      const who =
        names.length === 1 ? `Needs ${names[0]}'s approval.` : `Needs approval from ${listNames(names, "or")}.`;
      return (
        <div className="verdict needs-approval">
          <p>
            <b>{who}</b> Until then, the pact keeps its current terms.
            {outcome.bundlesStricter &&
              " Part of this change makes the pact easier, so the whole change waits for approval, including the stricter parts."}
            {nowLine(outcome.appliesNow)}
          </p>
        </div>
      );
    }
  }
}

/** What applies at once inside a change that waits or is stricter: " The name and the new reviewers change now." */
export function nowLine(appliesNow: AppliesNow[]): string {
  const [first, ...rest] = appliesNow;
  if (first === undefined) return "";
  const verb = rest.length === 0 && !APPLIES_NOW[first].plural ? "changes" : "change";
  return ` ${capitalize(listNames(appliesNow.map((what) => APPLIES_NOW[what].text)))} ${verb} now.`;
}

const APPLIES_NOW: Record<AppliesNow, { text: string; plural: boolean }> = {
  name: { text: "the name", plural: false },
  reminders: { text: "the reminders", plural: true },
  "new-reviewer": { text: "the new reviewer", plural: false },
  "new-reviewers": { text: "the new reviewers", plural: true },
};

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
