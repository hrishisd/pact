# How Pact behaves

This page is the one home of the rules a person using Pact can notice, with the reasons for the surprising ones. It describes the code as it is. A change to a rule updates this page in the same commit; other docs and comments point here instead of repeating it.

Terms are defined in [`GLOSSARY.md`](../GLOSSARY.md). Paths are relative to `src/core/` unless they say otherwise. Every command and query goes through `AccountView` (`core.ts`). A scheduler tick (`advanceTo`), once a minute, runs judging, reminders, bills, and the Oura and AnkiWeb checks.

## Pacts and schedules

The terms are checked in `pact-rules.ts` (`checkedTerms`); due times are worked out in `occurrences.ts`. Tests: `pacts.test.ts`, `occurrences.test.ts`, `due-by-and-dates.test.ts`, `period-schedules.test.ts`, `weekly-count.test.ts`.

- A pact has one evidence kind (Camera, Photo, Oura Ring, Anki or Apple Health). It never changes, not even in the edit window.
- Camera and Photo pacts follow the same rules. The one difference: a Camera pact's Take photo opens only the camera, while a Photo pact's Add photo also offers the photo library and files.
- Weekly count, Every 2 weeks, Once a month and One-time are for Camera and Photo only. Oura Ring, Anki and Apple Health pacts have no description.
- Any due-by except 00:00 is valid. The bedtime kinds (Oura Ring, Apple Health) have an in-bed-by time instead.
- The penalty is in US dollars and more than zero. The recipient is just a name; two pacts may share one.
- A pact needs at least one reviewer, and only friends can be picked.
- A pact has at most 5 reminders, each before the due time. A One-time pact's reminders carry a date and time.
- Creating an Oura Ring, Anki or Apple Health pact needs its connection.
- Only the owner can open a pact's page. A reviewer sees the review items they may decide, not the pact. Anything else about another person's pact answers as if it didn't exist (`ownPact`).
- Sending the same new pact twice, as after a lost answer, makes one pact: the form sends an id it made, and the core takes an id it already has as done. Recording a payment works the same way (`alreadySent`, `rows.ts`; `useSendId`, `src/client/send-id.ts`).

### First occurrence and dates

- The first occurrence is the first one due at least an hour after creation and not before the start date. A One-time deadline must be at least an hour away.
- A Weekly count pact starts on a Monday. The form offers any of the next 12 Mondays, and this week when the days left for a photo (today included, while its due time is ahead) reach the target and the week ends at least an hour from now. This week is picked to start with only on a Monday. The target is always the full week's: there is no practice week and no smaller first target (`weekStarts`, `pacts.ts`).
- With an end date, a Weekly count pact counts only whole weeks and Ends after the last whole one before it.
- An end date before the first occurrence is refused. A One-time pact takes no start or end date.
- The first occurrence's due time follows the owner's timezone until it opens.

### Every 2 weeks and Once a month

- These are period schedules: one approved photo on any day of the period Satisfies it, and a period with none is Missed with one penalty. A period is two Monday-to-Sunday weeks counted from the pact's first, or a calendar month, and is due at the end of its last day.
- The form offers "this" period or the "next": the next month, or the two weeks from next Monday. This one isn't offered when it is due within an hour, and is picked to start with when 7 or more days of it are left, counting today. With a later start date, the first period is the first one starting on or after it.
- Reminders go off only in the **reminder window**, the period's last 7 days, on days with no evidence. Today shows the period under Could do today, with its spare days, and under Must do today once it has none.
- A **trip ahead** is a vacation, waiting or approved, that doesn't cover the period but starts after its first day and reaches its last 7 days. Pact then says "Do it by" the day before the trip, counts spare days up to that day, and starts the reminder window 7 days before the trip. No reminder goes off on the trip's own days; reminders resume if the owner is back before the period ends (`trips.ts`).
- Changes apply from the next period. An end date or an approved end takes effect after a whole period. Request change shows no schedule or start for these pacts.

### Edit window

Tests: `edit-window.test.ts`.

- For 10 minutes after creation the owner can edit or delete the pact freely (`EDIT_WINDOW_MS`). An edit doesn't restart the window.
- Reviewers are told they were picked only when the window closes. Evidence sent inside it reaches them then, and until then they can't see or decide it.
- An edit drops the evidence and outcome of any day the new schedule doesn't have, or that hasn't opened yet under it. Another Anki deck drops every day, and the next check judges from the new deck. Moving a One-time deadline takes its evidence along.
- No excuse can be filed in the window, and a vacation doesn't offer the pact yet.

### Changes and change requests

`change-requests.ts` applies them; `termDiffs` (`changes.ts`) decides per term what needs approval. Tests: `change-requests.test.ts`.

- **At once:** the name, reminders and added reviewers, even when sent beside terms that wait. Added reviewers are told they were picked, and the pact's other reviewers are told who was added. Why adding a reviewer needs no approval: [ADR 0004](adr/0004-adding-a-reviewer-needs-no-approval.md).
- **No approval, from the first day not yet open:** changes that tighten the pact, such as a higher penalty, an earlier due-by, more days or a higher target.
- **Approval:** the description, deck, recipient, removing a reviewer, and anything that relaxes the pact: a lower penalty, a later due-by or in-bed-by time, a later start, an earlier or added end date, fewer days, a lower target. On One-time: turning Submit anytime on, a later deadline, or without Submit anytime any other date, even an earlier one.
- An approved change also applies from the first day not yet open: tomorrow, next Monday for Weekly count, or the next period. A change never rescues an occurrence that is open now; each occurrence keeps the terms that applied to it. The exception is a One-time pact: a change applies to its one occurrence, open or not, until it is judged. An end date approved too late to come before the open day moves to that day.
- The schedule kind never changes. A start date can't change once the pact has started, and a Weekly count one moves only to a Monday.
- One change request waits at a time. While it waits, only at-once changes are accepted.
- Each reminder must go off before the due time in force and before the one a waiting request asks for.
- A new One-time deadline must be at least an hour away both when asked for and when approved. A request approved after the occurrence was judged leaves the pact as it was.
- Only another Anki deck needs the connection; every other change is taken while it is gone.
- The Request change form sends the terms it loaded. If the pact's differ by then, nothing changes, and the form opens afresh and says so. The pact page's Name, Add a reviewer and Reminders sheets send only their own term, so they can't put an old one back.
- The form checks each edit and shows what will need approval; it can't be sent until the check for these terms has answered.
- A reviewer a request would remove can still decide it. The owner is told the outcome. The owner can withdraw a waiting request, and nobody is notified.
- When a change takes a day off the schedule, that day's excuse and vacation cover goes too, unless the day is judged. A later change that adds the day back finds it uncovered. A moved One-time deadline keeps an excuse, and keeps a vacation only if the new deadline is inside it (`uncoverRemovedDays`, `moveCovers`, `covers.ts`).

### Ending

`ending.ts`. Tests: `change-requests.test.ts`, `due-by-and-dates.test.ts`, `one-time.test.ts`.

- A pact Ends at the start of the day after its end date, or when its last occurrence closes if that is later. A One-time pact Ends when its occurrence is judged. Nobody is notified of either.
- An end request needs approval. It is refused in the edit window, while another request waits, and once the pact has Ended.
- An approved end takes effect when the occurrence, week or period open at approval closes; until then the pact is Active and is judged as usual, with its evidence, excuses and reminders. With nothing open it Ends at once. The reviewer sees when it would End before approving, and the owner's push says so.
- While an approved end waits, only at-once changes are taken: a later end date tightens the pact, so it would otherwise undo the end without approval.
- Ending withdraws a waiting change request. Occurrences due after the end are not judged.
- An Ended pact still owes its penalties, and its Missed days can still be excused for the rest of their 48 hours.

## Occurrences and judging

### Days and due times

- A Camera or Photo day runs from midnight to its due time in the account's timezone. A week runs Monday to Sunday.
- A bedtime night opens at the start of its date, is due at the in-bed-by time (before 18:00 means the next day), and closes at 18:00 the next day.
- An Anki day opens at the collection's rollover hour, in the account's timezone rather than the collection's. Its due-by may be from noon that day up to the rollover hour of the next.
- A One-time occurrence opens at the start of its deadline's date, or at creation with Submit anytime.

### Judging

`verdictOf` (`verdict.ts`) states these rules once; `settle` (`settle.ts`) is the only way an outcome is stored. Tests: `verdict.test.ts`, `judging.test.ts`, `rejection.test.ts`, `weekly-count.test.ts`.

- At the due time an occurrence is judged, first match wins:
  1. Approved evidence: Satisfied.
  2. An approved excuse or vacation: Excused.
  3. Evidence waiting for a reviewer: judging waits for the decision.
  4. Otherwise: Missed, with the penalty.
- Approved evidence makes a day Satisfied at the due time, not before; approved after it, at once. On Fixed days and One-time a rejection makes the occurrence Missed at once, even before the due time, unless a cover was already approved for it. On Weekly count, Every 2 weeks and Once a month a rejected day just doesn't count, and another day can make it up.
- A Weekly count week is judged when it is due, or by the later decision that settles it: the approval that reaches the target, or the last one waiting. It is Satisfied when its days of approved evidence reach the target. A Missed week costs one penalty: the days short times the pact's penalty.
- An outcome stands, with two exceptions. An approved excuse or vacation turns Missed into Excused and removes the penalty. Approving evidence that was still waiting when the day was Excused turns it Satisfied.
- A penalty on a bill never changes.
- The penalty and its recipient are those of the terms that applied to the occurrence.
- Photos still being stored at the due time were received in time: judging waits for them, for up to 2 minutes. An AnkiWeb check still running then holds it for up to 3 (`judging.ts`).
- The owner gets a push for each Missed occurrence, with two exceptions: none for a day an excuse or vacation covers, even a waiting one; and none when a rejection judged the day Missed, as the rejection's push says it. A week, two weeks or month a rejection judges Missed gets both.

### Evidence

Camera and Photo pacts only. `evidence.ts`. Tests: `evidence.test.ts`, `rejection.test.ts`, `accept-miss.test.ts`.

- Evidence is 1 to 10 photos for the occurrence open now, before its due time, with an optional note the reviewer sees above them. The push to reviewers doesn't carry the note.
- One piece of evidence per day may wait or be approved. A rejected day takes no more, on Weekly count too.
- The owner is told each decision. A rejection stays on Today as an alert until the owner takes the L or files an excuse; on a period schedule it also goes once the period is judged.
- Take the L accepts a miss and clears its card or alert. It changes nothing on the ledger, and the day stays excusable from the pact's page for the rest of its window.
- The phone shrinks each photo to 1,280 px on its long edge before sending, which also drops its metadata, location included (`src/client/photos.ts`). The server takes at most 1 MB a photo. Only the item's owner and whoever may decide it can open its photos (`viewPhoto`).

### Bedtime pacts: Oura Ring and Apple Health

`bedtime.ts` judges both kinds; `night-clock.ts` holds the window. Tests: `bedtime.test.ts`, `oura-no-data.test.ts`.

- The first main sleep that starts in the night's window decides the night: Satisfied if it starts before the in-bed-by time, Missed at that time or later. No main sleep by the close means Missed at the close. A judged night isn't judged again from later data.
- A sleep on time beats an approved excuse, and an approved excuse beats a late sleep.
- Once the in-bed-by time has passed, Today shows a No Oura data or No Apple Health data card until the night's data arrives or it closes. If there is still none at 15:00 the next day, the owner gets one push for that night, unless an excuse waits or an excuse or vacation is approved for it. A night without the ring looks the same as one not synced yet. Someone with both kinds waiting on a date gets one push naming both.

### Oura Ring

`oura.ts`, `connections.ts`. Tests: `oura.test.ts`.

- A main sleep is one Oura calls a long sleep.
- Nights are read on the clock Oura reports, which is where the owner sleeps. When it changes, every night already opened keeps the clock it had; the new one applies from the next night (`noteOuraClock`).
- The tick asks Oura about nights waiting for data. The owner's own check asks at most every 15 seconds; Today also checks every 30 seconds while a No Oura data card shows. A failed fetch affects only that account and is tried again next tick.
- When Oura says the owner's access is no longer good, the connection Needs reconnecting and Pact stops calling for that account. When Oura refuses Pact's app instead (a wrong secret, say), accounts keep their tokens, are tried again, and the operator is alerted.
- Disconnecting deletes the tokens.

### Apple Health

`apple-health.ts`; the upload format is in `src/server/apple-health.ts`. Tests: `apple-health.test.ts`, `app.test.ts`.

- The owner's Pact Health Shortcut uploads sleep samples; Pact never calls Apple, so this connection never Needs reconnecting. The owner controls the data and could change it: Pact shows which app a night came from and doesn't try to detect faking.
- The connection is an upload key, shown once inside the upload URL and stored only as a hash. Making a new key stops the old one at once. Disconnecting deletes the key and keeps the samples. The key can only upload, and a request's query string is never logged.
- An upload is `type|start|end|value|source` lines or JSON, at most 1 MB and 5,000 samples. The answer is plain text for the Shortcut to show: how many samples it got and skipped, and when the newest sleep ends, so an upload that left out last night stands out.
- Samples ending more than 14 days before the upload are left out, and a sample sent twice is kept once. A sample that starts after the upload is left out too. Mindful sessions are kept and counted but judge nothing yet.
- Samples that aren't "awake" are joined into one sleep when they overlap or are at most 60 minutes apart, never across 18:00. A sleep of 3 hours or more is a main sleep; shorter ones are naps.
- A night is judged as an upload arrives, or at its close.
- Today's No Apple Health data card has Sync now, which runs the Shortcut. The setup page and Profile show the last upload.

### Anki

`anki-days.ts`, `anki.ts`, `anki_check.py`. Tests: `anki-days.test.ts`, `anki.test.ts`, `anki-check.test.ts`.

- An Anki day is Satisfied at the first check that finds the deck with no new, learning or review cards left. Only a check before the due time counts, so a late sync is no defence; an excuse is.
- It works on trust: Pact doesn't detect cards buried, suspended or rescheduled, or limits lowered. A pact has one deck; a parent deck includes its subdecks.
- AnkiWeb is checked every hour, every 10 minutes in the last hour before the due time, and just before a reminder would go out. The owner's own check asks at most every 15 seconds. Days under an approved excuse or vacation aren't checked.
- The password is traded for AnkiWeb's key and thrown away; the key is stored encrypted. A refused login makes the connection Needs reconnecting. A deck that no longer exists raises an alert on Today.
- Pact keeps one copy of the owner's collection, without media or note content, and downloads it only when AnkiWeb says it changed. It never uploads: that would wipe the owner's notes. Disconnecting deletes the copy.
- AnkiWeb has no public API and its terms allow only approved clients. The project's owner accepted that risk.

## Covers: excuses, vacations and holds

An excuse or vacation is a cover (`covers.ts`). When several cover one day, a waiting excuse is shown first, then an approved excuse, an approved vacation, and a waiting vacation.

### Excuses

`excuses.ts`. Tests: `excuses.test.ts`, `ExcuseSheet.test.tsx`.

- An excuse covers one pact for a range of at most 62 days, with a reason and at most 3 photos.
- It can cover days ahead, today, past days not judged yet (evidence waiting, or a night with no data), and Missed days for 48 hours (see The 48-hour window), on an Ended pact too.
- Days after the pact's end, already excused, or on a waiting vacation are skipped. Days no longer on the schedule aren't offered.
- Excusing any day of a week or period covers all of it. An excuse for any day of a Submit anytime window covers the One-time occurrence.
- Any one of the pact's reviewers decides it. Approval makes its Missed days Excused, removes their penalties, and judges other days past due as Excused; bedtime nights still wait for data until they close.
- After a rejection the owner can file again while a day is still excusable, but a rejected excuse never restarts the 48 hours. The rejection alert stays until the owner takes the L or files another excuse for one of its days. It goes by itself only when a change takes all its days off the schedule.
- The owner can't withdraw an excuse.
- On an Ended pact File excuse is the only button, and it counts down to when the next window closes.

### Vacations

`vacations.ts`. Tests: `vacations.test.ts`.

- A vacation covers several pacts at once for dates after today, at most 62 days. It offers Active pacts past their edit window; a One-time occurrence that is already open can't be covered.
- It skips days already open, already excused, on a waiting excuse, or on another vacation.
- It covers a Weekly count week only if it covers the week's Thursday, two weeks only if it covers all of the second, and a month only if it covers the 15th to the last day. This differs from an excuse on purpose: a trip that starts on a Sunday shouldn't take the week before with it.
- The owner picks the reviewers who decide it, from the covered pacts' reviewers. Only those who still review a covered pact can see and decide it; if a change removes the last of them, every current reviewer of a covered pact can, and is pushed the item then.
- So an owner can pick a lenient reviewer who then approves days on pacts they don't review. The check on that: on approval, every other reviewer of a pact with a covered day is told the dates, the pacts they review and who approved. Filing, rejection and withdrawal tell them nothing.
- The owner can withdraw a waiting vacation, and nobody is notified. An approved one can't be changed or ended early.
- Rejecting or withdrawing one reopens the 48 hours for each of its days already Missed. The rejection's push and alert name those days and the time.
- Take the L after a rejection covers only the days Missed when it was rejected. The alert also goes once a later excuse or vacation covers any of its days.

### The 48-hour window and holds

- A Missed day can be excused for 48 hours from its judging, or from the rejection or withdrawal of a vacation that covered it if that is later (`excuseWindowOpensSql`, `excusableUntil`).
- A bill takes only penalties whose window has closed, so a day can always be excused before it is billed. Nothing reopens the window of a billed penalty.
- A waiting excuse or vacation on a Missed day holds its penalty: it is neither billed nor counted as owed until the decision.
- A waiting excuse takes the day off the owner's to-do list and stops its reminders. A waiting vacation does neither.

## Review items

`review.ts` runs every kind through the handlers in `request-kinds.ts`. Tests: `review.test.ts`, `reviewer-questions.test.ts`, `stale-items.test.ts`, `withdrawal.test.ts`.

- Who decides: evidence, excuses and change requests, the pact's current reviewers; vacations, see above; payments, anyone who reviews one of the owner's pacts that has that recipient now, had it in earlier terms, or has a penalty to it.
- Everyone who can decide an item gets a push when it is sent. The first decision is final. A rejection needs a reason.
- A reviewer can ask the owner a question. The item leaves the Review Queue until the owner replies, and the reply notifies every reviewer who can decide it. The question shows on Today as an alert.
- The Review Queue shows change requests first, then the oldest.
- Today's Waiting for approval lists all of the owner's waiting items, newest first. A pact's page lists its own, vacations covering it included, payments never (`waiting.ts`).

### Stale items

- No item decides itself and none expires. Between two friends either default is wrong: approving by default can be exploited, and rejecting by default is unfair. Both sides are reminded instead (`stale-items.ts`).
- At 09:00 in their own timezone, a reviewer is pushed when an item in their Review Queue has waited more than 24 hours since it was sent, or since the owner's latest reply. The owner is pushed when a reviewer's question has gone unanswered that long.
- At most one of each a day, and none within 12 hours of the last, so a move west doesn't bring a second.

### Withdrawn items

- After every command and tick, Pact withdraws a waiting item that no decision could make matter: approving and rejecting it would leave every outcome, penalty and term the same (`withdrawMoot`, `mootReason`, `moot.ts`). Examples: evidence for a week already judged Satisfied, an excuse whose days a change removed, a change request on an Ended pact.
- Kept, because a decision still matters: evidence for a day already Excused (approving it makes the day Satisfied), and anything on an occurrence still open. Waiting evidence of one week is weighed together. A payment is never withdrawn, as approving one always changes the ledger.
- Nobody is pushed. The item's page says why it was withdrawn, and so does Pact to a reviewer who tries to decide it. A withdrawn vacation just leaves Profile.
- The owner can withdraw only a change request or a vacation.

## Money

`money.ts`, `bill-math.ts`. Tests: `ledgers.test.ts`, `bills.test.ts`, `payments.test.ts`.

- Owed is the penalties not held, less approved payments, never below zero. Payments beyond that are credit, which pays the next penalties; it arises when a paid penalty is later excused. If a held penalty would use the credit up, the ledger says it lasts only if the excuse or vacation is approved.
- Bills are made each Wednesday at 18:00 in the owner's timezone, one per recipient, due 7 days later. The owner is told only if something on one is unpaid. After a timezone change no Wednesday is billed twice or skipped.
- A payment needs a screenshot and can't exceed what is owed less payments already waiting. Approved ones pay billed penalties first, oldest bill first, then unbilled ones in order; held penalties are skipped.
- An Overdue spell starts when a bill is past due and unpaid, and ends only when every bill past due is paid. The owner is reminded daily; reviewers are told when it starts and weekly after.
- A waiting payment stops those reminders only for the amount it covers. One that covers everything stops them, and its reviewers then get the stale-item reminder.
- The Overdue alert says which reviewers have been told in this spell, leaving out any with overdue notifications off.

## Today

`today.ts`; one view, `occurrenceView` (`occurrence-state.ts`), decides what is still to do. Tests: `today.test.ts`, `Today.test.tsx`, `history.test.ts`, `excuse-days.test.tsx`.

- Alerts come first: connection problems, then bills, then the rest newest first. Then the headings, each left out when empty:
  - **Needs action:** nights with no data, then Missed days whose 48 hours are open.
  - **Must do today:** what would be Missed if left today: Anki days, Camera and Photo days, periods with no spare days, tonight's bedtime; and bills due today.
  - **Could do today:** what is open but can wait: periods with spare days, One-time pacts open before their date, bills due later.
  - **Coming up.**
- A period's spare days are the days left, today included, less the days its target still needs, counting waiting evidence.
- Each row starts with what a miss would cost now, or a bill's amount, and shows one time. Must do today and Could do today show their totals. File excuse is only on Needs action rows; elsewhere it is on the pact's page.
- Missed leaves out misses that already have an alert of their own (a rejection, a rejected excuse) and days on a waiting cover. Yesterday leaves out what Needs action shows, so a miss shows once.
- Every screen words an occurrence the same way (`presentOccurrence`, `src/client/excuse-days.tsx`): its outcome if judged, noting an excuse or vacation that waits; else its cover, waiting or approved (an approved vacation reads Vacation); else waiting evidence; else Coming up, Due today, Not judged yet, or no data for a bedtime night.
- The pact list shows pacts in the edit window first, then Active, then Ended.

### The iPhone widget

`widget-key.ts`, `src/server/mcp.ts`. Tests: `widget-key.test.ts`, `app.test.ts`, `widget-key.test.tsx`.

- Claude can show Today on a Home Screen widget, made outside this repo. It reads Today's date and headings through an MCP server at `API_PATHS.mcp`, with the owner's widget key. Alerts, Waiting for approval and Yesterday aren't in it.
- The key is made in Profile, shown once and stored only as a hash. It can only read Today. Making a new key stops the old one at once, and so does deleting it.

## Notifications and reminders

`outbox.ts`, `reminders.ts`, `operator-alerts.ts`. Tests: `notifications.test.ts`, `reminders.test.ts`, `daily-summary.test.ts`, `app-badge.test.tsx`.

- Every push belongs to a setting the person can turn off (`SETTING_OF_KIND`), except reminders, which are removed from the pact, and operator alerts. Stale-item reminders follow the settings for review items and for questions.
- A push goes out after its change is stored. One that fails is tried again at every command and tick for 24 hours, or 15 minutes for a reminder, and then dropped. For a phone that is offline the push service keeps it a week, or an hour for a reminder.

### Reminders

- A reminder goes at its time in the account's timezone, once, while Today shows the occurrence as still to do. An approved cover or a waiting excuse stops it; a waiting vacation doesn't. Beyond that (`worthReminding`):
  - Bedtime: until the night is judged. The data usually comes the next morning, so most nights are reminded even when the owner is already in bed.
  - Anki: until the day is judged, after a fresh check.
  - Camera and Photo: while no evidence is in.
  - Weekly count: on a day with no evidence, while approved and waiting days are below the target.
  - Every 2 weeks and Once a month: in the reminder window.
- One more than 15 minutes late, as after downtime, is dropped, and the operator is alerted.

### Icon badge

- The app's icon shows the size of the person's Review Queue, as the Review tab does; their own to-dos don't count. Every push carries the size as it is when sent, and every load of the Review Queue in the app sets both. Signing out clears it.
- iPhone allows no silent push, so with the app closed the icon can stay too high after another reviewer decides an item. It also needs notification permission.

### Daily summary

- An email a person turns on in Profile, off to start with and apart from the push settings. It goes to their Google sign-in address at 09:00 in their timezone, at most once a day, and lists the items in their Review Queue and the questions to them that have waited more than 24 hours. With none, no email.
- It says who, what, which pact and how long, with no photos or free text, and one link each to Review, Today and Profile. No link decides an item, as the reviewer should see the evidence first, or signs anyone in, as an email can be forwarded. Replies go to Pact's own Gmail inbox.
- A failed one is tried each tick for 24 hours, then given up, and the operator is alerted. A slow mail server holds nothing else up.

### Operator alerts

- Dropped reminders, a database restored on boot, an Oura refresh token lost, Oura refusing Pact's app, an AnkiWeb protocol error, an Anki check warning and a summary given up each write an `OPERATOR_ALERT` log line. All but the last are emailed to `OPERATOR_EMAIL` at once, without the outbox or database, so the email works after a bad restore. Dropped reminders, a restore and a summary given up also push to the operator.
- Each is logged every time, but some are emailed once: Oura refusing Pact's app until it accepts the app again, an AnkiWeb protocol error until AnkiWeb answers that account again, and a check warning per account while the server runs.

## Accounts, friends and limits

- An invite is single use and lasts 7 days. The account that signs up with it claims it. Your own invite, or a friend's, is refused (`accounts.ts`). Tests: `invites.test.ts`.
- A name (a pact's or a recipient's) is at most 80 characters and any other text 2,000, counted after trimming. Text stored before these limits stays (`text-limits.ts`).
- A request over 64 KB is refused before it is read, sign-in included. Photo and Apple Health uploads have their own limits (`src/server/app.ts`).

## Time and timezones

`setTimezone` (`accounts.ts`), `occurrencesOverTime` (`occurrences.ts`). Tests: `timezone.test.ts`.

- Everything follows the account's timezone, except Oura Ring nights, which follow the clock Oura reports. A new account takes its browser's timezone, or UTC if that can't be read; signing in again never changes it. The person changes it in Profile.
- A change applies to occurrences only from the first day that hasn't opened. A day that is open or past keeps its due time, excuse window and outcome, so a move can't rescue or shorten a day. An open week, and a One-time occurrence that has opened, keep their timezone too.
- After a move east the old timezone's last day and the new one's first overlap for some hours; the older one is the open one until it is due. After a move west the day still open may be tomorrow's date, and changes apply from the day after it.
- Everything else follows the new timezone at once: reminder times, bills, the 09:00 messages, and what today is.
- A change that makes due times later needs no approval, but each reviewer of the owner's Active Camera, Photo, Anki and Apple Health pacts is told once, with both timezones, their pacts and the day it starts. Pacts in the edit window, and those it can't affect, are left out. One that makes them earlier tells nobody.

## The app on the phone

In `src/client/`. Tests are beside each file.

### Signing in, loading and moving around

- A sign-in or sign-out that fails says so, and the button works again; a failed sign-out stays signed in. When a session has expired, the next thing a screen loads or sends shows the sign-in screen.
- A tab or page opened again shows what it last loaded while it loads afresh; if that fails, it says "couldn't load" above it. Forms and pickers always load afresh. Any command the person sends, and signing out, forgets everything loaded, so no screen shows what was there before their own action (`last-loaded.ts`).
- Each screen opens at its top, and Back returns to where it was left (`navigation.ts`).
- After a refresh, Review keeps the reviewer on the item they were reading, with the reason they had typed.
- Text shows in the device's fonts until Google Fonts load. A screen that breaks shows "Pact stopped working" with Reload.

### Pull to refresh

`pull-to-refresh.tsx`.

- The four tabs can be pulled, with one finger from the top; pages opened from a tab can't. Letting go past 64 px refreshes, and a bar under the header moves until it is done, Reduce Motion or not. A pull while a refresh runs is ignored.
- On Today a pull first checks Oura and AnkiWeb, then reloads. If a service can't be reached, its card says "Couldn't reach Oura. Pact will try again." (or AnkiWeb). Only a pull says this; Today's own checks fail quietly.

### Sheets

`sheet-motion.ts`; `Sheet` and `holdPageStill` in `ui.tsx`.

- While a sheet is open the page behind can't scroll or be pulled; iOS can otherwise scroll it and leave the sheet stuck.
- A sheet scrolled to its top can be dragged down with one finger, from anywhere but the text field being typed in. More than a third of its height, or faster than 0.5 px per ms, closes it; less springs back. Closing slides it down in 0.2 s, or at once under Reduce Motion.
- Closing throws away what was typed without asking, and a send already running carries on.

### Coming back to the front

`coming-back.ts`. iOS keeps Pact in memory and shows it as it was, so screens refresh by themselves.

- On coming back, the shown screen refreshes if it last loaded more than 10 minutes ago or on another day in the account's timezone. It also refreshes at midnight while in front. It does what a pull does. Forms never refresh by themselves.
- The Review tab's badge reloads on every return, however short, as a push may have changed the icon's. Today also checks Oura or AnkiWeb on every return while a No Oura data card or an Anki day still to do shows, and reloads for a No Apple Health data card.
- Today's header shows the day its cards are for, so both turn to the new day together.
- A refresh by itself is quiet at first, as a phone that just woke often has no network: it tries once more after 3 seconds, or as soon as it is online, before it says "couldn't load".
- While a sheet is open the refresh waits until it closes.

## Decided against, and ideas kept

So they aren't proposed again without a new reason:

- Reviewers can't step down, friends can't be removed, and reviewers can't open the owner's pact pages. Left out of scope for now.
- Outcomes and penalties are stored, not worked out when read, because bills point at penalties.
- There is no "Is this your timezone?" screen at sign-up: Profile shows the timezone and lets people change it.
- Sheets don't manage focus or trap the keyboard: people use Pact on iPhones, by touch.
- Out of scope: penalties that escalate, late fees or blocking new pacts while overdue, AI review, streaks and activity feeds, currencies other than USD, and vacations that need no approval.

Not built, and wanted in some form: Oura webhooks, more Oura goals and schedules, mindful-minutes pacts, SMS nudges, a better way to get overdue bills paid, GPS or Strava evidence, "at most X cards left" for Anki, optimistic updates, offline sending.
