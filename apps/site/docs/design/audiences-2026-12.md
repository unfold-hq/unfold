# A page for each audience

On 2026-12-30 the owner asked which people the site should aim at: decision makers, developers, product owners, agency owners or sales. He wanted a page for each, "so that we can see what works and what does not". The choices below are Claude's.

Four audience pages had gone the same morning, because they said the same thing four times. These five may only exist as long as that is not true again, so each has a situation, a drawing, a picture and a limit of its own. `src/data/audiences.test.ts` refuses two pages with the same title, answer, question, limit or picture.

## Whom first

| Order | Who             | Why this place                                                                                                                                                             | What they do next                                  |
| ----- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| 1     | Agency owners   | They pay, and they feel it in their own invoice. The product is meant for agencies of 5 to 80 people ([who Unfold is for](../../../../docs/concepts/who-unfold-is-for.md)) | Hear it when Unfold runs without their own cluster |
| 2     | Developers      | They run into the limit every day, can try it today and bring it into the team                                                                                             | Practice, the demo, their own cluster              |
| 3     | Product owners  | They hold the backlog, and a better ticket helps them from the first day                                                                                                   | Practice: answer the question of an agent          |
| 4     | Decision makers | They say yes later, once somebody shows them something                                                                                                                     | See the cost beside the result                     |
| 5     | Sales           | They do not buy it, they need the story                                                                                                                                    | Take the story to a client                         |

This is a judgement, not a result. The totals per page have to confirm or change it.

## The five moments

| Page                       | The moment                                       | What the reader does                  | What it shows then                                                                  |
| -------------------------- | ------------------------------------------------ | ------------------------------------- | ----------------------------------------------------------------------------------- |
| `/for/agency-owners`       | Done sooner. Billed less.                        | Says how long a task takes now        | The invoice by the hour gets shorter. The one by the task stays as it is            |
| `/for/software-developers` | One fun ticket. Four nobody wants.               | Picks the one ticket to keep          | The other four leave their list and come back, one of them with a question          |
| `/for/product-owners`      | Exactly what you wrote. Not what you meant.      | Answers the question nobody asked     | The line that was missing in the ticket, and what their customer gets because of it |
| `/for/decision-makers`     | The AI bill is in. What did you get for it?      | Asks for the result, not the supplier | The same amount, now by what it was spent on, with the part that came to nothing    |
| `/for/sales`               | "You use AI, don't you? Then it can be cheaper." | Picks an answer for the client        | What the client says next. Only one answer leads to a talk about the work           |

The agency page makes no claim about hours. The reader says how long the task takes, and the page only does the sum. That billing by the hour gets harder comes from what agencies say themselves:

- In a survey of more than 180 agencies about a third had already had a request for an "AI discount", and nearly half expected one ([Productive, 2025](https://productive.io/blog/agencies-in-the-ai-era/)). A year later the requests had not grown ([Productive, 2026](https://productive.io/reports/agencies-in-the-ai-era-pulse-report/)). So the sales page answers a question that some clients ask, and does not say that everybody does.
- Leaders see the spending on AI coding rise and have trouble showing what it returned ([LeadDev](https://leaddev.com/technical-direction/your-ai-coding-spend-is-soaring-but-can-you-prove-its-roi)).
- "The agent built exactly what I wrote. I just had not written what I meant" ([a developer on DEV](https://dev.to/kunalsharda/i-changed-how-i-write-acceptance-criteria-and-my-ai-agent-stopped-building-the-wrong-thing-3j7c)) is the moment of the product owner.
- For developers it is the owner's own observation: people spend their limit on work that agents can do. We found no good survey about it.

We read these pages as search results and extracts, not in full.

## What each page does not promise

| Page            | What is true today                                                                                                                                                                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Agency owners   | A line per approved task exists ([bill accepted tickets](../../../unfold/docs/operations/billing-simplicate.md)), is off by default and was never used with a real account. The page says "new and not tested widely". There is no version that we run |
| Developers      | Not every task works out                                                                                                                                                                                                                               |
| Product owners  | Unfold does not find every missing question, and writing stories is new                                                                                                                                                                                |
| Decision makers | Only work that goes through Unfold is counted                                                                                                                                                                                                          |
| Sales           | Unfold writes no quotes and sends nothing to a client                                                                                                                                                                                                  |

## How to see which one works

Everything except the story is the same on all five: the order of the page, the form, the button "Give a task away" and what somebody gets for their address. A difference between the pages is then a difference between the stories, or between the people who came.

| Step             | Where it is                                                                                  |
| ---------------- | -------------------------------------------------------------------------------------------- |
| Opened           | `counts`, kind `page`, the address of the page                                               |
| Handled          | `counts`, kind `drawing`, once per visit to the page                                         |
| Went to the demo | `counts`, kind `demo`                                                                        |
| Left an address  | `signups`, column `interest`: the name of the page, which the form tells the reader it sends |

- Compare shares and not totals: how many of the people who opened a page used the drawing, and how many left an address.
- Below about a hundred visits a page, a difference is chance. Two sign-ups against one says nothing.
- Give each audience its own link, for instance in a LinkedIn post for that audience. Who comes in through the home page chose the line that sounded familiar, and that is a different group.
- A page that is opened but not handled has the wrong moment. One that is handled but gets no address has the wrong offer. Change one of the two at a time.

A page nobody recognises goes, with a line in `public/_redirects`.
