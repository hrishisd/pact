import { expect, test, vi } from "vitest";
import { formatDay, listNames, pactNamesText } from "./format.ts";

test.each([
  [["Gym"], "Gym"],
  [["Gym", "Reading"], "Gym and Reading"],
  [["Gym", "Reading", "Piano"], "Gym, Reading, and 1 more"],
  [["Gym", "Reading", "Piano", "Spanish"], "Gym, Reading, and 2 more"],
])("pact names %j read %j", (names, text) => {
  expect(pactNamesText(names)).toBe(text);
});

test.each([
  [[], "and", ""],
  [["alice"], "and", "alice"],
  [["alice", "Bob"], "and", "alice and Bob"],
  [["alice", "Bob", "Cy"], "and", "alice, Bob, and Cy"],
  [["alice", "Bob", "Cy"], "or", "alice, Bob, or Cy"],
])("names %j with %s read %j", (names, last, text) => {
  expect(listNames(names, last)).toBe(text);
});

test("a formatter is made once for each timezone, and each timezone keeps its own", () => {
  const made = vi.spyOn(Intl, "DateTimeFormat");
  try {
    for (let i = 0; i < 3; i++) {
      expect(formatDay("2026-11-22T01:00:00Z", "Asia/Tokyo")).toBe("Sun Nov 22");
      expect(formatDay("2026-11-22T01:00:00Z", "America/Denver")).toBe("Sat Nov 21");
    }
    expect(made).toHaveBeenCalledTimes(2);
  } finally {
    made.mockRestore();
  }
});
