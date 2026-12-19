import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { RUN_PACT_HEALTH_URL, type Json, type LedgerResponse, type TodayResponse } from "../shared/api.ts";
import type { CheckNowResult, TodayToDoCard } from "../shared/types.ts";
import { PullToRefresh } from "./pull-to-refresh.tsx";
import {
  answers,
  comeBackAt,
  endSheetSlides,
  leaveAndComeBack,
  onOurSide,
  pullDown,
  renderWithUser,
  stubApi,
} from "./testing/render.tsx";
import { Today } from "./Today.tsx";

const NOW = "2026-01-05T15:00:00Z";

const TODAY: TodayResponse = {
  date: "2026-01-05",
  hasPacts: true,
  alerts: [],
  sections: [
    {
      kind: "to-do",
      cards: [
        {
          kind: "anki",
          pactId: "spanish",
          name: "Spanish",
          penaltyCents: 500,
          editWindowClosesAt: null,
          occurrenceDate: "2026-01-05",
          dueAt: "2026-01-06T05:00:00Z",
          dueBy: null,
          deckName: "Spanish",
          deckMissing: false,
          lastCheck: null,
        },
      ],
    },
    {
      // Due Wednesday: it can be paid today.
      kind: "could-do",
      cards: [
        {
          kind: "bill",
          recipientId: "sam",
          recipientName: "Sam",
          amountCents: 1000,
          dueAt: "2026-01-08T05:00:00Z",
          billedOn: "2026-01-01",
        },
      ],
    },
    {
      kind: "missed",
      cards: [
        {
          pactId: "gym",
          name: "Gym",
          penaltyCents: 500,
          occurrenceDate: "2026-01-04",
          missedAt: "2026-01-05T05:00:00Z",
          excusableUntil: "2026-01-07T05:00:00Z",
          detail: null,
        },
      ],
    },
  ],
  waiting: [],
  yesterday: [],
};

const SAM_LEDGER: LedgerResponse = {
  ok: true,
  ledger: {
    summary: {
      recipientId: "sam",
      name: "Sam",
      owedCents: 1000,
      payableCents: 1000,
      awaitingCents: 0,
      awaitingCount: 0,
      paidCents: 0,
      suggestedPaymentCents: 1000,
      creditCents: 0,
      creditWaitsOn: [],
      overdueCents: 0,
      billDue: { amountCents: 1000, dueAt: "2026-01-08T05:00:00Z" },
    },
    history: [],
  },
};

const onOpenPact = vi.fn<(id: string, name: string) => void>();
const openers = {
  evidence: vi.fn<(id: string) => void>(),
  excuse: vi.fn<(id: string) => void>(),
  payment: vi.fn<(id: string) => void>(),
  "change-request": vi.fn<(id: string) => void>(),
  vacation: vi.fn<(id: string) => void>(),
};

function renderToday() {
  return renderWithUser(
    <Today
      timezone="America/New_York"
      onOpenPact={onOpenPact}
      onOpenLedger={vi.fn()}
      openers={openers}
      onCreate={vi.fn()}
      onInvite={vi.fn()}
    />,
  );
}

/** The Today card titled `name`. */
async function card(name: string): Promise<HTMLElement> {
  return (await screen.findByRole("heading", { name })).closest("article")!;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
  onOpenPact.mockReset();
  for (const open of Object.values(openers)) open.mockReset();
});

describe("a Today card's own buttons", () => {
  beforeEach(() => {
    stubApi({
      today: answers(TODAY),
      checkAnki: answers({ ok: true }),
      // The excuse sheet's form isn't what these tests are about: it stops at "not found".
      pact: answers({ ok: false, reason: "pact-not-found" }),
      ledger: answers(SAM_LEDGER),
    });
  });

  test("Enter on the card's name opens the pact", async () => {
    const { user } = renderToday();
    within(await card("Spanish"))
      .getByRole("button", { name: "Spanish" })
      .focus();
    await user.keyboard("{Enter}");
    expect(onOpenPact).toHaveBeenCalledWith("spanish", "Spanish");
  });

  test("a card's actions sit beside the button that opens it, not inside it, so each is reached on its own", async () => {
    renderToday();
    for (const [name, action] of [
      ["Gym", /^File excuse/],
      ["Pay Sam", /^Record payment/],
    ] as const) {
      const opener = within(await card(name)).getByRole("button", { name });
      expect(within(opener).queryByRole("button")).toBeNull();
      expect(within(await card(name)).getByRole("button", { name: action })).toBeTruthy();
    }
    // The card itself isn't a link wrapped around them.
    expect(screen.queryByRole("link", { name: /Spanish|Gym|Pay Sam/ })).toBeNull();
  });

  test("a click on a card's own button doesn't open the pact", async () => {
    const { user } = renderToday();
    await user.click(within(await card("Gym")).getByRole("button", { name: /^File excuse/ }));
    await screen.findByRole("dialog", { name: "Excuse Gym, Sun Jan 4" });
    expect(onOpenPact).not.toHaveBeenCalled();
  });

  test("only a Missed day has File excuse: a day still to do files one from its pact's page", async () => {
    renderToday();
    expect(within(await card("Gym")).getByRole("button", { name: /^File excuse/ })).toBeTruthy();
    expect(within(await card("Spanish")).queryByRole("button", { name: /File excuse/ })).toBeNull();
  });

  test("Enter on a Missed row's File excuse opens the excuse sheet, not the pact", async () => {
    const { user } = renderToday();
    within(await card("Gym"))
      .getByRole("button", { name: /^File excuse/ })
      .focus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("dialog", { name: "Excuse Gym, Sun Jan 4" })).toBeTruthy();
    expect(onOpenPact).not.toHaveBeenCalled();
  });

  test("Escape closes the excuse sheet opened from a Missed card", async () => {
    const { user } = renderToday();
    await user.click(within(await card("Gym")).getByRole("button", { name: /^File excuse/ }));
    await screen.findByRole("dialog", { name: "Excuse Gym, Sun Jan 4" });
    await user.keyboard("{Escape}");
    endSheetSlides();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("Escape closes Record a payment opened from a bill card", async () => {
    const { user } = renderToday();
    await user.click(within(await card("Pay Sam")).getByRole("button", { name: "Record payment" }));
    await screen.findByRole("dialog", { name: "Record a payment" });
    await user.keyboard("{Escape}");
    endSheetSlides();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

/** Tue night not judged yet: a No Oura data card. */
const OURA_WAITING: TodayResponse = {
  ...TODAY,
  sections: [
    {
      kind: "no-sleep-data",
      cards: [
        {
          pactId: "bed",
          name: "In bed by 11",
          penaltyCents: 1000,
          evidenceKind: "oura",
          connectionProblem: null,
          occurrenceDate: "2026-01-04",
          closesAt: "2026-01-05T23:00:00Z",
          tonight: null,
        },
      ],
    },
    ...TODAY.sections,
  ],
};
const UNREACHABLE = { ok: false, reason: "unreachable" } as const;
const ANKI_UNREACHED = "Couldn't reach AnkiWeb. Pact will try again.";
const OURA_UNREACHED = "Couldn't reach Oura. Pact will try again.";

function renderInShell() {
  return renderWithUser(
    <PullToRefresh pullable timezone="America/New_York" header={<h1>Today</h1>} mainClassName="scroll gut">
      <Today
        timezone="America/New_York"
        onOpenPact={onOpenPact}
        onOpenLedger={vi.fn()}
        openers={openers}
        onCreate={vi.fn()}
        onInvite={vi.fn()}
      />
    </PullToRefresh>,
  );
}
const busy = () => screen.getByRole("main").getAttribute("aria-busy");
/** Today has loaded, opened, checked what its cards wait on and reloaded: nothing running. */
async function opened(spies: { today: { mock: { calls: unknown[] } } }) {
  await card("Spanish");
  await waitFor(() => expect(spies.today.mock.calls.length).toBeGreaterThanOrEqual(2));
  await waitFor(() => expect(screen.queryByText("Checking AnkiWeb…")).toBeNull());
}

describe("a pull on Today", () => {
  test("checks Oura and AnkiWeb, whatever cards show, then reloads Today", async () => {
    const spies = stubApi({
      today: answers(TODAY),
      checkAnki: answers({ ok: true }),
      checkOura: answers({ ok: true }),
    });
    renderInShell();
    await opened(spies);
    expect(spies.checkOura).not.toHaveBeenCalled();
    const loads = spies.today.mock.calls.length;

    pullDown();

    await waitFor(() => expect(busy()).toBeNull());
    expect(spies.checkOura).toHaveBeenCalledTimes(1);
    expect(spies.checkAnki).toHaveBeenCalledTimes(2);
    expect(spies.today).toHaveBeenCalledTimes(loads + 1);
  });

  test("skips a service whose connection needs reconnecting", async () => {
    const broken: TodayResponse = {
      ...TODAY,
      alerts: [{ kind: "connection", service: "oura", status: "needs-reconnecting" }],
    };
    const spies = stubApi({
      today: answers(broken),
      checkAnki: answers({ ok: true }),
      checkOura: answers({ ok: true }),
    });
    renderInShell();
    await opened(spies);
    pullDown();
    await waitFor(() => expect(spies.checkAnki).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(busy()).toBeNull());
    expect(spies.checkOura).not.toHaveBeenCalled();
  });

  test("an AnkiWeb out of reach says so on the Anki card, until a check answers ok", async () => {
    const spies = stubApi({
      today: answers(TODAY),
      checkAnki: answers<CheckNowResult>({ ok: true }, UNREACHABLE, { ok: true }),
      checkOura: answers({ ok: true }),
    });
    renderInShell();
    await opened(spies);

    pullDown();
    expect(await within(await card("Spanish")).findByText(ANKI_UNREACHED)).toBeTruthy();
    await waitFor(() => expect(busy()).toBeNull());

    pullDown();
    await waitFor(() => expect(busy()).toBeNull());
    expect(screen.queryByText(ANKI_UNREACHED)).toBeNull();
  });

  test("an Oura out of reach says so on the No Oura data card, until a check answers ok", async () => {
    const spies = stubApi({
      today: answers(OURA_WAITING),
      checkAnki: answers({ ok: true }),
      checkOura: answers<CheckNowResult>({ ok: true }, UNREACHABLE, { ok: true }),
    });
    renderInShell();
    await opened(spies);
    await waitFor(() => expect(screen.queryByText("Checking Oura…")).toBeNull());

    pullDown();
    expect(await within(await card("In bed by 11")).findByText(OURA_UNREACHED)).toBeTruthy();
    await waitFor(() => expect(busy()).toBeNull());

    pullDown();
    await waitFor(() => expect(busy()).toBeNull());
    expect(screen.queryByText(OURA_UNREACHED)).toBeNull();
  });

  test("a pull while Today's own check runs waits for that check, and shows what it found", async () => {
    let answer: (result: CheckNowResult) => void = () => {};
    const spies = stubApi({
      today: answers(TODAY),
      checkAnki: () => new Promise<CheckNowResult>((resolve) => (answer = resolve)),
      checkOura: answers({ ok: true }),
    });
    renderInShell();
    await card("Spanish");
    await waitFor(() => expect(spies.checkAnki).toHaveBeenCalledTimes(1));

    pullDown();
    await waitFor(() => expect(spies.checkOura).toHaveBeenCalledTimes(1));
    expect(busy()).toBe("true");
    const loads = spies.today.mock.calls.length;
    answer(UNREACHABLE);

    expect(await within(await card("Spanish")).findByText(ANKI_UNREACHED)).toBeTruthy();
    await waitFor(() => expect(busy()).toBeNull());
    expect(spies.checkAnki).toHaveBeenCalledTimes(1);
    expect(spies.today.mock.calls.length).toBeGreaterThan(loads);
  });

  test("a check Today sends by itself that can't reach AnkiWeb says nothing", async () => {
    const spies = stubApi({ today: answers(TODAY), checkAnki: answers(UNREACHABLE) });
    renderInShell();
    await opened(spies);
    expect(spies.checkAnki).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(ANKI_UNREACHED)).toBeNull();
  });
});

describe("coming back to the front", () => {
  beforeEach(() => {
    // Timers move with real time too, so Testing Library's waits still work.
    vi.useRealTimers();
    vi.useFakeTimers({ now: new Date(NOW), shouldAdvanceTime: true });
  });
  /** How many checks and loads so far. */
  const counts = (spies: Record<"today" | "checkAnki" | "checkOura", { mock: { calls: unknown[] } }>) => ({
    today: spies.today.mock.calls.length,
    checkAnki: spies.checkAnki.mock.calls.length,
    checkOura: spies.checkOura.mock.calls.length,
  });

  test("after a long gap, checks Oura and AnkiWeb once each, then reloads Today once", async () => {
    let answerOura = () => {};
    const spies = stubApi({
      today: answers(TODAY),
      checkAnki: answers({ ok: true }),
      // Oura answers after AnkiWeb, when the test says.
      checkOura: () => new Promise<CheckNowResult>((resolve) => (answerOura = () => resolve({ ok: true }))),
    });
    renderInShell();
    await opened(spies);
    const before = counts(spies);

    comeBackAt("2026-01-05T15:11:00Z");

    expect(busy()).toBe("true");
    await waitFor(() => expect(spies.checkAnki).toHaveBeenCalledTimes(before.checkAnki + 1));
    await act(() => vi.advanceTimersByTimeAsync(0));
    // Today's own check of AnkiWeb on every return doesn't run: the refresh checks, then reloads.
    expect(spies.today).toHaveBeenCalledTimes(before.today);
    await act(async () => answerOura());
    await waitFor(() => expect(busy()).toBeNull());
    expect(counts(spies)).toEqual({
      today: before.today + 1,
      checkAnki: before.checkAnki + 1,
      checkOura: before.checkOura + 1,
    });
  });

  test("after a short trip, Today's own check of what its cards wait on still runs, then reloads Today", async () => {
    const spies = stubApi({
      today: answers(TODAY),
      checkAnki: answers({ ok: true }),
      checkOura: answers({ ok: true }),
    });
    renderInShell();
    await opened(spies);
    const before = counts(spies);

    comeBackAt("2026-01-05T15:05:00Z");

    await waitFor(() => expect(spies.today).toHaveBeenCalledTimes(before.today + 1));
    expect(counts(spies)).toEqual({ ...before, today: before.today + 1, checkAnki: before.checkAnki + 1 });
    expect(busy()).toBeNull();
  });

  test("after a long gap with a sheet open, checks nothing until it closes, then each service once", async () => {
    const spies = stubApi({
      today: answers(TODAY),
      checkAnki: answers({ ok: true }),
      checkOura: answers({ ok: true }),
      ledger: answers(SAM_LEDGER),
    });
    renderInShell();
    await opened(spies);
    fireEvent.click(within(await card("Pay Sam")).getByRole("button", { name: "Record payment" }));
    await screen.findByRole("dialog", { name: "Record a payment" });
    const before = counts(spies);

    comeBackAt("2026-01-05T15:11:00Z");
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(counts(spies)).toEqual(before);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    act(() => endSheetSlides());

    await waitFor(() => expect(spies.today).toHaveBeenCalledTimes(before.today + 1));
    await waitFor(() => expect(busy()).toBeNull());
    expect(counts(spies)).toEqual({
      today: before.today + 1,
      checkAnki: before.checkAnki + 1,
      checkOura: before.checkOura + 1,
    });
  });

  test("a check of this refresh that can't reach AnkiWeb or Oura says nothing", async () => {
    const spies = stubApi({
      today: answers(OURA_WAITING),
      checkAnki: answers<CheckNowResult>({ ok: true }, UNREACHABLE),
      checkOura: answers<CheckNowResult>({ ok: true }, UNREACHABLE),
    });
    renderInShell();
    await opened(spies);
    await waitFor(() => expect(screen.queryByText("Checking Oura…")).toBeNull());

    comeBackAt("2026-01-05T15:11:00Z");

    await waitFor(() => expect(spies.checkAnki).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(busy()).toBeNull());
    expect(spies.checkOura).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(ANKI_UNREACHED)).toBeNull();
    expect(screen.queryByText(OURA_UNREACHED)).toBeNull();
  });
});

test("a reload that fails keeps the cards shown, and says what failed above them", async () => {
  // The Anki card checks AnkiWeb on opening, then reloads Today.
  const spies = stubApi({ today: answers(TODAY, onOurSide), checkAnki: answers({ ok: true }) });
  renderToday();
  expect(await screen.findByText("Today couldn't load")).toBeTruthy();
  expect(spies.today).toHaveBeenCalledTimes(2);
  expect(screen.getByText("Something went wrong on our side. Try again in a minute.")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Spanish" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Pay Sam" })).toBeTruthy();
  await waitFor(() => expect(screen.queryByText("Checking AnkiWeb…")).toBeNull());
});

describe("a rejected vacation's alert", () => {
  const rejected = (
    owedAgainCents: number,
    excusable: { firstDate: string; lastDate: string; until: string } | null = null,
  ): TodayResponse => ({
    date: "2026-01-05",
    hasPacts: true,
    alerts: [
      {
        kind: "vacation-rejected",
        vacationId: "v1",
        reviewerName: "Sam Rivera",
        reason: "Not two weeks before the gym challenge ends",
        firstDate: "2026-12-20",
        lastDate: "2027-01-02",
        owedAgainCents,
        excusable,
      },
    ],
    sections: [],
    waiting: [],
    yesterday: [],
  });

  test("names the reviewer, quotes the reason, and says the days count as usual", async () => {
    stubApi({ today: answers(rejected(0)) });
    renderToday();
    const alert = await screen.findByRole("status");
    expect(within(alert).getByText("Sam rejected your vacation")).toBeTruthy();
    expect(within(alert).getByText("“Not two weeks before the gym challenge ends”")).toBeTruthy();
    expect(alert.textContent).toContain("Dec 20 – Jan 2 · These days count as usual.");
  });

  test("with held penalties, says what's owed again; Take the L sends at once and reloads Today", async () => {
    const spies = stubApi({
      today: answers(rejected(1500), { ...rejected(0), alerts: [] }),
      acceptVacationRejection: answers({ ok: true }),
    });
    const { user } = renderToday();
    const alert = await screen.findByRole("status");
    expect(alert.textContent).toContain("Dec 20 – Jan 2 · $15 is owed again");

    await user.click(within(alert).getByRole("button", { name: "Take the L" }));

    expect(spies.acceptVacationRejection).toHaveBeenCalledWith("v1");
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });

  test("with Missed days it released, says until when they can be excused", async () => {
    const excusable = { firstDate: "2026-12-21", lastDate: "2026-12-23", until: "2026-12-26T13:00:00.000Z" };
    stubApi({ today: answers(rejected(1000, excusable)) });
    renderToday();
    const alert = await screen.findByRole("status");
    expect(alert.textContent).toContain("Mon Dec 21 to Wed Dec 23 can be excused until Sat Dec 26, 8:00am.");
  });

  test("with none it can release, says nothing of excuses", async () => {
    stubApi({ today: answers(rejected(1000)) });
    renderToday();
    const alert = await screen.findByRole("status");
    expect(alert.textContent).not.toContain("can be excused");
  });
});

describe("the vacation banner", () => {
  const onVacation = (pacts: { kind: "all" } | { kind: "some"; names: string[] }): TodayResponse => ({
    date: "2026-01-05",
    hasPacts: true,
    alerts: [],
    sections: [],
    waiting: [],
    yesterday: [],
    vacations: [
      {
        id: "v1",
        from: "2026-12-20",
        to: "2027-01-02",
        note: "Going to Portugal",
        pacts,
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
            covered: [
              { date: "2026-12-21", through: "2026-12-27" },
              { date: "2026-12-28", through: "2027-01-03" },
            ],
          },
        ],
      },
    ],
  });

  test("says until when, the note and which pacts are Excused; See what's excused lists each one's line, and Hide closes it", async () => {
    stubApi({ today: answers(onVacation({ kind: "some", names: ["Bed by midnight", "Gym"] })) });
    const { user } = renderToday();

    const banner = await screen.findByRole("status");
    expect(within(banner).getByText("On vacation until Sat Jan 2")).toBeTruthy();
    expect(within(banner).getByText("Going to Portugal")).toBeTruthy();
    expect(
      within(banner).getByText(
        "Bed by midnight and Gym are excused on these days. You won't get reminders or penalties.",
      ),
    ).toBeTruthy();
    expect(within(banner).queryByText("14 nights off · Dec 20 – Jan 2")).toBeNull();
    expect(screen.queryByText("Nothing to do right now")).toBeNull();

    await user.click(within(banner).getByRole("button", { name: "See what's excused" }));
    expect(within(banner).getByText("14 nights off · Dec 20 – Jan 2")).toBeTruthy();
    expect(within(banner).getByText("2 weeks off · Dec 21 – Jan 3")).toBeTruthy();
    expect(within(banner).getByText("Week of Dec 28: whole week off")).toBeTruthy();

    await user.click(within(banner).getByRole("button", { name: "Hide" }));
    expect(within(banner).queryByText("14 nights off · Dec 20 – Jan 2")).toBeNull();
  });

  test("covering every pact, it says your pacts are Excused", async () => {
    stubApi({ today: answers(onVacation({ kind: "all" })) });
    renderToday();

    const banner = await screen.findByRole("status");
    expect(
      within(banner).getByText("Your pacts are excused on these days. You won't get reminders or penalties."),
    ).toBeTruthy();
  });
});

describe("Waiting for approval", () => {
  const waiting: TodayResponse = {
    date: "2026-01-05",
    hasPacts: true,
    alerts: [
      {
        kind: "reviewer-question",
        item: { kind: "vacation", id: "trip", firstDate: "2026-01-12", lastDate: "2026-01-18", filedAt: NOW },
        reviewerName: "Sam",
        question: "When does your flight leave?",
        askedAt: NOW,
      },
    ],
    sections: [],
    waiting: [
      { kind: "vacation", id: "trip", firstDate: "2026-01-12", lastDate: "2026-01-18", filedAt: NOW },
      {
        kind: "evidence",
        id: "photo-1",
        pactId: "gym",
        name: "Gym",
        occurrenceDate: "2026-01-05",
        submittedAt: "2026-01-05T14:00:00Z",
      },
    ],
    yesterday: [],
  };

  beforeEach(() => stubApi({ today: answers(waiting) }));

  test("a waiting evidence row opens its evidence page, not the pact", async () => {
    const { user } = renderToday();
    await user.click(await screen.findByRole("button", { name: /Gym\s*Photo · Mon Jan 5/ }));
    expect(openers.evidence).toHaveBeenCalledWith("photo-1");
    expect(onOpenPact).not.toHaveBeenCalled();
  });

  test("a waiting vacation row opens the vacation", async () => {
    const { user } = renderToday();
    await user.click(await screen.findByRole("button", { name: /Mon Jan 12 – Sun Jan 18\s*Vacation/ }));
    expect(openers.vacation).toHaveBeenCalledWith("trip");
  });

  test("a question about a vacation shows as an alert, and Reply opens the vacation", async () => {
    const { user } = renderToday();
    expect(await screen.findByText("Sam asked about your vacation, Mon Jan 12 – Sun Jan 18")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Reply" }));
    expect(openers.vacation).toHaveBeenCalledWith("trip");
  });
});

describe("Today's headings", () => {
  /** The rows under the heading `title`, by their names, and the total beside it. */
  async function underHeading(title: string): Promise<{ names: string[]; total: string }> {
    const region = await screen.findByRole("region", { name: title });
    return {
      names: within(region)
        .getAllByRole("heading")
        .map((heading) => heading.textContent!),
      total: region.querySelector(".label")!.textContent!.replace(title, ""),
    };
  }

  test("a Missed day is under Needs action; what's due today and what can wait each have a heading and a total", async () => {
    const piano: Json<TodayToDoCard> = {
      kind: "evidence",
      evidenceKind: "camera",
      pactId: "piano",
      name: "Piano",
      penaltyCents: 500,
      // Two days short of three.
      penaltyIfMissedCents: 1000,
      editWindowClosesAt: null,
      occurrenceDate: "2026-01-05",
      dueAt: "2026-01-12T05:00:00Z",
      dueBy: null,
      period: { scheduleKind: "weekly-count", sessions: 1, waiting: 0, target: 3, daysLeft: 7, spareDays: 5 },
    };
    const [toDo, couldDo, missed] = TODAY.sections;
    stubApi({
      today: answers({
        ...TODAY,
        sections: [
          toDo!,
          { kind: "could-do", cards: [...(couldDo as Extract<typeof couldDo, { kind: "could-do" }>).cards, piano] },
          missed!,
          {
            kind: "automatic",
            cards: [
              {
                pactId: "bed",
                name: "Bedtime",
                penaltyCents: 1000,
                editWindowClosesAt: null,
                occurrenceDate: "2026-01-05",
                dueAt: "2026-01-06T05:30:00Z",
                inBedBy: "00:30",
              },
            ],
          },
        ],
      }),
      checkAnki: answers({ ok: true }),
    });
    renderToday();
    expect(await underHeading("Needs action")).toEqual({ names: ["Gym"], total: "" });
    expect(await underHeading("Must do today")).toEqual({ names: ["Spanish", "Bedtime"], total: "$15" });
    expect(await underHeading("Could do today")).toEqual({ names: ["Pay Sam", "Piano"], total: "$20" });
    const pianoRow = await card("Piano");
    expect(pianoRow.textContent).toContain("$10");
    expect(pianoRow.textContent).toContain("1 of 3 · 5 spare days");
  });

  test("a week with no spare days says which days it needs, and how short it falls at best", async () => {
    const week = (pactId: string, name: string, daysLeft: number, spareDays: number): Json<TodayToDoCard> => ({
      kind: "evidence",
      evidenceKind: "camera",
      pactId,
      name,
      penaltyCents: 500,
      penaltyIfMissedCents: 1000,
      editWindowClosesAt: null,
      occurrenceDate: "2026-01-05",
      dueAt: "2026-01-12T05:00:00Z",
      dueBy: null,
      period: { scheduleKind: "weekly-count", sessions: 1, waiting: 0, target: 3, daysLeft, spareDays },
    });
    stubApi({
      today: answers({
        ...TODAY,
        sections: [
          {
            kind: "to-do",
            cards: [week("gym", "Gym", 2, 0), week("run", "Run", 3, 0), week("swim", "Swim", 1, -1)],
          },
        ],
      }),
    });
    renderToday();
    expect(await underHeading("Must do today")).toEqual({ names: ["Gym", "Run", "Swim"], total: "$30" });
    const line = async (name: string) => (await card(name)).querySelector(".meta.due")!.textContent;
    expect(await line("Gym")).toBe("1 of 3 · today and tomorrow");
    expect(await line("Run")).toBe("1 of 3 · all 3 days left");
    expect(await line("Swim")).toBe("1 of 3 · 1 short at best · today");
  });

  test("a One-time pact due on a later day can be done today", async () => {
    const visa: Json<TodayToDoCard> = {
      kind: "evidence",
      evidenceKind: "camera",
      pactId: "visa",
      name: "Visa",
      penaltyCents: 5000,
      penaltyIfMissedCents: 5000,
      editWindowClosesAt: null,
      // One-time with Submit anytime: open now, due on its deadline.
      occurrenceDate: "2026-01-20",
      dueAt: "2026-01-21T05:00:00Z",
      dueBy: null,
    };
    stubApi({ today: answers({ ...TODAY, sections: [{ kind: "could-do", cards: [visa] }] }) });
    renderToday();
    expect(await underHeading("Could do today")).toEqual({ names: ["Visa"], total: "$50" });
    expect((await card("Visa")).textContent).toContain("By Tue Jan 20 midnight");
    expect(screen.queryByRole("region", { name: "Must do today" })).toBeNull();
  });

  test("tonight's bedtime is a must today, even while last night's No sleep data row needs action", async () => {
    stubApi({
      today: answers({
        ...TODAY,
        sections: [
          {
            kind: "no-sleep-data",
            cards: [
              {
                pactId: "bed",
                name: "Bedtime",
                penaltyCents: 1000,
                evidenceKind: "oura",
                connectionProblem: null,
                occurrenceDate: "2026-01-04",
                closesAt: "2026-01-05T23:00:00Z",
                tonight: { occurrenceDate: "2026-01-05", dueAt: "2026-01-06T05:30:00Z", inBedBy: "00:30" },
              },
            ],
          },
        ],
      }),
      checkOura: answers({ ok: true }),
    });
    renderToday();
    expect(await underHeading("Needs action")).toEqual({ names: ["Bedtime"], total: "" });
    expect(await underHeading("Must do today")).toEqual({ names: ["Bedtime"], total: "$10" });
  });
});

describe("a Once a month or Every 2 weeks pact on Today", () => {
  /** A period card: January 2026 (due at midnight ending Sat Jan 31), or with `over` another. */
  const periodCard = (over: Partial<Json<TodayToDoCard>> = {}): Json<TodayToDoCard> => ({
    kind: "evidence",
    evidenceKind: "camera",
    pactId: "call",
    name: "Call Grandma",
    penaltyCents: 2000,
    penaltyIfMissedCents: 2000,
    editWindowClosesAt: null,
    occurrenceDate: "2026-01-01",
    dueAt: "2026-02-01T05:00:00Z",
    dueBy: null,
    period: { scheduleKind: "once-a-month", sessions: 0, waiting: 0, target: 1, daysLeft: 27, spareDays: 26 },
    ...over,
  });
  const today = (...sections: TodayResponse["sections"]): TodayResponse => ({ ...TODAY, sections });

  test("before its last 7 days, it's under Could do today with its spare days, with Take photo", async () => {
    stubApi({ today: answers(today({ kind: "could-do", cards: [periodCard()] })) });
    renderToday();
    const section = await screen.findByRole("region", { name: "Could do today" });
    const later = within(section).getByRole("heading", { name: "Call Grandma" }).closest("article")!;
    expect(later.textContent).toContain("0 of 1 · 26 spare days");
    expect(within(later).getByRole("button", { name: "Take photo" })).toBeTruthy();
    expect(within(later).queryByRole("button", { name: "File excuse" })).toBeNull();
  });

  test("a Camera pact's photo comes from the camera only; a Photo pact's also from the library or a file", async () => {
    const read = periodCard({ pactId: "read", name: "Read", evidenceKind: "photo" });
    stubApi({ today: answers(today({ kind: "could-do", cards: [periodCard(), read] })) });
    renderToday();
    const camera = (await screen.findByRole("heading", { name: "Call Grandma" })).closest("article")!;
    const photo = screen.getByRole("heading", { name: "Read" }).closest("article")!;

    expect(within(camera).getByRole("button", { name: "Take photo" })).toBeTruthy();
    expect(camera.querySelector('input[type="file"]')!.getAttribute("capture")).toBe("environment");
    expect(within(photo).getByRole("button", { name: "Add photo" })).toBeTruthy();
    expect(photo.querySelector('input[type="file"]')!.hasAttribute("capture")).toBe(false);
  });

  test("before its last 7 days, with a trip ahead, its spare days run to the day before the trip", async () => {
    const tripAhead = { period: "2026-01-01", firstDay: "2026-01-28", lastDay: "2026-02-05", doItBy: "2026-01-27" };
    stubApi({
      today: answers(
        today({
          kind: "could-do",
          cards: [periodCard({ tripAhead, period: { ...periodCard().period!, daysLeft: 23, spareDays: 22 } })],
        }),
      ),
    });
    renderToday();
    const later = (await screen.findByRole("heading", { name: "Call Grandma" })).closest("article")!;
    expect(later.textContent).toContain("0 of 1 · 22 spare days before your trip");
  });

  test("a small card still in its edit window shows how long is left to edit", async () => {
    vi.setSystemTime(new Date("2026-01-06T15:00:00Z"));
    const card = periodCard({ editWindowClosesAt: "2026-01-06T15:10:00Z" });
    stubApi({ today: answers(today({ kind: "could-do", cards: [card] })) });
    renderToday();
    const later = (await screen.findByRole("heading", { name: "Call Grandma" })).closest("article")!;
    expect(later.className).toContain("fresh");
    expect(later.textContent).toContain("10 min");
  });

  test("a rejected photo says to make it up by the month's last day", async () => {
    stubApi({
      today: answers({
        ...today(),
        alerts: [
          {
            kind: "evidence-rejected",
            pactId: "call",
            name: "Call Grandma",
            reviewerName: "Sam",
            reason: "Blurry",
            occurrenceDate: "2026-01-08",
            penaltyCents: 2000,
            recipientName: "AMF",
            excusableUntil: null,
            period: { kind: "once-a-month", lastDay: "2026-01-31" },
          },
        ],
      }),
    });
    renderToday();
    expect(
      await screen.findByText("This day doesn't count toward this month. Make it up on another day by Sat Jan 31."),
    ).toBeTruthy();
  });

  test("on its last day, it's a must today", async () => {
    vi.setSystemTime(new Date("2026-01-31T15:00:00Z"));
    stubApi({
      today: answers({
        ...today({
          kind: "to-do",
          cards: [periodCard({ period: { ...periodCard().period!, daysLeft: 1, spareDays: 0 } })],
        }),
        date: "2026-01-31",
      }),
    });
    renderToday();
    const todo = within(await screen.findByRole("region", { name: "Must do today" })).getByRole("article");
    expect(todo.textContent).toContain("0 of 1 · today");
    expect(within(todo).getByRole("button", { name: "Take photo" })).toBeTruthy();
  });

  test("with a trip ahead, it's a must on the day before the trip", async () => {
    vi.setSystemTime(new Date("2026-01-27T15:00:00Z"));
    const tripAhead = { period: "2026-01-01", firstDay: "2026-01-28", lastDay: "2026-02-05", doItBy: "2026-01-27" };
    stubApi({
      today: answers({
        ...today({
          kind: "to-do",
          cards: [periodCard({ tripAhead, period: { ...periodCard().period!, daysLeft: 1, spareDays: 0 } })],
        }),
        date: "2026-01-27",
      }),
    });
    renderToday();
    const todo = within(await screen.findByRole("region", { name: "Must do today" })).getByRole("article");
    expect(todo.textContent).toContain("0 of 1 · today");
    expect(todo.textContent).toContain("You're away Wed Jan 28 – Thu Feb 5");
  });
});

describe("an Apple Health night with no data", () => {
  const APPLE_HEALTH_WAITING: TodayResponse = {
    ...TODAY,
    sections: [
      {
        kind: "no-sleep-data",
        cards: [
          {
            pactId: "bed",
            name: "Bed by 12:30am",
            penaltyCents: 1000,
            evidenceKind: "apple_health",
            connectionProblem: null,
            occurrenceDate: "2026-01-04",
            closesAt: "2026-01-05T23:00:00Z",
            tonight: null,
          },
        ],
      },
    ],
  };

  test("says No Apple Health data, with Sync now to run Pact Health, and doesn't check Oura", async () => {
    const spies = stubApi({
      today: answers(APPLE_HEALTH_WAITING),
      checkOura: answers({ ok: true }),
      checkAnki: answers({ ok: true }),
    });
    renderToday();

    const night = await card("Bed by 12:30am");
    expect(within(night).getByText("No Apple Health data")).toBeTruthy();
    expect(
      within(night).getByText("Sun night hasn't synced yet. Sync now runs Pact Health on your iPhone to send it."),
    ).toBeTruthy();
    expect(within(night).getByRole("link", { name: "Sync now" }).getAttribute("href")).toBe(RUN_PACT_HEALTH_URL);
    expect(spies.checkOura).not.toHaveBeenCalled();
  });

  test("loads Today again when Pact comes back to the front, after Sync now", async () => {
    const spies = stubApi({
      today: answers(APPLE_HEALTH_WAITING, { ...TODAY, sections: [] }),
      checkAnki: answers({ ok: true }),
    });
    renderToday();
    await card("Bed by 12:30am");

    leaveAndComeBack();

    await waitFor(() => expect(screen.queryByRole("heading", { name: "Bed by 12:30am" })).toBeNull());
    expect(spies.today).toHaveBeenCalledTimes(2);
  });

  test("without an upload key, says to set up Apple Health instead of Sync now", async () => {
    const [section] = APPLE_HEALTH_WAITING.sections as [
      Extract<TodayResponse["sections"][number], { kind: "no-sleep-data" }>,
    ];
    stubApi({
      today: answers<TodayResponse>({
        ...APPLE_HEALTH_WAITING,
        alerts: [{ kind: "connection", service: "apple_health", status: "not-connected" }],
        sections: [{ ...section, cards: [{ ...section.cards[0]!, connectionProblem: "not-connected" }] }],
      }),
      checkAnki: answers({ ok: true }),
    });
    renderToday();

    const night = await card("Bed by 12:30am");
    expect(within(night).getByText("Sun night hasn't synced yet. Set up Apple Health to count it.")).toBeTruthy();
    expect(within(night).queryByRole("link", { name: "Sync now" })).toBeNull();
    expect(screen.getByRole("link", { name: "Set up Apple Health" })).toBeTruthy();
  });
});
