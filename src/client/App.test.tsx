import { act, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import type {
  FriendsResponse,
  LastVacationResponse,
  LedgersResponse,
  MeResponse,
  NotificationsResponse,
  PactResponse,
  PactsResponse,
  ReviewQueueResponse,
  TodayResponse,
  VacationsResponse,
  WaitingOnReplyResponse,
} from "../shared/api.ts";
import { APP_PATHS } from "../shared/api.ts";
import { App } from "./App.tsx";
import { answers, endSheetSlides, onOurSide, renderWithUser, stubApi } from "./testing/render.tsx";

const me: MeResponse = {
  email: "me@example.test",
  name: "Me",
  timezone: "America/New_York",
  connections: [],
  ouraAvailable: false,
  ankiAvailable: false,
};

test("Today's header shows the day Today loaded is for, as the core says, written as the app writes days elsewhere", async () => {
  // Whatever this device's clock says: the core decides the day in the profile's timezone.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-25T15:00:00Z") });
  window.history.replaceState(null, "", APP_PATHS.today);
  stubApi({
    me: answers(me),
    today: answers<TodayResponse>({
      date: "2026-11-21",
      hasPacts: false,
      alerts: [],
      sections: [],
      waiting: [],
      yesterday: [],
    }),
    pacts: answers<PactsResponse>([]),
    reviewQueue: answers<ReviewQueueResponse>([]),
    waitingOnReply: answers<WaitingOnReplyResponse>([]),
    ledgers: answers<LedgersResponse>([]),
  });

  renderWithUser(<App />);

  expect(await screen.findByText("Sat Nov 21")).toBeTruthy();
});

test("until Today first loads, and if that load fails, Today's header shows the day by the clock in the profile's timezone", async () => {
  // 1am Sunday in London is still Saturday evening in New York.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-22T01:00:00Z") });
  window.history.replaceState(null, "", APP_PATHS.today);
  stubApi({
    me: answers(me),
    today: answers<TodayResponse>(onOurSide),
    pacts: answers<PactsResponse>([]),
    reviewQueue: answers<ReviewQueueResponse>([]),
    waitingOnReply: answers<WaitingOnReplyResponse>([]),
    ledgers: answers<LedgersResponse>([]),
  });

  renderWithUser(<App />);

  expect(await screen.findByText("Today couldn't load")).toBeTruthy();
  expect(screen.getByText("Sat Nov 21")).toBeTruthy();
});

describe("each screen's scroll position", () => {
  /** The app on Pacts, whose one pact opens a page. */
  async function onPacts() {
    window.history.replaceState(null, "", APP_PATHS.pacts);
    stubApi({
      me: answers(me),
      today: answers<TodayResponse>(onOurSide),
      pacts: answers<PactsResponse>([
        {
          id: "gym",
          name: "Gym",
          schedule: { kind: "weekly-count", target: 3 },
          penaltyCents: 500,
          stage: "active",
          editWindowClosesAt: null,
        },
      ]),
      pact: answers<PactResponse>(onOurSide),
      reviewQueue: answers<ReviewQueueResponse>([]),
      waitingOnReply: answers<WaitingOnReplyResponse>([]),
      ledgers: answers<LedgersResponse>([]),
      // What the Profile sheet loads.
      vacations: answers<VacationsResponse>(onOurSide),
      lastVacation: answers<LastVacationResponse>(onOurSide),
      friends: answers<FriendsResponse>(onOurSide),
      notifications: answers<NotificationsResponse>(onOurSide),
    });
    const { user } = renderWithUser(<App />);
    await screen.findByRole("button", { name: /^Gym/ });
    return user;
  }
  const main = () => screen.getByRole("main");

  test("a page opens at the top, and Back returns to where the tab was left", async () => {
    const user = await onPacts();
    main().scrollTop = 170;

    await user.click(screen.getByRole("button", { name: /^Gym/ }));
    expect(screen.getByRole("heading", { name: "Gym" })).toBeTruthy();
    expect(main().scrollTop).toBe(0);

    main().scrollTop = 40;
    await user.click(screen.getByRole("button", { name: "Back" }));
    await screen.findByRole("heading", { name: "Pacts" });
    expect(main().scrollTop).toBe(170);
  });

  test("another tab opens at the top; a sheet opening and closing moves nothing", async () => {
    const user = await onPacts();
    main().scrollTop = 170;

    await user.click(screen.getByRole("button", { name: "Profile" }));
    await user.click(await screen.findByRole("button", { name: "Done" }));
    act(() => endSheetSlides());
    expect(main().scrollTop).toBe(170);

    await user.click(screen.getByRole("button", { name: "Ledgers" }));
    expect(main().scrollTop).toBe(0);
  });
});
