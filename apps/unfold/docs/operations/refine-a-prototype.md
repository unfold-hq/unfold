---
type: how-to
audience: [owner, operator, contributor]
owner: unfold
last_verified: 2026-12-27
verified_by: "Written with the implementation: src/refinement/ (files.ts, refiner.ts, desk.ts, routes.ts, model.ts) and public/views/refine.js; test/refinement.test.ts passed and the whole way was walked in Chromium against a stand-in model."
---

# Turn a prototype into Stories

Use this when you have a clickable prototype and want to know what has to be built and what it costs. Result: Epics and Stories you approved, each with the place in the material it comes from.

## Before you start

An administrator gives Unfold a model of its own. Without one the **Refine** page collects material and does not read it.

```json
{
  "refiner": { "baseUrl": "https://litellm.example/v1", "keyEnv": "UNFOLD_REFINER_KEY", "model": "refiner" }
}
```

The key is one Unfold uses for nothing else, with its own limit at the gateway: these calls are not in Ploeg's Budgets. [Configuration](configuration.md) lists the other settings. Lower `readChars` for a model with a small context window. The model has to read the language of the material, and does not need to read images or PDF files. When it refuses a PDF, Unfold gives it the text in that PDF. Pictures and scans it cannot read are listed as unread.

A prototype may be one large page, up to 3 MiB of text without its styling and embedded files. What does not fit in `readChars` is read in parts, at most 40. Each part is one more question to the model, so reading takes longer. What was found in the parts goes into one last question together. When that is too much, the quotes are left out first, and findings that still do not fit are named on the page. The page also says how much of a large page was not read, and what that was.

When the gateway refuses a question, Unfold's log holds a `refiner.refused` line with the HTTP status and the reason. A reason that repeats the material is left out.

Everything you hand in goes to that model. Choose one that may see what clients send you.

Another model on the same endpoint can look over what the first one wrote. Give it as `checker`; one that thinks before it answers finds more:

```json
{
  "refiner": {
    "baseUrl": "https://litellm.example/v1", "keyEnv": "UNFOLD_REFINER_KEY", "model": "refiner",
    "checker": { "model": "refiner-that-thinks", "timeoutSeconds": 1200 }
  }
}
```

It compares the Stories with what the client said, and puts right what does not agree with it, a sum that does not come out and a sentence that does not read well. That happens once all of them are written, with about twenty Stories in one question, because a model that thinks takes about as long for three as for twenty. A Story you changed yourself is left alone, and one that Unfold adds afterwards for an answer or a step of the prototype is not compared. The checker also looks for what Stories count on and nobody fills in, and for the Stories behind each answer, and adds the work that is in none. With a checker set, the model that writes also goes over the language of the essence, the questions and the Stories. It writes every sentence again, and a new version counts only when the model picks it without knowing which of the two is new. Without a checker only that last question is asked, because a model that does not think finds mistakes that are not there. Above the Epics the page lists every sentence the comparison put right, with the old words, the new ones and the reason, and so does each Story. What only the language round changed is not in that list. When the comparison did not work, the page names the Stories that nobody checked. Expect a few minutes more for a whole prototype. The key must allow both models, and `goesTo` must be true for both. `effort`, `temperature` and `topP` are not taken over from the first model. Each model under `others` can have a `checker` of its own.

The check does not see the code of the prototype, so it may only change a Story with words that show the mistake: those of the client, of a settled answer or of another Story. Unfold looks these up and drops a correction without them. A proposal nobody confirmed yet is no answer of the client.

## Hand in the material

1. Open **Refine** and drop the prototype as a folder or a zip, and everything that was said about it: notes of a conversation, mails (`.eml`), PDF, Word, Excel and CSV files, text.
2. Look at what was left out. Installed packages, generated code, lock files and files that may hold a key never go in.
3. Look at **Write the stories in**. Unfold takes the language of what was said about the prototype, or else of the prototype itself, until you choose one or it has been read.
4. Press **Read everything**.

## Take along what was decided with the client

Decisions and agreements often stand somewhere else than in the files you hand in. When an administrator set a knowledge source, the material step has a part for it.

1. Open **From** with the name of the source. Your single sign-on tells the source who you are, so you see only the clients you may see there. With a password of Unfold itself you cannot look in it.
2. Press **Look it up**. Unfold chooses the client when its name fits the one under **About it**; otherwise you choose. It shows decisions and agreements, the newest first. Search for anything else in your own words.
3. Take off what does not belong to this work and press **Add**. Each item becomes a file of the material. Reading takes longer with every file, so leave out what the model does not need.

Whatever the model draws from it shows the file under **Where this comes from**, and the file opens the place it came from. Everyone who may open the prototype can read what you added, also when they may not see that client in the source. One prototype holds knowledge about one client.

What you add has an end date, which the material shows. After it Unfold removes the text and the quotes from it; the Stories and the questions stay. Take it along again when you still need it.

Tickets and downloads name the source, without titles or quotes from it. The words of the Story itself do go along, so **Tickets** names the Stories that rest on the source. Read those before you make their tickets: everyone on the board can see them.

An administrator sets the source like this:

```json
{
  "knowledge": {
    "name": "Client notes",
    "url": "https://knowledge.example/mcp",
    "personTokens": {
      "tokenUrl": "https://id.example/application/o/token/",
      "clientId": "unfold-exchange",
      "clientSecretEnv": "UNFOLD_EXCHANGE_CLIENT_SECRET",
      "audience": "https://knowledge.example/mcp"
    },
    "readers": ["Our own server"],
    "keepDays": 30
  }
}
```

`readers` names the models of `refiner` that may read what comes from the source. Every other model refuses a prototype that holds it, also after somebody asks it to read the same material again.

`keepDays` is how long a copy stays, 30 days when left out.

`personTokens` works as in [Proving people to Ploeg](live.md#proving-people-to-ploeg), and may use the same client. The identity provider has to allow that client to exchange the sign-in tokens of Unfold for the `audience` of the source. Ask for `offline_access` in `auth.oidc.scopes`, or people have to sign in again when their first token ends.

The source is an MCP server over Streamable HTTP that accepts tokens for that audience. It has to offer these tools:

| Tool | Takes | Gives |
| --- | --- | --- |
| `clients` | nothing | `{clients: [{id, name}]}`, only those this person may see |
| `recent` | `{client, kinds, limit}` | `{items}`, newest first |
| `search` | `{client, query, kinds?}` | `{items}`, best first |
| `item` | `{id, offset?}` | `{item, next_offset}`; `next_offset` is a number while there is more text |

An item is `{id, title, body, kind, occurred_at, source_link, clients}`, with the names of its clients. `decision` and `agreement` are the kinds Unfold looks for by itself. An item that does not name the chosen client is left out.

## Compare models

With more models set, the page asks which one reads, and says where the material goes with it:

```json
{
  "refiner": {
    "name": "Strong model", "goesTo": "A cloud model in Europe, through our own gateway",
    "baseUrl": "https://litellm.example/v1", "keyEnv": "UNFOLD_REFINER_KEY", "model": "refiner",
    "others": [
      { "name": "Our own model", "goesTo": "Our own server, nothing leaves the building", "baseUrl": "https://litellm.example/v1", "keyEnv": "UNFOLD_REFINER_OWN_KEY", "model": "own", "parallel": 1 }
    ]
  }
}
```

With more than one model, Unfold picks none: a person chooses who reads it, because that decides where the material goes. The choice stands once the material is read. Below the files, **Read it with … too** then has another model read the same files in a page of its own; nothing in the first one changes. Unfold first says where the files go and asks you to confirm. **Compare** then shows both outcomes side by side: what each found, what only one of them found, how it divides the work, how long it took and the expected amount once Stories are approved in each.

## Nothing that was said disappears

Unfold numbers the sentences of a conversation, mail or note, and the model says for each number what it decides, also when that is nothing. The sentence itself is then the quote. A number without an answer is asked about once more. What still has none stands under **Not fully read**, so that you look at those sentences yourself.

Tables, code, pictures and PDFs are read as a whole. When the model gives no words for a point from a table, or words that are not there, Unfold asks for them once more. A point that still has none is not used, and stands by name under **Not fully read**.

## All of the work is divided

When a model divides less than half of the points into Stories, Unfold asks it once more with the missed points and keeps the division that covers most. Work that no Epic is about gets an Epic of its own.

## Every page has a place

After reading, Unfold compares the pages in the prototype with the screens the model named: files in a folder such as `pages`, `screens`, `views` or `routes`, and otherwise every HTML file. It asks the model again about each page without a place. A page is then a screen, part of one, or left out of the first version. A page that still has no place is listed under **Not fully read**, so that you look at it yourself.

Each point of the core also needs a Story. One without a Story is listed above the Epics. Stories made before this check are not held to it until you divide the work again.

## Settle what is unclear

The page now shows what the prototype is for, its screens, what the screens do not show, and what was set aside because nobody asked for it. Put back what does belong in the first version. When the answer to a question asks for something that was set aside, Unfold puts it back when it divides the work and names that answer beside it. **Leave out** keeps it out after all.

The page opens with a summary: what the product is for and what has to work first. It speaks of people by their part in the work, such as the planner. The proposal for the client opens with it too, so read it as the client would, and look for a name that is still in it. **Edit the summary** changes the words, or takes a line out. Read the material again and the model writes a new one.

Under the summary stands what the client said about the deadline, the budget and what it is worth to them, with their own words. Unfold shows only amounts the client named and computes none.

Where both the prototype and the conversations have words about the same work, **The prototype next to what was said** shows one quote of each. Press a quote to read it in its place. A button leads to the question about it when there is one.

Each question has a proposal. Take it, choose another answer, or keep the question for the client. A question that changes little stands on one line with its proposal, and **Agree with the smaller ones** settles all of those at once, so the questions that move the amount of work stay open for you. An important question that waits for the client keeps the Stories that lean on it outside the expected amount.

## Work through the Stories

1. Press **Make the stories**. The model divides the work, joins Stories that were cut too small, splits those that hold too much, and writes them out. Each Epic appears when it is written. When one fails, the others stay and you can go on with what is missing.
2. Open a Story. Under **Where this comes from** you read the exact words in the material.
3. Change the text yourself, or say what is wrong and let the model rewrite it. Either makes a new version.
4. Approve it, or drop it.

Above the Epics the page lists the points of the prototype that are in no Story. **Add a story** makes one for it. **Leave it out** moves it to what was left out of the first version, where you can put it back. What the goal cannot do without has no such button. A point is not listed when you left its Story out yourself. The page also lists the Stories it left out because they are about something that was set aside. **Bring back** puts such a Story in the work again; press **Write it out** to have it written.

The client reads every answer as agreed, so the page also lists the answers that no Story names. **Add a story** opens a new Story with the answer as its first check. **Nothing to add** records that you looked and that the work already does what the answer asks. The answer comes back in the list when it changes, or when the work is divided again. The form of a Story shows which answers it goes by, and you can change that there.

With a `checker` set, Unfold first looks up which Stories do what such an answer asks. Those Stories go by the answer from then on, and it leaves the list. When no Story does it, the checker looks once more and says where the work goes: as one more check on a Story, or in a Story of its own, which the model then writes out like the others. What was set aside is put back when it is added this way. Above the Epics the page says what was added and where, so look there before you approve.

An answer that could not be placed, or that asks for what you left out yourself, stays on the list with a line about what is missing. The estimate says that this is not in the amount. The answers that ask for nothing to be built stand folded below, each with the reason.

A question can decide whether a part belongs in the first version at all. When the answer, or the proposal while nobody answered, leaves that part out, its Stories stand apart under that question. They are not written, not in the amount and not on the board. That also goes for a part that no Story had at first. A part that the goal cannot do without is left out only by an answer somebody gave, never by a proposal. When the answer changes, the page asks you to decide again, and **Bring them all back** takes them in.

A Story can turn out to rest on something nobody said and no question asks. The model then adds a question with a proposal and choices, and writes the Story by that proposal. You agree with it like any other question, or choose something else and have the Story brought up to date.

Limits, refusals and times after which something runs out often stand only in the code behind a screen. The model takes those it finds in the files of a Story over as checks.

A Story with more than ten checks is more than one change that a colleague can review well. Once everything is written, the model splits such a Story into two to four parts. No check gets lost: what the model gives no part stays with the first one, and so does a part with a single check. A part that names no screen and no hidden work of its own belongs to the screens of the whole Story. The client then reads it with that screen, not under the work that no screen shows, and it is not marked **No source**.

You can also ask for a split yourself, by saying so in a remark. The parts do the same work together, so a point of the prototype or an answer that the model names with none of them stays with the first. A remark can also take something out of a Story that stays whole. A point that no Story covers any more is then back in the list above the Epics.

Above the Epics and in the Story you see which lines went out and which came in. After a second remark you see both changes together. **Put it back as it was** undoes them. The Story is approved again when it was before, and the pairs of Stories that were settled since are back on the list. This works until you approve the Story or change it by hand. A Story that was split has no way back.

Then the model goes through all Stories together and looks up which Story makes what another one shows or uses, also in another Epic. The Story that uses it then waits on the one that makes it. You see that under **After** in the Story, and the order goes along to the estimate and the tickets.

No Story waits on hosting, except other work on the environment. An open choice about where it runs then holds up only the Story it is about.

With a `checker` set, it then looks for two Stories that build the same thing or contradict each other. Such a pair stands above the Epics with the words of both, what goes wrong and a proposal. **Change it like this** has the model rewrite one Story by that proposal, without adding another Story or an answer that neither of the two went by. **Change all as proposed** does that for every pair at once. The list stays in view while the model works, and you can approve the other Stories meanwhile. A pair stays on the list when both still do the same work after that, or when the model left the Story as it was. It then says that the model tried. Open the Story from the list and say in your own words what should be different. **Leave both as they are** takes the pair off the list. Unfold never decides this by itself. A pair also goes away once one of the two Stories no longer says what is quoted from it.

Stories never wait on each other in a circle. When the model writes one, Unfold lets the later Story wait on the earlier one.

When all Stories are written, the model reads them once more together. It looks for data that one Story counts on and no Story lets anybody fill in, such as a travel zone an invoice uses. Unfold adds a check to the Story it belongs to, or a Story of its own when it takes a screen, and lists what it added above the Epics. Stories made before this check have a **Check it now** button. A Story marked **No source** rests on nothing in the material: the model added it, so decide whether you want it.

It also goes through the code of the prototype and looks for every button, message and step the Story that holds it. A step that no Story holds is added to the Story of its screen, or becomes a Story of its own. The page lists what was added under **steps of the prototype that no story held**. A step without a place stands above the Epics with the other points in no Story. Files that could not be compared are listed under **Not fully read**. This takes one question for about every 24,000 characters of code, and files in which the model found no step are asked about once more, so writing takes longer.

When you change an answer later, the Stories that lean on it are marked. **Bring them up to date** rewrites all of them at once; they need your approval again. A Story still goes by all the answers it went by, so it is marked again when one of them changes once more.

## Answer "and what if we also want this?"

Under the Stories stands **What else does the client want?** Type the wish and press **Work it out**. The model writes the 1 to 4 Stories that come on top, and names the existing Stories that get a check more. When the first version does it already, the page says so. When the wish can mean things that differ much in work, you get one question first. When the model could not work it out, the reason stands at the wish, with **Work it out** to try again.

At each point under **Left out of the first version**, **What would it take?** does the same for that point. A wish you type that is about such a point is joined to it, so it stands in one place, also in the client's document.

A wish stands apart and counts for nothing until you decide:

- **Take it in** puts its Stories in the scope, approved by you. A point that was set aside is then back in the first version. A Story that rests on an answer that changed since has to be brought up to date first.
- **Leave it for later** keeps it with what was worked out.
- **Remove** takes it away. It asks first when the wish was worked out.
- **Take it out again** undoes taking it in, until one of its Stories has a ticket or work that started.

Dividing the work again, or reading everything again, keeps the wishes in their own words. Have them worked out again after that.

## After that

- [What it costs](estimates.md) is in the next tab, from your own finished work.
- **Start work** on an approved Story opens the start of a Work Item with its text.
- [Put them on your board](#put-the-stories-on-your-board) as ClickUp tickets, or download them as Markdown or CSV for another tracker.

## Put the Stories on your board

**Tickets** makes one ClickUp task per approved Story, with your own [linked ClickUp account](task-connections.md).

1. Choose the List. You see what your account sees, also Lists that no Team of agents reads.
2. Choose what is the same on every ticket: the type of ticket and one value for each choice field. A number field can take the place in the build order. Fields the List requires come first; Unfold names the ones it cannot fill in.
3. Take the tick off Stories that should wait. The list says so when a Story that goes along needs one that stays behind.
4. Read what the first ticket will say, and press **Make 12 tickets**.

Each ticket holds the text of the Story with its checks as a list, its open questions, its source in the prototype and a link back. It gets the usual hours from the [estimate](estimates.md) when there is one, never an amount, and it waits on the tickets it depends on directly. What follows through another ticket is left out, so the links stay readable. It starts in the first status and nobody is assigned, because assigning can start an agent.

A Story never gets a second ticket. When ClickUp stops halfway, press the button again and Unfold goes on with the rest. A Story that changes later says **Changed since its ticket**; the ticket itself stays as it is. When you removed the tickets in ClickUp, **Start over** lets every Story get a new one.

## While the model works

Reading and writing take minutes. Beside **Read everything** and **Make the stories** stands how long the last three times took. Unfold counts only whole readings and writings by the same model in the same Tenant, of about as much material: between half and twice as much of the prototype, and also of what was said about it. It says nothing when there was none.

You need not stay on the page. The model goes on when you close it. In a tab that stays open, the name begins with **Reading** or **Writing**. When the model is done while you look at another tab, it becomes **Ready**, or **Stopped** when it could not finish.

**Tell me when it is done**, beside the wait, sends a message to this browser, also when Unfold is closed. Whoever already gets [notices](notifications.md#a-prototype-you-had-read) gets this one too, and reads there that it comes. No message comes while you look at the page.

When Unfold restarts while a model is reading or writing, it goes on by itself and the page says so. It asks only about the parts it had not finished. After three restarts during the same work it stops and waits for you.

When the model fails or cannot be reached, Unfold asks the same question again up to five times, with longer pauses in between, for a little over two minutes. The page says so and counts down to the next try. After that it stops with a message, and **Go on** picks up where it was. When the model breaks on a question with a PDF or picture, without saying that it is busy or down, Unfold asks only twice more, because the file may be the reason. When the model takes no more questions at once, because several people read at the same time or `parallel` is set higher than the key allows, a question waits its turn. Unfold waits about a minute at a time and says the model is busy only after the third refusal with nothing running. A gateway with a spending limit sets money aside for every answer that is still being written. When it refuses for money while other answers run, Unfold waits until one is done and asks again. It says the money is used up only when nothing runs and the gateway refuses twice. What was read and written stays, and **Go on** works again once there is room.

Some models start to repeat the same words and would go on until their room is used up. Unfold breaks such an answer off and asks once more. When the second answer repeats itself too, that question counts as failed.

A model that refuses a PDF gets its text instead, taken out by Unfold. A picture it refuses is named on the page as not read.

Some open models mix a word in Chinese, Korean or another script into a text. Unfold compares with the letters in your material and in what you typed, and lets the model write those texts again. A text that is still wrong is asked once more by itself.

Smaller models also make up Dutch words. In a Dutch Refinement, Unfold looks up the words in its own word list and lets the model write the texts with unknown words again. Words from your own material are always right. The new text is used only when no unknown word is left in it and its numbers are the same, so a wrong word can remain.

A reading you stopped, or one that failed, waits for you. **Go on reading** asks only about the parts the model had not read, as long as you change nothing about the material, the language or what the model should know.
