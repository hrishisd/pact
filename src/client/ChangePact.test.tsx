import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import type {
  ChangePactResponse,
  ChangePreviewResponse,
  FriendsResponse,
  Json,
  RecipientsResponse,
} from "../shared/api.ts";
import { termsOf } from "../shared/terms.ts";
import type { AppliesNow, PactTerms } from "../shared/types.ts";
import { ChangePact, nowLine } from "./ChangePact.tsx";
import { answers, cameraPact, onOurSide, renderWithUser, stubApi } from "./testing/render.tsx";

const APPLIES_NOW: ChangePreviewResponse = { ok: true, preview: { changes: [], outcome: { kind: "at-once" } } };

function renderChangePact(onDone = vi.fn()) {
  return renderWithUser(<ChangePact pactId="gym" onDone={onDone} onInvite={vi.fn()} />);
}

test("friends and recipients that didn't load say so in the Reviewers sheet, rather than No friends yet", async () => {
  stubApi({
    pact: answers({ ok: true, pact: cameraPact() }),
    friends: answers<FriendsResponse>(onOurSide),
    recipients: answers<RecipientsResponse>(onOurSide),
    changePreview: answers(APPLIES_NOW),
  });
  const { user } = renderChangePact();
  const row = (await screen.findByText("Reviewers", { selector: "dt" })).closest("div")!;
  await user.click(within(row).getByRole("button", { name: "Change" }));

  const sheet = await screen.findByRole("dialog", { name: "Reviewers" });
  expect(
    within(sheet).getByText("Some of this couldn't load. Something went wrong on our side. Try again in a minute."),
  ).toBeTruthy();
  expect(within(sheet).queryByText("No friends yet")).toBeNull();
});

test("a change that goes through keeps its button disabled while the page goes Back", async () => {
  stubApi({
    pact: answers({ ok: true, pact: cameraPact() }),
    friends: answers([]),
    recipients: answers([]),
    changePreview: answers(APPLIES_NOW),
    changePact: answers({ ok: true, outcome: { kind: "at-once" } }),
  });
  const onDone = vi.fn();
  const { user } = renderChangePact(onDone);
  const apply = await screen.findByRole("button", { name: "Apply change" });
  await vi.waitFor(() => expect((apply as HTMLButtonElement).disabled).toBe(false));
  await user.click(apply);

  expect(onDone).toHaveBeenCalledTimes(1);
  expect((apply as HTMLButtonElement).disabled).toBe(true);
});

test("a refused change offers its button again, with why", async () => {
  stubApi({
    pact: answers({ ok: true, pact: cameraPact() }),
    friends: answers([]),
    recipients: answers([]),
    changePreview: answers(APPLIES_NOW),
    changePact: answers({ ok: false, reason: "pact-ended" }),
  });
  const onDone = vi.fn();
  const { user } = renderChangePact(onDone);
  const apply = await screen.findByRole("button", { name: "Apply change" });
  await vi.waitFor(() => expect((apply as HTMLButtonElement).disabled).toBe(false));
  await user.click(apply);

  expect(await screen.findByText("This pact has ended.")).toBeTruthy();
  expect(onDone).not.toHaveBeenCalled();
  expect((apply as HTMLButtonElement).disabled).toBe(false);
});

describe("the verdict on the change", () => {
  const NOTHING: ChangePreviewResponse = { ok: true, preview: { changes: [], outcome: { kind: "nothing" } } };
  const LOWER: ChangePreviewResponse = {
    ok: true,
    preview: {
      changes: [{ term: "penalty", effect: "needs-approval", reason: "lower-penalty", before: 500, after: 200 }],
      outcome: { kind: "needs-approval", reviewerNames: ["Ana"], bundlesStricter: false, appliesNow: [] },
    },
  } as ChangePreviewResponse;

  test("after an edit its row shows the new value, Checking, until the edited terms' own verdict comes, never an earlier one", async () => {
    let answerLower: (response: ChangePreviewResponse) => void = () => {};
    const lower = new Promise<ChangePreviewResponse>((resolve) => (answerLower = resolve));
    stubApi({
      pact: answers({ ok: true, pact: cameraPact() }),
      friends: answers([]),
      recipients: answers([]),
      changePreview: async (_id, change) => ("penaltyCents" in change && change.penaltyCents === 200 ? lower : NOTHING),
    });
    const { user } = renderChangePact();
    expect(await screen.findByText("Nothing changed yet.", { selector: ".verdict" })).toBeTruthy();

    const row = screen.getByText("Penalty", { selector: "dt" }).closest("div")!;
    await user.click(within(row).getByRole("button", { name: "Change" }));
    const sheet = await screen.findByRole("dialog", { name: "Penalty" });
    const amount = within(sheet).getByRole("textbox", { name: /^Penalty per miss/ });
    await user.clear(amount);
    await user.type(amount, "2");
    await user.click(within(sheet).getByRole("button", { name: "Done" }));

    expect(screen.getByText("Checking the change…")).toBeTruthy();
    expect(row.querySelector("dd")!.textContent).toBe("$5 per miss$2 per missChecking…");
    expect((screen.getByRole("button", { name: "Checking…" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText("Enter an amount, like 5 or 2.50.")).toBeNull();
    expect(screen.queryByText("Nothing changed yet.", { selector: ".verdict" })).toBeNull();
    answerLower(LOWER);
    expect(await screen.findByText("Needs Ana's approval.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Send to Ana" }) as HTMLButtonElement).disabled).toBe(false);
  });

  const camera: Json<PactTerms> = { ...cameraPact(), evidenceKind: "camera", dueBy: "21:00", reminders: ["20:00"] };
  const oura: Json<PactTerms> = {
    ...cameraPact(),
    evidenceKind: "oura",
    description: "",
    schedule: { kind: "fixed-days", days: ["mon", "tue"] },
    inBedBy: "23:00",
  };
  const anki: Json<PactTerms> = {
    ...cameraPact(),
    evidenceKind: "anki",
    description: "",
    dueBy: null,
    schedule: { kind: "fixed-days", days: ["mon", "tue"] },
    anki: { deckId: "spanish", deckName: null, deckMissing: true, rolloverHour: 4 },
  };
  test.each<[string, Json<PactTerms>]>([
    ["Camera", camera],
    ["Oura Ring", oura],
    ["Anki, its deck's name unknown", anki],
  ])("a %s pact as loaded shows no row as edited while it's checked", async (_kind, pact) => {
    stubApi({
      pact: answers({ ok: true, pact }),
      friends: answers([]),
      recipients: answers([]),
      changePreview: () => new Promise(() => {}),
    });
    renderChangePact();
    expect(await screen.findByText("Checking the change…")).toBeTruthy();
    expect(document.querySelector(".termrow.changed")).toBeNull();
  });

  test("a field left empty keeps the pact's value on its row, and the other edits stay shown", async () => {
    stubApi({
      pact: answers({ ok: true, pact: cameraPact() }),
      friends: answers([]),
      recipients: answers([]),
      changePreview: () => new Promise(() => {}),
    });
    const { user } = renderChangePact();
    const rowOf = async (label: string) => (await screen.findByText(label, { selector: "dt" })).closest("div")!;

    await user.click(within(await rowOf("Name")).getByRole("button", { name: "Change" }));
    const goal = await screen.findByRole("dialog", { name: "Goal" });
    await user.clear(within(goal).getByRole("textbox", { name: /^Name/ }));
    await user.type(within(goal).getByRole("textbox", { name: /^Name/ }), "Lift");
    await user.click(within(goal).getByRole("button", { name: "Done" }));
    await user.click(within(await rowOf("Penalty")).getByRole("button", { name: "Change" }));
    const penalty = await screen.findByRole("dialog", { name: "Penalty" });
    await user.clear(within(penalty).getByRole("textbox", { name: /^Penalty per miss/ }));
    await user.click(within(penalty).getByRole("button", { name: "Done" }));

    expect(screen.getByText("Enter an amount, like 5 or 2.50.")).toBeTruthy();
    expect((await rowOf("Name")).querySelector("dd")!.textContent).toBe("GymLift");
    expect((await rowOf("Penalty")).querySelector("dd")!.textContent).toBe("$5 per miss");
  });

  test("a One-time pact's deadline cleared keeps its row as it was", async () => {
    const pact: Json<PactTerms> = {
      ...cameraPact(),
      evidenceKind: "camera",
      dueBy: null,
      schedule: { kind: "one-time", deadline: "2026-02-10", submitAnytime: false },
    };
    stubApi({
      pact: answers({ ok: true, pact }),
      friends: answers([]),
      recipients: answers([]),
      changePreview: () => new Promise(() => {}),
    });
    const { user } = renderChangePact();
    const row = (await screen.findByText("Deadline", { selector: "dt" })).closest("div")!;
    const shown = row.querySelector("dd")!.textContent;
    await user.click(within(row).getByRole("button", { name: "Change" }));
    const sheet = await screen.findByRole("dialog");
    fireEvent.change(within(sheet).getByLabelText("Deadline"), { target: { value: "" } });

    expect(row.querySelector("dd")!.textContent).toBe(shown);
  });

  test("a check that failed offers Try again, which checks again", async () => {
    const spies = stubApi({
      pact: answers({ ok: true, pact: cameraPact() }),
      friends: answers([]),
      recipients: answers([]),
      changePreview: answers<ChangePreviewResponse>(onOurSide, APPLIES_NOW),
    });
    const { user } = renderChangePact();
    await user.click(await screen.findByRole("button", { name: "Try again" }));

    expect(await screen.findByText(/Applies now/)).toBeTruthy();
    expect(spies.changePreview).toHaveBeenCalledTimes(2);
  });
});

describe("terms changed since the form opened", () => {
  const changedSince = "This pact changed since you opened this form. Check it and send again.";
  const before = cameraPact();
  const after = { ...cameraPact(), penaltyCents: 200 };
  const termsChanged = { ok: false, reason: "terms-changed" } as const;

  /** The Penalty row's value. */
  const penaltyShown = async () =>
    (await screen.findByText("Penalty", { selector: "dt" })).closest("div")!.querySelector("dd")!.textContent;

  test("a send refused for it reloads the pact, says so, and sends the new terms as loaded next time", async () => {
    const spies = stubApi({
      pact: answers({ ok: true, pact: before }, { ok: true, pact: after }),
      friends: answers([]),
      recipients: answers([]),
      changePreview: answers(APPLIES_NOW),
      changePact: answers<ChangePactResponse>(termsChanged, { ok: true, outcome: { kind: "at-once" } }),
    });
    const onDone = vi.fn();
    const { user } = renderChangePact(onDone);
    const apply = await screen.findByRole("button", { name: "Apply change" });
    await vi.waitFor(() => expect((apply as HTMLButtonElement).disabled).toBe(false));
    expect(spies.changePreview).toHaveBeenLastCalledWith("gym", expect.objectContaining({ loaded: termsOf(before) }));
    await user.click(apply);

    expect(await screen.findByText(changedSince)).toBeTruthy();
    expect(spies.pact).toHaveBeenCalledTimes(2);
    await vi.waitFor(async () => expect(await penaltyShown()).toBe("$2 per miss"));
    expect(onDone).not.toHaveBeenCalled();

    const again = await screen.findByRole("button", { name: "Apply change" });
    await vi.waitFor(() => expect((again as HTMLButtonElement).disabled).toBe(false));
    await user.click(again);
    expect(spies.changePact).toHaveBeenLastCalledWith(
      "gym",
      expect.objectContaining({ penaltyCents: 200, loaded: termsOf(after) }),
    );
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  test("a preview refused for it reloads the pact and says so too", async () => {
    const spies = stubApi({
      pact: answers({ ok: true, pact: before }, { ok: true, pact: after }),
      friends: answers([]),
      recipients: answers([]),
      changePreview: answers<ChangePreviewResponse>(termsChanged, APPLIES_NOW),
    });
    renderChangePact();

    expect(await screen.findByText(changedSince)).toBeTruthy();
    await vi.waitFor(async () => expect(await penaltyShown()).toBe("$2 per miss"));
    expect(spies.pact).toHaveBeenCalledTimes(2);
    await vi.waitFor(() =>
      expect(spies.changePreview).toHaveBeenLastCalledWith("gym", expect.objectContaining({ loaded: termsOf(after) })),
    );
    expect(await screen.findByText(/Applies now/)).toBeTruthy();
  });
});

test.each<[AppliesNow[], string]>([
  [[], ""],
  [["name"], " The name changes now."],
  [["reminders"], " The reminders change now."],
  [["new-reviewer"], " The new reviewer changes now."],
  [["new-reviewers"], " The new reviewers change now."],
  [["name", "new-reviewer"], " The name and the new reviewer change now."],
  [["name", "reminders", "new-reviewers"], " The name, the reminders, and the new reviewers change now."],
])("what applies now inside %j reads %j", (appliesNow, text) => {
  expect(nowLine(appliesNow)).toBe(text);
});

test("an Anki pact with AnkiWeb disconnected loads and sends its own deck, without the deck list", async () => {
  const pact: Json<PactTerms> = {
    ...cameraPact(),
    evidenceKind: "anki",
    dueBy: null,
    schedule: { kind: "fixed-days", days: ["mon", "tue", "wed", "thu", "fri"] },
    anki: { deckId: "spanish", deckName: "Spanish", deckMissing: false, rolloverHour: 4 },
    connectionProblem: "not-connected",
  };
  const spies = stubApi({
    pact: answers({ ok: true, pact }),
    friends: answers([]),
    recipients: answers([]),
    changePreview: answers(APPLIES_NOW),
    changePact: answers({ ok: true, outcome: { kind: "at-once" } }),
  });
  const onDone = vi.fn();
  const { user } = renderChangePact(onDone);
  const apply = await screen.findByRole("button", { name: "Apply change" });
  await vi.waitFor(() => expect((apply as HTMLButtonElement).disabled).toBe(false));
  await user.click(apply);

  expect(spies.changePact).toHaveBeenCalledWith("gym", expect.objectContaining({ ankiDeckId: "spanish" }));
  expect(onDone).toHaveBeenCalledTimes(1);
});

test("a Once a month pact has no Schedule or Starts row to change", async () => {
  stubApi({
    pact: answers({
      ok: true,
      pact: { ...cameraPact(), evidenceKind: "camera", dueBy: null, schedule: { kind: "once-a-month" } },
    }),
    friends: answers([]),
    recipients: answers([]),
    changePreview: answers(APPLIES_NOW),
  });
  renderChangePact();
  const terms = await screen.findAllByRole("term");

  expect(terms.map((term) => term.textContent)).toEqual([
    "Name",
    "Photo shows",
    "Due by",
    "Ends",
    "Penalty",
    "Recipient",
    "Reviewers",
    "Reminders",
  ]);
});
