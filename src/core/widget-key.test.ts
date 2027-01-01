// The widget key: whose Today it opens, and when it stops.

import { expect, test } from "vitest";
import { scenario } from "./testing/scenario.ts";

test("a widget key names its own account until it's replaced or deleted", async () => {
  const s = scenario();
  const owner = await s.signIn("owner");
  const friend = await s.befriend(owner, "friend");
  expect(owner.profile()).not.toHaveProperty("widgetKeyMadeAt");

  const first = await owner.makeWidgetKey();
  const friends = await friend.makeWidgetKey();
  expect(s.core.accountIdForWidgetKey(first.key)).toBe(owner.id);
  expect(s.core.accountIdForWidgetKey(friends.key)).toBe(friend.id);
  expect(owner.profile().widgetKeyMadeAt).toEqual(first.madeAt);

  const second = await owner.makeWidgetKey();
  expect(s.core.accountIdForWidgetKey(first.key)).toBeNull();
  expect(s.core.accountIdForWidgetKey(second.key)).toBe(owner.id);

  await owner.deleteWidgetKey();
  expect(s.core.accountIdForWidgetKey(second.key)).toBeNull();
  expect(s.core.accountIdForWidgetKey(friends.key)).toBe(friend.id);
  expect(owner.profile()).not.toHaveProperty("widgetKeyMadeAt");
});

test("an upload key isn't a widget key, nor the other way round", async () => {
  const s = scenario();
  const owner = await s.signIn("owner");
  const upload = new URL((await owner.makeAppleHealthKey()).uploadUrl).searchParams.get("key")!;
  const { key } = await owner.makeWidgetKey();
  expect(s.core.accountIdForWidgetKey(upload)).toBeNull();
  expect(s.core.accountIdForUploadKey(key)).toBeNull();
});
