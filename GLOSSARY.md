# Pact

An accountability app where people make commitments with money at stake, and friends review the evidence and excuses for them.

## Language

### Commitments

**Pact**:
A commitment the owner makes: what they'll do and when, how it's proven, and what it costs to miss.
_Avoid_: Commitment, contract, habit, task, goal

**Owner**:
The person who made a pact and is held to it.
_Avoid_: Creator, user (when the role matters)

**Active / Ended**:
The stages a pact goes through. A pact is Active from the moment it's created; nobody approves it first. An Ended pact is past its end date, was ended through an approved change request, or is a One-time pact whose occurrence has been judged.
_Avoid_: Draft, pending, live, archived

**Edit window**:
The first 10 minutes after a pact is created, when the owner can edit or delete it freely. Its reviewers are notified when it closes. After it, stricter changes apply at once and looser ones need a change request.
_Avoid_: Draft, grace period

**Schedule**:
When a pact's occurrences fall due. There are five kinds: **Fixed days** (e.g. Mon, Wed, Fri, each day its own occurrence), **Weekly count** (e.g. 3× per week, the week being one occurrence), **Every 2 weeks** (one day in each two Mon–Sun weeks), **Once a month** (one day in each calendar month), and **One-time** (one occurrence by a deadline). Weekly count, Every 2 weeks, Once a month and One-time are Camera and Photo only.
_Avoid_: Frequency, recurrence, cadence

**Period**:
The span of days that is one occurrence on Weekly count, Every 2 weeks or Once a month: a Mon–Sun week, two Mon–Sun weeks counted from the pact's first, or a calendar month. A **period schedule** is one of these three. A period is named by its month ("December"), its dates ("Nov 30 – Dec 13"), or "Week of Mon Dec 14".
_Avoid_: Cycle

**Reminder window**:
The days of an Every 2 weeks or Once a month period on which its reminders go off: its last 7 days, or from 7 days before a trip ahead to the period's end. Reminders skip the trip's own days.

**Spare days**:
How many days a period can still go without evidence and reach its target: the days left for evidence, today included (up to the day before a trip ahead), less the days still needed. At 0 or below, Today shows the period under Must do today.
_Avoid_: Slack

**Trip ahead**:
A vacation, waiting or approved, that doesn't cover an Every 2 weeks or Once a month period but starts after its first day and reaches its last 7 days. The owner is told to do it by the day before the trip, and the reminder window starts 7 days before it.

**Target**:
How many days of a Weekly count week need approved evidence for the week to be Satisfied, e.g. 3 for "3× per week". At most one day of evidence counts per calendar day, and a week adds one penalty for each day it falls short.

**Deadline**:
When a One-time pact is due: a date, plus its due-by time if one is set, or else midnight.

**Submit anytime**:
A setting on One-time pacts. Off, which is the default, evidence counts only on the deadline's date. On, it counts any time from the pact's creation until the deadline.
_Avoid_: Flexible, open window

**Occurrence**:
One dated instance of a pact that gets judged on its own, e.g. "the night of Tue Oct 21" for a bedtime pact. An occurrence **opens** when its period starts (its date, its Mon–Sun week, two weeks or month, or for One-time the deadline's date, or the pact's start with Submit anytime). A change to a pact applies only to occurrences that haven't opened yet, except on One-time pacts.
_Avoid_: Instance, check-in, day, session

**Due time**:
When an occurrence is due and judged: on Fixed days, the due-by time or in-bed-by time, or else midnight; for Weekly count, the end of Sunday; for Every 2 weeks and Once a month, the end of the period's last day; for One-time, the deadline.

**In-bed-by time**:
The time a bedtime pact's owner must be in bed by each scheduled night, such as 12:00am. An evening time (from 6pm) is that evening; an earlier one is the morning after. It's the night's due time.

**Bedtime pact**:
A pact whose occurrences are nights, judged from when the owner got into bed rather than from evidence they submit: an Oura Ring or Apple Health pact. Its terms have an in-bed-by time and Fixed days.

**Main sleep**:
A sleep that can decide a night: Oura's long sleep, or an Apple Health sleep session of 3 hours or more. A shorter one, such as a nap, never does.

**Sleep session**:
One sleep in Apple Health samples: the samples that aren't Awake (In Bed counts), merged where they overlap or are at most an hour apart. It runs from its earliest start to its latest end, and comes from the app of its earliest sample, such as Oura or Google Health.

**Night**:
A bedtime pact's occurrence: the night of Tue Oct 21 runs from 6pm Tuesday to 6pm Wednesday. The first main sleep starting in it decides it; with none by 6pm Wednesday, it's Missed.

**Due-by time**:
An optional time of day, such as 9:00am, that a Camera or Photo pact's evidence, or an Anki pact's deck, is due by instead of midnight. On a recurring pact it applies each day; on a One-time pact it's the time of the deadline.

**Deck**:
The Anki deck an Anki pact's owner must finish each scheduled day, picked from their own deck tree. Its subdecks count in it, as in Anki's deck list. It's finished when Anki shows no new, learning or due cards left in it.

**Anki day**:
An Anki pact's occurrence. The Anki day of Tue Nov 3 runs from the collection's rollover hour (Anki's "next day starts at", usually 4am) on Tuesday to the same hour on Wednesday. Its due-by time can be from noon through the rollover hour: a time up to the rollover hour is the morning after, and a later one that day.

**Day clock**:
How a pact on Fixed days reads its days: a Camera or Photo pact's day runs from midnight, a night from 6pm, an Anki day from its rollover hour. Its reminders and in-bed-by time are read from that start: a time before it is the morning after. An Anki day's due-by time is read as under Anki day, so the rollover hour itself is the morning after too.

**Start date / End date**:
Optional days that bound a recurring pact. The start date can only push its first occurrence later, except on a Weekly count pact, whose start date is a Monday and can be this week's when enough days are left to reach the target. The end date is its last day: once that day's occurrence closes, the pact has no more and is Ended.

**Closed**:
How Today shows a Camera or Photo pact's day once its due-by time has passed: Missed, and no evidence counts for it any more.

**Satisfied / Missed / Excused**:
The three ways an occurrence can end: the owner met the pact for that occurrence, the owner didn't, or a reviewer approved an excuse or vacation covering it. Until then, the occurrence is **not judged yet**. An occurrence is Satisfied, never a pact; a pact ends as Ended.
_Avoid_: Passed, failed, success, failure, pending, Kept, Done, Approved

### Proof and review

**Evidence**:
Proof that an occurrence was Satisfied. It's either pulled automatically (e.g. sleep data) or submitted by the owner (e.g. a photo). Submitted evidence may carry the owner's note.
_Avoid_: Proof, submission, check-in

**Evidence kind**:
How a pact's evidence is gathered. It's the first thing picked when creating a pact and never changes. There are five: **Camera** (the owner takes a photo with the camera and a reviewer checks it), **Photo** (as Camera, but the photo can also come from the photo library or a file), **Oura Ring** (the ring reports when the owner got into bed, so there's nothing to submit or review), **Anki** (the owner finishes a deck each day and Pact checks AnkiWeb, so there's nothing to submit or review) and **Apple Health** (the owner's Pact Health Shortcut sends the sleep their tracker wrote into Apple Health, judged as an Oura Ring night is). Camera and Photo pacts follow the same rules and differ only in where the photo can come from.
_Avoid_: Evidence type, data source, source

**Connection**:
A link between a Pact account and an outside service that supplies evidence, such as Oura, AnkiWeb or Apple Health. Some evidence kinds need one; Camera and Photo don't. Apple Health's is the account's upload key.
_Avoid_: Integration, connector, link

**Upload key**:
The secret that lets the owner's Pact Health Shortcut send Apple Health samples to their account, shown once inside their upload URL. Having one is the Apple Health connection; making a new one stops the old one working.
_Avoid_: API key, upload token

**Widget key**:
The secret that lets Claude read the owner's Today, for a widget on their phone, shown once when it's made. It can change nothing; making a new one or deleting it stops the old one working.
_Avoid_: Widget token

**Pact Health Shortcut**:
The Shortcut, named exactly Pact Health, that the owner builds on their iPhone from the Apple Health setup page. It reads the last 3 days of sleep and mindful minutes from Apple Health and posts them to their upload URL. Automations run it, and so does Sync now.

**Excuse**:
The owner's request to have one or more occurrences of one pact treated as excused, either because there was a good reason not to keep them or because the evidence was wrong.
_Avoid_: Appeal, dispute, exemption, pass

**Vacation**:
The owner's request for a date range off from the pacts they pick, made ahead of time. It's one review item, sent to the reviewers they pick, and any one of them approves or rejects it whole. Once approved, the occurrences it covers are judged Excused, with no reminders and no penalties. It covers only occurrences that haven't opened yet; one already open needs an excuse. While it waits, its days keep their reminders and To do cards, and a covered occurrence judged Missed has its penalty held: approving removes it, and rejecting or withdrawing the vacation makes it owed. It doesn't pause the ledger.
_Avoid_: Vacation mode, pause, break, holiday, time off, suspension

**Reviewer**:
A person the owner has picked to decide on their evidence, excuses, payments and change requests for a pact. An account can be an owner on some pacts and a reviewer on others.
_Avoid_: Referee, judge, verifier, buddy

**Friend**:
Another account you're connected with through an accepted invite. Only friends can be picked as reviewers. Accepting an invite is agreeing that either of you can pick the other as a reviewer.
_Avoid_: Contact, connection, follower, buddy

**Review Queue**:
The list of items waiting for a reviewer's decision.
_Avoid_: Inbox, to-do list

**Icon badge**:
The number on Pact's icon on the Home Screen: the size of the person's Review Queue, set by each push and each time the app loads the queue. Not the Review tab's badge inside the app, which shows the same count; their own To do never counts.
_Avoid_: Notification count, unread count

**Withdrawn**:
A review item no one can decide any more. Its owner withdrew it (a change request or a vacation), or the system did because it was **moot**: deciding it either way could no longer change any outcome, penalty or terms, as for a change request when its pact Ended or an excuse whose every day approved evidence made Satisfied. The reason is recorded and shown; nobody is notified. A payment is never withdrawn.

**Question**:
A reviewer's comment on a review item (evidence, an excuse, a payment, a change request or a vacation), asking its owner about it instead of deciding it. The item is then **waiting on the owner's reply**: it leaves every reviewer's Review Queue until the owner replies, though any reviewer can still decide it.

**Reply**:
The owner's answer to a question, in text only. It sends the item back to every reviewer's Review Queue.

**Terms**:
What a pact holds its owner to: its schedule, its due-by time, start date and end date, what its photo must show or its in-bed-by time, its penalty, recipient and reviewers. Each occurrence follows the terms in force when it opened, so a change applies only to occurrences not open yet.

**Change Request**:
An owner's proposed change to a pact after its edit window that makes it less strict, such as ending it, lowering the penalty, removing a day or a reviewer, or changing the recipient or description. The pact keeps its terms until a reviewer approves it; a change that relaxes anything is reviewed as a whole. A pact has at most one waiting, and the owner can withdraw it. It may carry a note saying why.
_Avoid_: Edit, amendment

**Stricter change**:
A change that only makes a pact stricter, such as a higher penalty or more days. It needs no approval and applies from the first occurrence not open yet. Renaming a pact or adding a reviewer applies at once, even inside a change request.

### Notifications

**Push subscription**:
One device's permission to get an account's notifications, as its browser reports it. An account can have several. Turning notifications on is per device.

**Reminder**:
A push to a pact's owner at a time of day they set on the pact, before an occurrence's due time, while it's still useful: on a scheduled day with no evidence yet, on Every 2 weeks and Once a month only in the reminder window, or every scheduled night for a bedtime pact until Oura has judged it. On a One-time pact each reminder has its own date too, and goes off once. Changing reminders applies at once, with no review. They aren't terms.

**Notification setting**:
An account's on/off for one kind of notification. A push setting covers all its devices and starts on. The daily summary has its own setting, which starts off and doesn't follow the push settings.

**Daily summary**:
An email a person can turn on, sent at 09:00 in their timezone only when something has waited more than 24 hours: items in their Review Queue, or reviewers' questions they haven't answered. One email lists both. It goes as well as the day's pushes, not instead of them.
_Avoid_: Newsletter, digest email, daily email

**Operator alert**:
A message to the operator, the person who runs Pact, about a problem only they can fix, such as a restore from backup or reminders dropped after downtime. It's a log line tagged `OPERATOR_ALERT`, an email to the operator's address and, for reminders dropped and a restore, a push to the operator's account. A daily summary given up after 24 hours of failed sends is the exception: a log line and a push, no email. Nobody can turn it off.

### Money

**Penalty**:
The fixed amount the owner owes for each missed occurrence of a pact. A penalty is **held** while an excuse or vacation covering its occurrence waits for approval: it isn't owed yet and goes on no bill.
_Avoid_: Fine, stake, forfeit, charge

**Recipient**:
Who a pact's penalties are meant to go to: anyone the owner names, such as a friend or an organization. It's just a name; a recipient isn't an account and is never notified. Several pacts can share one recipient.
_Avoid_: Anti-charity, beneficiary, charity, payee

**Ledger**:
The running total an owner owes one recipient: penalties from every pact with that recipient, minus the payments to it that have been approved.
_Avoid_: Balance, debt, tab

**Bill**:
The penalties an owner owes one recipient, gathered once a week (Wednesday at 6pm) after they can no longer be excused, and due 7 days later. A bill never changes once it's made.
_Avoid_: Invoice, statement, charge

**Overdue**:
Describes a bill still unpaid after its due date. An **Overdue spell** runs from when a ledger's oldest unpaid bill fell due until its overdue bills are paid off; the owner's daily reminders and the reviewers' weekly notices count from its start, and a new spell starts them again.
_Avoid_: Late, delinquent, outstanding

**Payment**:
The owner's record that they paid off some of their ledger, with proof attached. It counts only after a reviewer approves it.
_Avoid_: Settlement, transaction
