import { act, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import type { DecideResponse, ReviewQueueResponse } from "../shared/api.ts";
import { PullToRefresh } from "./pull-to-refresh.tsx";
import { Review } from "./Review.tsx";
import { answers, onOurSide, pullDown, renderWithUser, stubApi } from "./testing/render.tsx";

type VacationItem = Extract<ReviewQueueResponse[number], { kind: "vacation" }>;

const VACATION: VacationItem = {
  kind: "vacation",
  id: "v1",
  ownerName: "Jordan Lee",
  from: "2026-12-20",
  to: "2027-01-02",
  days: 14,
  note: "Going to Portugal",
  pacts: { kind: "all-recurring" },
  reviewerNames: ["Sam Rivera", "Alex Chen"],
  covers: [
    {
      pactId: "bed",
      name: "Bed by midnight",
      evidenceKind: "oura",
      schedule: { kind: "fixed-days", days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] },
      covered: Array.from({ length: 14 }, (_, i) => ({
        date: i < 12 ? `2026-12-${20 + i}` : `2027-01-0${i - 11}`,
      })),
    },
    {
      pactId: "gym",
      name: "Gym",
      evidenceKind: "camera",
      schedule: { kind: "weekly-count", target: 3 },
      covered: [{ date: "2026-12-21", through: "2026-12-27" }],
    },
    {
      pactId: "essay",
      name: "Essay",
      evidenceKind: "camera",
      schedule: { kind: "one-time", deadline: "2026-12-23", submitAnytime: false },
      covered: [{ date: "2026-12-23" }],
    },
  ],
  filedAt: "2026-12-01T17:00:00.000Z",
  thread: { comments: [], waitingOnReply: false },
};

test("a vacation item says whose it is, its days and pacts, and what each pact gives up", async () => {
  stubApi({ reviewQueue: answers<ReviewQueueResponse>([VACATION]), waitingOnReply: answers<ReviewQueueResponse>([]) });
  renderWithUser(<Review timezone="America/New_York" onQueue={vi.fn()} />);

  expect(await screen.findByText("from Jordan Lee")).toBeTruthy();
  const card = screen.getByRole("article");
  expect(within(card).getByRole("heading", { name: "Vacation" })).toBeTruthy();
  expect(within(card).getByText("Dec 20 – Jan 2 · 14 days")).toBeTruthy();
  expect(within(card).getByText("Sun Dec 20 – Sat Jan 2 · All recurring pacts")).toBeTruthy();
  expect(within(card).getByText("“Going to Portugal”")).toBeTruthy();
  expect(within(card).getByText("Sent to Sam Rivera and Alex Chen. Either can decide.")).toBeTruthy();
  expect(within(card).getByText("14 nights off · Dec 20 – Jan 2")).toBeTruthy();
  expect(within(card).getByText("1 week off · Dec 21 – 27")).toBeTruthy();
  expect(within(card).getByText("Deadline Wed Dec 23 excused")).toBeTruthy();
  expect(within(card).getByText("The pact ends.")).toBeTruthy();
  expect(
    within(card).getByText(
      "If you approve, these days are excused with no reminders. An approved vacation can't be undone.",
    ),
  ).toBeTruthy();
});

test("rejecting a vacation needs a reason and says Jordan's pacts count these days as usual", async () => {
  const spies = stubApi({
    reviewQueue: answers<ReviewQueueResponse>([VACATION], []),
    waitingOnReply: answers<ReviewQueueResponse>([]),
    decide: answers({ ok: true as const }),
  });
  const { user } = renderWithUser(<Review timezone="America/New_York" onQueue={vi.fn()} />);
  await user.click(await screen.findByRole("button", { name: "Reject" }));

  const reason = screen.getByRole("textbox", { name: "Why are you rejecting it? (required)" });
  expect(reason.getAttribute("placeholder")).toBe("e.g. Not two weeks before the gym challenge ends");
  expect(screen.getByText("If you reject it, Jordan's pacts count these days as usual.")).toBeTruthy();
  await user.type(reason, "Not now");
  await user.click(screen.getByRole("button", { name: "Reject" }));

  expect(spies.decide).toHaveBeenCalledWith("v1", { kind: "reject", reason: "Not now" });
  expect(await screen.findByText("Nothing to review")).toBeTruthy();
});

test("approving an item the system withdrew says why it was withdrawn", async () => {
  const spies = stubApi({
    reviewQueue: answers<ReviewQueueResponse>([VACATION], []),
    waitingOnReply: answers<ReviewQueueResponse>([]),
    decide: answers<DecideResponse>({
      ok: false,
      reason: "withdrawn",
      withdrawal: { reason: "pact-ended", withdrawnAt: "2026-12-10T05:00:00.000Z", pactNames: ["Gym"] },
    }),
  });
  const { user } = renderWithUser(<Review timezone="America/New_York" onQueue={vi.fn()} />);

  await user.click(await screen.findByRole("button", { name: "Approve" }));

  expect(spies.decide).toHaveBeenCalledWith("v1", { kind: "approve" });
  expect(await screen.findByText("Withdrawn because Gym has ended.")).toBeTruthy();
  expect(screen.queryByText("That item isn't in your queue any more.")).toBeNull();
});

test("a vacation waiting on Jordan's reply is listed by its dates, under Jordan's name", async () => {
  stubApi({
    reviewQueue: answers<ReviewQueueResponse>([]),
    waitingOnReply: answers<ReviewQueueResponse>([
      {
        ...VACATION,
        thread: {
          comments: [
            { fromOwner: false, authorName: "Sam Rivera", text: "Spanish?", sentAt: "2026-12-02T15:00:00.000Z" },
          ],
          waitingOnReply: true,
        },
      },
    ]),
  });
  const { user } = renderWithUser(<Review timezone="America/New_York" onQueue={vi.fn()} />);

  expect(await screen.findByText("Waiting on Jordan Lee's reply")).toBeTruthy();
  const row = screen.getByRole("button", { name: /^Dec 20 – Jan 2Vacation · asked / });
  await user.click(row);
  expect(screen.getByText("Spanish?")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
});

test("a vacation holding penalties lists each held day, and approving and rejecting say what happens to them", async () => {
  const [bed, gym, essay] = VACATION.covers;
  const holding: VacationItem = {
    ...VACATION,
    heldCents: 1500,
    covers: [
      { ...bed!, held: [{ date: "2026-12-22", penaltyCents: 500 }] },
      { ...gym!, held: [{ date: "2026-12-21", through: "2026-12-27", penaltyCents: 1000 }] },
      essay!,
    ],
  };
  stubApi({ reviewQueue: answers<ReviewQueueResponse>([holding]), waitingOnReply: answers<ReviewQueueResponse>([]) });
  const { user } = renderWithUser(<Review timezone="America/New_York" onQueue={vi.fn()} />);

  const card = (await screen.findByRole("heading", { name: "Vacation" })).closest("article")!;
  expect(within(card).getByText("Tue Dec 22 · Missed · $5 held")).toBeTruthy();
  expect(within(card).getByText("Week of Dec 21 · Missed · $10 held")).toBeTruthy();
  expect(
    within(card).getByText(
      "If you approve, these days are excused with no reminders, and Jordan Lee won't owe the $15 held for them. An approved vacation can't be undone.",
    ),
  ).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Reject" }));
  expect(
    screen.getByText("If you reject it, Jordan Lee owes the $15 again. The other days count as usual."),
  ).toBeTruthy();
});

type ChangeRequestItem = Extract<ReviewQueueResponse[number], { kind: "change-request" }>;

function endRequest(ending: Extract<ChangeRequestItem, { endsPact: true }>["ending"]): ChangeRequestItem {
  return {
    kind: "change-request",
    id: "c1",
    ownerName: "Jordan Lee",
    thread: { comments: [], waitingOnReply: false },
    pactId: "gym",
    pactName: "Gym",
    note: null,
    requestedAt: "2026-01-17T17:00:00.000Z",
    current: {
      name: "Gym",
      description: "Me at the gym",
      evidenceKind: "camera",
      schedule: { kind: "weekly-count", target: 3 },
      dueBy: null,
      startDate: null,
      endDate: null,
      penaltyCents: 500,
      recipient: { id: "sam", name: "Sam" },
      reviewers: [{ id: "ana", name: "Ana" }],
    },
    endsPact: true,
    ending,
  };
}

test("an end request says the pact ends once the week open now is judged", async () => {
  stubApi({
    reviewQueue: answers<ReviewQueueResponse>([endRequest({ kind: "after", lastDay: "2026-01-18" })]),
    waitingOnReply: answers<ReviewQueueResponse>([]),
  });
  renderWithUser(<Review timezone="America/New_York" onQueue={vi.fn()} />);

  const card = await screen.findByRole("article");
  expect(within(card).getByRole("heading", { name: "End Gym" })).toBeTruthy();
  expect(
    within(card).getByText(
      "If you approve, the pact ends after Sun Jan 18, once this week has been judged. Jordan Lee still owes the penalties for days already missed.",
    ),
  ).toBeTruthy();
});

test("an end request with nothing open says approving ends the pact now", async () => {
  stubApi({
    reviewQueue: answers<ReviewQueueResponse>([endRequest({ kind: "at-once" })]),
    waitingOnReply: answers<ReviewQueueResponse>([]),
  });
  renderWithUser(<Review timezone="America/New_York" onQueue={vi.fn()} />);

  const card = await screen.findByRole("article");
  expect(
    within(card).getByText(
      "If you approve, the pact ends now. Jordan Lee still owes the penalties for days already missed.",
    ),
  ).toBeTruthy();
});

test("an evidence item shows the owner's note with the photos", async () => {
  const evidence: Extract<ReviewQueueResponse[number], { kind: "evidence" }> = {
    kind: "evidence",
    id: "e1",
    pactId: "gym",
    pactName: "Gym",
    ownerName: "Jordan Lee",
    description: "Me at the gym",
    photoIds: ["p1"],
    note: "Forgot the photo at the gym; went with Sam",
    submittedAt: "2026-12-01T17:00:00.000Z",
    occurrenceDate: "2026-12-01",
    penaltyCents: 500,
    recipientName: "Sam Rivera",
    thread: { comments: [], waitingOnReply: false },
  };
  stubApi({ reviewQueue: answers<ReviewQueueResponse>([evidence]), waitingOnReply: answers<ReviewQueueResponse>([]) });
  renderWithUser(<Review timezone="America/New_York" onQueue={vi.fn()} />);

  const card = (await screen.findByRole("heading", { name: "Gym" })).closest("article")!;
  expect(within(card).getByText("“Forgot the photo at the gym; went with Sam”")).toBeTruthy();
});

/** A vacation by `ownerName`, to tell one queue item from another. */
const from = (ownerName: string): VacationItem => ({ ...VACATION, id: ownerName, ownerName });

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

describe("after a decision", () => {
  test("the item's buttons stay disabled until the queue without it answers", async () => {
    let answer = (_queue: ReviewQueueResponse) => {};
    const reloaded = new Promise<ReviewQueueResponse>((resolve) => (answer = resolve));
    const loads = [Promise.resolve([from("Jordan"), from("Robin")]), reloaded];
    const spies = stubApi({
      reviewQueue: () => loads.shift()!,
      waitingOnReply: answers<ReviewQueueResponse>([]),
      decide: answers<DecideResponse>({ ok: true }),
    });
    const { user } = renderWithUser(<Review timezone="America/New_York" onQueue={vi.fn()} />);
    await screen.findByText("from Jordan");

    await user.click(button("Approve"));
    await waitFor(() => expect(spies.reviewQueue).toHaveBeenCalledTimes(2));
    expect(button("Approve").disabled).toBe(true);
    await user.click(button("Approve"));
    expect(spies.decide).toHaveBeenCalledTimes(1);

    await act(async () => answer([from("Robin")]));
    expect(screen.getByText("from Robin")).toBeTruthy();
    expect(button("Approve").disabled).toBe(false);
  });

  test("a queue that then can't reload says so, not that the decision wasn't sent, and frees the buttons", async () => {
    stubApi({
      reviewQueue: answers<ReviewQueueResponse>([from("Jordan")], onOurSide),
      waitingOnReply: answers<ReviewQueueResponse>([]),
      decide: answers<DecideResponse>({ ok: true }),
    });
    const { user } = renderWithUser(<Review timezone="America/New_York" onQueue={vi.fn()} />);
    await screen.findByText("from Jordan");

    await user.click(button("Approve"));

    expect(await screen.findByText("Review couldn't load")).toBeTruthy();
    await waitFor(() => expect(button("Approve").disabled).toBe(false));
    // Only the load says what went wrong.
    expect(screen.getAllByText(/Something went wrong/)).toHaveLength(1);
  });

  test("an item opened from below the queue keeps its buttons disabled until it has left that list", async () => {
    let answer = (_waiting: ReviewQueueResponse) => {};
    const reloaded = new Promise<ReviewQueueResponse>((resolve) => (answer = resolve));
    const loads = [Promise.resolve([from("Jordan")]), reloaded];
    stubApi({
      reviewQueue: answers<ReviewQueueResponse>([]),
      waitingOnReply: () => loads.shift()!,
      decide: answers<DecideResponse>({ ok: true }),
    });
    const { user } = renderWithUser(<Review timezone="America/New_York" onQueue={vi.fn()} />);
    await user.click(await screen.findByRole("button", { name: /Vacation/ }));

    await user.click(button("Approve"));
    expect(button("Approve").disabled).toBe(true);

    await act(async () => answer([]));
    expect(screen.queryByText("from Jordan")).toBeNull();
  });
});

describe("a refresh while an item is being read", () => {
  /** The queue as `queues` answer it in turn, one per load, in the shell so a pull reloads it. */
  async function reviewing(...queues: [ReviewQueueResponse, ...ReviewQueueResponse[]]) {
    stubApi({ reviewQueue: answers(...queues), waitingOnReply: answers<ReviewQueueResponse>([]) });
    const { user } = renderWithUser(
      <PullToRefresh pullable timezone="America/New_York" header={<h1>Review</h1>} mainClassName="scroll gut">
        <Review timezone="America/New_York" onQueue={vi.fn()} />
      </PullToRefresh>,
    );
    await screen.findByText(/to review$/);
    return user;
  }

  test("an item that arrives ahead of it leaves it shown, with the reason typed so far", async () => {
    const user = await reviewing([from("Jordan")], [from("Robin"), from("Jordan")]);
    await user.click(button("Reject"));
    await user.type(screen.getByRole("textbox"), "Not now");

    pullDown();

    expect(await screen.findByText("2 of 2 to review")).toBeTruthy();
    expect(screen.getByText("from Jordan")).toBeTruthy();
    expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toBe("Not now");
  });

  test("once it has gone, the item now in its place shows, without the reason typed for it", async () => {
    const user = await reviewing(
      [from("Jordan"), from("Robin"), from("Kim")],
      [from("Jordan"), from("Kim")],
      [from("Jordan")],
    );
    await user.click(button("Skip ›"));
    expect(screen.getByText("from Robin")).toBeTruthy();
    await user.click(button("Reject"));
    await user.type(screen.getByRole("textbox"), "Not now");

    pullDown();
    expect(await screen.findByText("2 of 2 to review")).toBeTruthy();
    expect(screen.getByText("from Kim")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();

    // Past the queue's end now, so the last one shows.
    await waitFor(() => expect(screen.getByRole("main").getAttribute("aria-busy")).toBeNull());
    pullDown();
    expect(await screen.findByText("1 of 1 to review")).toBeTruthy();
    expect(screen.getByText("from Jordan")).toBeTruthy();
  });
});
