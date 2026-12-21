// How the cover SQL runs, which no scenario shows: its rules are tested in
// excuses.test.ts and vacations.test.ts.

import { expect, test } from "vitest";
import { excuseWindowOpensSql } from "./covers.ts";
import { openDatabase } from "./db.ts";

test("when an excuse window opens is read by index, not by scanning every covered day for each occurrence", () => {
  const db = openDatabase(":memory:");
  const plan = db
    .prepare(
      `EXPLAIN QUERY PLAN
       SELECT ${excuseWindowOpensSql("occurrence.pact_id", "occurrence.date", "occurrence.judged_at")} FROM occurrence`,
    )
    .all() as { detail: string }[];
  db.close();

  expect(plan.map((step) => step.detail).filter((detail) => detail.startsWith("SCAN"))).toEqual(["SCAN occurrence"]);
});
