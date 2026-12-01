# The Request change form can send stale terms

Status: done
Blocked by: none

## Problem

Found while building ticket 36. The Request change form (`src/client/ChangePact.tsx`) loads the pact's terms once and sends all of them to `changePact` (`src/core/change-requests.ts`), changed or not. The core treats every difference from the current terms as part of the change. If a term changes elsewhere after the form loaded, for example a reviewer approves a change request on another device after the form's last preview, the form still holds the old value and sending puts it back: an approved lower penalty is raised again as a stricter change, with no review, and a reviewer whose removal was approved is added back at once. The preview only helps if it runs after the change elsewhere.

The edit-window form (`EditPact`, `editPact` in `src/core/pacts.ts`) also sends whole terms, but only the owner's own other devices can change a pact in its edit window, so it is left alone.

## What to build

The form sends the terms it loaded alongside the new terms. The core compares the loaded terms with the pact's current ones and refuses with a new reason, such as `terms-changed`, when they differ; the refusal changes nothing. The form then reloads the pact and says the terms changed since it opened, so the owner can check and send again. The preview gets the same check, so the verdict never describes a change from terms that no longer stand.

No version column: comparing the terms the form loaded is enough, and needs no migration.

Rejected: making `PactChange` a patch of only the terms touched. An optional term left out already means "none" (no due-by time, start date or end date), and the schedule's fields are checked together, so a patch would need a new way to say "remove" and would split rules the core checks as one.

## Acceptance criteria

- [x] After a change request is approved, a change sent from the Request change form with the terms loaded before the approval is refused with the new reason and changes nothing; the approved terms stay.
- [x] The preview refuses the same way.
- [x] Sent with the current terms as loaded, a change works as it does now.
- [x] The form reloads the pact on that refusal and says the terms changed since it opened.
- [x] A scenario test covers the refusal, server tests cover the route's shape, and `ChangePact.test.tsx` covers the reload and its copy.
- [x] `docs/behaviour.md` "Change requests" says so.
- [x] `npm run check` passes.

## Comments

2026-12-01: Built it as described. `PactChange` (`src/shared/types.ts`) now carries `loaded`, the terms and reminders the form loaded, as `termsOf` gives them; the terms alone are the new `ChangeTerms`, which `termsOf` and `termsOfForm` return. `checkedChange` (`change-requests.ts`), which both `changePact` and `changePreview` go through, refuses with the new `terms-changed` (in `ChangePactRefusal`) when `termsStand` finds the loaded terms differ from `termsOf(currentTerms(pact))`; it checks right after the pact is found Active and past its edit window, before any other rule, and the refusal changes nothing. Both sides come from `termsOf`, which now lists the reviewers sorted by id rather than in the page's name order, so a reviewer renamed since doesn't refuse a change; the days and reminders come from the same stored order on both sides. The route parses `loaded` with the same fields as the terms (`parsePactChange`, `app.ts`); a body without it is a 400. `ChangePact.tsx` sends `loaded` with every preview and send; on `terms-changed` from either it reloads the pact, and the form, keyed by the terms it loaded, opens afresh on the new ones under a note, shown above the form by `ChangePact`: "This pact changed since you opened this form. Check it and send again." The owner's unsent edits go with it: they were made on the old terms. The copy says "this pact changed" rather than "its terms", since reminders and the name count too. Scenario tests pass `loaded` through `changed` (`testing/queries.ts`), and the fuzz harness sends the terms it read as loaded (`changeTo`, `fuzz.ts`). Tests: `change-requests.test.ts`, "the Request change form sends the terms it loaded"; `app.test.ts`, "the core's refusals are 200s; a body of another shape is a 400"; `ChangePact.test.tsx`, "terms changed since the form opened". The edit-window form (`EditPact`, `editPact`) and the pact page's at-once changes are unchanged.
