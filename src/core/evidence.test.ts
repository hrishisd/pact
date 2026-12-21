import { describe, expect, test } from "vitest";
import type { Schedule } from "../shared/types.ts";
import { cameraPact, EVERY_DAY, MON_WED_FRI, ownerWithReviewers, photo, submit } from "./testing/camera-pact.ts";
import { scenario, type AccountHandle } from "./testing/scenario.ts";
import { cards, cardsUnder, ok, owed, pactOf, penaltyDays, statusOn } from "./testing/queries.ts";

/** How the Weekly count week starting `monday` stands on its heat map. */
function weekStatus(owner: AccountHandle, pactId: string, monday: string) {
  const { history } = pactOf(owner, pactId);
  if (history.kind !== "periods") throw new Error(`a ${history.kind} heat map`);
  return history.periods.find((week) => week.date === monday)?.occurrence?.status.kind;
}

/** How a One-time pact's occurrence stands on its heat map. */
function oneTimeStatus(owner: AccountHandle, pactId: string) {
  const { history } = pactOf(owner, pactId);
  if (history.kind !== "one-time") throw new Error(`a ${history.kind} heat map`);
  return history.day.occurrence?.status.kind;
}

describe("submitting evidence", () => {
  test("on Monday, for a Mon/Wed/Fri pact, moves the pact from To do to Waiting for approval", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    s.setClockTo("Mon 09:00");
    const gym = await createPact("Gym", MON_WED_FRI);

    s.setClockTo("Mon 18:00");
    const submitted = await owner.submitEvidence(gym, [photo(1), photo(2)]);

    expect(submitted).toEqual({ ok: true, evidenceId: expect.any(String) });
    expect(owner.today()).toEqual({
      date: expect.any(String),
      hasPacts: true,
      alerts: [],
      sections: [],
      waiting: [
        {
          kind: "evidence",
          id: submitted.ok && submitted.evidenceId,
          pactId: gym,
          name: "Gym",
          occurrenceDate: s.date("Mon"),
          submittedAt: s.at("Mon 18:00"),
        },
      ],
      yesterday: [],
    });
  });

  test("each reviewer of the pact gets a review item", async () => {
    const s = scenario();
    const { owner, reviewer, second, createPact } = await ownerWithReviewers(s);
    const gym = await createPact("Gym", MON_WED_FRI);

    s.setClockTo("Mon 18:00");
    const submitted = ok(await owner.submitEvidence(gym, [photo()]));

    const reviewItem = {
      kind: "review-item",
      payload: {
        itemKind: "evidence",
        itemId: submitted.evidenceId,
        pactId: gym,
        title: "owner submitted evidence",
        body: "Gym · Mon Jan 5",
        url: "/review",
      },
    };
    expect(s.notifier.sentTo(reviewer)).toEqual([{ ...reviewItem, recipient: reviewer.id }]);
    expect(s.notifier.sentTo(second)).toEqual([{ ...reviewItem, recipient: second.id }]);
    expect(s.notifier.sentTo(owner)).toEqual([]);
  });

  test("a restart after submitting changes nothing: it's still waiting", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    const gym = await createPact("Gym", MON_WED_FRI);
    s.setClockTo("Mon 18:00");
    await owner.submitEvidence(gym, [photo()]);
    const before = owner.today();

    await s.restart();

    expect(owner.today()).toEqual(before);
    expect(before.waiting).toHaveLength(1);
    expect(await owner.submitEvidence(gym, [photo()])).toEqual({ ok: false, reason: "evidence-waiting" });
  });
});

describe("a note with the photos", () => {
  test("is optional; trimmed, it shows to the reviewers and on the evidence page, and a blank one is none", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const gym = await createPact("Gym", MON_WED_FRI);

    s.setClockTo("Mon 18:00");
    const noted = ok(await owner.submitEvidence(gym, [photo()], "  Forgot the photo; went with Dorrin  "));
    s.setClockTo("Wed 18:00");
    const blank = ok(await owner.submitEvidence(gym, [photo()], "   "));
    s.setClockTo("Fri 18:00");
    const none = ok(await owner.submitEvidence(gym, [photo()]));

    expect(reviewer.reviewQueue().map((item) => item.kind === "evidence" && item.note)).toEqual([
      "Forgot the photo; went with Dorrin",
      null,
      null,
    ]);
    expect(
      [noted, blank, none].map(({ evidenceId }) => {
        const page = owner.evidence(evidenceId);
        return page.ok && page.evidence.note;
      }),
    ).toEqual(["Forgot the photo; went with Dorrin", null, null]);
  });
});

describe("evidence is refused", () => {
  test("on a day the schedule skips: Tuesday, for a Mon/Wed/Fri pact", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    const gym = await createPact("Gym", MON_WED_FRI);

    s.setClockTo("Tue 12:00");

    expect(await owner.submitEvidence(gym, [photo()])).toEqual({ ok: false, reason: "not-open" });
    expect(owner.today().waiting).toEqual([]);
  });

  test("after midnight: Monday's occurrence is closed at Tue 00:00", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    const gym = await createPact("Gym", MON_WED_FRI);

    s.setClockTo("Tue 00:00");

    expect(await owner.submitEvidence(gym, [photo()])).toEqual({ ok: false, reason: "not-open" });
    expect(owner.today().waiting).toEqual([]);
  });

  test("when the server receives the photos after midnight, though the upload started before", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const gym = await createPact("Gym", MON_WED_FRI);
    s.setClockTo("Mon 23:59");
    // A slow upload: the photo reaches the server at Tue 00:00.
    const store = s.photoStore.store.bind(s.photoStore);
    s.photoStore.store = async (p) => {
      s.setClockTo("Tue 00:00");
      return store(p);
    };

    expect(await owner.submitEvidence(gym, [photo()])).toEqual({ ok: false, reason: "not-open" });
    expect(owner.today().waiting).toEqual([]);
    expect(s.notifier.sentTo(reviewer)).toEqual([]);
  });

  test("when storing a photo fails: the submit fails and writes nothing", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const gym = await createPact("Gym", MON_WED_FRI);
    s.setClockTo("Mon 18:00");
    s.photoStore.store = () => Promise.reject(new Error("upload failed"));

    await expect(owner.submitEvidence(gym, [photo()])).rejects.toThrow("upload failed");
    expect(owner.today().waiting).toEqual([]);
    expect(s.notifier.sentTo(reviewer)).toEqual([]);
  });

  test("before the pact's first occurrence", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    s.setClockTo("Mon 23:30");
    // Monday's midnight is under an hour away, so the first occurrence is Tuesday.
    const daily = await createPact("Stretch", ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]);

    s.setClockTo("Mon 23:40");

    expect(await owner.submitEvidence(daily, [photo()])).toEqual({ ok: false, reason: "not-open" });
  });

  test("for someone else's pact, even as its reviewer, or a pact that doesn't exist", async () => {
    const s = scenario();
    const { reviewer, createPact } = await ownerWithReviewers(s);
    const gym = await createPact("Gym", MON_WED_FRI);
    s.setClockTo("Mon 18:00");

    const notFound = { ok: false, reason: "pact-not-found" };
    expect(await reviewer.submitEvidence(gym, [photo()])).toEqual(notFound);
    const stranger = await s.befriend(reviewer, "stranger");
    expect(await stranger.submitEvidence(gym, [photo()])).toEqual(notFound);
    expect(await reviewer.submitEvidence("no-such-pact", [photo()])).toEqual(notFound);
    expect(s.notifier.sent.filter((n) => n.kind === "review-item")).toEqual([]);
  });

  test("while evidence for the occurrence is already waiting", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const gym = await createPact("Gym", MON_WED_FRI);
    s.setClockTo("Mon 18:00");
    await owner.submitEvidence(gym, [photo(1)]);

    s.setClockTo("Mon 19:00");

    expect(await owner.submitEvidence(gym, [photo(2)])).toEqual({ ok: false, reason: "evidence-waiting" });
    expect(owner.today().waiting).toEqual([expect.objectContaining({ submittedAt: s.at("Mon 18:00") })]);
    expect(s.notifier.sentTo(reviewer)).toHaveLength(1);
  });

  test("without photos", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    const gym = await createPact("Gym", MON_WED_FRI);
    s.setClockTo("Mon 18:00");

    expect(await owner.submitEvidence(gym, [])).toEqual({ ok: false, reason: "no-photos" });
    expect(owner.today().waiting).toEqual([]);
  });

  test("with more than 10 photos, before any is stored", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    const gym = await createPact("Gym", MON_WED_FRI);
    s.setClockTo("Mon 18:00");

    const eleven = Array.from({ length: 11 }, (_, n) => photo(n));

    expect(await owner.submitEvidence(gym, eleven)).toEqual({ ok: false, reason: "too-many-photos" });
    expect(s.photoStore.photoIds).toEqual([]);
    expect(owner.today().waiting).toEqual([]);
    expect(await owner.submitEvidence(gym, eleven.slice(0, 10))).toEqual({ ok: true, evidenceId: expect.any(String) });
  });
});

describe("a photo of some evidence", () => {
  test("is shown to the pact's owner and each of its reviewers, and to no one else", async () => {
    const s = scenario();
    const { owner, reviewer, second, createPact } = await ownerWithReviewers(s);
    // A friend of the owner who doesn't review this pact.
    const friend = await s.befriend(owner, "friend");
    const stranger = await s.befriend(friend, "stranger");
    const gym = await createPact("Gym", MON_WED_FRI);
    s.setClockTo("Mon 18:00");
    await owner.submitEvidence(gym, [photo(7)]);
    const [photoId] = s.photoStore.photoIds;
    if (photoId === undefined) throw new Error("no photo stored");

    for (const viewer of [owner, reviewer, second]) {
      expect(await viewer.photo(photoId)).toEqual({ ok: true, photo: photo(7) });
    }
    for (const viewer of [friend, stranger]) {
      expect(await viewer.photo(photoId)).toEqual({ ok: false, reason: "photo-not-found" });
    }
    expect(await owner.photo("no-such-photo")).toEqual({ ok: false, reason: "photo-not-found" });
  });
});

// The vacation spec (vac:78, decision 4 of the design review): approved
// evidence still makes an occurrence under a cover Satisfied, even once the
// cover has made it Excused.
describe("a late approval on an Excused occurrence", () => {
  test("evidence waiting when an approved excuse made the day Excused: its approval makes the day Satisfied, with no penalty", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const gym = await createPact("Gym", EVERY_DAY);
    await s.advanceTo("Thu 20:00");
    const evidenceId = await submit(owner, gym);
    await s.advanceTo("Fri 01:00");
    const excuse = ok(await owner.fileExcuse(gym, { from: s.date("Thu"), to: s.date("Thu"), reason: "Ran late" }, []));
    ok(await reviewer.decide(excuse.excuseId, { kind: "approve" }));
    expect(statusOn(owner, gym, s.date("Thu"))).toBe("excused");
    await s.advanceTo("Fri 09:00");

    ok(await reviewer.decide(evidenceId, { kind: "approve" }));

    expect(statusOn(owner, gym, s.date("Thu"))).toBe("satisfied");
    expect(penaltyDays(owner)).not.toContain(s.date("Thu"));
    expect(s.notifier.sentTo(owner, "missed-occurrence").map((n) => n.payload.occurrenceDate)).not.toContain(
      s.date("Thu"),
    );
  });

  test("a day excused ahead and Excused at its due time with evidence waiting: approval makes it Satisfied, rejection leaves it Excused", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const gym = await createPact("Gym", EVERY_DAY);
    await s.advanceTo("Wed 10:00");
    const excuse = ok(await owner.fileExcuse(gym, { from: s.date("Thu"), to: s.date("Fri"), reason: "Away" }, []));
    ok(await reviewer.decide(excuse.excuseId, { kind: "approve" }));
    await s.advanceTo("Thu 20:00");
    const approved = await submit(owner, gym);
    await s.advanceTo("Fri 20:00");
    const rejected = await submit(owner, gym);
    await s.advanceTo("Sat 09:00");
    expect(statusOn(owner, gym, s.date("Thu"))).toBe("excused");
    expect(statusOn(owner, gym, s.date("Fri"))).toBe("excused");

    ok(await reviewer.decide(approved, { kind: "approve" }));
    ok(await reviewer.decide(rejected, { kind: "reject", reason: "Blurry" }));

    expect(statusOn(owner, gym, s.date("Thu"))).toBe("satisfied");
    expect(statusOn(owner, gym, s.date("Fri"))).toBe("excused");
    expect(penaltyDays(owner)).not.toContain(s.date("Thu"));
    expect(penaltyDays(owner)).not.toContain(s.date("Fri"));
  });

  test("a Weekly count week Excused with evidence waiting is Satisfied once a late approval reaches its target", async () => {
    const s = scenario();
    // Made on a Tuesday, the pact starts the Monday after, as this test expects.
    await s.advanceTo("Tue 09:00");
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const piano = await createPact("Piano", { kind: "weekly-count", target: 2 });
    s.setClockTo("Tue+1 10:00");
    const excuse = ok(
      await owner.fileExcuse(piano, { from: s.date("Thu+1"), to: s.date("Thu+1"), reason: "Recital" }, []),
    );
    ok(await reviewer.decide(excuse.excuseId, { kind: "approve" }));
    s.setClockTo("Wed+1 10:00");
    ok(await reviewer.decide(await submit(owner, piano), { kind: "approve" }));
    s.setClockTo("Sun+1 22:00");
    const late = await submit(owner, piano);
    await s.advanceTo("Mon+2 09:00");
    expect(weekStatus(owner, piano, s.date("Mon+1"))).toBe("excused");

    ok(await reviewer.decide(late, { kind: "approve" }));

    expect(weekStatus(owner, piano, s.date("Mon+1"))).toBe("satisfied");
    expect(owed(owner)).toBe(0);
    expect(s.notifier.sentTo(owner, "missed-occurrence")).toEqual([]);
  });

  test("a One-time occurrence Excused with evidence waiting: approval makes it Satisfied, and the pact stays Ended as of the excuse", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const dentist = await createPact("Dentist", { kind: "one-time", deadline: s.date("Thu"), submitAnytime: false });
    await s.advanceTo("Thu 10:00");
    const evidenceId = await submit(owner, dentist);
    await s.advanceTo("Fri 01:00");
    const excuse = ok(
      await owner.fileExcuse(dentist, { from: s.date("Thu"), to: s.date("Thu"), reason: "Ran late" }, []),
    );
    ok(await reviewer.decide(excuse.excuseId, { kind: "approve" }));
    expect(pactOf(owner, dentist)).toMatchObject({ stage: "ended", endedAt: s.at("Fri 01:00") });
    await s.advanceTo("Fri 09:00");

    ok(await reviewer.decide(evidenceId, { kind: "approve" }));

    expect(oneTimeStatus(owner, dentist)).toBe("satisfied");
    expect(pactOf(owner, dentist)).toMatchObject({ stage: "ended", endedAt: s.at("Fri 01:00") });
    expect(owed(owner)).toBe(0);
  });
});

describe("evidence still being stored at the due time", () => {
  const storing = (owner: AccountHandle, pactId: string) => owner.submitEvidence(pactId, [photo()]);

  test("counts from when it was received: the day waits for its decision, with no penalty", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const gym = await createPact("Gym", MON_WED_FRI);
    s.setClockTo("Mon 23:59");
    const release = s.photoStore.hold();
    const submitting = storing(owner, gym);
    await s.advanceTo("Tue 00:00");
    release();
    const { evidenceId } = ok(await submitting);

    await s.advanceTo("Tue 00:01");
    expect(statusOn(owner, gym, s.date("Mon"))).toBe("not-judged");
    expect(owed(owner)).toBe(0);
    ok(await reviewer.decide(evidenceId, { kind: "approve" }));
    expect(statusOn(owner, gym, s.date("Mon"))).toBe("satisfied");
  });

  test("a store that fails lets the next tick judge the day Missed as of its due time", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    const gym = await createPact("Gym", MON_WED_FRI);
    s.setClockTo("Mon 23:59");
    let fail = (_error: Error) => {};
    s.photoStore.store = () => new Promise((_resolve, reject) => (fail = reject));
    const submitting = storing(owner, gym);
    await s.advanceTo("Tue 00:00");
    expect(statusOn(owner, gym, s.date("Mon"))).toBe("not-judged");
    fail(new Error("R2 is down"));
    await expect(submitting).rejects.toThrow("R2 is down");

    await s.advanceTo("Tue 00:01");
    expect(cards(owner, "missed")).toEqual([expect.objectContaining({ pactId: gym, missedAt: s.at("Tue 00:00") })]);
    expect(owed(owner)).toBe(500);
  });

  test("a store that hangs holds the day for 2 minutes at most", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    const gym = await createPact("Gym", MON_WED_FRI);
    s.setClockTo("Mon 23:59");
    const release = s.photoStore.hold();
    const submitting = storing(owner, gym);
    await s.advanceTo("Tue 00:00");
    expect(statusOn(owner, gym, s.date("Mon"))).toBe("not-judged");
    await s.advanceTo("Tue 00:01");
    expect(statusOn(owner, gym, s.date("Mon"))).toBe("missed");

    release();
    expect(await submitting).toEqual({ ok: false, reason: "already-judged" });
  });

  test("a Weekly count week waits for it, even when its other evidence is decided meanwhile", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const gym = await createPact("Gym", { kind: "weekly-count", target: 2 });
    await s.advanceTo("Sat 12:00");
    const saturday = await submit(owner, gym);
    await s.advanceTo("Sun 23:59");
    const release = s.photoStore.hold();
    const submitting = storing(owner, gym);
    await s.advanceTo("Mon+1 00:00");
    ok(await reviewer.decide(saturday, { kind: "approve" }));
    expect(owed(owner)).toBe(0);
    release();
    const sunday = ok(await submitting).evidenceId;

    await s.advanceTo("Mon+1 00:01");
    ok(await reviewer.decide(sunday, { kind: "approve" }));
    expect(weekStatus(owner, gym, s.date("Mon"))).toBe("satisfied");
  });

  test("an excuse approved meanwhile doesn't turn it away", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const taxes = await createPact("Taxes", { kind: "one-time", deadline: s.date("Mon"), submitAnytime: false });
    await s.advanceTo("Mon 23:59");
    const excuse = { from: s.date("Mon"), to: s.date("Mon"), reason: "Sick" };
    const { excuseId } = ok(await owner.fileExcuse(taxes, excuse, []));
    const release = s.photoStore.hold();
    const submitting = storing(owner, taxes);
    await s.advanceTo("Tue 00:00");
    ok(await reviewer.decide(excuseId, { kind: "approve" }));
    release();
    const { evidenceId } = ok(await submitting);

    await s.advanceTo("Tue 00:01");
    expect(oneTimeStatus(owner, taxes)).toBe("excused");
    ok(await reviewer.decide(evidenceId, { kind: "approve" }));
    expect(oneTimeStatus(owner, taxes)).toBe("satisfied");
  });

  test("the pact doesn't end before it's in: on its end date", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const gym = await createPact("Gym", MON_WED_FRI, { dates: { endDate: s.date("Mon") } });
    s.setClockTo("Mon 23:59");
    const release = s.photoStore.hold();
    const submitting = storing(owner, gym);
    await s.advanceTo("Tue 00:00");
    release();
    const { evidenceId } = ok(await submitting);

    await s.advanceTo("Tue 00:01");
    expect(pactOf(owner, gym)).toMatchObject({ stage: "ended", endedAt: s.at("Tue 00:00") });
    ok(await reviewer.decide(evidenceId, { kind: "approve" }));
    expect(statusOn(owner, gym, s.date("Mon"))).toBe("satisfied");
  });

  test("the pact doesn't end before it's in: an end request approved meanwhile, with no other day open", async () => {
    const s = scenario();
    const { owner, reviewer, createPact } = await ownerWithReviewers(s);
    const gym = await createPact("Gym", MON_WED_FRI);
    await s.advanceTo("Mon 23:59");
    const { changeRequestId } = ok(await owner.requestEnd(gym));
    const release = s.photoStore.hold();
    const submitting = storing(owner, gym);
    await s.advanceTo("Tue 00:00");
    ok(await reviewer.decide(changeRequestId, { kind: "approve" }));
    release();
    const { evidenceId } = ok(await submitting);

    await s.advanceTo("Tue 00:01");
    expect(pactOf(owner, gym)).toMatchObject({ stage: "ended", endedAt: s.at("Tue 00:00") });
    ok(await reviewer.decide(evidenceId, { kind: "approve" }));
    expect(statusOn(owner, gym, s.date("Mon"))).toBe("satisfied");
  });
});

describe("a Photo pact", () => {
  test("takes evidence as a Camera pact does: its day is To do, then Satisfied once a reviewer approves the photo", async () => {
    const s = scenario();
    const { owner, reviewer, second, sam } = await ownerWithReviewers(s);
    s.setClockTo("Mon 09:00");
    const { pactId: read } = ok(
      await owner.createPact({
        ...cameraPact("Read", MON_WED_FRI, { recipientId: sam.id, reviewers: [reviewer, second] }),
        evidenceKind: "photo",
      }),
    );
    await s.advanceTo("Mon 18:00");
    expect(cardsUnder(owner, "must-do")).toEqual([expect.objectContaining({ pactId: read, evidenceKind: "photo" })]);

    const evidenceId = await submit(owner, read);
    ok(await reviewer.decide(evidenceId, { kind: "approve" }));
    await s.advanceTo("Tue 00:00");

    expect(statusOn(owner, read, s.date("Mon"))).toBe("satisfied");
    expect(pactOf(owner, read)).toMatchObject({ evidenceKind: "photo", description: "A photo of Read" });
  });

  test("takes the schedules only Camera and Photo have, and a due-by time", async () => {
    const s = scenario();
    const { owner, reviewer, sam } = await ownerWithReviewers(s);
    const made = (schedule: Schedule) =>
      owner.createPact({
        ...cameraPact("Call", schedule, { recipientId: sam.id, reviewers: [reviewer], dates: { dueBy: "21:00" } }),
        evidenceKind: "photo",
      });

    for (const schedule of [
      { kind: "weekly-count", target: 3 },
      { kind: "every-2-weeks" },
      { kind: "once-a-month" },
      { kind: "one-time", deadline: s.date("Fri"), submitAnytime: true },
    ] satisfies Schedule[]) {
      expect(await made(schedule)).toEqual({ ok: true, pactId: expect.any(String) });
    }
  });
});
