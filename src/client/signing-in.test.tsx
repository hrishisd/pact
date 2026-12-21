import { act, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { API_PATHS, APP_PATHS, AUTH_BASE_PATH, type MeResponse } from "../shared/api.ts";
import { App } from "./App.tsx";
import { renderWithUser } from "./testing/render.tsx";

// Better Auth's client keeps the fetch there is when api.ts loads, so it's replaced before that.
const answer = vi.hoisted(() => {
  const answer = vi.fn<(path: string) => Response>();
  vi.stubGlobal("fetch", async (url: string | URL) => answer(new URL(url, "http://localhost").pathname));
  return answer;
});

const SIGN_IN = `${AUTH_BASE_PATH}/sign-in/social`;
const SIGN_OUT = `${AUTH_BASE_PATH}/sign-out`;
const INVITE = "token";

const me: MeResponse = {
  email: "me@example.test",
  name: "Me",
  timezone: "America/New_York",
  connections: [],
  ouraAvailable: false,
  ankiAvailable: false,
};

const json =
  (body: unknown, status = 200) =>
  () =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const noSession = json({ error: "unauthenticated" }, 401);
const serverError = json({ error: "server-error" }, 500);
const offline = () => {
  throw new TypeError("Failed to fetch");
};

/** Answers each path named in `paths`, and any other with a 500. */
function serve(paths: Record<string, () => Response>): void {
  answer.mockImplementation((path) => (paths[path] ?? serverError)());
}

const ON_OUR_SIDE = "Something went wrong on our side. Try again in a minute.";
const CONNECTION = "Check your connection and try again.";
const signInButton = () => screen.findByRole<HTMLButtonElement>("button", { name: "Sign in with Google" });

beforeEach(() => window.history.replaceState(null, "", APP_PATHS.today));

describe.each([
  ["the sign-in screen", APP_PATHS.today],
  ["an invite's page", APP_PATHS.invite(INVITE)],
])("signing in from %s", (_, path) => {
  const signedOut = {
    [API_PATHS.me]: noSession,
    [API_PATHS.invite(INVITE)]: json({ ok: true, inviterName: "Sam" }),
  };
  beforeEach(() => window.history.replaceState(null, "", path));

  test.each([
    ["a server error", serverError, ON_OUR_SIDE],
    ["no connection", offline, CONNECTION],
  ])("%s says so, and the button works again", async (_, failure, text) => {
    serve({ ...signedOut, [SIGN_IN]: failure });
    const { user } = renderWithUser(<App />);

    await user.click(await signInButton());

    expect(await screen.findByText(`Couldn't sign in. ${text}`)).toBeTruthy();
    expect((await signInButton()).disabled).toBe(false);
  });

  test("the button stays disabled while Google's page opens, and works again on coming back from it", async () => {
    serve({ ...signedOut, [SIGN_IN]: json({ url: "https://accounts.google.test/", redirect: false }) });
    const { user } = renderWithUser(<App />);

    await user.click(await signInButton());
    expect((await signInButton()).disabled).toBe(true);

    await act(async () => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    expect((await signInButton()).disabled).toBe(false);
  });
});

describe("signing out", () => {
  async function signOut(answered: () => Response) {
    serve({ [API_PATHS.me]: json(me), [SIGN_OUT]: answered });
    const { user } = renderWithUser(<App />);
    await user.click(await screen.findByRole("button", { name: "Profile" }));
    await user.click(await screen.findByRole("button", { name: "Sign out" }));
  }

  test.each([
    ["a server error", serverError, ON_OUR_SIDE],
    ["no connection", offline, CONNECTION],
  ])("%s says so, and stays signed in", async (_, failure, text) => {
    await signOut(failure);

    expect(await screen.findByText(`Couldn't sign out. ${text}`)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Sign out" }).disabled).toBe(false);
  });

  test("a failed one, which unsubscribed this device first, subscribes it to pushes again", async () => {
    const device = {
      endpoint: "https://push.example.test/1",
      options: { applicationServerKey: new Uint8Array([0]).buffer },
      toJSON: () => ({ endpoint: "https://push.example.test/1", keys: { p256dh: "p", auth: "a" } }),
      unsubscribe: async () => {
        subscribed = null;
        return true;
      },
    };
    let subscribed: typeof device | null = device;
    const pushManager = { getSubscription: async () => subscribed, subscribe: async () => (subscribed = device) };
    vi.stubGlobal("Notification", { permission: "granted" });
    vi.stubGlobal("PushManager", class {});
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        getRegistration: async () => ({ pushManager }),
        register: async () => {},
        ready: Promise.resolve({ pushManager }),
      },
    });
    onTestFinished(() => {
      Reflect.deleteProperty(navigator, "serviceWorker");
      Reflect.deleteProperty(globalThis, "Notification");
      Reflect.deleteProperty(globalThis, "PushManager");
    });
    serve({
      [API_PATHS.me]: json(me),
      [API_PATHS.notifications]: json({ vapidPublicKey: "AA", settings: [], dailySummary: { enabled: false } }),
      [API_PATHS.pushSubscriptions]: json({ ok: true }),
      [SIGN_OUT]: () => {
        expect(subscribed).toBeNull();
        return serverError();
      },
    });
    const { user } = renderWithUser(<App />);
    await user.click(await screen.findByRole("button", { name: "Profile" }));
    await user.click(await screen.findByRole("button", { name: "Sign out" }));

    await screen.findByText(/Couldn't sign out/);
    await waitFor(() => expect(subscribed).toBe(device));
  });

  test("once it goes through, the sign-in screen shows", async () => {
    await signOut(json({ success: true }));
    expect(await signInButton()).toBeTruthy();
  });
});

describe("a session that has expired", () => {
  test("shows the sign-in screen, whatever was asked for", async () => {
    serve({ [API_PATHS.me]: json(me), [API_PATHS.pacts]: noSession });
    renderWithUser(<App />);
    expect(await signInButton()).toBeTruthy();
  });

  test("on an invite's page, Accept gives way to signing in", async () => {
    window.history.replaceState(null, "", APP_PATHS.invite(INVITE));
    serve({
      [API_PATHS.me]: json(me),
      [API_PATHS.invite(INVITE)]: json({ ok: true, inviterName: "Sam" }),
      [API_PATHS.acceptInvite(INVITE)]: noSession,
    });
    const { user } = renderWithUser(<App />);
    await user.click(await screen.findByRole("button", { name: "Accept" }));
    expect(await signInButton()).toBeTruthy();
  });
});
