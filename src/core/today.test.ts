import { describe, expect, test } from "vitest";
import type { NewPact, Schedule, Weekday } from "../shared/types.ts";
import { ankiPact, ownerWithAnki } from "./testing/anki-pact.ts";
import { bedtimePact, ownerWithOura, sleep } from "./testing/bedtime-pact.ts";
import { cameraPact, EVERY_DAY, MON_WED_FRI, ownerWithReviewers, photo } from "./testing/camera-pact.ts";
import { scenario } from "./testing/scenario.ts";
import { ok } from "./testing/queries.ts";

describe("Today", () => {
  test("a new account has nothing to do right now", async () => {
    const s = scenario();
    const owner = await s.signIn("owner");
    await owner.setTimezone("America/New_York");

    expect(owner.today()).toEqual({
      date: expect.any(String),
      hasPacts: false,
      alerts: [],
      sections: [],
      waiting: [],
      yesterday: [],
    });
  });

  test("says the owner's date in their timezone, turning at their midnight", async () => {
    const s = scenario();
    const { owner } = await ownerWithReviewers(s);
    s.setClockTo("Mon 23:59");
    expect(owner.today().date).toBe(s.date("Mon"));
    s.setClockTo("Tue 00:00");
    expect(owner.today().date).toBe(s.date("Tue"));
  });

  test("an owner with a pact but nothing open today isn't a new account", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    s.setClockTo("Mon 09:00");
    await createPact("Gym", ["mon"]);

    s.setClockTo("Tue 10:00");
    expect(owner.today()).toEqual({
      date: expect.any(String),
      hasPacts: true,
      alerts: [],
      sections: [],
      waiting: [],
      yesterday: [expect.objectContaining({ name: "Gym", occurrenceDate: s.date("Mon") })],
    });
  });

  test("lists an open pact as To do and a not-yet-open one as Coming up", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    s.setClockTo("Mon 09:00");
    const gym = await createPact("Gym", EVERY_DAY);
    s.setClockTo("Mon 23:30");
    // Monday's midnight is under an hour away, so this one opens Tuesday.
    const stretch = await createPact("Stretch", EVERY_DAY, { penaltyCents: 300 });

    expect(owner.today()).toEqual({
      date: expect.any(String),
      hasPacts: true,
      alerts: [],
      sections: [
        {
          kind: "must-do",
          cards: [
            {
              kind: "evidence",
              evidenceKind: "camera",
              pactId: gym,
              name: "Gym",
              amountCents: 500,
              editWindowClosesAt: null,
              occurrenceDate: s.date("Mon"),
              dueAt: s.at("Tue 00:00"),
              dueBy: null,
            },
          ],
          totalCents: 500,
        },
        {
          kind: "coming-up",
          cards: [
            {
              kind: "coming-up",
              pactId: stretch,
              name: "Stretch",
              amountCents: 300,
              editWindowClosesAt: s.at("Mon 23:40"),
              opensOn: s.date("Tue"),
              startDate: null,
            },
          ],
        },
      ],
      waiting: [],
      yesterday: [],
    });
  });

  test("leaves out a Mon/Wed/Fri pact on Tuesday", async () => {
    const s = scenario();
    const { owner, createPact } = await ownerWithReviewers(s);
    s.setClockTo("Mon 09:00");
    const gym = await createPact("Gym", ["mon", "wed", "fri"]);
    const stretch = await createPact("Stretch", EVERY_DAY);

    s.setClockTo("Tue 10:00");
    expect(owner.today().sections).toEqual([
      {
        kind: "must-do",
        cards: [
          {
            kind: "evidence",
            evidenceKind: "camera",
            pactId: stretch,
            name: "Stretch",
            amountCents: 500,
            editWindowClosesAt: null,
            occurrenceDate: s.date("Tue"),
            dueAt: s.at("Wed 00:00"),
            dueBy: null,
          },
        ],
        totalCents: 500,
      },
    ]);

    s.setClockTo("Wed 10:00");
    expect(owner.today().sections).toEqual([
      {
        kind: "must-do",
        cards: [
          {
            kind: "evidence",
            evidenceKind: "camera",
            pactId: gym,
            name: "Gym",
            amountCents: 500,
            editWindowClosesAt: null,
            occurrenceDate: s.date("Wed"),
            dueAt: s.at("Thu 00:00"),
            dueBy: null,
          },
          {
            kind: "evidence",
            evidenceKind: "camera",
            pactId: stretch,
            name: "Stretch",
            amountCents: 500,
            editWindowClosesAt: null,
            occurrenceDate: s.date("Wed"),
            dueAt: s.at("Thu 00:00"),
            dueBy: null,
          },
        ],
        totalCents: 1000,
      },
    ]);
  });

  test("days are the owner's: in Auckland it is already Tuesday", async () => {
    const s = scenario();
    // Mon 09:00 in New York is Tue 03:00 in Auckland (UTC+13 in January).
    const { owner, createPact } = await ownerWithReviewers(s, { timezone: "Pacific/Auckland" });
    s.setClockTo("Mon 09:00");
    const tuesday = await createPact("Tuesday pact", ["tue"]);
    const monday = await createPact("Monday pact", ["mon"]);

    expect(owner.today().sections).toEqual([
      {
        kind: "must-do",
        // Midnight ending Tuesday in Auckland.
        cards: [
          {
            kind: "evidence",
            evidenceKind: "camera",
            pactId: tuesday,
            name: "Tuesday pact",
            amountCents: 500,
            editWindowClosesAt: s.at("Mon 09:10"),
            occurrenceDate: s.date("Tue"),
            dueAt: new Date("2026-01-06T11:00:00Z"),
            dueBy: null,
          },
        ],
        totalCents: 500,
      },
      {
        kind: "coming-up",
        cards: [
          {
            kind: "coming-up",
            pactId: monday,
            name: "Monday pact",
            amountCents: 500,
            editWindowClosesAt: s.at("Mon 09:10"),
            opensOn: s.date("Mon+1"),
            startDate: null,
          },
        ],
      },
    ]);
  });
});

describe("Today's headings", () => {
  test("Needs action, Must do, Could do and Coming up, each in order, with what Must do and Could do add up to", async () => {
    const s = scenario();
    const { owner, reviewer, sam, createPact: createBedtime } = await ownerWithOura(s);
    const camera = async (
      name: string,
      schedule: Weekday[] | Schedule,
      penaltyCents: number,
      dates: Pick<NewPact, "dueBy" | "startDate"> = {},
    ) =>
      ok(
        await owner.createPact(
          cameraPact(name, schedule, { recipientId: sam.id, reviewers: [reviewer], penaltyCents, dates }),
        ),
      );
    await createBedtime("00:00");
    await camera("Gym", EVERY_DAY, 100);
    await camera("Walk", ["thu"], 200, { dueBy: "21:00" });
    await camera("Piano", { kind: "weekly-count", target: 2 }, 400);
    await camera("Swim", ["mon"], 800, { startDate: s.date("Mon+1") });
    s.ouraSource.addSleep(owner.id, sleep("Mon 23:00"));
    s.ouraSource.addSleep(owner.id, sleep("Wed 01:00"));
    await s.advanceTo("Thu 09:00");

    const shown = owner.today().sections.map((section) => ({
      kind: section.kind,
      rows: section.cards.map((card) => [
        card.kind === "bill" ? card.recipientName : card.name,
        card.kind,
        card.amountCents,
      ]),
      ...("totalCents" in section && { totalCents: section.totalCents }),
    }));
    expect(shown).toEqual([
      {
        kind: "needs-action",
        rows: [
          ["In bed by midnight", "no-sleep-data", 500],
          ["In bed by midnight", "missed", 500],
          ["Gym", "missed", 100],
          ["Gym", "missed", 100],
        ],
      },
      {
        kind: "must-do",
        // Tonight has its own row, even with last night still waiting on Oura.
        rows: [
          ["Walk", "evidence", 200],
          ["In bed by midnight", "automatic", 500],
          ["Gym", "evidence", 100],
        ],
        totalCents: 800,
      },
      // Two days short of two.
      { kind: "could-do", rows: [["Piano", "evidence", 800]], totalCents: 800 },
      { kind: "coming-up", rows: [["Swim", "coming-up", 800]] },
    ]);
  });
});

describe("Today across evidence kinds", () => {
  test("a pact of each kind not open yet has a Coming up card, soonest first", async () => {
    const s = scenario();
    const { owner, reviewer, sam } = await ownerWithAnki(s);
    await owner.connectOura();
    const create = async (pact: NewPact) => {
      const created = ok(await owner.createPact(pact));
      return created.pactId;
    };
    const gym = await create(
      cameraPact("Gym", ["mon"], {
        recipientId: sam.id,
        reviewers: [reviewer],
        penaltyCents: 700,
        dates: { startDate: s.date("Mon+1") },
      }),
    );
    const bed = await create({ ...bedtimePact(sam.id, reviewer, "23:00", ["wed"]), penaltyCents: 300 });
    const spanish = await create({ ...ankiPact(sam.id, reviewer, { days: ["tue"] }), penaltyCents: 200 });

    expect(owner.today().sections).toEqual([
      {
        kind: "coming-up",
        cards: [
          {
            kind: "coming-up",
            pactId: spanish,
            name: "Spanish",
            amountCents: 200,
            editWindowClosesAt: s.at("Mon 09:10"),
            opensOn: s.date("Tue"),
            startDate: null,
          },
          {
            kind: "coming-up",
            pactId: bed,
            name: "In bed by midnight",
            amountCents: 300,
            editWindowClosesAt: s.at("Mon 09:10"),
            opensOn: s.date("Wed"),
            startDate: null,
          },
          {
            kind: "coming-up",
            pactId: gym,
            name: "Gym",
            amountCents: 700,
            editWindowClosesAt: s.at("Mon 09:10"),
            opensOn: s.date("Mon+1"),
            startDate: s.date("Mon+1"),
          },
        ],
      },
    ]);
  });

  test("alerts: Oura's connection, then AnkiWeb's, then overdue bills, then the rest", async () => {
    const s = scenario();
    const { owner, reviewer, sam } = await ownerWithAnki(s);
    await owner.connectOura();
    const create = async (pact: NewPact) => {
      const created = ok(await owner.createPact(pact));
      return created.pactId;
    };
    const gym = await create(cameraPact("Gym", MON_WED_FRI, { recipientId: sam.id, reviewers: [reviewer] }));
    await create(bedtimePact(sam.id, reviewer));
    await create(ankiPact(sam.id, reviewer));
    await owner.disconnectOura();
    await owner.disconnectAnki();
    await s.advanceTo("Wed+2 12:00");
    const submitted = ok(await owner.submitEvidence(gym, [photo()]));
    await reviewer.decide(submitted.evidenceId, { kind: "reject", reason: "Blurry" });
    await s.advanceTo("Wed+2 18:00");

    const kinds = owner.today().alerts.map((alert) => (alert.kind === "connection" ? alert.service : alert.kind));
    expect(kinds).toEqual(["oura", "anki", "bill-overdue", "evidence-rejected"]);
  });
});
