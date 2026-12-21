import { screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { CrashScreen } from "./crash-screen.tsx";
import { renderWithUser } from "./testing/render.tsx";

test("a screen that breaks while it renders gives way to a message with Reload, not a blank page", () => {
  // React logs the error it caught.
  vi.spyOn(console, "error").mockImplementation(() => {});
  function Broken(): never {
    throw new Error("broken");
  }
  renderWithUser(
    <CrashScreen>
      <Broken />
    </CrashScreen>,
  );
  expect(screen.getByRole("heading", { name: "Pact stopped working" })).toBeTruthy();
  expect(screen.getByText("Something went wrong on our side. Reload to try again.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Reload" })).toBeTruthy();
});
