---
type: how-to
audience: [owner, operator, contributor]
owner: unfold
last_verified: 2026-12-27
verified_by: "Written with the implementation: src/estimate/ (calibration.ts, estimate.ts, contract.ts, desk.ts, routes.ts, store.ts) and the estimate block in src/http.ts; test/estimate.test.ts, test/estimate-api.test.ts and test/refine-contract.test.mjs passed, and the contract step was walked in a browser with a stand-in contract system."
---

# Estimate what approved Stories cost

Unfold turns the approved Stories of a refined prototype into one amount and one date the agency can agree to, and says when it is too early to agree. The assumptions stand under it. The hours come from the agency's own finished work. No model names hours or money, and Unfold ships no figures, so there is no amount until an administrator set how the agency estimates.

## What an amount is made of

1. Each Story has a kind (such as `crud`, `sync` or `external-write`) and a size next to the other Stories (`small`, `normal` or `large`). A model proposes both and a person can change them.
2. A Story takes the average hours that finished work of its kind took, times what its size does to them. The fewer finished pieces a kind has, the more the average of all work counts along. When a person gives hours for a Story, those count instead, until the text of the Story changes.
3. Surcharges, such as project management and testing with the client, are a share of the building hours. Fixed hours, such as going live, are added once.
4. The hours times the hourly rate make the amount. A budget never moves the hours; the estimate only says how far it is over.

A Story that waits for an important question counts in the expected amount like any other. The amount to agree to holds extra room for it, because the answer can still change the work. Answering the question takes that room away, so the expected amount stays the same as long as the work does. Groundwork, such as setting up, hosting and signing in, gets no extra room: it is always needed, whatever the answer.

## The amount to agree to

The large figure carries the risk: about eight in ten comparable projects cost less. The bar under it shows what it is made of:

| Part | What makes it smaller |
| --- | --- |
| What we expect it to cost | Leaving work out |
| Answers that are still open | Answering the questions. Until then each waiting Story counts at its own high hours, and this is the difference with its expected hours |
| Hours no developer looked at | A developer who gives the hours |
| What can still turn out differently | Nothing: also confirmed work turns out differently |

Next to it stands how many of the agency's own finished projects would have stayed inside the same margin, without the extra for open questions. Seven projects are few, so read it as a check and not as a guarantee. One sentence says what the difference with the expected amount is for. With a budget filled in, the page also says on how many of those same projects that budget would have been enough. A few projects can be enough for both amounts, so it also says how much less room the budget leaves.

When the budget is too small but answering the open questions brings the amount within it, the page says so and what the amount is then. When their answers are not enough, the page names what to leave for later to stay within it: first what could wait, then what should be there, and never something that work in the amount needs or that the goal cannot do without. One click leaves it out. When even the smallest version costs more, it says so. Without finished projects it says how many in ten comparable projects are meant to stay inside it.

## When it is too early to agree

| The page says | When |
| --- | --- |
| Too uncertain to agree to yet | More than a quarter of the work waits for an answer, or more than 35% is of a kind the agency finished little of, or more than a third of the Stories, and at least five, are called groundwork |
| Not for this budget | The amount to agree to is above the client's budget. With *yet* behind it, answering the open questions is enough |
| Not before the deadline | The date to agree to is after the deadline |
| Settle a few things before you agree | A question is open, a Story is not approved yet or goes by an answer that changed, a point of the prototype is in no Story, an answer is named in no Story, or somebody's hours are for an older text |
| You can agree to this amount | None of these |

What the client said about the deadline, the budget and what it is worth stands under **What you decide**, with their words. One click takes it over; nothing is filled in by itself. Of a range Unfold takes the most they want to spend and the least it is worth to them.

As long as nobody looked at the deadline or the budget the client named, **What to do first** starts with it. For a deadline it asks when you can start, because without a start there is no day to compare it with. Of more than one it takes the strictest: a firm one before any other, and then the earliest day or the lowest amount. The contract names it as well, because that is the last moment to look at it.

A budget and a deadline can both be missed, and then both show. When they hold, the page says so too: *In time for* that day, *Within* that amount. While it is too uncertain to agree to, it does not. All of this stays in view beside the amount when you scroll down.

For a missed deadline the page gives the ways to still make it: more hours a week, an earlier start, or two steps with what fits before that day. The hours and the start take one click. A little more a week can save many weeks, because the pace of earlier projects also counts the ones that got fewer hours than usual.

**What to do first** is one list, each entry with what it does to the amount and the time. A question can be answered there. A Story nobody could say yet what it has to do can be written down there: what you agreed becomes one of its checks, checks you untick go, and it is approved in the same step. A point of the prototype that is in no Story gets one there, or is left out. An answer that no Story names gets one too, or you say that there is nothing to add. The smaller open questions stand there together, and you agree with their proposals in one go. Once the amount can be agreed to, it is called **What makes it safer**. What only a developer can judge stands apart below it, with the note that it can still change the amount. It also points out a text for the client that names an earlier day than the promised one.

Below the amount stands for how many Stories the agency finished enough comparable work, and for which it did not. With too much uncertainty the client's side shows a range instead of one amount. A person can still choose either. That range starts at what the agency expects, with the open work in it, and ends at the amount to agree to. A client remembers the lowest figure, so it is never below what the agency expects itself.

What the client gets that no screen shows is read from the approved Stories, one line for each part of the product. A Story that only does what the summary already tells is not named there, because it often does have a screen that Refine did not name. What the prototype was found to hide is not used there, because an answer can have moved some of it to later.

## How long it takes

Weeks come from the building hours and how many of those a project gets in a week. A person fills in the hours a week, or Unfold takes the pace of earlier projects. The promised date is the one about eight in ten comparable projects make; the expected date stands next to it.

The weeks between the two are room. The room is spread over the Epics, and each one names the last day a developer has to take it over. Until that day the agency can try another way, such as with agents, without risking the date. The light part of a line is that room.

A pace measured from the closing dates of tickets is rough, because a ticket is often closed later than it was built.

## What the range means

The range is meant to hold about eight in ten comparable projects. It has two parts: the error a whole project has in common, which does not shrink with more Stories, and the error of single Stories, which evens out. Both are measured on finished work: every client is estimated from the work of the other clients only, and the result is compared with the hours really spent. The outcome of that check is kept as `proof` and shown next to the amount. It says how the method did before, not how likely one project is to end inside its range.

Hours a developer gave are usually closer than hours from kind and size. The estimate says how many Stories nobody confirmed yet.

The number of acceptance criteria is only a check. How many there are depends on who or what wrote them, so they never set the hours. When the criteria together come to much less than the Stories, the page warns that the Stories may be cut finer than the finished work, which makes the amount too high.

## Make the amount lower

The estimate names what helps most: up to five open questions in the order to answer them, and up to five Stories whose hours a developer had best confirm first, each with how much lower the amount to agree to gets. An important question that changes nothing in the amount yet comes after the others. The figures assume that the answer or the developer leaves the work and the hours as they are.

Each of those questions opens on the spot, with our proposal, the other answers and room for your own. After an answer the amount and the date follow at once, with what they were before. They stay in view in a narrow bar while you scroll.

Another answer than our proposal can make the work larger or smaller. The approved Stories that rest on it then count as open work, like Stories that wait for an answer, and the amount cannot be agreed to yet. **Bring them up to date** has the model write them again from the same page. A Story that was approved and written again stays in the amount as it is written now, with what changed since, until somebody approves it or leaves it out. So work never drops out of the amount because it waits for approval. The sheet and the tickets still take approved Stories only.

It also points out Stories that name an outside system but count as ordinary work. Connecting to a system or writing to it usually takes longer, so a person checks the kind.

## Say what one more wish costs

**What else does the client want?** on this tab takes a wish the same way as [under the Stories](refine-a-prototype.md#answer-and-what-if-we-also-want-this). Once it is worked out, it says what it adds to the amount to agree to and how much later you are done. **Take it in** moves the amount by exactly that. **Leave it for later** puts it in the client's document, under what comes later. In the client's view, **Show what a later wish costs** adds the amount there, except for a wish that still waits for an answer.

**Points left out of the first version** lists what was set aside while reading. **What would it cost?** works such a point out as a wish.

Each wish is counted by itself. Two wishes together can cost a little more or less than the two amounts added up, because an amount is rounded and a margin grows slower than the work. Checks that a wish adds to Stories you have already are named but not counted.

## Set how the agency estimates

An administrator sends finished work, the rate and the step an offer is rounded to:

```json
{
  "work": [
    { "title": "Orders: overview", "kind": "crud", "size": "normal", "group": "client-a", "startedAt": "2026-03-01", "finishedAt": "2026-03-08", "estimated": 4, "spent": 5 }
  ],
  "rateCents": 10000,
  "roundToCents": 100000,
  "fixed": [{ "name": "Going live", "hours": 8 }],
  "excludes": ["Hosting"]
}
```

`PUT /api/estimate-rules/<tenant>` measures the work and keeps the outcome, not the work itself. It needs at least 60 finished pieces with estimated and spent hours, from at least two groups with 40 pieces outside each, such as clients. `size` may be left out; then size changes nothing. `finishedAt` may be left out too; the pace needs it for three projects of at least ten pieces. Finished work already includes only what was booked on it, so meetings and testing booked elsewhere belong in the surcharges.

`once` and `monthly` hold amounts the agency always asks beside the work, such as setting up and hosting: `[{ "name": "Hosting", "cents": 5000 }]`. The client sees them as they are, and nothing when they are empty. `sprintWeeks` says how long a sprint takes, so the time also reads in sprints. `from` is what the agency calls itself on the document for the client.

A `calibration` measured elsewhere can be sent instead of `work`. That is also how surcharges, hours per acceptance criterion and the comparable pieces a person sees with a Story are set. The [API contract](../contracts/api.md#estimates) lists the fields.

## What can go wrong

The page lists at most five risks, the most expensive first, with what each one does and what to do about it:

- An open question holds an amount and weeks in the promise until somebody answers it. Without an answer the agency builds its own proposal.
- Large work of a kind the agency finished little of can take that much more.
- When an outside system is late or does not do what is needed, the work that connects to it stands still.

A measure comes from the material, such as a Story that already looks into a system. Where there is none, the page says to look into it first and how long that usually takes. The amounts overlap, so they are not added up.

## The document for the client

**See what the client sees** opens the client's side as a proposal in the language of the refinement, with the client as its title and the agency and the day under it: a summary, the amount and the date, what the client gets with the screens they know from the prototype, what no screen shows, what comes later and why, what is not included, what it assumes, and which answers the agency still needs. **Save as PDF** prints only that document. **Copy as text** gives the same in plain text. **Edit the summary** changes the words the document opens with, or takes a line out.

Under each screen stand the outcomes of its approved Stories, not what the prototype does there, because a prototype often shows more than was agreed. Screens with the same outcomes share one line. What was left out stands under what comes later, whether a person left it out, on the Stories or beside the amount, or an answer did, with what that answer says. A whole Epic or screen goes by its name, and a part of one by the title of its Story. A Story that was the same work twice is not named, because that work is still done. When a Story the goal cannot do without is left out, the summary drops its list, because that would promise too much. It never names what is in no Story. What it assumes is every answer that is settled, also the ones the client gave, except the answers that only matter to work that was left out. Amounts are without VAT, so set the rate without VAT.

It calls people by their part in the work, such as the planner, also where a Story or an answer has their name. Of what comes later it leaves out what somebody literally said, when another sentence gives the reason. Your own pages and the tickets keep the names. A name stays where the part would be a guess or would not read well: two drivers in one sentence, a name that is also an ordinary word, or a language other than Dutch and English. So read the document once before it goes out, and change the Story or the answer that still holds a name.

## Make the contract

**Make the contract** under the amount shows what goes along to a contract: the client, the one amount, the start, how long it takes, the day it is done, and a text. The text says what is delivered, what is not, what comes later, what it is based on and what the client still has to provide or answer. It is in the language of the refinement. It names neither the amount nor the dates, because a contract has fields of its own for those. It calls people by their part in the work too, and says which part belongs to a name that is still in it. Under each result stands what is made for it, by the titles of its Stories. What the client gains with it stands in the client's document only, because an agency answers for whatever a contract promises. What the amount is based on stands there as each question with its answer. What comes beside the amount, such as hosting, does stand in it with its price. While the client gets a range, the panel first asks to agree to one amount.

Unfold makes no contract, sends nothing to the client and signs nothing. The contract system of the agency does that. An administrator sets where it is, once, in the same panel: what people call it, and the address that opens a new contract there. Unfold fills in:

| In the address | Becomes |
| --- | --- |
| `{client}`, `{name}` | The client, and the name of the refinement |
| `{amount}` | The amount in euros, such as `36000.00` |
| `{start}`, `{end}` | The first and the last day, such as `2027-01-18`. Empty without a start |
| `{months}`, `{weeks}` | How long it takes, in whole months rounded up and in weeks |
| `{link}` | The address of the estimate, to find the way back |
| `{scope}` | The text, as Markdown. Only behind a `#` |

An example is `https://contracts.example.com/new?client={client}&amount={amount}&months={months}#scope={scope}`. Unfold opens it in a new tab, and the contract system decides what it does with it. The part of an address behind the `#` never reaches a server, so the text stays out of its logs. A sign-in page in between can drop that part. Sign in first then, and open the contract again from Unfold.

The address takes HTTPS only, or HTTP on the same machine. It holds no name or password, and nothing is filled in before the path, so what somebody typed in a refinement never leads to another site.

When the address has no `{scope}`, the contract opens without the text. Unfold then copies the text as you open the contract, so you can paste it there.

Without an address, **Copy the text** and **Save as PDF** still work.

Once somebody opened a contract, the estimate says who, when and with what amount and day. When the amount, the dates or the work is no longer the same, it says which of them changed. When a colleague changed one while the panel was open, Unfold says that the contract that just opened is out of date and shows the new figures. **Forget this** takes the note away when nothing came of the contract. Unfold does not know whether a contract was signed.

## Who sees what

People who may change the refinement see the hours, the rate, the comparable work, the contract step and the client's side. Viewers see the client's side only, in the language of the refinement: the amount, how long it takes, what it buys, what it assumes, which questions are open, what was set aside and what it leaves out.

What the client earns with it is never guessed. The payback time appears only after someone recorded what the client said it is worth per year.
