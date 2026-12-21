# Issue tracker: Local Markdown

Issues and specs for unfinished work live as markdown files in `.scratch/`. Finished work is deleted from it once merged: its rules live in `docs/behaviour.md`, and git history keeps the rest.

## Conventions

- One feature per directory: `.scratch/<feature-slug>/`
- The spec is `.scratch/<feature-slug>/spec.md`
- Implementation issues are one file per ticket at `.scratch/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01`, never a single combined tickets file
- Triage state is recorded as a `Status:` line near the top of each issue file (see `triage-labels.md` for the role strings)
- Comments and conversation history append to the bottom of the file under a `## Comments` heading

## Manual checks

Checks an agent can't do (a signed-in `flyctl`, a real Oura Ring, a phone, real push notifications) go in `.scratch/<feature-slug>/manual-checks.md` as a checklist, not only in a ticket's Comments. When work leaves something for the human to try by hand, add it there and link it from the ticket. The file stays until every check in it is ticked, even after the tickets are deleted, so write each check to make sense without them.

## Closing a ticket

- A finished ticket gets `Status: done` once every acceptance criterion is checked and the work is on `main`
- A ticket is unblocked when every ticket in its `Blocked by:` line is `done` or deleted
- A ticket that adds or changes a rule updates `docs/behaviour.md` in the same change.
- Once a ticket is `done` or `wontfix` and merged, delete it with its screenshots, prototypes and probes. When the feature has no open ticket left, delete its spec too. First move any decision or reason recorded nowhere else to `docs/behaviour.md` (what the app does), `CODING_STANDARDS.md` "Settled decisions" (how the code does it) or an ADR, in a sentence or two.
- Don't cite a ticket or spec in code, test names or docs: say the rule or the reason in words, or point to `docs/behaviour.md`.

## When a skill says "publish to the issue tracker"

Create a new file under `.scratch/<feature-slug>/` (creating the directory if needed).

## When a skill says "fetch the relevant ticket"

Read the file at the referenced path. The user will normally pass the path or the issue number directly.
