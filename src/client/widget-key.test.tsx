import { screen } from "@testing-library/react";
import { useState } from "react";
import { expect, test } from "vitest";
import type { MakeWidgetKeyResponse, MeResponse } from "../shared/api.ts";
import { answers, onOurSide, renderWithUser, stubApi } from "./testing/render.tsx";
import { WidgetKeySection } from "./widget-key.tsx";

const me: MeResponse = {
  email: "me@example.test",
  name: "Me",
  timezone: "America/New_York",
  connections: [],
  ouraAvailable: false,
  ankiAvailable: false,
};
const made: MakeWidgetKeyResponse = {
  key: "the-key",
  address: "https://pact.example.test/api/mcp",
  madeAt: "2026-11-25T15:00:00.000Z",
};

function Section({ start }: { start: MeResponse }) {
  const [profile, setProfile] = useState(start);
  return <WidgetKeySection profile={profile} onProfile={setProfile} />;
}

test("making a key shows it with the address; a failure says so", async () => {
  stubApi({ makeWidgetKey: answers<MakeWidgetKeyResponse>(onOurSide, made) });
  const { user } = renderWithUser(<Section start={me} />);
  await user.click(screen.getByRole("button", { name: "Make widget key" }));
  expect(await screen.findByText(/Couldn't make a key/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Make widget key" }));
  expect(await screen.findByText("the-key")).toBeTruthy();
  expect(screen.getByText(made.address)).toBeTruthy();
  expect(screen.getByText(/Widget key made/)).toBeTruthy();
});

test("a key made before isn't shown; deleting it asks first, then offers a new one", async () => {
  const calls = stubApi({ deleteWidgetKey: answers<MeResponse>(me) });
  const { user } = renderWithUser(<Section start={{ ...me, widgetKeyMadeAt: made.madeAt }} />);
  expect(screen.queryByText(/Copy the key now/)).toBeNull();
  await user.click(screen.getByRole("button", { name: "Delete key" }));
  expect(calls.deleteWidgetKey).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Delete key" }));
  expect(await screen.findByRole("button", { name: "Make widget key" })).toBeTruthy();
});
