// One-time: a Camera pact with a single occurrence by a deadline, such as a
// dentist appointment on a set day or taxes filed any time before April 15.
// Off (the default), Submit anytime opens the occurrence at the start of the
// deadline's date; on, it's open from the pact's creation. Either way it's
// judged at the deadline (the due-by time on that date, or else midnight),
// and once judged the pact is Ended. A change applies to the occurrence even
// once it's open, as long as the new deadline is at least an hour off.

import { describe, expect, test } from "vitest";
import type { NewPact, PactChange, Schedule } from "../shared/types.ts";
import { bedtimePact, ownerWithOura } from "./testing/bedtime-pact.ts";
import { cameraPact, MON_WED_FRI, ownerWithReviewers, photo, submit } from "./testing/camera-pact.ts";
import type { AccountHandle, Scenario } from "./testing/scenario.ts";
import { scenario } from "./testing/scenario.ts";
import { cards, cardsUnder, changed, ok, owed, pactOf } from "./testing/queries.ts";

const DAY_MS = 24 * 3600_000;

const oneTime = (deadline: string, submitAnytime = false): Schedule => ({ kind: "one-time", deadline, submitAnytime });

/** The pact's one square on its heat map. */
function occurrenceOf(owner: AccountHandle, pactId: string) {
  const { history } = pactOf(owner, pactId);
  if (history.kind !== "one-time") throw new Error(`a ${history.kind} heat map`);
  return history.day;
}

/** Past the edit window, so changes follow the rules for an Active pact. */
async function pastEditWindow(s: Scenario) {
  await s.advanceTo("Mon 09:11");
}

describe("making a One-time pact", () => {
  test("a deadline 30 minutes after creation is refused; one an hour away is fine", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    s.setClockTo("Thu 08:30");

    await expect(createPact("Dentist", oneTime(s.date("Thu")), { dates: { dueBy: "09:00" } })).rejects.toThrow(
      "deadline-too-soon",
    );
    expect(owner.firstOccurrence({ schedule: oneTime(s.date("Thu")), dueBy: "09:00" })).toEqual({
      ok: false,
      reason: "deadline-too-soon",
    });
    const dentist = await createPact("Dentist", oneTime(s.date("Thu")), { dates: { dueBy: "09:30" } });
    expect(pactOf(owner, dentist).firstOccurrence).toEqual({ date: s.date("Thu"), dueAt: s.at("Thu 09:30") });
  });

  test("its deadline is the due-by time on its date, or midnight ending it", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);

    const taxes = await createPact("Taxes", oneTime(s.date("Thu"), true));

    expect(pactOf(owner, taxes)).toMatchObject({
      schedule: oneTime(s.date("Thu"), true),
      dueBy: null,
      firstOccurrence: { date: s.date("Thu"), dueAt: s.at("Fri 00:00") },
    });
    expect(owner.firstOccurrence({ schedule: oneTime(s.date("Thu")), dueBy: "09:00" })).toEqual({
      ok: true,
      firstOccurrence: { date: s.date("Thu"), dueAt: s.at("Thu 09:00") },
    });
  });

  test("is Camera only, with a real date and no start or end date", async () => {
    const s = scenario();
    const { owner, reviewer, sam } = await ownerWithOura(s);
    const camera: NewPact = {
      evidenceKind: "camera",
      name: "Taxes",
      description: "The e-file confirmation",
      schedule: oneTime(s.date("Thu")),
      penaltyCents: 500,
      recipientId: sam.id,
      reviewerIds: [reviewer.id],
    };

    expect(
      await owner.createPact({ ...bedtimePact(sam.id, reviewer, "23:00", []), schedule: oneTime(s.date("Thu")) }),
    ).toEqual({
      ok: false,
      reason: "invalid-schedule",
    });
    expect(await owner.createPact({ ...camera, schedule: oneTime("Thursday") })).toEqual({
      ok: false,
      reason: "invalid-schedule",
    });
    expect(await owner.createPact({ ...camera, startDate: s.date("Tue") })).toEqual({
      ok: false,
      reason: "invalid-start-date",
    });
    expect(await owner.createPact({ ...camera, endDate: s.date("Fri") })).toEqual({
      ok: false,
      reason: "invalid-end-date",
    });
    expect(await owner.createPact(camera)).toMatchObject({ ok: true });
  });

  test("in the edit window, a new deadline takes the evidence already submitted with it", async () => {
    const s = scenario();
    const { owner, reviewer, sam, createPact } = await ownerWithReviewers(s);
    const taxes = await createPact("Taxes", oneTime(s.date("Thu"), true));
    const evidenceId = await submit(owner, taxes);

    const edited = await owner.editPact(
      taxes,
      cameraPact("Taxes", oneTime(s.date("Fri"), true), { recipientId: sam.id, reviewers: [reviewer] }),
    );

    expect(edited).toEqual({ ok: true });
    expect(owner.today().waiting).toEqual([
      expect.objectContaining({ kind: "evidence", id: evidenceId, occurrenceDate: s.date("Fri") }),
    ]);
    await s.advanceTo("Mon 09:11");
    await reviewer.decide(evidenceId, { kind: "approve" });
    await s.advanceTo("Sat 00:00");
    expect(occurrenceOf(owner, taxes)).toMatchObject({
      date: s.date("Fri"),
      occurrence: { status: { kind: "satisfied" } },
    });
  });
});

describe("Submit anytime off", () => {
  test("deadline Thursday: evidence on Tuesday is refused; on Thursday at 15:00, approved, it's Satisfied and the pact Ended", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const dentist = await createPact("Dentist", oneTime(s.date("Thu")));

    s.setClockTo("Tue 10:00");
    expect(await owner.submitEvidence(dentist, [photo()])).toEqual({ ok: false, reason: "not-open" });
    s.setClockTo("Thu 15:00");
    const evidenceId = await submit(owner, dentist);
    await reviewer.decide(evidenceId, { kind: "approve" });
    expect(pactOf(owner, dentist).stage).toBe("active");
    await s.advanceTo("Fri 00:00");

    expect(occurrenceOf(owner, dentist)).toEqual({
      date: s.date("Thu"),
      occurrence: {
        status: { kind: "satisfied", cover: null, phase: "past-due", approvedBy: "reviewer" },
        detail: null,
      },
    });
    expect(pactOf(owner, dentist)).toMatchObject({ stage: "ended", endedAt: s.at("Fri 00:00") });
    expect(owner.pacts()).toEqual([expect.objectContaining({ id: dentist, stage: "ended" })]);
    expect(owed(owner)).toBe(0);
  });

  test("deadline Thursday 09:00: evidence at 08:59 is accepted, at 09:01 refused; with none it's Missed at 09:00", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    const early = await createPact("Early", oneTime(s.date("Thu")), { dates: { dueBy: "09:00" } });
    const late = await createPact("Late", oneTime(s.date("Thu")), { dates: { dueBy: "09:00" } });

    s.setClockTo("Thu 08:59");
    expect(await owner.submitEvidence(early, [photo()])).toMatchObject({ ok: true });
    s.setClockTo("Thu 09:01");
    expect(await owner.submitEvidence(late, [photo()])).toEqual({ ok: false, reason: "not-open" });
    await s.advanceTo("Thu 09:01");

    expect(occurrenceOf(owner, late).occurrence?.status).toEqual({
      kind: "missed",
      penaltyCents: 500,
      cover: null,
      phase: "past-due",
      excusableUntil: new Date(s.at("Thu 09:00").getTime() + 2 * DAY_MS),
      recipientName: "Sam",
      rejection: null,
    });
    expect(pactOf(owner, late)).toMatchObject({ stage: "ended", endedAt: s.at("Thu 09:00") });
    // Waiting evidence holds the outcome: the pact stays Active until it's decided.
    expect(occurrenceOf(owner, early).occurrence?.status).toMatchObject({ kind: "not-judged", evidenceWaiting: true });
    expect(pactOf(owner, early).stage).toBe("active");
    expect(cards(owner, "missed")).toEqual([
      expect.objectContaining({
        pactId: late,
        occurrenceDate: s.date("Thu"),
        detail: { kind: "closed", dueBy: "09:00" },
      }),
    ]);
  });
});

describe("Submit anytime on", () => {
  test("evidence three days before the deadline, approved, is Satisfied at the deadline and the pact Ended", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const taxes = await createPact("Taxes", oneTime(s.date("Thu"), true));

    await s.advanceTo("Mon 10:00");
    const evidenceId = await submit(owner, taxes);
    expect(owner.today().waiting).toEqual([
      expect.objectContaining({ kind: "evidence", id: evidenceId, occurrenceDate: s.date("Thu") }),
    ]);
    await reviewer.decide(evidenceId, { kind: "approve" });
    expect(await owner.submitEvidence(taxes, [photo(2)])).toEqual({ ok: false, reason: "already-approved" });
    await s.advanceTo("Thu 23:00");
    expect(pactOf(owner, taxes).stage).toBe("active");
    await s.advanceTo("Fri 00:00");

    expect(occurrenceOf(owner, taxes).occurrence?.status).toEqual({
      kind: "satisfied",
      cover: null,
      phase: "past-due",
      approvedBy: "reviewer",
    });
    expect(pactOf(owner, taxes)).toMatchObject({ stage: "ended", endedAt: s.at("Fri 00:00") });
  });

  test("the due-by time limits only the deadline's date", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    const taxes = await createPact("Taxes", oneTime(s.date("Thu"), true), { dates: { dueBy: "09:00" } });
    const forms = await createPact("Forms", oneTime(s.date("Thu"), true), { dates: { dueBy: "09:00" } });

    s.setClockTo("Tue 22:00");
    expect(await owner.submitEvidence(taxes, [photo()])).toMatchObject({ ok: true });
    s.setClockTo("Thu 09:00");
    expect(await owner.submitEvidence(forms, [photo()])).toEqual({ ok: false, reason: "not-open" });
  });
});

describe("judging", () => {
  test.each([false, true])(
    "no evidence by the deadline: Missed, with its penalty owed (Submit anytime %s)",
    async (submitAnytime) => {
      const s = scenario();
      const { owner, createPact } = await ownerWithReviewers(s);
      const taxes = await createPact("Taxes", oneTime(s.date("Thu"), submitAnytime));

      await s.advanceTo("Fri 00:00");

      expect(occurrenceOf(owner, taxes).occurrence?.status).toMatchObject({ kind: "missed", penaltyCents: 500 });
      expect(owed(owner)).toBe(500);
      expect(pactOf(owner, taxes).stage).toBe("ended");
      expect(s.notifier.sentTo(owner, "missed-occurrence")).toEqual([
        expect.objectContaining({
          payload: expect.objectContaining({ occurrenceDate: s.date("Thu"), body: "Thu Jan 8 · $5 penalty to Sam" }),
        }),
      ]);
      // Missed in the last 48 hours, it's on Today though the pact has Ended.
      expect(cards(owner, "missed")).toEqual([expect.objectContaining({ pactId: taxes })]);
    },
  );

  test("evidence rejected before the deadline: Missed at once, its penalty owed, and new evidence is refused", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const taxes = await createPact("Taxes", oneTime(s.date("Thu"), true));
    s.setClockTo("Tue 10:00");

    await reviewer.decide(await submit(owner, taxes), { kind: "reject", reason: "That's last year's return" });

    expect(occurrenceOf(owner, taxes).occurrence).toMatchObject({
      status: {
        kind: "missed",
        penaltyCents: 500,
        rejection: { reviewerName: "reviewer", reason: "That's last year's return" },
      },
    });
    expect(owed(owner)).toBe(500);
    expect(pactOf(owner, taxes)).toMatchObject({ stage: "ended", endedAt: s.at("Tue 10:00") });
    expect(owner.today().alerts).toEqual([
      expect.objectContaining({ kind: "evidence-rejected", pactId: taxes, occurrenceDate: s.date("Thu") }),
    ]);
    expect(await owner.submitEvidence(taxes, [photo(2)])).toEqual({ ok: false, reason: "already-judged" });
    await s.advanceTo("Fri 00:00");
    expect(owed(owner)).toBe(500);
  });

  test("a Missed occurrence can be excused within 48 hours, and shows on Missed rather than Yesterday", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const dentist = await createPact("Dentist", oneTime(s.date("Thu")));
    await s.advanceTo("Fri 10:00");

    expect(owner.today().sections).toContainEqual({
      kind: "needs-action",
      cards: [expect.objectContaining({ kind: "missed", pactId: dentist, occurrenceDate: s.date("Thu") })],
    });
    expect(owner.today().yesterday).toEqual([]);
    const filed = ok(
      await owner.fileExcuse(dentist, { from: s.date("Thu"), to: s.date("Thu"), reason: "The dentist cancelled" }, []),
    );
    await reviewer.decide(filed.excuseId, { kind: "approve" });

    expect(occurrenceOf(owner, dentist).occurrence?.status).toEqual({
      kind: "excused",
      cover: { kind: "excuse", state: "approved" },
      phase: "past-due",
      excuseApproval: { reviewerName: "reviewer", reason: "The dentist cancelled" },
    });
    expect(owed(owner)).toBe(0);
  });

  test("with Submit anytime, an excuse filed on any day before the deadline covers the occurrence", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const taxes = await createPact("Taxes", oneTime(s.date("Thu"), true));
    await s.advanceTo("Tue 10:00");

    const filed = ok(
      await owner.fileExcuse(taxes, { from: s.date("Tue"), to: s.date("Tue"), reason: "The forms never came" }, []),
    );
    expect(cardsUnder(owner, "must-do")).toEqual([]);
    await reviewer.decide(filed.excuseId, { kind: "approve" });
    await s.advanceTo("Fri 00:00");

    expect(occurrenceOf(owner, taxes).occurrence?.status).toEqual({
      kind: "excused",
      cover: { kind: "excuse", state: "approved" },
      phase: "past-due",
      excuseApproval: { reviewerName: "reviewer", reason: "The forms never came" },
    });
    expect(pactOf(owner, taxes).stage).toBe("ended");
    expect(owed(owner)).toBe(0);
  });
});

describe("Today", () => {
  test("Submit anytime off: Coming up before its date, then To do on it", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    const dentist = await createPact("Dentist", oneTime(s.date("Thu")));
    await s.advanceTo("Wed 10:00");

    expect(owner.today().sections).toEqual([
      {
        kind: "coming-up",
        cards: [
          {
            kind: "coming-up",
            pactId: dentist,
            name: "Dentist",
            amountCents: 500,
            editWindowClosesAt: null,
            opensOn: s.date("Thu"),
            startDate: null,
          },
        ],
      },
    ]);
    await s.advanceTo("Thu 10:00");
    expect(owner.today().sections).toEqual([
      {
        kind: "must-do",
        cards: [
          {
            kind: "evidence",
            evidenceKind: "camera",
            pactId: dentist,
            name: "Dentist",
            amountCents: 500,
            editWindowClosesAt: null,
            occurrenceDate: s.date("Thu"),
            dueAt: s.at("Fri 00:00"),
            dueBy: null,
          },
        ],
        totalCents: 500,
      },
    ]);
  });

  test("Submit anytime on: Could do from creation, To do on its deadline's date", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    const taxes = await createPact("Taxes", oneTime(s.date("Thu"), true));
    // Named to come after Taxes, so only the sort by due time puts it first.
    const walk = await createPact("Walk", MON_WED_FRI);

    expect(cardsUnder(owner, "must-do").map((card) => ("pactId" in card ? card.pactId : null))).toEqual([walk]);
    expect(cardsUnder(owner, "could-do")).toEqual([
      expect.objectContaining({ pactId: taxes, occurrenceDate: s.date("Thu"), dueAt: s.at("Fri 00:00") }),
    ]);
    s.setClockTo("Thu 10:00");
    expect(cardsUnder(owner, "must-do")).toEqual([expect.objectContaining({ pactId: taxes })]);
    expect(cardsUnder(owner, "could-do")).toEqual([]);
  });
});

describe("reminders", () => {
  test("each has its own date and time and fires once, unless evidence was already submitted", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    const reminders = [`${s.date("Sat")}T09:00`];
    const taxes = await createPact("Taxes", oneTime(s.date("Thu+1"), true), { reminders });
    const forms = await createPact("Forms", oneTime(s.date("Thu+1"), true), { reminders });
    await s.advanceTo("Fri 10:00");
    await submit(owner, forms);

    await s.advanceTo("Sat 09:00");
    await s.advanceTo("Sun 09:00");
    await s.advanceTo("Sat+1 09:00");

    expect(s.notifier.sentTo(owner, "reminder")).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({
          pactId: taxes,
          occurrenceDate: s.date("Thu+1"),
          body: "No photo yet. Due Thu Jan 15 at midnight.",
        }),
      }),
    ]);
    expect(pactOf(owner, taxes).reminders).toEqual(reminders);
  });

  test("a pact keeps its reminders in date and time order", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);

    const taxes = await createPact("Taxes", oneTime(s.date("Thu+1")), {
      reminders: [`${s.date("Thu")}T09:00`, `${s.date("Tue")}T18:00`, `${s.date("Thu")}T08:00`],
    });

    expect(pactOf(owner, taxes).reminders).toEqual([
      `${s.date("Tue")}T18:00`,
      `${s.date("Thu")}T08:00`,
      `${s.date("Thu")}T09:00`,
    ]);
  });

  test("a reminder at or after the deadline, or with no date, is refused", async () => {
    const s = scenario();
    const { createPact } = await ownerWithReviewers(s);

    await expect(
      createPact("Taxes", oneTime(s.date("Thu")), { dates: { dueBy: "17:00" }, reminders: [`${s.date("Thu")}T17:00`] }),
    ).rejects.toThrow("reminder-after-due-time");
    await expect(createPact("Taxes", oneTime(s.date("Thu")), { reminders: ["09:00"] })).rejects.toThrow(
      "invalid-reminders",
    );
  });

  test("set on their own after the edit window: dated, in order, and before the deadline, with Submit anytime or without", async () => {
    for (const submitAnytime of [false, true]) {
      const s = scenario();
      const { owner, createPact } = await ownerWithReviewers(s);
      const taxes = await createPact("Taxes", oneTime(s.date("Thu"), submitAnytime), { dates: { dueBy: "17:00" } });
      await pastEditWindow(s);

      expect(await owner.setReminders(taxes, [`${s.date("Thu")}T17:00`])).toEqual({
        ok: false,
        reason: "reminder-after-due-time",
      });
      expect(await owner.setReminders(taxes, ["09:00"])).toEqual({ ok: false, reason: "invalid-reminders" });
      expect(await owner.setReminders(taxes, [`${s.date("Thu")}T16:59`, `${s.date("Tue")}T18:00`])).toEqual({
        ok: true,
      });
      expect(pactOf(owner, taxes).reminders).toEqual([`${s.date("Tue")}T18:00`, `${s.date("Thu")}T16:59`]);
    }
  });
});

describe("changing a One-time pact", () => {
  test("turning Submit anytime on needs approval; turning it off applies at once, and evidence already submitted still counts", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const dentist = await createPact("Dentist", oneTime(s.date("Thu")));
    const taxes = await createPact("Taxes", oneTime(s.date("Thu"), true));
    await pastEditWindow(s);

    expect(
      await owner.changePact(dentist, changed(owner, dentist, { schedule: oneTime(s.date("Thu"), true) })),
    ).toMatchObject({
      ok: true,
      outcome: { kind: "needs-approval" },
    });
    expect(pactOf(owner, dentist).schedule).toEqual(oneTime(s.date("Thu")));

    const evidenceId = await submit(owner, taxes);
    expect(await owner.changePact(taxes, changed(owner, taxes, { schedule: oneTime(s.date("Thu")) }))).toMatchObject({
      ok: true,
      outcome: { kind: "stricter", appliesFrom: s.date("Thu"), todayKeepsCents: null, appliesNow: [] },
    });
    expect(pactOf(owner, taxes)).toMatchObject({ schedule: oneTime(s.date("Thu")), newTerms: null });
    await reviewer.decide(evidenceId, { kind: "approve" });
    await s.advanceTo("Fri 00:00");
    expect(occurrenceOf(owner, taxes).occurrence?.status).toEqual({
      kind: "satisfied",
      cover: null,
      phase: "past-due",
      approvedBy: "reviewer",
    });
  });

  test("Submit anytime off: moving the date earlier or later needs approval", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    const dentist = await createPact("Dentist", oneTime(s.date("Thu")));
    await pastEditWindow(s);

    for (const deadline of [s.date("Tue"), s.date("Fri")]) {
      expect(owner.changePreview(dentist, changed(owner, dentist, { schedule: oneTime(deadline) }))).toEqual({
        ok: true,
        preview: {
          changes: [
            {
              term: "schedule",
              before: oneTime(s.date("Thu")),
              after: oneTime(deadline),
              effect: "needs-approval",
              reason: "date-moved",
            },
          ],
          outcome: {
            kind: "needs-approval",
            reviewerNames: ["reviewer", "second"],
            bundlesStricter: false,
            appliesNow: [],
          },
        },
      });
    }
  });

  test("Submit anytime on: an earlier deadline is stricter, a later one needs approval; due-by times follow the usual rule", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    const taxes = await createPact("Taxes", oneTime(s.date("Thu"), true));
    await pastEditWindow(s);

    const effect = (change: Partial<PactChange>) => {
      const preview = ok(owner.changePreview(taxes, changed(owner, taxes, change)));
      return preview.preview.changes.map((c) => `${c.term}: ${c.effect}`);
    };
    expect(effect({ schedule: oneTime(s.date("Tue"), true) })).toEqual(["schedule: stricter"]);
    expect(effect({ schedule: oneTime(s.date("Fri"), true) })).toEqual(["schedule: needs-approval"]);
    expect(effect({ dueBy: "17:00" })).toEqual(["due-by: stricter"]);
  });

  test("an approved later deadline applies to the open occurrence, and the evidence already submitted counts for it", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const taxes = await createPact("Taxes", oneTime(s.date("Thu"), true));
    const forms = await createPact("Forms", oneTime(s.date("Thu"), true));
    await s.advanceTo("Tue 10:00");
    const filed = await owner.changePact(taxes, changed(owner, taxes, { schedule: oneTime(s.date("Sat"), true) }));
    if (!filed.ok || filed.outcome.kind !== "needs-approval") throw new Error("not sent");
    expect(reviewer.reviewQueue()).toEqual([
      expect.objectContaining({ kind: "change-request", start: { appliesFrom: s.date("Sat"), todayKeepsCents: null } }),
    ]);

    await reviewer.decide(filed.outcome.changeRequestId, { kind: "approve" });
    expect(s.notifier.sentTo(owner, "change-request-decided")[0]?.payload.body).toBe(
      "Taxes · New terms start Sat Jan 10",
    );
    const evidenceId = await submit(owner, forms);
    const moved = await owner.changePact(forms, changed(owner, forms, { schedule: oneTime(s.date("Sat"), true) }));
    if (!moved.ok || moved.outcome.kind !== "needs-approval") throw new Error("not sent");
    await reviewer.decide(moved.outcome.changeRequestId, { kind: "approve" });
    expect(owner.today().waiting).toEqual([
      expect.objectContaining({ kind: "evidence", id: evidenceId, occurrenceDate: s.date("Sat") }),
    ]);
    await s.advanceTo("Fri 10:00");

    expect(pactOf(owner, taxes)).toMatchObject({
      stage: "active",
      schedule: oneTime(s.date("Sat"), true),
      firstOccurrence: { date: s.date("Sat"), dueAt: s.at("Sun 00:00") },
      newTerms: null,
    });
    expect(owed(owner)).toBe(0);
    await s.advanceTo("Sun 00:00");
    expect(occurrenceOf(owner, taxes)).toMatchObject({
      date: s.date("Sat"),
      occurrence: { status: { kind: "missed", penaltyCents: 500 } },
    });
    await reviewer.decide(evidenceId, { kind: "approve" });
    expect(occurrenceOf(owner, forms)).toMatchObject({
      date: s.date("Sat"),
      occurrence: { status: { kind: "satisfied" } },
    });
  });

  test("an earlier deadline under an hour away is refused; one further off applies at once", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    const taxes = await createPact("Taxes", oneTime(s.date("Fri"), true));
    const forms = await createPact("Forms", oneTime(s.date("Fri"), true));
    await s.advanceTo("Thu 22:00");

    expect(
      await owner.changePact(forms, changed(owner, forms, { schedule: oneTime(s.date("Thu"), true) })),
    ).toMatchObject({
      ok: true,
      outcome: { kind: "stricter" },
    });
    s.setClockTo("Thu 23:30");
    expect(await owner.changePact(taxes, changed(owner, taxes, { schedule: oneTime(s.date("Thu"), true) }))).toEqual({
      ok: false,
      reason: "deadline-too-soon",
    });
    await s.advanceTo("Fri 00:00");
    expect(occurrenceOf(owner, forms)).toMatchObject({
      date: s.date("Thu"),
      occurrence: { status: { kind: "missed" } },
    });
    expect(pactOf(owner, taxes)).toMatchObject({ stage: "active", schedule: oneTime(s.date("Fri"), true) });
  });

  test("approving a new deadline that's less than an hour away by then is refused; it can still be rejected", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const dentist = await createPact("Dentist", oneTime(s.date("Fri")));
    await pastEditWindow(s);
    const sent = await owner.changePact(dentist, changed(owner, dentist, { schedule: oneTime(s.date("Thu")) }));
    if (!sent.ok || sent.outcome.kind !== "needs-approval") throw new Error("not sent");

    s.setClockTo("Thu 23:30");
    expect(await reviewer.decide(sent.outcome.changeRequestId, { kind: "approve" })).toEqual({
      ok: false,
      reason: "deadline-too-soon",
    });
    expect(await reviewer.decide(sent.outcome.changeRequestId, { kind: "reject", reason: "Too late" })).toEqual({
      ok: true,
    });
    expect(pactOf(owner, dentist).schedule).toEqual(oneTime(s.date("Fri")));
  });

  test("a change request still waiting when the occurrence is judged is withdrawn, and the Ended pact stays as it was", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const taxes = await createPact("Taxes", oneTime(s.date("Thu"), true));
    await pastEditWindow(s);
    const sent = await owner.changePact(taxes, changed(owner, taxes, { schedule: oneTime(s.date("Sat"), true) }));
    if (!sent.ok || sent.outcome.kind !== "needs-approval") throw new Error("not sent");
    await s.advanceTo("Fri 00:00");

    expect(reviewer.reviewQueue()).toEqual([]);
    expect(await reviewer.decide(sent.outcome.changeRequestId, { kind: "approve" })).toEqual({
      ok: false,
      reason: "withdrawn",
      withdrawal: { reason: "pact-ended", withdrawnAt: s.at("Fri 00:00"), pactNames: ["Taxes"] },
    });

    expect(pactOf(owner, taxes)).toMatchObject({ stage: "ended", schedule: oneTime(s.date("Thu"), true), waiting: [] });
    expect(occurrenceOf(owner, taxes)).toMatchObject({
      date: s.date("Thu"),
      occurrence: { status: { kind: "missed" } },
    });
    expect(s.notifier.sentTo(owner, "change-request-decided")).toEqual([]);
  });

  test("a later deadline approved after the old one passed, before the scheduler's tick, doesn't rescue it", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const taxes = await createPact("Taxes", oneTime(s.date("Thu"), true));
    await pastEditWindow(s);
    const sent = await owner.changePact(taxes, changed(owner, taxes, { schedule: oneTime(s.date("Sat"), true) }));
    if (!sent.ok || sent.outcome.kind !== "needs-approval") throw new Error("not sent");
    s.setClockTo("Fri 00:00");

    // Catching judging up judges Thursday, which Ends the pact and withdraws the request.
    expect(await reviewer.decide(sent.outcome.changeRequestId, { kind: "approve" })).toEqual({
      ok: false,
      reason: "withdrawn",
      withdrawal: { reason: "pact-ended", withdrawnAt: s.at("Fri 00:00"), pactNames: ["Taxes"] },
    });

    expect(pactOf(owner, taxes)).toMatchObject({ stage: "ended", schedule: oneTime(s.date("Thu"), true) });
    expect(occurrenceOf(owner, taxes)).toMatchObject({
      date: s.date("Thu"),
      occurrence: { status: { kind: "missed" } },
    });
    expect(owed(owner)).toBe(500);
  });

  test("its change request's push names the deadline", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const taxes = await createPact("Taxes", oneTime(s.date("Thu"), true));
    await pastEditWindow(s);

    await owner.changePact(taxes, changed(owner, taxes, { schedule: oneTime(s.date("Sat"), true) }));

    const request = s.notifier.sentTo(reviewer, "review-item").find((n) => n.payload.itemKind === "change-request");
    expect(request?.payload.body).toBe("Deadline");
  });

  test("a raised penalty applies to the occurrence even once it's open", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    const taxes = await createPact("Taxes", oneTime(s.date("Thu"), true));
    await s.advanceTo("Tue 10:00");

    expect(await owner.changePact(taxes, changed(owner, taxes, { penaltyCents: 900 }))).toMatchObject({
      ok: true,
      outcome: { kind: "stricter", appliesFrom: s.date("Thu"), todayKeepsCents: null, appliesNow: [] },
    });
    await s.advanceTo("Fri 00:00");

    expect(owed(owner)).toBe(900);
  });

  test("can't become a recurring schedule, nor take a start or end date", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    const taxes = await createPact("Taxes", oneTime(s.date("Thu"), true));
    const gym = await createPact("Gym", MON_WED_FRI);
    await pastEditWindow(s);

    expect(
      await owner.changePact(taxes, changed(owner, taxes, { schedule: { kind: "fixed-days", days: ["fri"] } })),
    ).toEqual({
      ok: false,
      reason: "schedule-kind-fixed",
    });
    expect(await owner.changePact(gym, changed(owner, gym, { schedule: oneTime(s.date("Thu")) }))).toEqual({
      ok: false,
      reason: "schedule-kind-fixed",
    });
    expect(await owner.changePact(taxes, changed(owner, taxes, { endDate: s.date("Fri") }))).toEqual({
      ok: false,
      reason: "invalid-end-date",
    });
  });

  test("once judged it's Ended, and can't be changed", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    const taxes = await createPact("Taxes", oneTime(s.date("Thu"), true));
    await s.advanceTo("Fri 00:00");

    expect(await owner.changePact(taxes, changed(owner, taxes, { schedule: oneTime(s.date("Sat"), true) }))).toEqual({
      ok: false,
      reason: "pact-ended",
    });
  });
});
